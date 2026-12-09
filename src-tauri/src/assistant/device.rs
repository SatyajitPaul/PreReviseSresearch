//! Device analysis (contract §3 step 2, §5 fingerprint).
use super::*;

/// Probe the machine (sysinfo for RAM/cores/disk; Apple Silicon ⇒ GpuKind::AppleMetal;
/// Windows: best-effort GPU name/VRAM via a hidden PowerShell/WMI query with
/// CREATE_NO_WINDOW, falling back to Unknown; battery best-effort). Never panics.
pub fn profile_device() -> DeviceProfile {
    let os = std::env::consts::OS.to_string();
    let arch = std::env::consts::ARCH.to_string();

    let (total_ram_gb, available_ram_gb, cpu_brand, logical_from_sys) = match sysinfo::System::new() {
        Ok(mut sys) => {
            sys.refresh_memory();
            sys.refresh_cpu_list(sysinfo::CpuRefreshKind::nothing());
            let brand = sys
                .cpus()
                .first()
                .map(|c| c.brand().trim().to_string())
                .unwrap_or_default();
            (
                sys.total_memory() as f64 / BYTES_PER_GB,
                sys.available_memory() as f64 / BYTES_PER_GB,
                brand,
                sys.cpus().len() as u32,
            )
        }
        Err(_) => (0.0, 0.0, String::new(), 0),
    };
    let logical_cores = if logical_from_sys > 0 {
        logical_from_sys
    } else {
        std::thread::available_parallelism().map(|n| n.get() as u32).unwrap_or(1)
    };
    let physical_cores = sysinfo::System::physical_core_count()
        .ok()
        .map(|n| n as u32)
        .filter(|n| *n > 0)
        .unwrap_or(logical_cores);

    let cpu_brand = if cpu_brand.is_empty() { "Unknown CPU".to_string() } else { cpu_brand };
    let gpu = probe_gpu(&os, &arch, &cpu_brand);
    let free_disk_gb = free_disk_bytes(&crate::settings::config_dir())
        .map(|b| b as f64 / DISK_BYTES_PER_GB)
        .unwrap_or(0.0);
    let device_class = device_class(&os, &arch, &gpu);

    let mut profile = DeviceProfile {
        os,
        arch,
        cpu_brand,
        physical_cores,
        logical_cores,
        avx2: has_avx2(),
        total_ram_gb,
        available_ram_gb,
        gpu,
        free_disk_gb,
        on_battery: on_battery(),
        device_class,
        fingerprint: HardwareFingerprint {
            hash: String::new(),
            total_ram_gb,
            physical_cores,
            gpu_kind: GpuKind::Unknown,
        },
    };
    profile.fingerprint = HardwareFingerprint {
        hash: fingerprint_hash(&profile),
        total_ram_gb,
        physical_cores,
        gpu_kind: profile.gpu.kind,
    };
    profile
}

/// "macos"+"aarch64" ⇒ AppleSilicon; "windows"+"x86_64" ⇒ WindowsGpu when gpu.kind is
/// Discrete or Integrated, else WindowsCpu; everything else ⇒ Unsupported.
pub fn device_class(os: &str, arch: &str, gpu: &GpuInfo) -> DeviceClass {
    match (os, arch) {
        ("macos", "aarch64") => DeviceClass::AppleSilicon,
        ("windows", "x86_64") => match gpu.kind {
            GpuKind::Discrete | GpuKind::Integrated => DeviceClass::WindowsGpu,
            _ => DeviceClass::WindowsCpu,
        },
        _ => DeviceClass::Unsupported,
    }
}

/// Hex SHA-256 of "os|arch|cpu_brand|round(total_ram_gb)|physical_cores|gpu_name".
pub fn fingerprint_hash(p: &DeviceProfile) -> String {
    let s = format!(
        "{}|{}|{}|{}|{}|{}",
        p.os,
        p.arch,
        p.cpu_brand,
        p.total_ram_gb.round() as i64,
        p.physical_cores,
        p.gpu.name.as_deref().unwrap_or("")
    );
    sha256_hex(s.as_bytes())
}

