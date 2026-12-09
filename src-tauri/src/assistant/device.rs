//! Device analysis (contract §3 step 2, §5 fingerprint).
use super::*;

/// Probe the machine (sysinfo for RAM/cores/disk; native DXGI on Windows for exact GPU/64-bit
/// VRAM; Apple Metal / system_profiler on macOS; nvidia-smi / sysfs on Linux; native power
/// status across platforms). Never panics.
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
                .map(|c| normalize_brand(c.brand()))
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

fn normalize_brand(raw: &str) -> String {
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Map `(os, arch, gpu)` to a supported device class:
/// - `macos` + `aarch64` ⇒ `AppleSilicon`
/// - `macos` + `x86_64` ⇒ `MacIntel`
/// - `windows` + (`x86_64` | `aarch64`) ⇒ `WindowsGpu` when discrete GPU, else `WindowsCpu`
/// - `linux` + (`x86_64` | `aarch64`) ⇒ `LinuxGpu` when discrete GPU, else `LinuxCpu`
/// - everything else ⇒ `Unsupported`
pub fn device_class(os: &str, arch: &str, gpu: &GpuInfo) -> DeviceClass {
    match (os, arch) {
        ("macos", "aarch64") => DeviceClass::AppleSilicon,
        ("macos", "x86_64") => DeviceClass::MacIntel,
        ("windows", "x86_64" | "aarch64") => match gpu.kind {
            GpuKind::Discrete => DeviceClass::WindowsGpu,
            _ => DeviceClass::WindowsCpu,
        },
        ("linux", "x86_64" | "aarch64") => match gpu.kind {
            GpuKind::Discrete => DeviceClass::LinuxGpu,
            _ => DeviceClass::LinuxCpu,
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

/// Strip Windows extended-length verbatim path prefixes (`\\?\` and `\\?\UNC\`) produced by
/// `std::fs::canonicalize` so paths can be matched against `sysinfo::Disk::mount_point()`.
pub(crate) fn strip_verbatim_prefix(path: &Path) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        return PathBuf::from(rest);
    }
    path.to_path_buf()
}

/// Case-insensitive Windows prefix match on path boundaries (handles `\\?\C:\...` vs `C:\`).
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
pub(crate) fn win_path_matches_mount(target: &str, mount: &str) -> bool {
    let norm = |s: &str| {
        let stripped = if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
            format!(r"\\{rest}")
        } else if let Some(rest) = s.strip_prefix(r"\\?\") {
            rest.to_string()
        } else {
            s.to_string()
        };
        stripped.replace('/', "\\").to_ascii_lowercase()
    };
    let t = norm(target);
    let m = norm(mount);
    if m.is_empty() || !t.starts_with(&m) {
        return false;
    }
    m.ends_with('\\') || t.len() == m.len() || t.as_bytes()[m.len()] == b'\\'
}

#[cfg(windows)]
fn path_matches_mount(target: &Path, mount: &Path) -> bool {
    target.starts_with(mount)
        || win_path_matches_mount(&target.to_string_lossy(), &mount.to_string_lossy())
}

#[cfg(not(windows))]
fn path_matches_mount(target: &Path, mount: &Path) -> bool {
    target.starts_with(mount)
}

/// Free bytes available to the caller on the volume holding `path`.
pub fn free_disk_bytes(path: &Path) -> Option<u64> {
    // The folder may not exist yet; walk up to the first existing ancestor.
    let mut probe = path.to_path_buf();
    while !probe.exists() {
        if !probe.pop() {
            break;
        }
    }
    #[cfg(windows)]
    {
        if let Some(bytes) = win_free_disk_bytes(&probe) {
            return Some(bytes);
        }
    }
    let canonical = std::fs::canonicalize(&probe).unwrap_or(probe);
    let target = strip_verbatim_prefix(&canonical);
    let disks = sysinfo::Disks::new_with_refreshed_list_specifics(
        sysinfo::DiskRefreshKind::nothing().with_storage(),
    )
    .ok()?;
    disks
        .iter()
        .filter(|d| path_matches_mount(&target, d.mount_point()))
        .max_by_key(|d| d.mount_point().as_os_str().len())
        .map(|d| d.available_space())
}

#[cfg(windows)]
fn win_free_disk_bytes(path: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDiskFreeSpaceExW(
            directory_name: *const u16,
            free_bytes_available_to_caller: *mut u64,
            total_number_of_bytes: *mut u64,
            total_number_of_free_bytes: *mut u64,
        ) -> i32;
    }
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut avail = 0u64;
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut avail,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    if ok != 0 { Some(avail) } else { None }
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
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        if let Some(g) = macos_intel_gpu() {
            return g;
        }
    }
    #[cfg(windows)]
    {
        if let Some(g) = windows_gpu_dxgi().or_else(windows_gpu_wmi) {
            return g;
        }
    }
    #[cfg(target_os = "linux")]
    {
        if let Some(g) = linux_gpu() {
            return g;
        }
    }
    GpuInfo { kind: GpuKind::Unknown, name: None, vram_gb: None }
}

