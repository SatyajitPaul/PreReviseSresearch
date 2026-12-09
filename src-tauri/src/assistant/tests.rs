//! M10 Paper Intelligence Phase 1 tests (contract: docs/contracts/m10-paper-intelligence.md §16.4).
//!
//! Written against the frozen helper doc comments in `assistant/mod.rs`. No network, no
//! hardware probing, no model: every helper under test is pure or driven by local fixtures.

use super::types::*;
use super::*;
use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

// ===========================================================================
// Fixtures
// ===========================================================================

fn fp(total_ram_gb: f64, physical_cores: u32, gpu_kind: GpuKind) -> HardwareFingerprint {
    HardwareFingerprint {
        hash: "0".repeat(64),
        total_ram_gb,
        physical_cores,
        gpu_kind,
    }
}

#[allow(clippy::too_many_arguments)]
fn profile(
    os: &str,
    arch: &str,
    ram: f64,
    cores: u32,
    gpu: GpuInfo,
    free_disk: f64,
    class: DeviceClass,
) -> DeviceProfile {
    let gpu_kind = gpu.kind;
    DeviceProfile {
        os: os.into(),
        arch: arch.into(),
        cpu_brand: "Test CPU".into(),
        physical_cores: cores,
        logical_cores: cores * 2,
        avx2: arch == "x86_64",
        total_ram_gb: ram,
        available_ram_gb: ram / 2.0,
        gpu,
        free_disk_gb: free_disk,
        on_battery: None,
        device_class: class,
        fingerprint: fp(ram, cores, gpu_kind),
    }
}

fn metal() -> GpuInfo {
    GpuInfo {
        kind: GpuKind::AppleMetal,
        name: Some("Apple M-series".into()),
        vram_gb: None,
    }
}

fn no_gpu() -> GpuInfo {
    GpuInfo {
        kind: GpuKind::None,
        name: None,
        vram_gb: None,
    }
}

fn discrete(vram: Option<f64>) -> GpuInfo {
    GpuInfo {
        kind: GpuKind::Discrete,
        name: Some("NVIDIA RTX 3060".into()),
        vram_gb: vram,
    }
}

/// 8 GB Apple Silicon (M1: 8 physical cores).
fn mac8() -> DeviceProfile {
    profile(
        "macos",
        "aarch64",
        8.0,
        8,
        metal(),
        100.0,
        DeviceClass::AppleSilicon,
    )
}
/// 16 GB Apple Silicon, 10 cores.
fn mac16() -> DeviceProfile {
    profile(
        "macos",
        "aarch64",
        16.0,
        10,
        metal(),
        100.0,
        DeviceClass::AppleSilicon,
    )
}
/// 32 GB Apple Silicon, 12 cores.
fn mac32() -> DeviceProfile {
    profile(
        "macos",
        "aarch64",
        32.0,
        12,
        metal(),
        200.0,
        DeviceClass::AppleSilicon,
    )
}
/// 16 GB Windows CPU-only box with 4 physical cores.
fn win_cpu16() -> DeviceProfile {
    profile(
        "windows",
        "x86_64",
        16.0,
        4,
        no_gpu(),
        100.0,
        DeviceClass::WindowsCpu,
    )
}
/// 16 GB Windows box with an 8 GB discrete GPU, 8 cores.
fn win_gpu16() -> DeviceProfile {
    profile(
        "windows",
        "x86_64",
        16.0,
        8,
        discrete(Some(8.0)),
        100.0,
        DeviceClass::WindowsGpu,
    )
}
/// Unsupported platform (no runtime in catalog).
fn unsupported_device() -> DeviceProfile {
    profile(
        "freebsd",
        "x86_64",
        16.0,
        8,
        no_gpu(),
        100.0,
        DeviceClass::Unsupported,
    )
}

fn ceil(ram_gb: f64, threads: u32, gpu: bool, disk_gb: f64, mode: CeilingMode) -> Ceiling {
    Ceiling {
        ram_gb,
        threads,
        gpu,
        disk_gb,
        mode,
    }
}

fn cat() -> Catalog {
    catalog::load_bundled().expect("bundled catalog parses")
}

fn model<'a>(c: &'a Catalog, id: &str) -> &'a CatalogModel {
    c.models
        .iter()
        .find(|m| m.id == id)
        .unwrap_or_else(|| panic!("model {id} in catalog"))
}

const Q06: &str = "qwen3-0.6b-q4km";
const Q15: &str = "qwen2.5-1.5b-instruct-q4km";
const Q17: &str = "qwen3-1.7b-q8";
const Q4: &str = "qwen3-4b-q4km";
const Q8: &str = "qwen3-8b-q4km";
const Q14: &str = "qwen3-14b-q4km";
const EMB: &str = "nomic-embed-text-v1.5-q8";

const SIZE_Q15: u64 = 1_117_320_736;
const SIZE_Q17: u64 = 1_834_426_016;
const SIZE_Q4: u64 = 2_497_280_256;
const SIZE_Q8: u64 = 5_027_783_488;
const SIZE_EMB: u64 = 146_146_432;
const SIZE_RT_MAC: u64 = 17_239_878;
const SIZE_RT_WIN: u64 = 38_726_362;

fn is_hex64(s: &str) -> bool {
    s.len() == 64
        && s.chars()
            .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
}

fn files_of(c: &Catalog, id: &str) -> Vec<String> {
    model(c, id)
        .files
        .iter()
        .map(|f| f.file_name.clone())
        .collect()
}

/// Balanced ceiling on mac16: 7.5 GB RAM, 5 threads, GPU, 8 GB disk.
fn mac16_balanced() -> Ceiling {
    ceil(7.5, 5, true, 8.0, CeilingMode::Balanced)
}

// ===========================================================================
// constants / seams
// ===========================================================================

#[test]
fn policy_version_and_min_tps() {
    assert!(!POLICY_VERSION.trim().is_empty());
    assert_eq!(MIN_TOKENS_PER_SECOND, 2.0);
}

#[test]
fn provider_kind_defaults_to_local() {
    assert_eq!(ProviderKind::default(), ProviderKind::Local);
    assert_eq!(
        serde_json::to_value(ProviderKind::default()).unwrap(),
        serde_json::json!("local")
    );
    let ar = AnswerResult {
        answerable: false,
        claims: vec![],
        confidence: 0.0,
        abstained: true,
        abstain_reason: Some(AbstainReason::NotInDocument),
        index_version: 1,
        provider: Default::default(),
    };
    let v = serde_json::to_value(&ar).unwrap();
    assert_eq!(v["provider"], "local");
    assert_eq!(v["abstainReason"], "notInDocument");
    assert_eq!(v["indexVersion"], 1);
}

#[test]
fn serde_names_match_types_ts() {
    use serde_json::{json, to_value};
    assert_eq!(
        to_value(DeviceClass::AppleSilicon).unwrap(),
        json!("appleSilicon")
    );
    assert_eq!(to_value(DeviceClass::MacIntel).unwrap(), json!("macIntel"));
    assert_eq!(
        to_value(DeviceClass::WindowsGpu).unwrap(),
        json!("windowsGpu")
    );
    assert_eq!(to_value(DeviceClass::LinuxGpu).unwrap(), json!("linuxGpu"));
    assert_eq!(to_value(DeviceClass::LinuxCpu).unwrap(), json!("linuxCpu"));
    assert_eq!(to_value(GpuKind::AppleMetal).unwrap(), json!("appleMetal"));
    assert_eq!(
        to_value(CeilingMode::Performance).unwrap(),
        json!("performance")
    );
    assert_eq!(CeilingMode::default(), CeilingMode::Balanced);
    assert_eq!(to_value(ArchiveKind::TarGz).unwrap(), json!("tarGz"));
    assert_eq!(to_value(QualityBasis::SizeOnly).unwrap(), json!("sizeOnly"));
    assert_eq!(
        to_value(AssistantState::NeedsSetup).unwrap(),
        json!("needsSetup")
    );
    assert_eq!(
        to_value(AssistantState::SafeMode).unwrap(),
        json!("safeMode")
    );
    assert_eq!(
        to_value(SafeModeReason::ModelExceedsCeiling).unwrap(),
        json!("modelExceedsCeiling")
    );
    assert_eq!(to_value(RemoveScope::All).unwrap(), json!("all"));
    let c = to_value(ceil(6.0, 4, true, 8.0, CeilingMode::Eco)).unwrap();
    assert_eq!(
        c,
        json!({ "ramGb": 6.0, "threads": 4, "gpu": true, "diskGb": 8.0, "mode": "eco" })
    );
    // QualityLabel is ordered Basic < Good < Better < Best.
    assert!(QualityLabel::Basic < QualityLabel::Good);
    assert!(QualityLabel::Better < QualityLabel::Best);
}

/// types.ts: `{ kind: "paper"; itemId: number } | { kind: "project"; projectId: number }`.
/// `rename_all` on an enum renames only variants; the fields need `rename_all_fields`.
#[test]
fn ask_scope_fields_are_camel_case() {
    use serde_json::{json, to_value};
    assert_eq!(
        to_value(AskScope::Paper { item_id: 7 }).unwrap(),
        json!({ "kind": "paper", "itemId": 7 })
    );
    assert_eq!(
        to_value(AskScope::Project { project_id: 3 }).unwrap(),
        json!({ "kind": "project", "projectId": 3 })
    );
    let back: AskScope = serde_json::from_value(json!({ "kind": "paper", "itemId": 9 })).unwrap();
    assert_eq!(back, AskScope::Paper { item_id: 9 });
}

// ===========================================================================
// paths
// ===========================================================================

#[test]
fn data_dir_is_isolated_test_config_dir() {
    let d = paths::data_dir();
    assert_eq!(d.file_name().unwrap(), "paper-intelligence");
    let parent = d.parent().unwrap().to_path_buf();
    match std::env::var_os("PRR_CONFIG_DIR").filter(|v| !v.is_empty()) {
        Some(over) => assert_eq!(parent, std::path::PathBuf::from(over)),
        None => assert_eq!(
            parent,
            std::env::temp_dir().join(crate::settings::TEST_DIR_NAME)
        ),
    }
    let s = d.to_string_lossy();
    assert!(!s.contains(&format!(
        "{}{}",
        std::path::MAIN_SEPARATOR,
        crate::settings::DEV_DIR_NAME
    )));
    assert_ne!(parent.file_name().unwrap(), crate::settings::PROD_DIR_NAME);
}

#[test]
fn models_and_runtime_dirs_live_under_data_dir() {
    let d = paths::data_dir();
    assert_eq!(paths::models_dir(), d.join("models"));
    assert_eq!(
        paths::runtime_dir("llama-b13090-macos-arm64"),
        d.join("runtime").join("llama-b13090-macos-arm64")
    );
}

#[test]
fn dir_size_recursive_and_zero_when_missing() {
    let t = tempfile::tempdir().unwrap();
    assert_eq!(paths::dir_size(&t.path().join("nope")), 0);
    assert_eq!(paths::dir_size(t.path()), 0);
    fs::write(t.path().join("a.bin"), [0u8; 3]).unwrap();
    fs::create_dir_all(t.path().join("sub/deeper")).unwrap();
    fs::write(t.path().join("sub/b.bin"), [0u8; 5]).unwrap();
    fs::write(t.path().join("sub/deeper/c.bin"), [0u8; 1000]).unwrap();
    assert_eq!(paths::dir_size(t.path()), 1008);
}

// ===========================================================================
// device
// ===========================================================================

#[test]
fn device_class_rules() {
    use device::device_class;
    let g = |k| GpuInfo {
        kind: k,
        name: None,
        vram_gb: None,
    };
    for k in [GpuKind::AppleMetal, GpuKind::None, GpuKind::Unknown] {
        assert_eq!(
            device_class("macos", "aarch64", &g(k)),
            DeviceClass::AppleSilicon
        );
    }
    assert_eq!(
        device_class("windows", "x86_64", &g(GpuKind::Discrete)),
        DeviceClass::WindowsGpu
    );
    assert_eq!(
        device_class("windows", "x86_64", &g(GpuKind::Integrated)),
        DeviceClass::WindowsCpu
    );
    assert_eq!(
        device_class("windows", "x86_64", &g(GpuKind::None)),
        DeviceClass::WindowsCpu
    );
    assert_eq!(
        device_class("windows", "x86_64", &g(GpuKind::Unknown)),
        DeviceClass::WindowsCpu
    );
    // Intel Mac, Windows ARM, Linux are supported.
    assert_eq!(
        device_class("macos", "x86_64", &g(GpuKind::Integrated)),
        DeviceClass::MacIntel
    );
    assert_eq!(
        device_class("windows", "aarch64", &g(GpuKind::Integrated)),
        DeviceClass::WindowsCpu
    );
    assert_eq!(
        device_class("windows", "aarch64", &g(GpuKind::Discrete)),
        DeviceClass::WindowsGpu
    );
    assert_eq!(
        device_class("linux", "x86_64", &g(GpuKind::Discrete)),
        DeviceClass::LinuxGpu
    );
    assert_eq!(
        device_class("linux", "aarch64", &g(GpuKind::None)),
        DeviceClass::LinuxCpu
    );
    assert_eq!(
        device_class("freebsd", "x86_64", &g(GpuKind::None)),
        DeviceClass::Unsupported
    );
    assert_eq!(
        device_class("", "", &g(GpuKind::None)),
        DeviceClass::Unsupported
    );
}

