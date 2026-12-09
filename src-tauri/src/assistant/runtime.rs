//! llama-server sidecar: lookup, plan and arguments.
use super::*;

const SERVER_EXE: &str = if cfg!(windows) { "llama-server.exe" } else { "llama-server" };

/// Path of the server binary inside an installed runtime (may not exist).
pub(crate) fn installed_server_path(rt: &CatalogRuntime) -> PathBuf {
    let mut p = paths::runtime_dir(&rt.id);
    for part in rt.server_rel_path.split('/').filter(|s| !s.is_empty()) {
        p.push(part);
    }
    p
}

/// `PRR_LLAMA_SERVER` developer override, when it points at an existing file.
/// Honoured in debug builds only (§16.5).
pub(crate) fn env_override() -> Option<PathBuf> {
    if !cfg!(debug_assertions) {
        return None;
    }
    std::env::var_os("PRR_LLAMA_SERVER")
        .map(PathBuf::from)
        .filter(|p| p.is_file())
}

/// Find llama-server, in order: env `PRR_LLAMA_SERVER` (debug builds only; file must exist), the installed
/// runtime `paths::runtime_dir(id)/server_rel_path`, then `llama-server[.exe]` on PATH.
pub fn server_path(installed: Option<&CatalogRuntime>) -> Option<PathBuf> {
    if let Some(p) = env_override() {
        return Some(p);
    }
    if let Some(p) = installed.map(installed_server_path).filter(|p| p.is_file()) {
        return Some(p);
    }
    std::env::var_os("PATH").and_then(|paths| {
        std::env::split_paths(&paths)
            .map(|d| d.join(SERVER_EXE))
            .find(|p| p.is_file())
    })
}

/// Pure. ctx_size = 4096, reduced to 2048 when model.requirements.ram_gb + 0.5 > ceiling.ram_gb,
/// never above model.max_context. threads = ceiling.threads. gpu_layers = 999 if ceiling.gpu
/// else 0. batch_size = 512 (256 when ctx_size == 2048). parallel = 1.
pub fn plan(model: &CatalogModel, ceiling: &Ceiling) -> RuntimePlan {
    let mut ctx_size: u32 = 4096;
    if model.requirements.ram_gb + 0.5 > ceiling.ram_gb {
        ctx_size = 2048;
    }
    ctx_size = ctx_size.min(model.max_context);
    RuntimePlan {
        ctx_size,
        threads: ceiling.threads,
        gpu_layers: if ceiling.gpu { 999 } else { 0 },
        batch_size: if ctx_size == 2048 { 256 } else { 512 },
        parallel: 1,
    }
}

/// Hardware-aware runtime plan derived from `plan(model, ceiling)` and `profile`:
/// - Never exceeds `ceiling.threads` or enables GPU when `ceiling.gpu` is false.
/// - On discrete GPUs with known VRAM smaller than the model, computes a safe partial
///   layer offload instead of blindly requesting 999 layers (preventing Vulkan OOM / paging).
/// - On Intel Macs (CPU-only runtime), always uses `gpu_layers = 0`.
/// - Caps worker threads at 8 when GPU-offloaded and 16 on CPU to avoid contention and
///   memory-bandwidth saturation on high-core-count workstations.
pub fn plan_for_device(model: &CatalogModel, ceiling: &Ceiling, profile: &DeviceProfile) -> RuntimePlan {
    let mut p = plan(model, ceiling);
    // On tight memory ceilings (e.g. 4 GB RAM machines running the 0.6B starter model),
    // cap context and batch size so KV-cache + scratch buffers stay well below 1 GB RSS.
    if ceiling.ram_gb <= 1.5 {
        p.ctx_size = p.ctx_size.min(1024);
        p.batch_size = p.batch_size.min(128);
    }
    if !ceiling.gpu || profile.device_class == DeviceClass::MacIntel {
        p.gpu_layers = 0;
        p.threads = p.threads.clamp(1, 16);
        return p;
    }
    match profile.gpu.kind {
        GpuKind::AppleMetal => {
            p.gpu_layers = 999;
            p.threads = p.threads.clamp(1, 8);
        }
        GpuKind::Discrete => {
            if let Some(vram) = profile.gpu.vram_gb.filter(|v| *v > 0.0 && v.is_finite()) {
                if model.requirements.ram_gb <= vram * 0.95 {
                    p.gpu_layers = 999;
                    p.threads = p.threads.clamp(1, 8);
                } else if vram < 2.0 {
                    p.gpu_layers = 0;
                    p.threads = p.threads.clamp(1, 16);
                } else {
                    let frac = (vram * 0.80 / model.requirements.ram_gb).clamp(0.0, 1.0);
                    p.gpu_layers = (frac * 32.0).floor().clamp(1.0, 36.0) as u32;
                    p.threads = p.threads.clamp(1, 12);
                }
            } else {
                p.gpu_layers = 999;
                p.threads = p.threads.clamp(1, 8);
            }
        }
        _ => {
            p.gpu_layers = 0;
            p.threads = p.threads.clamp(1, 16);
        }
    }
    p
}

/// Command-line args for llama-server from a plan:
/// ["--model", <path>, "--host", "127.0.0.1", "--port", <port>, "--ctx-size", N,
///  "--threads", N, "--n-gpu-layers", N, "--batch-size", N, "--parallel", "1",
///  "--api-key", <key>, "--no-webui"] (+ "--embedding" when `embedding`).
pub fn server_args(model_path: &Path, plan: &RuntimePlan, port: u16, api_key: &str, embedding: bool) -> Vec<String> {
    let mut args = vec![
        "--model".to_string(),
        model_path.to_string_lossy().into_owned(),
        "--host".into(),
        "127.0.0.1".into(),
        "--port".into(),
        port.to_string(),
        "--ctx-size".into(),
        plan.ctx_size.to_string(),
        "--threads".into(),
        plan.threads.to_string(),
        "--n-gpu-layers".into(),
        plan.gpu_layers.to_string(),
        "--batch-size".into(),
        plan.batch_size.to_string(),
        "--parallel".into(),
        "1".into(),
        "--api-key".into(),
        api_key.to_string(),
        "--no-webui".into(),
    ];
    if embedding {
        args.push("--embedding".into());
    }
    args
}