#[cfg_attr(not(any(windows, all(target_os = "macos", target_arch = "x86_64"), test)), allow(dead_code))]
fn is_virtual_adapter(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    n.is_empty()
        || n.contains("basic display")
        || n.contains("basic render")
        || n.contains("remote")
        || n.contains("parsec")
        || n.contains("citrix")
        || n.contains("vmware")
        || n.contains("virtualbox")
        || n.contains("hyper-v")
        || n.contains("virtual desktop")
        || n.contains("meta virtual")
        || n.contains("rdp")
        || n.contains("idd")
}

/// Classify a GPU / video controller name across NVIDIA, AMD, Intel, and Qualcomm.
#[cfg_attr(not(any(windows, all(target_os = "macos", target_arch = "x86_64"), test)), allow(dead_code))]
pub(crate) fn classify_gpu_name(name: &str) -> GpuKind {
    let n = name.to_ascii_lowercase();
    if n.contains("nvidia")
        || n.contains("geforce")
        || n.contains("quadro")
        || n.contains("rtx")
        || n.contains("gtx")
        || n.contains("tesla")
        || n.contains("titan")
    {
        return GpuKind::Discrete;
    }
    if n.contains("radeon rx")
        || n.contains("radeon(tm) rx")
        || n.contains("radeon pro")
        || n.contains("radeon(tm) pro")
        || n.contains("radeon vii")
        || n.contains("radeon r9")
        || n.contains("firepro")
    {
        return GpuKind::Discrete;
    }
    if n.contains("intel(r) arc") || n.contains("intel arc") || n.starts_with("arc ") {
        // Intel Core Ultra laptops ship an integrated GPU named simply "Intel(R) Arc(TM) Graphics";
        // discrete Arc cards carry a series designator (A3xx/A5xx/A7xx/B5xx/Pro).
        let compact = n.replace("(r)", "").replace("(tm)", "");
        if compact.trim() == "intel arc graphics" {
            return GpuKind::Integrated;
        }
        return GpuKind::Discrete;
    }
    if n.contains("uhd")
        || n.contains("iris")
        || n.contains("hd graphics")
        || n.contains("intel(r) graphics")
        || n.contains("intel graphics")
        || n.contains("radeon(tm) graphics")
        || n.contains("radeon graphics")
        || n.contains("radeon 780m")
        || n.contains("radeon 760m")
        || n.contains("radeon 680m")
        || n.contains("radeon 660m")
        || n.contains("radeon 890m")
        || n.contains("radeon 880m")
        || n.contains("vega")
        || n.contains("adreno")
    {
        return GpuKind::Integrated;
    }
    GpuKind::Unknown
}