#[test]
fn hardware_downgraded_rules() {
    use device::hardware_downgraded as dg;
    let stored = fp(16.0, 8, GpuKind::AppleMetal);
    assert!(!dg(&stored, &stored.clone()), "equal is not a downgrade");
    assert!(
        !dg(&stored, &fp(32.0, 12, GpuKind::AppleMetal)),
        "more is not a downgrade"
    );
    // RAM: < 90% of stored (14.4) is a downgrade; exactly 90% or a small dip is not.
    assert!(!dg(&stored, &fp(14.4, 8, GpuKind::AppleMetal)));
    assert!(!dg(&stored, &fp(15.5, 8, GpuKind::AppleMetal)));
    assert!(dg(&stored, &fp(14.3, 8, GpuKind::AppleMetal)));
    assert!(dg(&stored, &fp(8.0, 8, GpuKind::AppleMetal)));
    // Fewer physical cores.
    assert!(dg(&stored, &fp(16.0, 7, GpuKind::AppleMetal)));
    // GPU lost.
    assert!(dg(&stored, &fp(16.0, 8, GpuKind::None)));
    assert!(dg(&stored, &fp(16.0, 8, GpuKind::Unknown)));
    let stored_d = fp(16.0, 8, GpuKind::Discrete);
    assert!(dg(&stored_d, &fp(16.0, 8, GpuKind::Integrated)));
    assert!(dg(&stored_d, &fp(16.0, 8, GpuKind::None)));
    assert!(!dg(&stored_d, &fp(16.0, 8, GpuKind::Discrete)));
    // Stored Integrated/None: losing it does not count.
    assert!(!dg(
        &fp(16.0, 8, GpuKind::Integrated),
        &fp(16.0, 8, GpuKind::None)
    ));
    assert!(!dg(
        &fp(16.0, 4, GpuKind::None),
        &fp(16.0, 4, GpuKind::Discrete)
    ));
}

#[test]
fn fingerprint_hash_is_stable_hex_and_matches_formula() {
    let mut p = mac16();
    p.cpu_brand = "Apple M1 Pro".into();
    p.gpu.name = Some("Apple M1 Pro".into());
    let h1 = device::fingerprint_hash(&p);
    let h2 = device::fingerprint_hash(&p.clone());
    assert!(is_hex64(&h1), "64 lowercase hex: {h1}");
    assert_eq!(h1, h2, "stable across calls");

    // round(total_ram_gb): 15.8 and 16.2 hash the same as 16.
    let mut q = p.clone();
    q.total_ram_gb = 15.8;
    assert_eq!(device::fingerprint_hash(&q), h1);
    q.total_ram_gb = 16.2;
    assert_eq!(device::fingerprint_hash(&q), h1);
    // Fields that are not in the formula do not change it.
    q.available_ram_gb = 1.0;
    q.free_disk_gb = 1.0;
    q.on_battery = Some(true);
    assert_eq!(device::fingerprint_hash(&q), h1);

    // Each input in the formula changes it.
    let mut r = p.clone();
    r.physical_cores = 8;
    assert_ne!(device::fingerprint_hash(&r), h1);
    let mut r = p.clone();
    r.total_ram_gb = 32.0;
    assert_ne!(device::fingerprint_hash(&r), h1);
    let mut r = p.clone();
    r.cpu_brand = "Apple M2".into();
    assert_ne!(device::fingerprint_hash(&r), h1);
    let mut r = p.clone();
    r.gpu.name = Some("Other GPU".into());
    assert_ne!(device::fingerprint_hash(&r), h1);
    let mut r = p.clone();
    r.os = "windows".into();
    assert_ne!(device::fingerprint_hash(&r), h1);

    // Exact formula: sha256("os|arch|cpu_brand|round(ram)|cores|gpu_name"), cross-checked
    // through sha256_file so no extra hash crate is needed in tests.
    let t = tempfile::tempdir().unwrap();
    let f = t.path().join("fp.txt");
    fs::write(&f, "macos|aarch64|Apple M1 Pro|16|10|Apple M1 Pro").unwrap();
    assert_eq!(h1, download::sha256_file(&f).unwrap());
}

// ===========================================================================
// ceiling::propose
// ===========================================================================

fn assert_ceiling(
    p: &CeilingProposal,
    ram: f64,
    threads: u32,
    gpu: bool,
    disk: f64,
    mode: CeilingMode,
) {
    assert_eq!(
        p.ceiling,
        ceil(ram, threads, gpu, disk, mode),
        "proposal {p:?}"
    );
}

fn assert_mode_flags(p: &CeilingProposal, mode: CeilingMode, reserve_text: &str) {
    if mode == CeilingMode::Performance {
        assert!(p.is_maximum);
        let w = p.warning.as_deref().expect("Performance carries a warning");
        assert_eq!(
            w,
            format!(
                "Your computer may slow down while Paper Intelligence works. {reserve_text} GB of memory stays reserved for other apps."
            )
        );
    } else {
        assert!(!p.is_maximum, "{mode:?} is not the maximum");
        assert!(p.warning.is_none(), "{mode:?} has no warning");
    }
}

#[test]
fn propose_mac8_all_modes() {
    use CeilingMode::*;
    let p = mac8();
    // reserve = max(3, 2) = 3; usable = 5
    let e = ceiling::propose(&p, Eco);
    let b = ceiling::propose(&p, Balanced);
    let x = ceiling::propose(&p, Performance);
    for pr in [&e, &b, &x] {
        assert_eq!(pr.reserve_gb, 3.0);
    }
    assert_ceiling(&e, 2.0, 2, false, 4.0, Eco);
    assert_ceiling(&b, 3.0, 4, true, 8.0, Balanced); // 3.25 floored to 3.0
    assert_ceiling(&x, 5.0, 7, true, 20.0, Performance);
    assert_mode_flags(&e, Eco, "3");
    assert_mode_flags(&b, Balanced, "3");
    assert_mode_flags(&x, Performance, "3");
}

#[test]
fn propose_mac16_all_modes() {
    use CeilingMode::*;
    let p = mac16();
    // reserve = 4; usable = 12
    let e = ceiling::propose(&p, Eco);
    let b = ceiling::propose(&p, Balanced);
    let x = ceiling::propose(&p, Performance);
    for pr in [&e, &b, &x] {
        assert_eq!(pr.reserve_gb, 4.0);
    }
    assert_ceiling(&e, 4.5, 2, false, 4.0, Eco); // 4.8 → 4.5
    assert_ceiling(&b, 7.5, 5, true, 8.0, Balanced); // 7.8 → 7.5
    assert_ceiling(&x, 12.0, 9, true, 20.0, Performance);
    assert_mode_flags(&x, Performance, "4");
    assert_mode_flags(&b, Balanced, "4");
}

#[test]
fn propose_mac32_all_modes() {
    use CeilingMode::*;
    let p = mac32();
    // reserve = 8; usable = 24
    assert_ceiling(&ceiling::propose(&p, Eco), 9.5, 3, false, 4.0, Eco); // 9.6 → 9.5
    assert_ceiling(
        &ceiling::propose(&p, Balanced),
        15.5,
        6,
        true,
        8.0,
        Balanced,
    ); // 15.6 → 15.5
    let x = ceiling::propose(&p, Performance);
    assert_ceiling(&x, 24.0, 11, true, 20.0, Performance);
    assert_eq!(x.reserve_gb, 8.0);
    assert_mode_flags(&x, Performance, "8");
}

#[test]
fn propose_reserve_with_fraction_in_warning() {
    // 18 GB ⇒ reserve 4.5 ⇒ warning says "4.5 GB".
    let p = profile(
        "macos",
        "aarch64",
        18.0,
        12,
        metal(),
        100.0,
        DeviceClass::AppleSilicon,
    );
    let x = ceiling::propose(&p, CeilingMode::Performance);
    assert_eq!(x.reserve_gb, 4.5);
    assert_eq!(x.ceiling.ram_gb, 13.5);
    assert_mode_flags(&x, CeilingMode::Performance, "4.5");
}

#[test]
fn propose_windows_cpu_no_gpu_in_any_mode() {
    use CeilingMode::*;
    let p = win_cpu16();
    assert_ceiling(&ceiling::propose(&p, Eco), 4.5, 1, false, 4.0, Eco);
    assert_ceiling(
        &ceiling::propose(&p, Balanced),
        7.5,
        2,
        false,
        8.0,
        Balanced,
    );
    assert_ceiling(
        &ceiling::propose(&p, Performance),
        12.0,
        3,
        false,
        20.0,
        Performance,
    );
}

#[test]
fn propose_windows_discrete_gpu() {
    use CeilingMode::*;
    let p = win_gpu16();
    assert_ceiling(&ceiling::propose(&p, Eco), 4.5, 2, false, 4.0, Eco);
    assert_ceiling(&ceiling::propose(&p, Balanced), 7.5, 4, true, 8.0, Balanced);
    assert_ceiling(
        &ceiling::propose(&p, Performance),
        12.0,
        7,
        true,
        20.0,
        Performance,
    );
}

#[test]
fn propose_integrated_and_unknown_gpu_is_cpu_only() {
    for kind in [GpuKind::Integrated, GpuKind::Unknown, GpuKind::None] {
        let p = profile(
            "windows",
            "x86_64",
            16.0,
            8,
            GpuInfo {
                kind,
                name: None,
                vram_gb: None,
            },
            100.0,
            DeviceClass::WindowsCpu,
        );
        for m in [
            CeilingMode::Eco,
            CeilingMode::Balanced,
            CeilingMode::Performance,
        ] {
            assert!(!ceiling::propose(&p, m).ceiling.gpu, "{kind:?} {m:?}");
        }
    }
}

#[test]
fn propose_tiny_machine_floors_to_zero_and_one_thread() {
    use CeilingMode::*;
    // 2 GB RAM < 3 GB reserve ⇒ usable 0 ⇒ ram 0; one core ⇒ threads 1 in all modes.
    let p = profile(
        "windows",
        "x86_64",
        2.0,
        1,
        no_gpu(),
        100.0,
        DeviceClass::WindowsCpu,
    );
    for m in [Eco, Balanced, Performance] {
        let pr = ceiling::propose(&p, m);
        assert_eq!(pr.ceiling.ram_gb, 0.0, "{m:?}");
        assert_eq!(pr.ceiling.threads, 1, "{m:?}");
        assert_eq!(pr.reserve_gb, 3.0);
    }
}

#[test]
fn propose_ram_is_floored_to_half_gb() {
    // 12 GB: reserve 3, usable 9 ⇒ Eco 3.6 → 3.5, Balanced 5.85 → 5.5, Perf 9.
    let p = profile(
        "macos",
        "aarch64",
        12.0,
        8,
        metal(),
        100.0,
        DeviceClass::AppleSilicon,
    );
    assert_eq!(ceiling::propose(&p, CeilingMode::Eco).ceiling.ram_gb, 3.5);
    assert_eq!(
        ceiling::propose(&p, CeilingMode::Balanced).ceiling.ram_gb,
        5.5
    );
    assert_eq!(
        ceiling::propose(&p, CeilingMode::Performance)
            .ceiling
            .ram_gb,
        9.0
    );
    for m in [
        CeilingMode::Eco,
        CeilingMode::Balanced,
        CeilingMode::Performance,
    ] {
        let r = ceiling::propose(&p, m).ceiling.ram_gb;
        assert_eq!((r * 2.0).fract(), 0.0, "{r} is a multiple of 0.5");
    }
}

#[test]
fn propose_disk_limited_by_free_space() {
    use CeilingMode::*;
    // free 10.3 ⇒ 5.3 usable ⇒ Eco 4 (cap), Balanced/Performance 5.0 (floored to 0.5).
    let p = profile(
        "macos",
        "aarch64",
        16.0,
        10,
        metal(),
        10.3,
        DeviceClass::AppleSilicon,
    );
    assert_eq!(ceiling::propose(&p, Eco).ceiling.disk_gb, 4.0);
    assert_eq!(ceiling::propose(&p, Balanced).ceiling.disk_gb, 5.0);
    assert_eq!(ceiling::propose(&p, Performance).ceiling.disk_gb, 5.0);
    // free 7 ⇒ 2.
    let p = profile(
        "macos",
        "aarch64",
        16.0,
        10,
        metal(),
        7.0,
        DeviceClass::AppleSilicon,
    );
    assert_eq!(ceiling::propose(&p, Performance).ceiling.disk_gb, 2.0);
    // free 3 (< 5 kept free) ⇒ 0, never negative.
    let p = profile(
        "macos",
        "aarch64",
        16.0,
        10,
        metal(),
        3.0,
        DeviceClass::AppleSilicon,
    );
    for m in [Eco, Balanced, Performance] {
        assert_eq!(ceiling::propose(&p, m).ceiling.disk_gb, 0.0, "{m:?}");
    }
}

