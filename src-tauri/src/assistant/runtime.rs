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