#[cfg_attr(not(any(windows, target_os = "linux", all(target_os = "macos", target_arch = "x86_64"), test)), allow(dead_code))]
fn gpu_rank(k: GpuKind) -> u8 {
    match k {
        GpuKind::AppleMetal => 4,
        GpuKind::Discrete => 3,
        GpuKind::Integrated => 2,
        GpuKind::Unknown => 1,
        GpuKind::None => 0,
    }
}

#[cfg_attr(not(any(windows, target_os = "linux", test)), allow(dead_code))]
fn round_vram_gb(bytes: f64) -> Option<f64> {
    if bytes <= 0.0 || !bytes.is_finite() {
        return None;
    }
    let gb = (bytes / BYTES_PER_GB * 10.0).round() / 10.0;
    if gb > 0.0 { Some(gb) } else { None }
}

/// Pick the best hardware adapter from DXGI adapter tuples `(name, vendor_id, dedicated_vram_bytes, flags)`.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
pub(crate) fn select_dxgi_gpu(adapters: &[(String, u32, u64, u32)]) -> Option<GpuInfo> {
    const DXGI_ADAPTER_FLAG_SOFTWARE: u32 = 2;
    const TWO_GIB: u64 = 2 * 1024 * 1024 * 1024;
    const VENDOR_NVIDIA: u32 = 0x10DE;
    const VENDOR_AMD: u32 = 0x1002;
    const VENDOR_INTEL: u32 = 0x8086;
    const VENDOR_QUALCOMM: u32 = 0x5143;
    const VENDOR_QUALCOMM_ACPI: u32 = 0x4D4F4351;

    adapters
        .iter()
        .filter_map(|(raw_name, vendor_id, vram_bytes, flags)| {
            if (*flags & DXGI_ADAPTER_FLAG_SOFTWARE) != 0 {
                return None;
            }
            let name = normalize_brand(raw_name);
            if is_virtual_adapter(&name) {
                return None;
            }
            let mut kind = classify_gpu_name(&name);
            if kind == GpuKind::Unknown {
                kind = match *vendor_id {
                    VENDOR_NVIDIA => GpuKind::Discrete,
                    VENDOR_AMD | VENDOR_INTEL if *vram_bytes >= TWO_GIB => GpuKind::Discrete,
                    VENDOR_AMD | VENDOR_INTEL | VENDOR_QUALCOMM | VENDOR_QUALCOMM_ACPI => {
                        GpuKind::Integrated
                    }
                    _ => GpuKind::Unknown,
                };
            }
            // Dedicated VRAM is only meaningful for discrete GPUs (integrated GPUs share system RAM).
            let vram_gb = if kind == GpuKind::Discrete {
                round_vram_gb(*vram_bytes as f64)
            } else {
                None
            };
            Some((
                gpu_rank(kind),
                *vram_bytes,
                GpuInfo { kind, name: Some(name), vram_gb },
            ))
        })
        .max_by_key(|(rank, vram, _)| (*rank, *vram))
        .map(|(_, _, info)| info)
}