#[test]
fn propose_modes_are_monotonic() {
    for p in [mac8(), mac16(), mac32(), win_cpu16(), win_gpu16()] {
        let e = ceiling::propose(&p, CeilingMode::Eco).ceiling;
        let b = ceiling::propose(&p, CeilingMode::Balanced).ceiling;
        let x = ceiling::propose(&p, CeilingMode::Performance).ceiling;
        assert!(e.ram_gb <= b.ram_gb && b.ram_gb <= x.ram_gb);
        assert!(e.threads <= b.threads && b.threads <= x.threads);
        assert!(e.disk_gb <= b.disk_gb && b.disk_gb <= x.disk_gb);
        // Every lower mode validates against the Performance maximum.
        assert!(ceiling::validate_within(&e, &x).is_ok());
        assert!(ceiling::validate_within(&b, &x).is_ok());
    }
}

// ===========================================================================
// ceiling::validate_within / safe_defaults
// ===========================================================================

#[test]
fn validate_within_equal_and_lower_ok() {
    let max = ceil(6.0, 4, true, 8.0, CeilingMode::Balanced);
    assert!(ceiling::validate_within(&max, &max).is_ok());
    assert!(ceiling::validate_within(&ceil(3.0, 1, false, 0.0, CeilingMode::Eco), &max).is_ok());
    // gpu true → false is allowed.
    assert!(
        ceiling::validate_within(&ceil(6.0, 4, false, 8.0, CeilingMode::Balanced), &max).is_ok()
    );
    // mode is not a limit by itself.
    assert!(
        ceiling::validate_within(&ceil(6.0, 4, true, 8.0, CeilingMode::Performance), &max).is_ok()
    );
}

#[test]
fn validate_within_ram_message_exact() {
    let max = ceil(6.0, 4, true, 8.0, CeilingMode::Balanced);
    let e = ceiling::validate_within(&ceil(8.0, 4, true, 8.0, CeilingMode::Balanced), &max)
        .unwrap_err();
    assert_eq!(e.to_string(), "RAM 8 GB is above the setup maximum of 6 GB");
    let e = ceiling::validate_within(&ceil(6.5, 4, true, 8.0, CeilingMode::Balanced), &max)
        .unwrap_err();
    assert!(e.to_string().contains("RAM"), "{e}");
}

#[test]
fn validate_within_each_field_rejected() {
    let max = ceil(6.0, 4, false, 8.0, CeilingMode::Balanced);
    let threads = ceiling::validate_within(&ceil(6.0, 5, false, 8.0, CeilingMode::Balanced), &max)
        .unwrap_err();
    assert!(
        threads.to_string().to_lowercase().contains("thread"),
        "{threads}"
    );
    let disk = ceiling::validate_within(&ceil(6.0, 4, false, 8.5, CeilingMode::Balanced), &max)
        .unwrap_err();
    assert!(disk.to_string().to_lowercase().contains("disk"), "{disk}");
    let gpu = ceiling::validate_within(&ceil(6.0, 4, true, 8.0, CeilingMode::Balanced), &max)
        .unwrap_err();
    assert!(gpu.to_string().contains("GPU"), "{gpu}");
    // RAM is the first field checked.
    let multi = ceiling::validate_within(&ceil(7.0, 9, true, 99.0, CeilingMode::Balanced), &max)
        .unwrap_err();
    assert!(multi.to_string().starts_with("RAM"), "{multi}");
}

#[test]
fn safe_defaults_is_eco_when_within_max() {
    let p = mac16();
    let max = ceiling::propose(&p, CeilingMode::Performance).ceiling;
    let eco = ceiling::propose(&p, CeilingMode::Eco).ceiling;
    assert_eq!(ceiling::safe_defaults(&p, &max), eco);
}

#[test]
fn safe_defaults_clamped_to_max() {
    let p = mac16(); // Eco = 4.5 / 2 / false / 4
    let max = ceil(3.0, 1, false, 2.0, CeilingMode::Eco);
    let s = ceiling::safe_defaults(&p, &max);
    assert_eq!(s.ram_gb, 3.0);
    assert_eq!(s.threads, 1);
    assert!(!s.gpu);
    assert_eq!(s.disk_gb, 2.0);
    assert!(ceiling::validate_within(&s, &max).is_ok());
    // Partly clamped: only RAM over.
    let max = ceil(4.0, 8, true, 20.0, CeilingMode::Performance);
    let s = ceiling::safe_defaults(&p, &max);
    assert_eq!(
        (s.ram_gb, s.threads, s.gpu, s.disk_gb),
        (4.0, 2, false, 4.0)
    );
}

// ===========================================================================
// quality::estimate
// ===========================================================================

fn qi(params_b: f64, quant: &str, score: Option<f64>) -> QualityInputs {
    QualityInputs {
        params_b,
        quant: quant.into(),
        benchmark_score: score,
        sources: vec![BenchmarkSource {
            name: "Report".into(),
            url: "https://arxiv.org/abs/0000.00000".into(),
            date: "2025-01-01".into(),
        }],
    }
}

#[test]
fn quality_size_only_thresholds_and_boundaries() {
    let r = cat().quality_rubric; // size thresholds [2, 5, 12]
    let lab = |p: f64, q: &str| quality::estimate(&qi(p, q, None), &r).label;
    assert_eq!(lab(1.99, "Q8_0"), QualityLabel::Basic);
    assert_eq!(lab(2.0, "Q8_0"), QualityLabel::Good);
    assert_eq!(lab(4.99, "Q8_0"), QualityLabel::Good);
    assert_eq!(lab(5.0, "Q8_0"), QualityLabel::Better);
    assert_eq!(lab(11.99, "F16"), QualityLabel::Better);
    assert_eq!(lab(12.0, "F16"), QualityLabel::Best);
    assert_eq!(lab(70.0, "Q4_K_M"), QualityLabel::Best);
    assert_eq!(lab(0.0, "Q8_0"), QualityLabel::Basic);
    // Quant factor applies: 2.1 × 0.8 (Q2_K) = 1.68 ⇒ Basic, 2.1 × 1.0 ⇒ Good.
    assert_eq!(lab(2.1, "Q2_K"), QualityLabel::Basic);
    assert_eq!(lab(2.1, "Q8_0"), QualityLabel::Good);
    let e = quality::estimate(&qi(4.0, "Q4_K_M", None), &r);
    assert_eq!(e.basis, QualityBasis::SizeOnly);
    assert_eq!(e.params_b, 4.0);
    assert_eq!(e.quant, "Q4_K_M");
    assert_eq!(e.sources.len(), 1);
    assert_eq!(e.sources[0].date, "2025-01-01");
}

#[test]
fn quality_unknown_quant_uses_0_9() {
    let r = cat().quality_rubric;
    assert!(!r.quant_factors.contains_key("IQ4_XS"));
    let lab = |p: f64| quality::estimate(&qi(p, "IQ4_XS", None), &r).label;
    // 2.2 × 0.9 = 1.98 < 2 ⇒ Basic; with a 1.0 factor it would be Good.
    assert_eq!(lab(2.2), QualityLabel::Basic);
    // 2.25 × 0.9 = 2.025 ⇒ Good.
    assert_eq!(lab(2.25), QualityLabel::Good);
    // 13 × 0.9 = 11.7 ⇒ Better (not Best).
    assert_eq!(lab(13.0), QualityLabel::Better);
    // Empty quant string is unknown too.
    assert_eq!(
        quality::estimate(&qi(2.2, "", None), &r).label,
        QualityLabel::Basic
    );
    assert_eq!(
        quality::estimate(&qi(2.2, "IQ4_XS", None), &r).basis,
        QualityBasis::SizeOnly
    );
}

#[test]
fn quality_benchmark_basis_when_score_present() {
    let r = cat().quality_rubric; // benchmark thresholds [50, 65, 75]
    let est = |s: f64| quality::estimate(&qi(0.5, "Q2_K", Some(s)), &r);
    assert_eq!(est(49.9).label, QualityLabel::Basic);
    assert_eq!(est(50.0).label, QualityLabel::Good);
    assert_eq!(est(64.9).label, QualityLabel::Good);
    assert_eq!(est(65.0).label, QualityLabel::Better);
    assert_eq!(est(75.0).label, QualityLabel::Best);
    assert_eq!(est(100.0).label, QualityLabel::Best);
    assert_eq!(est(0.0).label, QualityLabel::Basic);
    assert_eq!(est(80.0).basis, QualityBasis::Benchmarks);
    // A big model with a low score is labelled by the score, not the size.
    let big = quality::estimate(&qi(70.0, "F16", Some(10.0)), &r);
    assert_eq!(big.label, QualityLabel::Basic);
    assert_eq!(big.basis, QualityBasis::Benchmarks);
}

#[test]
fn quality_labels_for_bundled_models() {
    let c = cat();
    let lab = |id: &str| quality::estimate(&model(&c, id).quality, &c.quality_rubric);
    assert_eq!(lab(Q06).label, QualityLabel::Basic);
    assert_eq!(lab(Q15).label, QualityLabel::Basic);
    assert_eq!(lab(Q17).label, QualityLabel::Basic);
    assert_eq!(lab(Q4).label, QualityLabel::Good);
    assert_eq!(lab(Q8).label, QualityLabel::Better);
    assert_eq!(lab(Q14).label, QualityLabel::Best);
    for id in [Q06, Q15, Q17, Q4, Q8, Q14] {
        assert_eq!(
            lab(id).basis,
            QualityBasis::SizeOnly,
            "{id}: no reviewed benchmarks yet"
        );
        assert!(
            !lab(id).sources.is_empty(),
            "{id} links its technical report"
        );
    }
}

// ===========================================================================
// catalog: bundled data integrity
// ===========================================================================

#[test]
fn bundled_catalog_parses() {
    let c = cat();
    assert!(!c.catalog_version.is_empty());
    assert_eq!(c.models.len(), 7);
    assert_eq!(c.runtimes.len(), 6);
    assert!(c.models.iter().any(|m| m.id == STARTER_MODEL_ID));
}

#[test]
fn bundled_catalog_urls_sizes_and_hashes() {
    let c = cat();
    let allowed_hosts = ["https://huggingface.co/", "https://github.com/"];
    for m in &c.models {
        assert!(!m.files.is_empty(), "{} has files", m.id);
        assert!(m.official_source.starts_with("https://"), "{}", m.id);
        assert!(!m.license.is_empty());
        for f in &m.files {
            assert!(f.url.starts_with("https://"), "{}: {}", m.id, f.url);
            assert!(
                allowed_hosts.iter().any(|h| f.url.starts_with(h)),
                "{}",
                f.url
            );
            assert!(f.size_bytes > 0, "{}", f.file_name);
            assert!(is_hex64(&f.sha256), "{}: sha {}", m.id, f.sha256);
            // file_name is a bare name: it is joined onto models_dir.
            assert!(!f.file_name.is_empty());
            assert!(
                !f.file_name.contains('/') && !f.file_name.contains('\\'),
                "{}",
                f.file_name
            );
            assert!(!f.file_name.contains(".."), "{}", f.file_name);
            assert!(
                f.url.ends_with(&f.file_name),
                "{} url ends with file name",
                f.file_name
            );
        }
        // Declared disk need covers the files.
        let total: u64 = m.files.iter().map(|f| f.size_bytes).sum();
        assert!(
            m.requirements.disk_gb * 1e9 >= total as f64,
            "{} disk_gb",
            m.id
        );
        assert!(m.requirements.ram_gb > 0.0);
        assert!(m.requirements.vram_gb.is_none(), "no GPU-only models in v1");
    }
    for r in &c.runtimes {
        assert!(r.url.starts_with("https://github.com/"), "{}", r.url);
        assert!(r.size_bytes > 0);
        assert!(is_hex64(&r.sha256), "{}: sha {}", r.id, r.sha256);
        assert!(!r.server_rel_path.is_empty() && !r.server_rel_path.contains(".."));
        assert!(!r.server_rel_path.starts_with('/') && !r.server_rel_path.contains('\\'));
        match r.archive {
            ArchiveKind::TarGz => assert!(r.url.ends_with(".tar.gz"), "{}", r.url),
            ArchiveKind::Zip => assert!(r.url.ends_with(".zip"), "{}", r.url),
        }
    }
}

#[test]
fn bundled_catalog_ids_unique_and_one_recommended() {
    let c = cat();
    let mut ids: Vec<&str> = c.models.iter().map(|m| m.id.as_str()).collect();
    ids.extend(c.runtimes.iter().map(|r| r.id.as_str()));
    let n = ids.len();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), n, "ids are unique across models and runtimes");

    let mut names: Vec<&str> = c
        .models
        .iter()
        .flat_map(|m| m.files.iter().map(|f| f.file_name.as_str()))
        .collect();
    let n = names.len();
    names.sort();
    names.dedup();
    assert_eq!(names.len(), n, "file names unique (shared models dir)");

    let rec: Vec<&CatalogModel> = c.models.iter().filter(|m| m.recommended).collect();
    assert_eq!(rec.len(), 1, "exactly one recommended");
    assert_eq!(rec[0].role, ModelRole::Generator);
    assert_eq!(rec[0].id, Q4);
}