/// True when the device clearly has fewer resources than at setup:
/// current.total_ram_gb < stored.total_ram_gb * 0.9, OR fewer physical cores,
/// OR the stored gpu_kind was AppleMetal/Discrete and the current one is not.
pub fn hardware_downgraded(stored: &HardwareFingerprint, current: &HardwareFingerprint) -> bool {
    let strong = |k: GpuKind| matches!(k, GpuKind::AppleMetal | GpuKind::Discrete);
    current.total_ram_gb < stored.total_ram_gb * 0.9
        || current.physical_cores < stored.physical_cores
        || (strong(stored.gpu_kind) && !strong(current.gpu_kind))
}

/// Free bytes on the disk whose mount point is the longest prefix of `path`.
pub fn free_disk_bytes(path: &Path) -> Option<u64> {
    // The folder may not exist yet; walk up to the first existing ancestor so canonicalize works.
    let mut probe = path.to_path_buf();
    while !probe.exists() {
        if !probe.pop() {
            break;
        }
    }
    let target = std::fs::canonicalize(&probe).unwrap_or(probe);
    let disks = sysinfo::Disks::new_with_refreshed_list_specifics(
        sysinfo::DiskRefreshKind::nothing().with_storage(),
    )
    .ok()?;
    disks
        .iter()
        .filter(|d| target.starts_with(d.mount_point()))
        .max_by_key(|d| d.mount_point().as_os_str().len())
        .map(|d| d.available_space())
}

fn has_avx2() -> bool {
    #[cfg(target_arch = "x86_64")]
    {
        std::arch::is_x86_feature_detected!("avx2")
    }
    #[cfg(not(target_arch = "x86_64"))]
    {
        false
    }
}

fn probe_gpu(os: &str, arch: &str, cpu_brand: &str) -> GpuInfo {
    if os == "macos" && arch == "aarch64" {
        return GpuInfo {
            kind: GpuKind::AppleMetal,
            name: Some(format!("{cpu_brand} GPU")),
            vram_gb: None,
        };
    }
    #[cfg(windows)]
    {
        if let Some(g) = windows_gpu() {
            return g;
        }
    }
    GpuInfo { kind: GpuKind::Unknown, name: None, vram_gb: None }
}

/// Classify a Windows video controller name.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
pub(crate) fn classify_gpu_name(name: &str) -> GpuKind {
    let n = name.to_lowercase();
    if n.contains("nvidia") || n.contains("geforce") || n.contains("quadro") || n.contains("rtx") {
        return GpuKind::Discrete;
    }
    if n.contains("radeon rx") || n.contains("radeon pro") || n.contains("intel(r) arc") || n.contains("intel arc") || n.starts_with("arc ") {
        return GpuKind::Discrete;
    }
    if n.contains("uhd") || n.contains("iris") || n.contains("hd graphics") || n.contains("radeon(tm) graphics") || n.contains("radeon graphics") || n.contains("vega") {
        return GpuKind::Integrated;
    }
    GpuKind::Unknown
}

/// Pick the best adapter from `Win32_VideoController` JSON (object or array).
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
pub(crate) fn parse_wmi_gpus(json: &str) -> Option<GpuInfo> {
    let v: serde_json::Value = serde_json::from_str(json.trim()).ok()?;
    let items: Vec<serde_json::Value> = match v {
        serde_json::Value::Array(a) => a,
        o @ serde_json::Value::Object(_) => vec![o],
        _ => return None,
    };
    let rank = |k: GpuKind| match k {
        GpuKind::Discrete => 3,
        GpuKind::Integrated => 2,
        GpuKind::Unknown => 1,
        _ => 0,
    };
    items
        .iter()
        .filter_map(|it| {
            let name = it.get("Name")?.as_str()?.trim().to_string();
            if name.is_empty() || name.to_lowercase().contains("basic display") || name.to_lowercase().contains("remote") {
                return None;
            }
            let kind = classify_gpu_name(&name);
            // AdapterRAM is a uint32 in WMI, so it caps at 4 GB; treat it as a lower bound.
            let vram_gb = it
                .get("AdapterRAM")
                .and_then(|r| r.as_f64())
                .filter(|r| *r > 0.0 && kind == GpuKind::Discrete)
                .map(|r| (r / BYTES_PER_GB * 10.0).round() / 10.0);
            Some(GpuInfo { kind, name: Some(name), vram_gb })
        })
        .max_by_key(|g| rank(g.kind))
}