#[cfg(windows)]
fn windows_gpu_dxgi() -> Option<GpuInfo> {
    use std::ffi::c_void;

    #[repr(C)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    #[repr(C)]
    struct DxgiAdapterDesc1 {
        description: [u16; 128],
        vendor_id: u32,
        device_id: u32,
        sub_sys_id: u32,
        revision: u32,
        dedicated_video_memory: usize,
        dedicated_system_memory: usize,
        shared_system_memory: usize,
        adapter_luid: [u32; 2],
        flags: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LoadLibraryW(lib_file_name: *const u16) -> *mut c_void;
        fn GetProcAddress(module: *mut c_void, proc_name: *const std::ffi::c_char) -> *const c_void;
        fn FreeLibrary(module: *mut c_void) -> i32;
    }

    type CreateFactoryFn = unsafe extern "system" fn(*const Guid, *mut *mut c_void) -> i32;
    type ReleaseFn = unsafe extern "system" fn(*mut c_void) -> u32;
    type EnumAdapters1Fn = unsafe extern "system" fn(*mut c_void, u32, *mut *mut c_void) -> i32;
    type GetDesc1Fn = unsafe extern "system" fn(*mut c_void, *mut DxgiAdapterDesc1) -> i32;

    let lib_name: Vec<u16> = "dxgi.dll\0".encode_utf16().collect();
    let module = unsafe { LoadLibraryW(lib_name.as_ptr()) };
    if module.is_null() {
        return None;
    }
    let mut adapters = Vec::new();
    let proc = unsafe { GetProcAddress(module, c"CreateDXGIFactory1".as_ptr()) };
    if !proc.is_null() {
        let create_factory = unsafe { std::mem::transmute::<*const c_void, CreateFactoryFn>(proc) };
        let iid_factory1 = Guid {
            data1: 0x770aae78,
            data2: 0xf26f,
            data3: 0x4dba,
            data4: [0xa8, 0x29, 0x25, 0x3c, 0x83, 0xd1, 0xb3, 0x87],
        };
        let mut factory: *mut c_void = std::ptr::null_mut();
        if unsafe { create_factory(&iid_factory1, &mut factory) } >= 0 && !factory.is_null() {
            let vtbl = unsafe { *(factory as *const *const *const c_void) };
            let enum_adapters1 =
                unsafe { std::mem::transmute::<*const c_void, EnumAdapters1Fn>(*vtbl.add(12)) };
            let release_factory =
                unsafe { std::mem::transmute::<*const c_void, ReleaseFn>(*vtbl.add(2)) };
            let mut idx = 0u32;
            while idx < 32 {
                let mut adapter: *mut c_void = std::ptr::null_mut();
                let hr = unsafe { enum_adapters1(factory, idx, &mut adapter) };
                if hr < 0 || adapter.is_null() {
                    break;
                }
                let avtbl = unsafe { *(adapter as *const *const *const c_void) };
                let get_desc1 =
                    unsafe { std::mem::transmute::<*const c_void, GetDesc1Fn>(*avtbl.add(10)) };
                let release_adapter =
                    unsafe { std::mem::transmute::<*const c_void, ReleaseFn>(*avtbl.add(2)) };
                let mut desc: DxgiAdapterDesc1 = unsafe { std::mem::zeroed() };
                if unsafe { get_desc1(adapter, &mut desc) } >= 0 {
                    let len = desc.description.iter().position(|&c| c == 0).unwrap_or(128);
                    let name = String::from_utf16_lossy(&desc.description[..len]);
                    adapters.push((
                        name,
                        desc.vendor_id,
                        desc.dedicated_video_memory as u64,
                        desc.flags,
                    ));
                }
                unsafe { release_adapter(adapter) };
                idx += 1;
            }
            unsafe { release_factory(factory) };
        }
    }
    unsafe { FreeLibrary(module) };
    select_dxgi_gpu(&adapters)
}

/// Pick the best adapter from Windows WMI/Registry JSON (object or array).
/// Supports both `Win32_VideoController` (`Name`, `AdapterRAM`) and 64-bit Registry
/// (`DriverDesc`, `HardwareInformation.qwMemorySize`).
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
pub(crate) fn parse_wmi_gpus(json: &str) -> Option<GpuInfo> {
    let v: serde_json::Value = serde_json::from_str(json.trim()).ok()?;
    let items: Vec<serde_json::Value> = match v {
        serde_json::Value::Array(a) => a,
        o @ serde_json::Value::Object(_) => vec![o],
        _ => return None,
    };
    items
        .iter()
        .filter_map(|it| {
            let raw_name = it
                .get("Name")
                .or_else(|| it.get("DriverDesc"))?
                .as_str()?;
            let name = normalize_brand(raw_name);
            if is_virtual_adapter(&name) {
                return None;
            }
            let kind = classify_gpu_name(&name);
            let raw_bytes = it
                .get("HardwareInformation.qwMemorySize")
                .and_then(|r| r.as_f64())
                .filter(|r| *r > 0.0)
                .or_else(|| it.get("AdapterRAM").and_then(|r| r.as_f64()).filter(|r| *r > 0.0));
            let vram_gb = if kind == GpuKind::Discrete {
                raw_bytes.and_then(round_vram_gb)
            } else {
                None
            };
            let vram_sort = raw_bytes.unwrap_or(0.0) as u64;
            Some((gpu_rank(kind), vram_sort, GpuInfo { kind, name: Some(name), vram_gb }))
        })
        .max_by_key(|(rank, vram, _)| (*rank, *vram))
        .map(|(_, _, g)| g)
}