#[test]
fn bundled_catalog_default_embedder_and_roles() {
    let c = cat();
    let e = model(&c, &c.default_embedder_id);
    assert_eq!(e.role, ModelRole::Embedder);
    assert!(e.capabilities.contains(&Capability::Embeddings));
    for m in c.models.iter().filter(|m| m.role == ModelRole::Generator) {
        assert!(m.capabilities.contains(&Capability::Text), "{}", m.id);
        assert!(m.max_context >= 4096, "{} max_context", m.id);
        assert!(m.confidence_thresholds.is_some(), "{}", m.id);
        let s = &m.speed_estimates;
        for r in [&s.apple_silicon, &s.windows_gpu, &s.windows_cpu] {
            let r = r
                .as_ref()
                .unwrap_or_else(|| panic!("{} speed estimate per class", m.id));
            assert!(r.min_tps > 0.0 && r.min_tps <= r.max_tps, "{}", m.id);
        }
    }
}

#[test]
fn runtime_for_platforms() {
    let c = cat();
    let mac = catalog::runtime_for(&c, "macos", "aarch64").expect("macOS arm64 runtime");
    assert_eq!(mac.platform, "macos-aarch64");
    assert_eq!(mac.archive, ArchiveKind::TarGz);
    assert_eq!(mac.variant, "metal");
    let mac_x64 = catalog::runtime_for(&c, "macos", "x86_64").expect("macOS x64 runtime");
    assert_eq!(mac_x64.platform, "macos-x86_64");
    assert_eq!(mac_x64.archive, ArchiveKind::TarGz);
    let win = catalog::runtime_for(&c, "windows", "x86_64").expect("Windows x64 runtime");
    assert_eq!(win.platform, "windows-x86_64");
    assert_eq!(win.archive, ArchiveKind::Zip);
    let win_arm = catalog::runtime_for(&c, "windows", "aarch64").expect("Windows arm64 runtime");
    assert_eq!(win_arm.platform, "windows-aarch64");
    assert_eq!(win_arm.archive, ArchiveKind::Zip);
    let lin_x64 = catalog::runtime_for(&c, "linux", "x86_64").expect("Linux x64 runtime");
    assert_eq!(lin_x64.platform, "linux-x86_64");
    assert_eq!(lin_x64.archive, ArchiveKind::TarGz);
    let lin_arm = catalog::runtime_for(&c, "linux", "aarch64").expect("Linux arm64 runtime");
    assert_eq!(lin_arm.platform, "linux-aarch64");
    assert_eq!(lin_arm.archive, ArchiveKind::TarGz);
    assert!(catalog::runtime_for(&c, "freebsd", "x86_64").is_none());
    assert!(catalog::runtime_for(&c, "", "").is_none());
}

// ===========================================================================
// catalog::support
// ===========================================================================

fn reason(s: &ModelSupport) -> &str {
    assert!(!s.supported, "expected unsupported, got {s:?}");
    s.reason.as_deref().expect("unsupported carries a reason")
}

#[test]
fn support_ok_has_no_reason() {
    let c = cat();
    let s = catalog::support(model(&c, Q8), &mac16_balanced(), &mac16());
    assert!(s.supported, "{s:?}");
    assert!(s.reason.is_none());
    // Equal to the ceiling is fine (strict >).
    let exact = ceil(6.0, 4, false, 5.1, CeilingMode::Balanced);
    assert!(catalog::support(model(&c, Q8), &exact, &mac16()).supported);
}

#[test]
fn support_unsupported_platform_first() {
    let c = cat();
    // Even with a tiny ceiling, the platform reason comes first.
    let s = catalog::support(
        model(&c, Q8),
        &ceil(0.0, 1, false, 0.0, CeilingMode::Eco),
        &unsupported_device(),
    );
    assert_eq!(
        reason(&s),
        "Paper Intelligence isn't available on this platform yet."
    );
    let s = catalog::support(model(&c, Q15), &mac16_balanced(), &unsupported_device());
    assert_eq!(
        reason(&s),
        "Paper Intelligence isn't available on this platform yet."
    );
}

#[test]
fn support_ram_reason_and_formatting() {
    let c = cat();
    let s = catalog::support(
        model(&c, Q8),
        &ceil(3.0, 4, true, 20.0, CeilingMode::Eco),
        &mac16(),
    );
    assert_eq!(reason(&s), "Needs about 6 GB RAM; your ceiling is 3 GB.");
    let s = catalog::support(
        model(&c, Q4),
        &ceil(3.0, 4, true, 20.0, CeilingMode::Eco),
        &mac16(),
    );
    assert_eq!(reason(&s), "Needs about 3.5 GB RAM; your ceiling is 3 GB.");
    let s = catalog::support(
        model(&c, Q17),
        &ceil(2.5 - 0.5, 4, true, 20.0, CeilingMode::Eco),
        &mac16(),
    );
    assert_eq!(reason(&s), "Needs about 2.5 GB RAM; your ceiling is 2 GB.");
    let s = catalog::support(
        model(&c, Q8),
        &ceil(5.5, 4, true, 20.0, CeilingMode::Eco),
        &mac16(),
    );
    assert_eq!(reason(&s), "Needs about 6 GB RAM; your ceiling is 5.5 GB.");
    let s = catalog::support(
        model(&c, Q15),
        &ceil(0.0, 1, false, 20.0, CeilingMode::Eco),
        &mac8(),
    );
    assert_eq!(reason(&s), "Needs about 1.5 GB RAM; your ceiling is 0 GB.");
}

#[test]
fn support_ram_checked_before_disk() {
    let c = cat();
    let s = catalog::support(
        model(&c, Q8),
        &ceil(1.0, 1, false, 0.0, CeilingMode::Eco),
        &mac16(),
    );
    assert!(reason(&s).contains("RAM"), "{s:?}");
}

#[test]
fn support_gpu_requirement() {
    let c = cat();
    let mut m = model(&c, Q4).clone();
    m.requirements.vram_gb = Some(4.0);
    const GPU: &str = "Needs a GPU with enough free memory.";
    // ceiling.gpu false
    let s = catalog::support(
        &m,
        &ceil(8.0, 4, false, 20.0, CeilingMode::Eco),
        &win_gpu16(),
    );
    assert_eq!(reason(&s), GPU);
    // vram unknown
    let mut p = win_gpu16();
    p.gpu.vram_gb = None;
    let s = catalog::support(&m, &ceil(8.0, 4, true, 20.0, CeilingMode::Balanced), &p);
    assert_eq!(reason(&s), GPU);
    // vram too small
    p.gpu.vram_gb = Some(2.0);
    let s = catalog::support(&m, &ceil(8.0, 4, true, 20.0, CeilingMode::Balanced), &p);
    assert_eq!(reason(&s), GPU);
    // enough vram
    let s = catalog::support(
        &m,
        &ceil(8.0, 4, true, 20.0, CeilingMode::Balanced),
        &win_gpu16(),
    );
    assert!(s.supported, "{s:?}");
    // RAM is checked before GPU.
    let s = catalog::support(
        &m,
        &ceil(1.0, 4, false, 20.0, CeilingMode::Eco),
        &win_gpu16(),
    );
    assert!(reason(&s).starts_with("Needs about 3.5 GB RAM"), "{s:?}");
    // GPU is checked before disk.
    let s = catalog::support(
        &m,
        &ceil(8.0, 4, false, 0.0, CeilingMode::Eco),
        &win_gpu16(),
    );
    assert_eq!(reason(&s), GPU);
}

#[test]
fn support_disk_ceiling_reason() {
    let c = cat();
    let s = catalog::support(
        model(&c, Q8),
        &ceil(8.0, 4, true, 4.0, CeilingMode::Eco),
        &mac16(),
    );
    assert_eq!(reason(&s), "Needs about 5.1 GB disk; your ceiling is 4 GB.");
    let s = catalog::support(
        model(&c, Q4),
        &ceil(8.0, 4, true, 2.5, CeilingMode::Eco),
        &mac16(),
    );
    assert_eq!(
        reason(&s),
        "Needs about 2.6 GB disk; your ceiling is 2.5 GB."
    );
}

#[test]
fn support_free_disk_reason_after_ceiling() {
    let c = cat();
    let mut p = mac16();
    p.free_disk_gb = 5.0;
    let s = catalog::support(
        model(&c, Q8),
        &ceil(8.0, 4, true, 8.0, CeilingMode::Balanced),
        &p,
    );
    assert_eq!(reason(&s), "Needs about 5.1 GB free disk; 5 GB is free.");
    p.free_disk_gb = 2.04;
    let s = catalog::support(
        model(&c, Q4),
        &ceil(8.0, 4, true, 8.0, CeilingMode::Balanced),
        &p,
    );
    assert_eq!(reason(&s), "Needs about 2.6 GB free disk; 2 GB is free.");
    p.free_disk_gb = 1.27;
    let s = catalog::support(
        model(&c, Q17),
        &ceil(8.0, 4, true, 8.0, CeilingMode::Balanced),
        &p,
    );
    assert_eq!(reason(&s), "Needs about 1.9 GB free disk; 1.3 GB is free.");
    // Ceiling disk failure is reported before free disk failure.
    let s = catalog::support(
        model(&c, Q8),
        &ceil(8.0, 4, true, 1.0, CeilingMode::Balanced),
        &p,
    );
    assert!(reason(&s).contains("your ceiling is 1 GB"), "{s:?}");
}

#[test]
fn support_on_windows_cpu() {
    let c = cat();
    let p = win_cpu16();
    let bal = ceiling::propose(&p, CeilingMode::Balanced).ceiling;
    for id in [Q15, Q17, Q4, Q8, EMB] {
        assert!(
            catalog::support(model(&c, id), &bal, &p).supported,
            "{id} fits 16 GB Balanced"
        );
    }
}

// ===========================================================================
// catalog::model_list
// ===========================================================================

fn ids(l: &ModelList) -> Vec<&str> {
    l.models.iter().map(|m| m.id.as_str()).collect()
}

fn card<'a>(l: &'a ModelList, id: &str) -> &'a ModelCard {
    l.models
        .iter()
        .find(|m| m.id == id)
        .unwrap_or_else(|| panic!("card {id}"))
}

#[test]
fn model_list_order_generators_by_params_then_embedders() {
    let c = cat();
    let l = catalog::model_list(&c, &mac16_balanced(), &mac16(), &[], false, None);
    assert_eq!(ids(&l), vec![Q06, Q15, Q17, Q4, Q8, Q14, EMB]);
    assert_eq!(l.catalog_version, c.catalog_version);
    assert_eq!(l.device_class, DeviceClass::AppleSilicon);
    for card in &l.models {
        let m = model(&c, &card.id);
        assert_eq!(card.role, m.role);
        assert_eq!(card.name, m.name);
        assert_eq!(card.license, m.license);
        assert_eq!(card.official_source, m.official_source);
        assert_eq!(card.requirements, m.requirements);
        assert_eq!(card.recommended, m.recommended, "{}", card.id);
        assert_eq!(
            card.size_bytes,
            m.files.iter().map(|f| f.size_bytes).sum::<u64>()
        );
        assert_eq!(
            card.quality,
            quality::estimate(&m.quality, &c.quality_rubric)
        );
        assert_eq!(
            card.support,
            catalog::support(m, &mac16_balanced(), &mac16())
        );
    }
}

#[test]
fn model_list_order_is_by_params_not_catalog_order() {
    let mut c = cat();
    c.models.reverse();
    let l = catalog::model_list(&c, &mac16_balanced(), &mac16(), &[], false, None);
    assert_eq!(ids(&l), vec![Q06, Q15, Q17, Q4, Q8, Q14, EMB]);
}

#[test]
fn model_list_recommended_when_it_fits() {
    let c = cat();
    let l = catalog::model_list(&c, &mac16_balanced(), &mac16(), &[], false, None);
    assert_eq!(l.recommended_id.as_deref(), Some(Q4));
    assert!(card(&l, Q4).recommended);
    assert!(!card(&l, Q8).recommended);
}

#[test]
fn model_list_recommended_falls_back_to_largest_supported() {
    let c = cat();
    // 3 GB RAM: 1.5B (1.5) and 1.7B (2.5) fit; 4B (3.5) does not.
    let l = catalog::model_list(
        &c,
        &ceil(3.0, 4, true, 8.0, CeilingMode::Balanced),
        &mac8(),
        &[],
        false,
        None,
    );
    assert_eq!(l.recommended_id.as_deref(), Some(Q17));
    assert!(!card(&l, Q4).support.supported);
    // 2 GB RAM (mac8 Eco): only 1.5B fits.
    let eco8 = ceiling::propose(&mac8(), CeilingMode::Eco).ceiling;
    let l = catalog::model_list(&c, &eco8, &mac8(), &[], false, None);
    assert_eq!(l.recommended_id.as_deref(), Some(Q15));
}