#[cfg(windows)]
fn windows_gpu() -> Option<GpuInfo> {
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance Win32_VideoController | Select Name,AdapterRAM | ConvertTo-Json",
        ])
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    parse_wmi_gpus(&String::from_utf8_lossy(&out.stdout))
}

fn on_battery() -> Option<bool> {
    #[cfg(target_os = "macos")]
    {
        let out = std::process::Command::new("/usr/bin/pmset")
            .args(["-g", "batt"])
            .stdin(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .output()
            .ok()?;
        parse_pmset(&String::from_utf8_lossy(&out.stdout))
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

/// `pmset -g batt` first line: "Now drawing from 'AC Power'" / "'Battery Power'".
#[cfg_attr(not(any(target_os = "macos", test)), allow(dead_code))]
pub(crate) fn parse_pmset(s: &str) -> Option<bool> {
    if s.contains("Battery Power") {
        Some(true)
    } else if s.contains("AC Power") {
        Some(false)
    } else {
        None
    }
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn classifies_gpu_names() {
        assert_eq!(classify_gpu_name("NVIDIA GeForce RTX 4060 Laptop GPU"), GpuKind::Discrete);
        assert_eq!(classify_gpu_name("AMD Radeon RX 7600"), GpuKind::Discrete);
        assert_eq!(classify_gpu_name("Intel(R) Arc(TM) A770 Graphics"), GpuKind::Discrete);
        assert_eq!(classify_gpu_name("Intel(R) UHD Graphics 620"), GpuKind::Integrated);
        assert_eq!(classify_gpu_name("Intel(R) Iris(R) Xe Graphics"), GpuKind::Integrated);
        assert_eq!(classify_gpu_name("AMD Radeon(TM) Graphics"), GpuKind::Integrated);
        assert_eq!(classify_gpu_name("Some Virtual Adapter"), GpuKind::Unknown);
    }

    #[test]
    fn parses_wmi_json_and_prefers_discrete() {
        let one = r#"{"Name":"Intel(R) UHD Graphics 620","AdapterRAM":1073741824}"#;
        let g = parse_wmi_gpus(one).unwrap();
        assert_eq!(g.kind, GpuKind::Integrated);
        assert_eq!(g.vram_gb, None);
        let many = r#"[{"Name":"Intel(R) UHD Graphics 630","AdapterRAM":1073741824},
                      {"Name":"NVIDIA GeForce GTX 1650","AdapterRAM":4293918720}]"#;
        let g = parse_wmi_gpus(many).unwrap();
        assert_eq!(g.kind, GpuKind::Discrete);
        assert_eq!(g.vram_gb, Some(4.0));
        assert!(parse_wmi_gpus("not json").is_none());
    }

    #[test]
    fn parses_pmset() {
        assert_eq!(parse_pmset("Now drawing from 'AC Power'\n"), Some(false));
        assert_eq!(parse_pmset("Now drawing from 'Battery Power'\n"), Some(true));
        assert_eq!(parse_pmset(""), None);
    }

    #[test]
    fn profile_device_never_panics_and_is_consistent() {
        let p = profile_device();
        assert!(p.physical_cores >= 1);
        assert_eq!(p.fingerprint.hash, fingerprint_hash(&p));
        assert_eq!(p.device_class, device_class(&p.os, &p.arch, &p.gpu));
    }
}