#[cfg(windows)]
fn windows_gpu_wmi() -> Option<GpuInfo> {
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | Select-Object DriverDesc,'HardwareInformation.qwMemorySize' | ConvertTo-Json",
        ])
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| parse_wmi_gpus(&String::from_utf8_lossy(&o.stdout)));
    if out.is_some() {
        return out;
    }
    let wmi = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance Win32_VideoController | Select Name,AdapterRAM | ConvertTo-Json",
        ])
        .creation_flags(0x0800_0000)
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .ok()?;
    if !wmi.status.success() {
        return None;
    }
    parse_wmi_gpus(&String::from_utf8_lossy(&wmi.stdout))
}

/// Parse `system_profiler SPDisplaysDataType -json` output on Intel Macs.
#[cfg_attr(not(any(all(target_os = "macos", target_arch = "x86_64"), test)), allow(dead_code))]
pub(crate) fn parse_macos_displays_json(json: &str) -> Option<GpuInfo> {
    let v: serde_json::Value = serde_json::from_str(json.trim()).ok()?;
    let list = v.get("SPDisplaysDataType")?.as_array()?;
    list.iter()
        .filter_map(|it| {
            let raw = it
                .get("sppci_model")
                .or_else(|| it.get("_name"))?
                .as_str()?;
            let name = normalize_brand(raw);
            if is_virtual_adapter(&name) {
                return None;
            }
            let kind = classify_gpu_name(&name);
            let vram_str = it
                .get("spdisplays_vram")
                .or_else(|| it.get("spdisplays_vram_shared"))
                .and_then(|x| x.as_str());
            let vram_gb = if kind == GpuKind::Discrete {
                vram_str.and_then(parse_vram_text)
            } else {
                None
            };
            let vram_sort = (vram_gb.unwrap_or(0.0) * 100.0) as u64;
            Some((gpu_rank(kind), vram_sort, GpuInfo { kind, name: Some(name), vram_gb }))
        })
        .max_by_key(|(rank, vram, _)| (*rank, *vram))
        .map(|(_, _, g)| g)
}

#[cfg_attr(not(any(all(target_os = "macos", target_arch = "x86_64"), test)), allow(dead_code))]
fn parse_vram_text(s: &str) -> Option<f64> {
    let parts: Vec<&str> = s.split_whitespace().collect();
    if parts.len() < 2 {
        return None;
    }
    let val: f64 = parts[0].parse().ok()?;
    let unit = parts[1].to_ascii_uppercase();
    let gb = if unit.starts_with("GB") {
        val
    } else if unit.starts_with("MB") {
        val / 1024.0
    } else {
        return None;
    };
    let r = (gb * 10.0).round() / 10.0;
    if r > 0.0 { Some(r) } else { None }
}

#[cfg(all(target_os = "macos", target_arch = "x86_64"))]
fn macos_intel_gpu() -> Option<GpuInfo> {
    let out = std::process::Command::new("/usr/sbin/system_profiler")
        .args(["SPDisplaysDataType", "-json"])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    parse_macos_displays_json(&String::from_utf8_lossy(&out.stdout))
}