#[test]
fn model_list_recommended_none_when_nothing_fits() {
    let c = cat();
    // 0.5 GB RAM: only the embedder (0.5) fits, which is never a recommendation.
    let l = catalog::model_list(
        &c,
        &ceil(0.5, 1, false, 8.0, CeilingMode::Eco),
        &mac8(),
        &[],
        false,
        None,
    );
    assert_eq!(l.recommended_id, None);
    assert!(card(&l, EMB).support.supported);
    // Unsupported platform: nothing fits.
    let l = catalog::model_list(&c, &mac16_balanced(), &unsupported_device(), &[], false, None);
    assert_eq!(l.recommended_id, None);
    assert_eq!(l.device_class, DeviceClass::Unsupported);
    assert!(l.models.iter().all(|m| !m.support.supported));
}

#[test]
fn four_gb_ram_device_supports_and_recommends_starter_model() {
    let c = cat();
    // Typical 4 GB Windows laptop (3.7 GB usable after integrated GPU carve-out, dual-core CPU).
    let low_end = profile(
        "windows",
        "x86_64",
        3.7,
        2,
        GpuInfo {
            kind: GpuKind::Integrated,
            name: Some("Intel UHD Graphics".into()),
            vram_gb: Some(0.3),
        },
        30.0,
        DeviceClass::WindowsCpu,
    );
    let bal = ceiling::propose(&low_end, CeilingMode::Balanced);
    assert!(bal.reserve_gb >= 1.75, "keeps OS reserve on 4 GB machine: {}", bal.reserve_gb);
    assert_eq!(bal.ceiling.ram_gb, 1.0, "Balanced on 4 GB machine gets 1.0 GB RAM ceiling");
    assert!(!bal.ceiling.gpu, "Integrated GPU stays CPU-only");

    let list = catalog::model_list(&c, &bal.ceiling, &low_end, &[], false, None);
    assert_eq!(list.recommended_id.as_deref(), Some(Q06));
    assert!(card(&list, Q06).support.supported);
    assert!(!card(&list, Q15).support.supported);

    let starter = model(&c, Q06);
    let plan = runtime::plan_for_device(starter, &bal.ceiling, &low_end);
    assert_eq!(plan.ctx_size, 1024, "low-RAM ceiling caps ctx_size to 1024");
    assert_eq!(plan.batch_size, 128, "low-RAM ceiling caps batch_size to 128");
    assert_eq!(plan.gpu_layers, 0);
}

#[test]
fn model_list_recommends_proper_llm_per_hardware() {
    let c = cat();

    // High-end Windows workstation (32 GB RAM, 12 cores, RTX 5070 11.7 GB DXGI VRAM).
    let win_rtx5070 = profile(
        "windows",
        "x86_64",
        31.1,
        12,
        GpuInfo {
            kind: GpuKind::Discrete,
            name: Some("NVIDIA GeForce RTX 5070".into()),
            vram_gb: Some(11.7),
        },
        113.0,
        DeviceClass::WindowsGpu,
    );
    let bal = ceiling::propose(&win_rtx5070, CeilingMode::Balanced).ceiling;
    let perf = ceiling::propose(&win_rtx5070, CeilingMode::Performance).ceiling;
    let eco = ceiling::propose(&win_rtx5070, CeilingMode::Eco).ceiling;
    assert_eq!(
        catalog::model_list(&c, &bal, &win_rtx5070, &[], false, None).recommended_id.as_deref(),
        Some(Q8),
        "Balanced on 12 GB VRAM recommends 8B (14B exceeds 8 GB disk cap)"
    );
    assert_eq!(
        catalog::model_list(&c, &perf, &win_rtx5070, &[], false, None).recommended_id.as_deref(),
        Some(Q14),
        "Performance on 12 GB VRAM + 32 GB RAM recommends 14B"
    );
    let eco_list = catalog::model_list(&c, &eco, &win_rtx5070, &[], false, None);
    assert_eq!(eco_list.recommended_id.as_deref(), Some(Q4), "Eco CPU on 12-core AVX2 recommends 4B");
    assert_eq!(
        card(&eco_list, Q4).speed,
        Some(SpeedEstimate { min_tps: 5.0, max_tps: 12.0, measured: false }),
        "Eco mode (gpu=false) shows CPU speed estimates, not GPU speeds"
    );

    // 16 GB Windows + 8 GB discrete GPU recommends 8B in Balanced.
    let bal_gpu16 = ceiling::propose(&win_gpu16(), CeilingMode::Balanced).ceiling;
    assert_eq!(
        catalog::model_list(&c, &bal_gpu16, &win_gpu16(), &[], false, None).recommended_id.as_deref(),
        Some(Q8)
    );

    // 16 GB Windows + 4 GB discrete GPU (GTX 1650) recommends 4B so it fits inside VRAM.
    let win_4gb_gpu = profile(
        "windows",
        "x86_64",
        16.0,
        8,
        discrete(Some(4.0)),
        100.0,
        DeviceClass::WindowsGpu,
    );
    let bal_4 = ceiling::propose(&win_4gb_gpu, CeilingMode::Balanced).ceiling;
    assert_eq!(
        catalog::model_list(&c, &bal_4, &win_4gb_gpu, &[], false, None).recommended_id.as_deref(),
        Some(Q4)
    );

    // 16 GB Windows 4-core CPU-only recommends compact 1.7B for snappy CPU speed.
    let bal_cpu4 = ceiling::propose(&win_cpu16(), CeilingMode::Balanced).ceiling;
    assert_eq!(
        catalog::model_list(&c, &bal_cpu4, &win_cpu16(), &[], false, None).recommended_id.as_deref(),
        Some(Q17)
    );

    // 16 GB Windows 8-core AVX2 CPU-only recommends 4B.
    let win_cpu8 = profile("windows", "x86_64", 16.0, 8, no_gpu(), 100.0, DeviceClass::WindowsCpu);
    let bal_cpu8 = ceiling::propose(&win_cpu8, CeilingMode::Balanced).ceiling;
    assert_eq!(
        catalog::model_list(&c, &bal_cpu8, &win_cpu8, &[], false, None).recommended_id.as_deref(),
        Some(Q4)
    );

    // 32 GB Apple Silicon Mac: Balanced recommends 8B, Performance recommends 14B.
    let mac32_bal = ceiling::propose(&mac32(), CeilingMode::Balanced).ceiling;
    let mac32_perf = ceiling::propose(&mac32(), CeilingMode::Performance).ceiling;
    assert_eq!(
        catalog::model_list(&c, &mac32_bal, &mac32(), &[], false, None).recommended_id.as_deref(),
        Some(Q8)
    );
    assert_eq!(
        catalog::model_list(&c, &mac32_perf, &mac32(), &[], false, None).recommended_id.as_deref(),
        Some(Q14)
    );
}

#[test]
fn model_list_download_bytes_nothing_installed() {
    let c = cat();
    let l = catalog::model_list(&c, &mac16_balanced(), &mac16(), &[], false, None);
    assert_eq!(
        card(&l, Q4).download_bytes,
        SIZE_Q4 + SIZE_RT_MAC + SIZE_EMB
    );
    assert_eq!(
        card(&l, Q8).download_bytes,
        SIZE_Q8 + SIZE_RT_MAC + SIZE_EMB
    );
    assert_eq!(
        card(&l, Q15).download_bytes,
        SIZE_Q15 + SIZE_RT_MAC + SIZE_EMB
    );
    // The default embedder is not counted twice for itself.
    assert_eq!(card(&l, EMB).download_bytes, SIZE_EMB + SIZE_RT_MAC);
    assert!(l.models.iter().all(|m| !m.installed));
}

#[test]
fn model_list_download_bytes_uses_platform_runtime() {
    let c = cat();
    let p = win_cpu16();
    let bal = ceiling::propose(&p, CeilingMode::Balanced).ceiling;
    let l = catalog::model_list(&c, &bal, &p, &[], false, None);
    assert_eq!(
        card(&l, Q17).download_bytes,
        SIZE_Q17 + SIZE_RT_WIN + SIZE_EMB
    );
}

#[test]
fn model_list_download_bytes_excludes_installed() {
    let c = cat();
    let emb = files_of(&c, EMB);
    // Runtime installed, embedder installed ⇒ only the model's own files.
    let l = catalog::model_list(&c, &mac16_balanced(), &mac16(), &emb, true, None);
    assert_eq!(card(&l, Q4).download_bytes, SIZE_Q4);
    assert_eq!(card(&l, EMB).download_bytes, 0);
    assert!(card(&l, EMB).installed);
    assert!(!card(&l, Q4).installed);
    // Runtime installed, embedder missing.
    let l = catalog::model_list(&c, &mac16_balanced(), &mac16(), &[], true, None);
    assert_eq!(card(&l, Q4).download_bytes, SIZE_Q4 + SIZE_EMB);
    // Runtime missing, embedder installed.
    let l = catalog::model_list(&c, &mac16_balanced(), &mac16(), &emb, false, None);
    assert_eq!(card(&l, Q4).download_bytes, SIZE_Q4 + SIZE_RT_MAC);
    // Everything for Q4 installed.
    let mut all = emb.clone();
    all.extend(files_of(&c, Q4));
    let l = catalog::model_list(&c, &mac16_balanced(), &mac16(), &all, true, None);
    assert_eq!(card(&l, Q4).download_bytes, 0);
    assert!(card(&l, Q4).installed);
    assert!(!card(&l, Q8).installed);
    assert_eq!(card(&l, Q8).download_bytes, SIZE_Q8);
    // size_bytes never changes with install state.
    assert_eq!(card(&l, Q4).size_bytes, SIZE_Q4);
}

#[test]
fn model_list_ignores_unrelated_installed_files() {
    let c = cat();
    let junk = vec![
        "random.gguf".to_string(),
        "Qwen3-4B-Q4_K_M.gguf.part".to_string(),
    ];
    let l = catalog::model_list(&c, &mac16_balanced(), &mac16(), &junk, false, None);
    assert!(l.models.iter().all(|m| !m.installed));
    assert_eq!(
        card(&l, Q4).download_bytes,
        SIZE_Q4 + SIZE_RT_MAC + SIZE_EMB
    );
}

#[test]
fn model_list_speed_ranges_per_device_class() {
    let c = cat();
    let l = catalog::model_list(&c, &mac16_balanced(), &mac16(), &[], false, None);
    assert_eq!(
        card(&l, Q4).speed,
        Some(SpeedEstimate {
            min_tps: 20.0,
            max_tps: 35.0,
            measured: false
        })
    );
    assert_eq!(
        card(&l, Q8).speed,
        Some(SpeedEstimate {
            min_tps: 10.0,
            max_tps: 20.0,
            measured: false
        })
    );
    assert_eq!(
        card(&l, EMB).speed,
        None,
        "embedders have no generation speed"
    );

    let p = win_cpu16();
    let bal = ceiling::propose(&p, CeilingMode::Balanced).ceiling;
    let l = catalog::model_list(&c, &bal, &p, &[], false, None);
    assert_eq!(
        card(&l, Q4).speed,
        Some(SpeedEstimate {
            min_tps: 5.0,
            max_tps: 12.0,
            measured: false
        })
    );

    let p = win_gpu16();
    let bal = ceiling::propose(&p, CeilingMode::Balanced).ceiling;
    let l = catalog::model_list(&c, &bal, &p, &[], false, None);
    assert_eq!(
        card(&l, Q15).speed,
        Some(SpeedEstimate {
            min_tps: 40.0,
            max_tps: 90.0,
            measured: false
        })
    );

    let l = catalog::model_list(&c, &mac16_balanced(), &unsupported_device(), &[], false, None);
    assert!(
        l.models.iter().all(|m| m.speed.is_none()),
        "unsupported class has no estimates"
    );
}

#[test]
fn model_list_calibration_replaces_speed() {
    let c = cat();
    let cal = Calibration {
        model_id: Q4.into(),
        tokens_per_second: 27.3,
        prompt_tokens_per_second: 310.0,
        peak_ram_gb: 3.1,
        plan: runtime::plan(model(&c, Q4), &mac16_balanced()),
        measured_at: "2026-12-09T00:00:00Z".into(),
    };
    let l = catalog::model_list(&c, &mac16_balanced(), &mac16(), &[], false, Some(&cal));
    assert_eq!(
        card(&l, Q4).speed,
        Some(SpeedEstimate {
            min_tps: 27.3,
            max_tps: 27.3,
            measured: true
        })
    );
    // Other models keep their ranges.
    assert_eq!(
        card(&l, Q8).speed,
        Some(SpeedEstimate {
            min_tps: 10.0,
            max_tps: 20.0,
            measured: false
        })
    );
    // Calibration for an unknown model id changes nothing.
    let mut stray = cal.clone();
    stray.model_id = "gone".into();
    let l = catalog::model_list(&c, &mac16_balanced(), &mac16(), &[], false, Some(&stray));
    assert!(l
        .models
        .iter()
        .all(|m| m.speed.as_ref().is_none_or(|s| !s.measured)));
}

// ===========================================================================
// catalog::next_smaller_supported
// ===========================================================================

#[test]
fn next_smaller_supported_steps_down() {
    let c = cat();
    let (b, p) = (mac16_balanced(), mac16());
    assert_eq!(
        catalog::next_smaller_supported(&c, Q8, &b, &p).as_deref(),
        Some(Q4)
    );
    assert_eq!(
        catalog::next_smaller_supported(&c, Q4, &b, &p).as_deref(),
        Some(Q17)
    );
    assert_eq!(
        catalog::next_smaller_supported(&c, Q17, &b, &p).as_deref(),
        Some(Q15)
    );
    assert_eq!(
        catalog::next_smaller_supported(&c, Q15, &b, &p).as_deref(),
        Some(Q06)
    );
    assert_eq!(catalog::next_smaller_supported(&c, Q06, &b, &p), None);
}

#[test]
fn next_smaller_supported_skips_unsupported_and_never_returns_embedder() {
    let c = cat();
    let p = mac16();
    // 2 GB RAM: 4B and 1.7B do not fit ⇒ from 8B go straight to 1.5B.
    let small = ceil(2.0, 2, false, 4.0, CeilingMode::Eco);
    assert_eq!(
        catalog::next_smaller_supported(&c, Q8, &small, &p).as_deref(),
        Some(Q15)
    );
    // 1 GB RAM: only the 0.6B starter model fits.
    let one_gb = ceil(1.0, 1, false, 4.0, CeilingMode::Eco);
    assert_eq!(
        catalog::next_smaller_supported(&c, Q8, &one_gb, &p).as_deref(),
        Some(Q06)
    );
    // 0.5 GB RAM: no generator fits (the embedder does, but is not a generator).
    let tiny = ceil(0.5, 1, false, 4.0, CeilingMode::Eco);
    assert_eq!(catalog::next_smaller_supported(&c, Q8, &tiny, &p), None);
    // Unknown id and unsupported platform.
    assert_eq!(
        catalog::next_smaller_supported(&c, "no-such-model", &mac16_balanced(), &p),
        None
    );
    assert_eq!(
        catalog::next_smaller_supported(&c, Q8, &mac16_balanced(), &unsupported_device()),
        None
    );
}

// ===========================================================================
// runtime::plan / server_args / server_path
// ===========================================================================

#[test]
fn plan_full_context_when_ram_allows() {
    let c = cat();
    let m = model(&c, Q4); // ram 3.5
                           // 3.5 + 0.5 = 4.0 is not > 4.0 ⇒ 4096.
    let p = runtime::plan(m, &ceil(4.0, 6, true, 8.0, CeilingMode::Balanced));
    assert_eq!(
        p,
        RuntimePlan {
            ctx_size: 4096,
            threads: 6,
            gpu_layers: 999,
            batch_size: 512,
            parallel: 1
        }
    );
}

#[test]
fn plan_reduced_context_when_tight() {
    let c = cat();
    let m = model(&c, Q4);
    // 4.0 > 3.9 ⇒ 2048 and batch 256.
    let p = runtime::plan(m, &ceil(3.9, 2, false, 8.0, CeilingMode::Eco));
    assert_eq!(
        p,
        RuntimePlan {
            ctx_size: 2048,
            threads: 2,
            gpu_layers: 0,
            batch_size: 256,
            parallel: 1
        }
    );
    let p = runtime::plan(model(&c, Q8), &ceil(6.0, 1, false, 8.0, CeilingMode::Eco));
    assert_eq!(p.ctx_size, 2048);
}

#[test]
fn plan_capped_by_max_context() {
    let c = cat();
    let mut m = model(&c, Q4).clone();
    m.max_context = 1024;
    let p = runtime::plan(&m, &ceil(16.0, 4, true, 8.0, CeilingMode::Performance));
    assert_eq!(p.ctx_size, 1024);
    assert_eq!(p.batch_size, 512, "batch 256 only when ctx == 2048");
    // Max context exactly 2048 without RAM pressure ⇒ 2048 and therefore batch 256.
    m.max_context = 2048;
    let p = runtime::plan(&m, &ceil(16.0, 4, true, 8.0, CeilingMode::Performance));
    assert_eq!((p.ctx_size, p.batch_size), (2048, 256));
    // Embedder: max_context 2048 caps it.
    let p = runtime::plan(
        model(&c, EMB),
        &ceil(16.0, 4, true, 8.0, CeilingMode::Performance),
    );
    assert_eq!(p.ctx_size, 2048);
    assert_eq!(p.parallel, 1);
}

#[test]
fn server_args_exact_vector() {
    let plan = RuntimePlan {
        ctx_size: 4096,
        threads: 5,
        gpu_layers: 999,
        batch_size: 512,
        parallel: 1,
    };
    let path = std::path::Path::new("/data/models/Qwen3-4B-Q4_K_M.gguf");
    let args = runtime::server_args(path, &plan, 51234, "s3cret", false);
    let expect: Vec<String> = [
        "--model",
        "/data/models/Qwen3-4B-Q4_K_M.gguf",
        "--host",
        "127.0.0.1",
        "--port",
        "51234",
        "--ctx-size",
        "4096",
        "--threads",
        "5",
        "--n-gpu-layers",
        "999",
        "--batch-size",
        "512",
        "--parallel",
        "1",
        "--api-key",
        "s3cret",
        "--no-webui",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    assert_eq!(args, expect);
    assert!(!args.iter().any(|a| a == "0.0.0.0"), "never binds publicly");

    let emb = runtime::server_args(path, &plan, 51234, "s3cret", true);
    let mut expect_emb = expect.clone();
    expect_emb.push("--embedding".into());
    assert_eq!(emb, expect_emb);
}

#[test]
fn server_args_path_with_spaces_and_unicode_is_one_arg() {
    let plan = RuntimePlan {
        ctx_size: 2048,
        threads: 1,
        gpu_layers: 0,
        batch_size: 256,
        parallel: 1,
    };
    let path = std::path::Path::new("/Users/ü ser/Library/Application Support/m odel.gguf");
    let args = runtime::server_args(path, &plan, 1, "k", false);
    assert_eq!(
        args[1],
        "/Users/ü ser/Library/Application Support/m odel.gguf"
    );
    assert_eq!(args[11], "0", "--n-gpu-layers 0 when CPU only");
    assert_eq!(args.len(), 19);
}

#[test]
fn server_path_prefers_env_override() {
    // Only this test touches PRR_LLAMA_SERVER.
    let t = tempfile::tempdir().unwrap();
    let bin = t.path().join("llama-server");
    fs::write(&bin, b"#!/bin/sh\n").unwrap();
    std::env::set_var("PRR_LLAMA_SERVER", &bin);
    let got = runtime::server_path(None);
    // A missing file under the override is ignored (falls through).
    std::env::set_var("PRR_LLAMA_SERVER", t.path().join("missing"));
    let fallback = runtime::server_path(None);
    std::env::remove_var("PRR_LLAMA_SERVER");
    assert_eq!(got.as_deref(), Some(bin.as_path()));
    assert_ne!(
        fallback.as_deref(),
        Some(t.path().join("missing").as_path())
    );
}

// ===========================================================================
// download::sha256_file
// ===========================================================================

#[test]
fn sha256_file_known_vectors() {
    let t = tempfile::tempdir().unwrap();
    let f = t.path().join("abc.txt");
    fs::write(&f, b"abc").unwrap();
    assert_eq!(
        download::sha256_file(&f).unwrap(),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    fs::write(&f, b"").unwrap();
    assert_eq!(
        download::sha256_file(&f).unwrap(),
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
    // One million 'a' (streamed across many chunks).
    fs::write(&f, vec![b'a'; 1_000_000]).unwrap();
    assert_eq!(
        download::sha256_file(&f).unwrap(),
        "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"
    );
}

#[test]
fn sha256_file_missing_is_err() {
    let t = tempfile::tempdir().unwrap();
    assert!(download::sha256_file(&t.path().join("nope")).is_err());
}

// ===========================================================================
// download::extract (archives built by hand: no tar/zip crates needed in tests)
// ===========================================================================

enum TarEntry<'a> {
    File(&'a str, &'a [u8]),
    Symlink(&'a str, &'a str),
    Dir(&'a str),
}

fn octal(field: &mut [u8], v: u64) {
    let s = format!("{:0width$o}\0", v, width = field.len() - 1);
    field.copy_from_slice(s.as_bytes());
}

fn tar_header(name: &str, size: u64, kind: u8, link: &str, mode: u64) -> [u8; 512] {
    let mut h = [0u8; 512];
    assert!(name.len() < 100 && link.len() < 100);
    h[..name.len()].copy_from_slice(name.as_bytes());
    octal(&mut h[100..108], mode);
    octal(&mut h[108..116], 0);
    octal(&mut h[116..124], 0);
    octal(&mut h[124..136], size);
    octal(&mut h[136..148], 0);
    h[156] = kind;
    h[157..157 + link.len()].copy_from_slice(link.as_bytes());
    h[257..263].copy_from_slice(b"ustar\0");
    h[263..265].copy_from_slice(b"00");
    h[148..156].copy_from_slice(b"        ");
    let sum: u32 = h.iter().map(|b| *b as u32).sum();
    let ck = format!("{sum:06o}\0 ");
    h[148..156].copy_from_slice(ck.as_bytes());
    h
}

fn write_tar_gz(path: &std::path::Path, entries: &[TarEntry]) {
    let mut tar = Vec::new();
    for e in entries {
        match e {
            TarEntry::File(name, data) => {
                tar.extend_from_slice(&tar_header(name, data.len() as u64, b'0', "", 0o644));
                tar.extend_from_slice(data);
                let pad = (512 - data.len() % 512) % 512;
                tar.extend(std::iter::repeat_n(0u8, pad));
            }
            TarEntry::Symlink(name, target) => {
                tar.extend_from_slice(&tar_header(name, 0, b'2', target, 0o777));
            }
            TarEntry::Dir(name) => {
                tar.extend_from_slice(&tar_header(name, 0, b'5', "", 0o755));
            }
        }
    }
    tar.extend(std::iter::repeat_n(0u8, 1024));
    let f = fs::File::create(path).unwrap();
    let mut gz = flate2::write::GzEncoder::new(f, flate2::Compression::default());
    gz.write_all(&tar).unwrap();
    gz.finish().unwrap();
}

/// Minimal stored (uncompressed) zip.
fn write_zip(path: &std::path::Path, entries: &[(&str, &[u8])]) {
    let mut out = Vec::new();
    let mut central = Vec::new();
    for (name, data) in entries {
        let mut crc = flate2::Crc::new();
        crc.update(data);
        let crc = crc.sum();
        let offset = out.len() as u32;
        let n = name.len() as u16;
        let size = data.len() as u32;
        // local file header
        out.extend_from_slice(&0x04034b50u32.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes()); // version needed
        out.extend_from_slice(&0u16.to_le_bytes()); // flags
        out.extend_from_slice(&0u16.to_le_bytes()); // method: stored
        out.extend_from_slice(&0u16.to_le_bytes()); // time
        out.extend_from_slice(&0x21u16.to_le_bytes()); // date (1980-01-01)
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(&n.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(name.as_bytes());
        out.extend_from_slice(data);
        // central directory entry
        central.extend_from_slice(&0x02014b50u32.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes()); // made by
        central.extend_from_slice(&20u16.to_le_bytes()); // needed
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0x21u16.to_le_bytes());
        central.extend_from_slice(&crc.to_le_bytes());
        central.extend_from_slice(&size.to_le_bytes());
        central.extend_from_slice(&size.to_le_bytes());
        central.extend_from_slice(&n.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes()); // extra
        central.extend_from_slice(&0u16.to_le_bytes()); // comment
        central.extend_from_slice(&0u16.to_le_bytes()); // disk
        central.extend_from_slice(&0u16.to_le_bytes()); // internal attrs
        central.extend_from_slice(&0u32.to_le_bytes()); // external attrs
        central.extend_from_slice(&offset.to_le_bytes());
        central.extend_from_slice(name.as_bytes());
    }
    let cd_offset = out.len() as u32;
    let cd_size = central.len() as u32;
    out.extend_from_slice(&central);
    out.extend_from_slice(&0x06054b50u32.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    out.extend_from_slice(&cd_size.to_le_bytes());
    out.extend_from_slice(&cd_offset.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    fs::write(path, out).unwrap();
}

#[test]
fn extract_tar_gz_with_symlink() {
    let t = tempfile::tempdir().unwrap();
    let arc = t.path().join("rt.tar.gz");
    write_tar_gz(
        &arc,
        &[
            TarEntry::Dir("llama-b13090/"),
            TarEntry::File("llama-b13090/llama-server", b"server-binary"),
            TarEntry::File("llama-b13090/libllama.0.dylib", b"lib"),
            TarEntry::Symlink("llama-b13090/libllama.dylib", "libllama.0.dylib"),
        ],
    );
    let dest = t.path().join("out");
    download::extract(&arc, ArchiveKind::TarGz, &dest).unwrap();
    assert_eq!(
        fs::read(dest.join("llama-b13090/llama-server")).unwrap(),
        b"server-binary"
    );
    assert_eq!(
        fs::read(dest.join("llama-b13090/libllama.0.dylib")).unwrap(),
        b"lib"
    );
    #[cfg(unix)]
    {
        let l = dest.join("llama-b13090/libllama.dylib");
        assert!(
            fs::symlink_metadata(&l).unwrap().file_type().is_symlink(),
            "symlink preserved"
        );
        assert_eq!(fs::read(&l).unwrap(), b"lib");
    }
}

#[cfg(unix)]
#[test]
fn extract_sets_server_binary_executable() {
    use std::os::unix::fs::PermissionsExt;
    let t = tempfile::tempdir().unwrap();
    let arc = t.path().join("rt.tar.gz");
    // Archive stores 0644; extract must leave llama-server runnable (0o755).
    write_tar_gz(&arc, &[TarEntry::File("llama-b13090/llama-server", b"bin")]);
    let dest = t.path().join("out");
    download::extract(&arc, ArchiveKind::TarGz, &dest).unwrap();
    let mode = fs::metadata(dest.join("llama-b13090/llama-server"))
        .unwrap()
        .permissions()
        .mode();
    assert_eq!(mode & 0o755, 0o755, "mode {mode:o}");
}

#[test]
fn extract_tar_gz_rejects_parent_traversal() {
    let t = tempfile::tempdir().unwrap();
    let arc = t.path().join("evil.tar.gz");
    write_tar_gz(
        &arc,
        &[
            TarEntry::File("ok.txt", b"ok"),
            TarEntry::File("../escaped.txt", b"pwned"),
        ],
    );
    let dest = t.path().join("out");
    fs::create_dir_all(&dest).unwrap();
    let r = download::extract(&arc, ArchiveKind::TarGz, &dest);
    assert!(
        !t.path().join("escaped.txt").exists(),
        "nothing written outside dest"
    );
    assert!(
        r.is_err(),
        "traversal entry must be rejected, not silently skipped"
    );
}

#[test]
fn extract_tar_gz_rejects_nested_traversal() {
    let t = tempfile::tempdir().unwrap();
    let arc = t.path().join("evil2.tar.gz");
    write_tar_gz(
        &arc,
        &[TarEntry::File("llama/../../escaped2.txt", b"pwned")],
    );
    let dest = t.path().join("out");
    fs::create_dir_all(&dest).unwrap();
    let r = download::extract(&arc, ArchiveKind::TarGz, &dest);
    assert!(!t.path().join("escaped2.txt").exists());
    assert!(r.is_err());
}

#[test]
fn extract_zip_flat() {
    let t = tempfile::tempdir().unwrap();
    let arc = t.path().join("rt.zip");
    write_zip(
        &arc,
        &[
            ("llama-server.exe", b"MZ-binary"),
            ("ggml.dll", b"dll"),
            ("sub/readme.txt", b"hi"),
        ],
    );
    let dest = t.path().join("out");
    download::extract(&arc, ArchiveKind::Zip, &dest).unwrap();
    assert_eq!(
        fs::read(dest.join("llama-server.exe")).unwrap(),
        b"MZ-binary"
    );
    assert_eq!(fs::read(dest.join("ggml.dll")).unwrap(), b"dll");
    assert_eq!(fs::read(dest.join("sub/readme.txt")).unwrap(), b"hi");
}

#[test]
fn extract_zip_rejects_parent_traversal() {
    let t = tempfile::tempdir().unwrap();
    let arc = t.path().join("evil.zip");
    write_zip(&arc, &[("ok.txt", b"ok"), ("../escaped.txt", b"pwned")]);
    let dest = t.path().join("out");
    fs::create_dir_all(&dest).unwrap();
    let r = download::extract(&arc, ArchiveKind::Zip, &dest);
    assert!(
        !t.path().join("escaped.txt").exists(),
        "nothing written outside dest"
    );
    assert!(r.is_err(), "traversal entry must be rejected");
}

#[test]
fn extract_corrupt_archive_is_err() {
    let t = tempfile::tempdir().unwrap();
    let arc = t.path().join("bad.tar.gz");
    fs::write(&arc, b"not an archive").unwrap();
    assert!(download::extract(&arc, ArchiveKind::TarGz, &t.path().join("o1")).is_err());
    let z = t.path().join("bad.zip");
    fs::write(&z, b"not a zip").unwrap();
    assert!(download::extract(&z, ArchiveKind::Zip, &t.path().join("o2")).is_err());
    assert!(download::extract(
        &t.path().join("missing.zip"),
        ArchiveKind::Zip,
        &t.path().join("o3")
    )
    .is_err());
}

// ===========================================================================
// download::download_file
// ===========================================================================

fn no_progress() -> impl Fn(u64, u64) + Send + Sync {
    |_d: u64, _t: u64| {}
}

#[test]
fn download_rejects_non_https() {
    let t = tempfile::tempdir().unwrap();
    let dest = t.path().join("m.gguf");
    let cancel = AtomicBool::new(false);
    let cb = no_progress();
    for url in [
        "http://example.invalid/m.gguf",
        "ftp://example.invalid/m.gguf",
        "file:///etc/passwd",
        "example.invalid/m.gguf",
        "",
    ] {
        let r = tauri::async_runtime::block_on(download::download_file(
            url,
            &dest,
            3,
            &"0".repeat(64),
            &cancel,
            &cb,
        ));
        assert!(r.is_err(), "{url:?} must be rejected");
        assert!(!dest.exists());
    }
}

/// How the stub server answers.
#[derive(Clone, Copy, PartialEq)]
enum RangeMode {
    /// 206 + Content-Range for `Range: bytes=N-`.
    Honor,
    /// Always 200 with the full body.
    Ignore,
}

/// A local HTTP/1.1 stub on 127.0.0.1. Serves `body` for any GET; records the Range headers.
struct Stub {
    url: String,
    ranges: Arc<Mutex<Vec<Option<String>>>>,
}

fn stub_server(body: Vec<u8>, mode: RangeMode, max_conns: usize) -> Stub {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let ranges = Arc::new(Mutex::new(Vec::new()));
    let rec = ranges.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming().take(max_conns) {
            let Ok(mut s) = stream else { continue };
            let mut buf = Vec::new();
            let mut chunk = [0u8; 1024];
            while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                match s.read(&mut chunk) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => buf.extend_from_slice(&chunk[..n]),
                }
            }
            let req = String::from_utf8_lossy(&buf).to_string();
            let range = req
                .lines()
                .find(|l| l.to_ascii_lowercase().starts_with("range:"))
                .map(|l| l[6..].trim().to_string());
            rec.lock().unwrap().push(range.clone());
            let start = match (mode, &range) {
                (RangeMode::Honor, Some(r)) => r
                    .trim_start_matches("bytes=")
                    .trim_end_matches('-')
                    .parse::<usize>()
                    .unwrap_or(0)
                    .min(body.len()),
                _ => 0,
            };
            let head = if start > 0 {
                format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {}-{}/{}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n",
                    body.len() - start,
                    start,
                    body.len() - 1,
                    body.len()
                )
            } else {
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: application/octet-stream\r\nConnection: close\r\n\r\n",
                    body.len()
                )
            };
            let _ = s.write_all(head.as_bytes());
            let _ = s.write_all(&body[start..]);
            let _ = s.flush();
        }
    });
    Stub {
        url: format!("http://127.0.0.1:{port}/model.gguf"),
        ranges,
    }
}