/// Parse `nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits`.
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
pub(crate) fn parse_nvidia_smi_csv(csv: &str) -> Option<GpuInfo> {
    csv.lines()
        .filter_map(|line| {
            let mut parts = line.split(',');
            let name = normalize_brand(parts.next()?);
            if name.is_empty() {
                return None;
            }
            let mb: f64 = parts.next()?.trim().parse().ok()?;
            let vram_gb = ((mb / 1024.0) * 10.0).round() / 10.0;
            let vram_opt = if vram_gb > 0.0 { Some(vram_gb) } else { None };
            Some((
                (vram_gb * 100.0) as u64,
                GpuInfo { kind: GpuKind::Discrete, name: Some(name), vram_gb: vram_opt },
            ))
        })
        .max_by_key(|(vram, _)| *vram)
        .map(|(_, g)| g)
}

#[cfg(target_os = "linux")]
fn linux_gpu() -> Option<GpuInfo> {
    if let Ok(out) = std::process::Command::new("nvidia-smi")
        .args(["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"])
        .stdin(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
    {
        if out.status.success() {
            if let Some(g) = parse_nvidia_smi_csv(&String::from_utf8_lossy(&out.stdout)) {
                return Some(g);
            }
        }
    }
    // Fallback: inspect DRM sysfs entries for AMD/Intel GPUs.
    let entries = std::fs::read_dir("/sys/class/drm").ok()?;
    let mut best: Option<(u8, u64, GpuInfo)> = None;
    for entry in entries.flatten() {
        let fname = entry.file_name();
        let name_str = fname.to_string_lossy();
        if !name_str.starts_with("card") || name_str.contains('-') {
            continue;
        }
        let dev = entry.path().join("device");
        let vendor = std::fs::read_to_string(dev.join("vendor"))
            .ok()
            .map(|s| s.trim().to_ascii_lowercase())
            .unwrap_or_default();
        let vram_bytes: u64 = std::fs::read_to_string(dev.join("mem_info_vram_total"))
            .ok()
            .and_then(|s| s.trim().parse().ok())
            .unwrap_or(0);
        let (kind, label) = match vendor.as_str() {
            "0x10de" => (GpuKind::Discrete, "NVIDIA GPU"),
            "0x1002" if vram_bytes >= 2 * 1024 * 1024 * 1024 => (GpuKind::Discrete, "AMD Radeon GPU"),
            "0x1002" => (GpuKind::Integrated, "AMD Radeon Graphics"),
            "0x8086" if vram_bytes >= 2 * 1024 * 1024 * 1024 => (GpuKind::Discrete, "Intel Arc GPU"),
            "0x8086" => (GpuKind::Integrated, "Intel Graphics"),
            _ => continue,
        };
        let vram_gb = if kind == GpuKind::Discrete {
            round_vram_gb(vram_bytes as f64)
        } else {
            None
        };
        let cand = (
            gpu_rank(kind),
            vram_bytes,
            GpuInfo { kind, name: Some(label.to_string()), vram_gb },
        );
        if best.as_ref().is_none_or(|b| (cand.0, cand.1) > (b.0, b.1)) {
            best = Some(cand);
        }
    }
    best.map(|(_, _, g)| g)
}

/// Interpret Win32 `SYSTEM_POWER_STATUS` fields (`ac_line_status`, `battery_flag`).
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
pub(crate) fn parse_win_power_status(ac_line_status: u8, battery_flag: u8) -> Option<bool> {
    if battery_flag == 255 || (battery_flag & 128) != 0 {
        return None; // Desktop / no system battery / unknown
    }
    match ac_line_status {
        0 => Some(true),  // Offline → running on battery
        1 => Some(false), // Online → plugged in
        _ => None,
    }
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
    #[cfg(windows)]
    {
        #[repr(C)]
        struct SystemPowerStatus {
            ac_line_status: u8,
            battery_flag: u8,
            battery_life_percent: u8,
            system_status_flag: u8,
            battery_life_time: u32,
            battery_full_life_time: u32,
        }
        #[link(name = "kernel32")]
        extern "system" {
            fn GetSystemPowerStatus(status: *mut SystemPowerStatus) -> i32;
        }
        let mut st = SystemPowerStatus {
            ac_line_status: 255,
            battery_flag: 255,
            battery_life_percent: 255,
            system_status_flag: 0,
            battery_life_time: 0,
            battery_full_life_time: 0,
        };
        if unsafe { GetSystemPowerStatus(&mut st) } == 0 {
            return None;
        }
        parse_win_power_status(st.ac_line_status, st.battery_flag)
    }
    #[cfg(target_os = "linux")]
    {
        let entries = std::fs::read_dir("/sys/class/power_supply").ok()?;
        let mut saw_battery = false;
        let mut discharging = false;
        for entry in entries.flatten() {
            let p = entry.path();
            let kind = std::fs::read_to_string(p.join("type")).unwrap_or_default();
            if kind.trim() == "Battery" {
                saw_battery = true;
                let status = std::fs::read_to_string(p.join("status")).unwrap_or_default();
                if status.trim().eq_ignore_ascii_case("Discharging") {
                    discharging = true;
                }
            }
        }
        if saw_battery { Some(discharging) } else { None }
    }
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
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
        assert_eq!(classify_gpu_name("NVIDIA GeForce RTX 5070"), GpuKind::Discrete);
        assert_eq!(classify_gpu_name("AMD Radeon RX 7600"), GpuKind::Discrete);
        assert_eq!(classify_gpu_name("AMD Radeon(TM) RX 560X"), GpuKind::Discrete);
        assert_eq!(classify_gpu_name("Intel(R) Arc(TM) A770 Graphics"), GpuKind::Discrete);
        assert_eq!(classify_gpu_name("Intel(R) Arc(TM) Graphics"), GpuKind::Integrated);
        assert_eq!(classify_gpu_name("Intel(R) UHD Graphics 620"), GpuKind::Integrated);
        assert_eq!(classify_gpu_name("Intel(R) Iris(R) Xe Graphics"), GpuKind::Integrated);
        assert_eq!(classify_gpu_name("Intel(R) Graphics"), GpuKind::Integrated);
        assert_eq!(classify_gpu_name("AMD Radeon(TM) Graphics"), GpuKind::Integrated);
        assert_eq!(classify_gpu_name("AMD Radeon 780M Graphics"), GpuKind::Integrated);
        assert_eq!(classify_gpu_name("Some Virtual Adapter"), GpuKind::Unknown);
    }

    #[test]
    fn selects_dxgi_gpu_with_exact_64bit_vram() {
        let adapters = vec![
            ("AMD Radeon(TM) Graphics".into(), 0x1002, 509_353_984, 0),
            ("NVIDIA GeForce RTX 5070".into(), 0x10DE, 12_523_143_168, 0),
            ("Microsoft Basic Render Driver".into(), 0x1414, 0, 2),
        ];
        let g = select_dxgi_gpu(&adapters).unwrap();
        assert_eq!(g.kind, GpuKind::Discrete);
        assert_eq!(g.name.as_deref(), Some("NVIDIA GeForce RTX 5070"));
        assert_eq!(g.vram_gb, Some(11.7));

        let software_only = vec![("Microsoft Basic Render Driver".into(), 0x1414, 0, 2)];
        assert!(select_dxgi_gpu(&software_only).is_none());
    }

    #[test]
    fn parses_wmi_and_registry_json_and_prefers_discrete() {
        let one = r#"{"Name":"Intel(R) UHD Graphics 620","AdapterRAM":1073741824}"#;
        let g = parse_wmi_gpus(one).unwrap();
        assert_eq!(g.kind, GpuKind::Integrated);
        assert_eq!(g.vram_gb, None);
        let many = r#"[{"Name":"Intel(R) UHD Graphics 630","AdapterRAM":1073741824},
                      {"Name":"NVIDIA GeForce GTX 1650","AdapterRAM":4293918720}]"#;
        let g = parse_wmi_gpus(many).unwrap();
        assert_eq!(g.kind, GpuKind::Discrete);
        assert_eq!(g.vram_gb, Some(4.0));
        let reg = r#"[{"DriverDesc":"AMD Radeon(TM) Graphics","HardwareInformation.qwMemorySize":536870912},
                      {"DriverDesc":"NVIDIA GeForce RTX 5070","HardwareInformation.qwMemorySize":12820938752}]"#;
        let g = parse_wmi_gpus(reg).unwrap();
        assert_eq!(g.kind, GpuKind::Discrete);
        assert_eq!(g.vram_gb, Some(11.9));
        assert!(parse_wmi_gpus("not json").is_none());
    }

    #[test]
    fn parses_macos_displays_and_nvidia_smi() {
        let mac = r#"{"SPDisplaysDataType":[
            {"sppci_model":"Intel UHD Graphics 630","spdisplays_vram_shared":"1536 MB"},
            {"sppci_model":"AMD Radeon Pro 5500M","spdisplays_vram":"8 GB"}
        ]}"#;
        let g = parse_macos_displays_json(mac).unwrap();
        assert_eq!(g.kind, GpuKind::Discrete);
        assert_eq!(g.vram_gb, Some(8.0));

        let nv = "NVIDIA GeForce RTX 4090, 24564\n";
        let g = parse_nvidia_smi_csv(nv).unwrap();
        assert_eq!(g.kind, GpuKind::Discrete);
        assert_eq!(g.vram_gb, Some(24.0));
    }

    #[test]
    fn strips_verbatim_and_matches_windows_mounts() {
        assert_eq!(
            strip_verbatim_prefix(Path::new(r"\\?\C:\Users\me\AppData")),
            PathBuf::from(r"C:\Users\me\AppData")
        );
        assert_eq!(
            strip_verbatim_prefix(Path::new(r"\\?\UNC\server\share\dir")),
            PathBuf::from(r"\\server\share\dir")
        );
        assert!(win_path_matches_mount(r"\\?\C:\Users\me\AppData", r"C:\"));
        assert!(win_path_matches_mount(r"c:\users\me", r"C:\"));
        assert!(!win_path_matches_mount(r"D:\data", r"C:\"));
        assert!(!win_path_matches_mount(r"C:\data2\file", r"C:\data"));
        assert!(win_path_matches_mount(r"C:\data\file", r"C:\data"));
    }

    #[test]
    fn free_disk_bytes_returns_nonzero_for_temp_dir() {
        let free = free_disk_bytes(&std::env::temp_dir());
        assert!(free.unwrap_or(0) > 0, "expected nonzero free disk, got {free:?}");
    }

    #[test]
    fn parses_power_statuses() {
        assert_eq!(parse_pmset("Now drawing from 'AC Power'\n"), Some(false));
        assert_eq!(parse_pmset("Now drawing from 'Battery Power'\n"), Some(true));
        assert_eq!(parse_pmset(""), None);
        assert_eq!(parse_win_power_status(1, 128), None); // Desktop
        assert_eq!(parse_win_power_status(1, 255), None); // Unknown
        assert_eq!(parse_win_power_status(0, 1), Some(true)); // Laptop on battery
        assert_eq!(parse_win_power_status(1, 8), Some(false)); // Laptop plugged in
    }

    #[test]
    fn profile_device_never_panics_and_is_consistent() {
        let p = profile_device();
        assert!(p.physical_cores >= 1);
        assert!(p.free_disk_gb > 0.0, "free_disk_gb should be positive on a live host");
        assert_eq!(p.fingerprint.hash, fingerprint_hash(&p));
        assert_eq!(p.device_class, device_class(&p.os, &p.arch, &p.gpu));
    }
}