fn body_and_sha(len: usize) -> (Vec<u8>, String) {
    let body: Vec<u8> = (0..len).map(|i| (i * 31 % 251) as u8).collect();
    let t = tempfile::tempdir().unwrap();
    let f = t.path().join("b");
    fs::write(&f, &body).unwrap();
    let sha = download::sha256_file(&f).unwrap();
    (body, sha)
}

fn part_of(dest: &std::path::Path) -> std::path::PathBuf {
    let mut s = dest.as_os_str().to_owned();
    s.push(".part");
    std::path::PathBuf::from(s)
}

// The stub is plain HTTP on loopback, but the contract says download_file accepts only
// https:// URLs. These transfer tests are #[ignore]d until backend exposes a testable inner
// transfer fn (or allows http://127.0.0.1 under cfg(test)); then point them at it and drop
// the #[ignore]. `download_rejects_non_https` covers the URL rule today.

#[test]
fn download_full_and_verified() {
    let (body, sha) = body_and_sha(300_000);
    let stub = stub_server(body.clone(), RangeMode::Honor, 4);
    let t = tempfile::tempdir().unwrap();
    let dest = t.path().join("model.gguf");
    let cancel = AtomicBool::new(false);
    let calls = Arc::new(Mutex::new(Vec::<(u64, u64)>::new()));
    let c2 = calls.clone();
    let cb = move |d: u64, tot: u64| c2.lock().unwrap().push((d, tot));
    tauri::async_runtime::block_on(download::download_file(
        &stub.url,
        &dest,
        body.len() as u64,
        &sha,
        &cancel,
        &cb,
    ))
    .unwrap();
    assert_eq!(fs::read(&dest).unwrap(), body);
    assert!(!part_of(&dest).exists(), ".part renamed away");
    assert_eq!(
        stub.ranges.lock().unwrap().as_slice(),
        &[None],
        "fresh download sends no Range"
    );
    let calls = calls.lock().unwrap();
    assert!(
        calls.windows(2).all(|w| w[0].0 <= w[1].0),
        "progress is monotonic"
    );
    assert!(calls
        .iter()
        .all(|(d, tot)| d <= tot && *tot == body.len() as u64));
}

#[test]
fn download_resumes_with_range_206() {
    let (body, sha) = body_and_sha(200_000);
    let stub = stub_server(body.clone(), RangeMode::Honor, 4);
    let t = tempfile::tempdir().unwrap();
    let dest = t.path().join("model.gguf");
    fs::write(part_of(&dest), &body[..75_000]).unwrap();
    let cancel = AtomicBool::new(false);
    let cb = no_progress();
    tauri::async_runtime::block_on(download::download_file(
        &stub.url,
        &dest,
        body.len() as u64,
        &sha,
        &cancel,
        &cb,
    ))
    .unwrap();
    assert_eq!(fs::read(&dest).unwrap(), body);
    assert!(!part_of(&dest).exists());
    assert_eq!(
        stub.ranges.lock().unwrap().as_slice(),
        &[Some("bytes=75000-".to_string())]
    );
}

#[test]
fn download_restarts_when_server_ignores_range() {
    let (body, sha) = body_and_sha(150_000);
    let stub = stub_server(body.clone(), RangeMode::Ignore, 4);
    let t = tempfile::tempdir().unwrap();
    let dest = t.path().join("model.gguf");
    // Stale partial bytes that do not match the body: a naive append would corrupt the file.
    fs::write(part_of(&dest), vec![0xEEu8; 40_000]).unwrap();
    let cancel = AtomicBool::new(false);
    let cb = no_progress();
    tauri::async_runtime::block_on(download::download_file(
        &stub.url,
        &dest,
        body.len() as u64,
        &sha,
        &cancel,
        &cb,
    ))
    .unwrap();
    assert_eq!(fs::read(&dest).unwrap(), body, "200 reply restarts from 0");
    assert_eq!(
        stub.ranges.lock().unwrap()[0].as_deref(),
        Some("bytes=40000-")
    );
}

#[test]
fn download_sha_mismatch_deletes_part() {
    let (body, _sha) = body_and_sha(50_000);
    let stub = stub_server(body.clone(), RangeMode::Honor, 4);
    let t = tempfile::tempdir().unwrap();
    let dest = t.path().join("model.gguf");
    let cancel = AtomicBool::new(false);
    let cb = no_progress();
    let wrong = "a".repeat(64);
    let r = tauri::async_runtime::block_on(download::download_file(
        &stub.url,
        &dest,
        body.len() as u64,
        &wrong,
        &cancel,
        &cb,
    ));
    assert!(r.is_err());
    assert!(!dest.exists(), "unverified file never lands at dest");
    assert!(!part_of(&dest).exists(), "bad .part removed");
}

#[test]
fn download_size_mismatch_is_err() {
    let (body, sha) = body_and_sha(50_000);
    let stub = stub_server(body.clone(), RangeMode::Honor, 4);
    let t = tempfile::tempdir().unwrap();
    let dest = t.path().join("model.gguf");
    let cancel = AtomicBool::new(false);
    let cb = no_progress();
    let r = tauri::async_runtime::block_on(download::download_file(
        &stub.url,
        &dest,
        body.len() as u64 + 10,
        &sha,
        &cancel,
        &cb,
    ));
    assert!(r.is_err());
    assert!(!dest.exists());
}

#[test]
fn download_cancel_keeps_part() {
    let (body, sha) = body_and_sha(500_000);
    let stub = stub_server(body.clone(), RangeMode::Honor, 4);
    let t = tempfile::tempdir().unwrap();
    let dest = t.path().join("model.gguf");
    fs::write(part_of(&dest), &body[..10_000]).unwrap();
    let cancel = AtomicBool::new(true);
    let cb = no_progress();
    let r = tauri::async_runtime::block_on(download::download_file(
        &stub.url,
        &dest,
        body.len() as u64,
        &sha,
        &cancel,
        &cb,
    ));
    let e = r.unwrap_err().to_string();
    assert!(e.contains("cancelled"), "{e}");
    assert!(
        part_of(&dest).exists(),
        ".part kept so the next download resumes"
    );
    assert!(
        fs::metadata(part_of(&dest)).unwrap().len() >= 10_000,
        "existing bytes kept"
    );
    assert!(!dest.exists());
    // Resume after cancel completes and verifies.
    cancel.store(false, Ordering::SeqCst);
    tauri::async_runtime::block_on(download::download_file(
        &stub.url,
        &dest,
        body.len() as u64,
        &sha,
        &cancel,
        &cb,
    ))
    .unwrap();
    assert_eq!(fs::read(&dest).unwrap(), body);
}

#[test]
fn download_refuses_when_disk_too_small() {
    let stub = stub_server(vec![0u8; 10], RangeMode::Honor, 4);
    let t = tempfile::tempdir().unwrap();
    let dest = t.path().join("model.gguf");
    let cancel = AtomicBool::new(false);
    let cb = no_progress();
    // 1 EB cannot fit on any test machine.
    let r = tauri::async_runtime::block_on(download::download_file(
        &stub.url,
        &dest,
        1u64 << 60,
        &"0".repeat(64),
        &cancel,
        &cb,
    ));
    assert!(r.is_err());
    assert!(
        stub.ranges.lock().unwrap().is_empty(),
        "refused before any request"
    );
    assert!(!dest.exists());
}

// ===========================================================================
// settings: Paper Intelligence block
// ===========================================================================

fn full_pi() -> PaperIntelligenceSettings {
    let c = ceil(7.5, 5, true, 8.0, CeilingMode::Balanced);
    PaperIntelligenceSettings {
        enabled: true,
        mode: CeilingMode::Eco,
        setup_ceiling: Some(c.clone()),
        ceiling: Some(ceil(4.5, 2, false, 4.0, CeilingMode::Eco)),
        hardware_fingerprint: Some(HardwareFingerprint {
            hash: "ab".repeat(32),
            total_ram_gb: 16.0,
            physical_cores: 10,
            gpu_kind: GpuKind::AppleMetal,
        }),
        setup_complete: true,
        generator_model_id: Some(Q4.into()),
        embedder_model_id: Some(EMB.into()),
        runtime_id: Some("llama-b13090-macos-arm64".into()),
        calibration: Some(Calibration {
            model_id: Q4.into(),
            tokens_per_second: 24.5,
            prompt_tokens_per_second: 300.0,
            peak_ram_gb: 3.2,
            plan: RuntimePlan {
                ctx_size: 4096,
                threads: 5,
                gpu_layers: 999,
                batch_size: 512,
                parallel: 1,
            },
            measured_at: "2026-12-09T10:00:00Z".into(),
        }),
        auto_download_declined: false,
    }
}

#[test]
fn settings_without_paper_intelligence_parse_with_defaults() {
    let old = r#"{
        "libraryPath": "/Users/me/Research",
        "recentLibraries": ["/Users/me/Research"],
        "theme": "dark",
        "crossrefEmail": "",
        "compileOnSave": true,
        "editorFontSize": 14,
        "vimMode": false
    }"#;
    let s: crate::settings::Settings = serde_json::from_str(old).unwrap();
    assert_eq!(s.theme, "dark");
    assert_eq!(s.library_path.as_deref(), Some("/Users/me/Research"));
    assert_eq!(s.paper_intelligence, PaperIntelligenceSettings::default());
    assert!(!s.paper_intelligence.enabled);
    assert_eq!(s.paper_intelligence.mode, CeilingMode::Balanced);
    assert!(s.paper_intelligence.setup_ceiling.is_none());
}

#[test]
fn settings_partial_pi_block_parses() {
    let s: crate::settings::Settings =
        serde_json::from_str(r#"{ "paperIntelligence": { "enabled": true } }"#).unwrap();
    assert!(s.paper_intelligence.enabled);
    assert!(!s.paper_intelligence.setup_complete);
    assert_eq!(s.paper_intelligence.mode, CeilingMode::Balanced);
}

#[test]
fn settings_round_trip_with_full_pi_block() {
    let s = crate::settings::Settings {
        paper_intelligence: full_pi(),
        ..Default::default()
    };
    let json = serde_json::to_string_pretty(&s).unwrap();
    for key in [
        "\"paperIntelligence\"",
        "\"setupCeiling\"",
        "\"ramGb\"",
        "\"hardwareFingerprint\"",
        "\"gpuKind\": \"appleMetal\"",
        "\"generatorModelId\"",
        "\"tokensPerSecond\"",
        "\"ctxSize\"",
        "\"setupComplete\"",
        "\"runtimeId\"",
    ] {
        assert!(json.contains(key), "missing {key} in {json}");
    }
    let back: crate::settings::Settings = serde_json::from_str(&json).unwrap();
    assert_eq!(back.paper_intelligence, full_pi());
}

#[test]
fn pi_settings_tolerate_unknown_future_fields() {
    let mut v = serde_json::to_value(full_pi()).unwrap();
    v["cloud"] = serde_json::json!({ "enabled": false, "provider": "someCloud", "quotaUsed": 0 });
    v["somethingElse"] = serde_json::json!([1, 2, 3]);
    let pi: PaperIntelligenceSettings = serde_json::from_value(v).unwrap();
    assert_eq!(pi, full_pi());
    // And nested inside Settings.
    let mut sv = serde_json::to_value(crate::settings::Settings::default()).unwrap();
    sv["paperIntelligence"]["cloud"] = serde_json::json!({ "enabled": true });
    let s: crate::settings::Settings = serde_json::from_value(sv).unwrap();
    assert_eq!(s.paper_intelligence, PaperIntelligenceSettings::default());
}

#[test]
fn merged_from_ui_keeps_owned_fields() {
    use crate::settings::Settings;
    let stored = Settings {
        library_path: Some("/lib/a".into()),
        recent_libraries: vec!["/lib/a".into(), "/lib/b".into()],
        theme: "light".into(),
        paper_intelligence: full_pi(),
        ..Default::default()
    };
    // The Settings page sends stale/empty values for the fields it does not own.
    let incoming = Settings {
        library_path: None,
        recent_libraries: vec![],
        theme: "dark".into(),
        crossref_email: "me@example.org".into(),
        compile_on_save: false,
        editor_font_size: 18,
        vim_mode: true,
        paper_intelligence: PaperIntelligenceSettings::default(),
    };
    let m = stored.merged_from_ui(incoming);
    assert_eq!(m.library_path.as_deref(), Some("/lib/a"));
    assert_eq!(
        m.recent_libraries,
        vec!["/lib/a".to_string(), "/lib/b".to_string()]
    );
    assert_eq!(m.paper_intelligence, full_pi());
    assert_eq!(m.theme, "dark");
    assert_eq!(m.crossref_email, "me@example.org");
    assert!(!m.compile_on_save);
    assert_eq!(m.editor_font_size, 18);
    assert!(m.vim_mode);
}

// ===========================================================================
// §16.5: platformSupported, no probing while off, assistant_enable
// ===========================================================================

#[test]
fn platform_supported_from_os_arch_only() {
    let c = cat();
    assert!(service::platform_supported(&c, "macos", "aarch64"));
    assert!(service::platform_supported(&c, "macos", "x86_64"), "Intel Mac");
    assert!(service::platform_supported(&c, "windows", "x86_64"));
    assert!(service::platform_supported(&c, "windows", "aarch64"), "Windows ARM");
    assert!(service::platform_supported(&c, "linux", "x86_64"));
    assert!(service::platform_supported(&c, "linux", "aarch64"));
    assert!(!service::platform_supported(&c, "freebsd", "x86_64"));
    assert!(!service::platform_supported(&c, "windows", "x86"));
}

#[test]
fn status_does_not_probe_hardware_when_off() {
    let pi = PaperIntelligenceSettings { enabled: false, ..full_pi() };
    let probed = AtomicBool::new(false);
    let s = tauri::async_runtime::block_on(service::status_with(pi, None, || {
        probed.store(true, Ordering::SeqCst);
        async { Ok(mac16()) }
    }))
    .unwrap();
    assert!(!probed.load(Ordering::SeqCst), "profile must not be requested while off");
    assert_eq!(s.state, AssistantState::Off);
    assert_eq!(s.safe_mode_reason, None);
    assert!(!s.enabled);
    assert_eq!(
        s.platform_supported,
        service::platform_supported(&cat(), std::env::consts::OS, std::env::consts::ARCH)
    );
    assert_eq!(s.policy_version, POLICY_VERSION);
}

#[test]
fn status_probes_when_enabled() {
    let pi = PaperIntelligenceSettings { setup_complete: false, ..full_pi() };
    let probed = AtomicBool::new(false);
    let s = tauri::async_runtime::block_on(service::status_with(pi, None, || {
        probed.store(true, Ordering::SeqCst);
        async { Ok(mac16()) }
    }))
    .unwrap();
    assert!(probed.load(Ordering::SeqCst));
    assert_ne!(s.state, AssistantState::Off);
}

#[test]
fn enable_keeps_setup_models_and_calibration() {
    let mut pi = PaperIntelligenceSettings { enabled: false, ..full_pi() };
    service::apply_enable(&mut pi);
    assert!(pi.enabled);
    assert_eq!(pi, full_pi(), "only `enabled` changes");
}

#[test]
fn propose_mac_intel_with_discrete_gpu_stays_cpu_only() {
    let intel_mbp = profile(
        "macos",
        "x86_64",
        16.0,
        8,
        discrete(Some(8.0)),
        100.0,
        DeviceClass::MacIntel,
    );
    for m in [CeilingMode::Eco, CeilingMode::Balanced, CeilingMode::Performance] {
        assert!(!ceiling::propose(&intel_mbp, m).ceiling.gpu, "{m:?}");
    }
}

#[test]
fn plan_for_device_optimizes_vram_threads_and_platform() {
    let c = cat();

    // 12 GB VRAM RTX 5070 + 32 GB RAM running 14B in Performance: full GPU offload, threads capped at 8.
    let rtx5070 = profile(
        "windows",
        "x86_64",
        31.1,
        12,
        discrete(Some(11.7)),
        113.0,
        DeviceClass::WindowsGpu,
    );
    let perf = ceiling::propose(&rtx5070, CeilingMode::Performance).ceiling;
    let p14 = runtime::plan_for_device(model(&c, Q14), &perf, &rtx5070);
    assert_eq!(p14.gpu_layers, 999);
    assert_eq!(p14.threads, 8);
    assert!(p14.threads <= perf.threads);

    // 4 GB VRAM GTX 1650 manually running 8B (6 GB RAM req): safe partial offload instead of 999.
    let gtx1650 = profile(
        "windows",
        "x86_64",
        16.0,
        8,
        discrete(Some(4.0)),
        100.0,
        DeviceClass::WindowsGpu,
    );
    let bal = ceiling::propose(&gtx1650, CeilingMode::Balanced).ceiling;
    let p8 = runtime::plan_for_device(model(&c, Q8), &bal, &gtx1650);
    assert!((1..=36).contains(&p8.gpu_layers), "partial offload: {}", p8.gpu_layers);

    // Tiny 1.5 GB discrete GPU running 8B: falls back to CPU-only (0 layers).
    let tiny_gpu = profile(
        "windows",
        "x86_64",
        16.0,
        8,
        discrete(Some(1.5)),
        100.0,
        DeviceClass::WindowsGpu,
    );
    assert_eq!(runtime::plan_for_device(model(&c, Q8), &bal, &tiny_gpu).gpu_layers, 0);

    // Intel Mac always stays CPU-only.
    let intel_mac = profile("macos", "x86_64", 16.0, 8, discrete(Some(8.0)), 100.0, DeviceClass::MacIntel);
    assert_eq!(runtime::plan_for_device(model(&c, Q4), &bal, &intel_mac).gpu_layers, 0);

    // 32-core CPU workstation caps CPU threads at 16 to avoid memory-bandwidth contention.
    let cpu32 = profile("windows", "x86_64", 64.0, 32, no_gpu(), 500.0, DeviceClass::WindowsCpu);
    let perf32 = ceiling::propose(&cpu32, CeilingMode::Performance).ceiling;
    let p_cpu = runtime::plan_for_device(model(&c, Q4), &perf32, &cpu32);
    assert_eq!(p_cpu.gpu_layers, 0);
    assert_eq!(p_cpu.threads, 16);
}

#[test]
fn transient_download_error_classification() {
    assert!(service::is_transient_download_error("The download of model.gguf was interrupted (reset)."));
    assert!(service::is_transient_download_error("The download of model.gguf ended early."));
    assert!(service::is_transient_download_error("Couldn't reach the download server for x: timeout"));
    assert!(service::is_transient_download_error("Download of x failed (HTTP 503)."));
    assert!(service::is_transient_download_error("Download of x failed (HTTP 429)."));
    assert!(!service::is_transient_download_error("cancelled"));
    assert!(!service::is_transient_download_error("x failed its integrity check (SHA-256 mismatch)"));
    assert!(!service::is_transient_download_error("Not enough free disk space for x"));
    assert!(!service::is_transient_download_error("Download of x failed (HTTP 404)."));
}
