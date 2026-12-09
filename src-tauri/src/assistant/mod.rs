//! M10 Paper Intelligence — opt-in, local-only assistant (contract: docs/contracts/m10-paper-intelligence.md).
//!
//! Phase 1 (this module today): device analysis, resource ceiling, bundled catalog + picker,
//! verified downloads (models and the llama.cpp runtime), single-pass calibration, status.
//!
//! The function signatures below are the frozen Phase 1 contract (§16). `backend-dev` fills
//! in the bodies; `test-engineer` writes `tests.rs` against them. Pure functions take all
//! inputs as arguments so they can be tested without hardware, network or a model.
#![allow(dead_code)] // contract stubs; remove once wired up

pub mod types;
#[cfg(test)]
mod tests;

use crate::error::AppResult;
use std::path::{Path, PathBuf};
use types::*;

/// Version of the strict answer policy (§6). Bumped whenever the policy text changes.
pub const POLICY_VERSION: &str = "pi-policy-1";

/// Minimum generation speed for a model to count as supported after calibration.
pub const MIN_TOKENS_PER_SECOND: f64 = 2.0;

// ---------------------------------------------------------------------------
// paths  (all under the isolated config dir from settings.rs)
// ---------------------------------------------------------------------------
pub mod paths {
    use super::*;
    /// `<config_dir>/paper-intelligence` where `<config_dir>` is the parent of the
    /// isolated settings.json (Dev / Test / PRR_CONFIG_DIR respected).
    pub fn data_dir() -> PathBuf { todo!() }
    /// `data_dir()/models`
    pub fn models_dir() -> PathBuf { todo!() }
    /// `data_dir()/runtime/<runtime_id>`
    pub fn runtime_dir(_runtime_id: &str) -> PathBuf { todo!() }
    /// Recursive size of a directory in bytes (0 if missing).
    pub fn dir_size(_p: &Path) -> u64 { todo!() }
}

// ---------------------------------------------------------------------------
// device
// ---------------------------------------------------------------------------
pub mod device {
    use super::*;
    /// Probe the machine (sysinfo for RAM/cores/disk; Apple Silicon ⇒ GpuKind::AppleMetal;
    /// Windows: best-effort GPU name/VRAM via a hidden PowerShell/WMI query with
    /// CREATE_NO_WINDOW, falling back to Unknown; battery best-effort). Never panics.
    pub fn profile_device() -> DeviceProfile { todo!() }

    /// "macos"+"aarch64" ⇒ AppleSilicon; "windows"+"x86_64" ⇒ WindowsGpu when gpu.kind is
    /// Discrete or Integrated, else WindowsCpu; everything else ⇒ Unsupported.
    pub fn device_class(_os: &str, _arch: &str, _gpu: &GpuInfo) -> DeviceClass { todo!() }

    /// Hex SHA-256 of "os|arch|cpu_brand|round(total_ram_gb)|physical_cores|gpu_name".
    pub fn fingerprint_hash(_p: &DeviceProfile) -> String { todo!() }

    /// True when the device clearly has fewer resources than at setup:
    /// current.total_ram_gb < stored.total_ram_gb * 0.9, OR fewer physical cores,
    /// OR the stored gpu_kind was AppleMetal/Discrete and the current one is not.
    pub fn hardware_downgraded(_stored: &HardwareFingerprint, _current: &HardwareFingerprint) -> bool { todo!() }
}

// ---------------------------------------------------------------------------
// ceiling  (pure)
// ---------------------------------------------------------------------------
pub mod ceiling {
    use super::*;
    /// reserve_gb = max(3.0, total_ram_gb * 0.25)
    /// usable    = max(0, total_ram_gb - reserve_gb)
    /// ram_gb    = floor_to_0.5(usable * f), f = Eco 0.4 | Balanced 0.65 | Performance 1.0
    /// threads   = max(1, p/4) | max(1, p/2) | max(1, p-1)   (p = physical cores, integer division)
    /// gpu       = false | gpu.kind ∈ {AppleMetal, Discrete} | same as Balanced
    /// disk_gb   = max(0, min(free_disk_gb - 5.0, cap)), cap = 4 | 8 | 20, floored to 0.5
    /// is_maximum = mode == Performance; warning only when is_maximum:
    ///   "Your computer may slow down while Paper Intelligence works. {reserve} GB of memory stays reserved for other apps."
    pub fn propose(_profile: &DeviceProfile, _mode: CeilingMode) -> CeilingProposal { todo!() }

    /// Ok when every field of `c` is <= `max` (ram, threads, disk numerically; gpu may only
    /// go true→false). Err(AppError::Msg) naming the first field that exceeds, e.g.
    /// "RAM 8 GB is above the setup maximum of 6 GB".
    pub fn validate_within(_c: &Ceiling, _max: &Ceiling) -> AppResult<()> { todo!() }

    /// "Reset to safe defaults": propose(profile, Eco).ceiling, then each field clamped to `max`.
    pub fn safe_defaults(_profile: &DeviceProfile, _max: &Ceiling) -> Ceiling { todo!() }
}

// ---------------------------------------------------------------------------
// quality  (pure)
// ---------------------------------------------------------------------------
pub mod quality {
    use super::*;
    /// basis = Benchmarks when inputs.benchmark_score is Some: label from benchmark_thresholds
    /// [Good, Better, Best] (score >= threshold). Otherwise SizeOnly: effective =
    /// params_b × quant_factors[quant] (unknown quant ⇒ 0.9), label from size_thresholds_b.
    /// Below the first threshold ⇒ Basic. sources/params_b/quant copied from inputs.
    pub fn estimate(_inputs: &QualityInputs, _rubric: &QualityRubric) -> QualityEstimate { todo!() }
}

// ---------------------------------------------------------------------------
// catalog  (pure except load_bundled)
// ---------------------------------------------------------------------------
pub mod catalog {
    use super::*;
    /// Parse `catalog.json` embedded with include_str!. Err if malformed.
    pub fn load_bundled() -> AppResult<Catalog> { todo!() }

    /// Runtime whose platform == "{os}-{arch}" (e.g. "macos-aarch64"), if any.
    pub fn runtime_for<'a>(_c: &'a Catalog, _os: &str, _arch: &str) -> Option<&'a CatalogRuntime> { todo!() }

    /// Whether `m` may be downloaded/used under `ceiling` on `profile`. Checks in order,
    /// returning the first failure as the exact reason:
    /// 1. device_class Unsupported ⇒ "Paper Intelligence isn't available on this platform yet."
    /// 2. requirements.ram_gb > ceiling.ram_gb ⇒ "Needs about {ram} GB RAM; your ceiling is {ceiling} GB."
    /// 3. requirements.vram_gb is Some and (!ceiling.gpu or vram unknown/too small) ⇒ "Needs a GPU with enough free memory."
    /// 4. requirements.disk_gb > ceiling.disk_gb ⇒ "Needs about {disk} GB disk; your ceiling is {ceiling} GB."
    /// 5. requirements.disk_gb > profile.free_disk_gb ⇒ "Needs about {disk} GB free disk; {free} GB is free."
    /// Numbers formatted with at most one decimal, trailing ".0" dropped (6.0 ⇒ "6", 3.5 ⇒ "3.5").
    pub fn support(_m: &CatalogModel, _ceiling: &Ceiling, _profile: &DeviceProfile) -> ModelSupport { todo!() }

    /// Build the picker list (see `ModelList` docs for ordering and recommended_id).
    /// `installed_files` = file names present (and verified) in models_dir; `runtime_installed`
    /// and the default embedder's presence feed `download_bytes`. `calibration` replaces the
    /// speed estimate of its model with a measured one.
    pub fn model_list(
        _c: &Catalog,
        _ceiling: &Ceiling,
        _profile: &DeviceProfile,
        _installed_files: &[String],
        _runtime_installed: bool,
        _calibration: Option<&Calibration>,
    ) -> ModelList { todo!() }

    /// Largest supported generator strictly smaller (by params_b) than `model_id`.
    pub fn next_smaller_supported(
        _c: &Catalog, _model_id: &str, _ceiling: &Ceiling, _profile: &DeviceProfile,
    ) -> Option<String> { todo!() }
}

// ---------------------------------------------------------------------------
// download
// ---------------------------------------------------------------------------
pub mod download {
    use super::*;
    use std::sync::atomic::AtomicBool;

    /// Download `url` to `dest`, resumable and verified:
    /// - writes to `dest` + ".part"; if it exists, resumes with `Range: bytes=<len>-`
    ///   (a 200 reply instead of 206 restarts from 0);
    /// - refuses to start when expected_size - already_downloaded > free disk;
    /// - calls `on_progress(done, total)` at most ~10×/s;
    /// - checks `cancel` between chunks ⇒ Err(AppError::Msg("cancelled")) and KEEPS the .part;
    /// - on completion verifies size and SHA-256 (lowercase hex); mismatch ⇒ deletes .part, Err;
    /// - then renames .part → dest.
    /// Only `https://` URLs are accepted. Redirects are followed.
    pub async fn download_file(
        _url: &str,
        _dest: &Path,
        _expected_size: u64,
        _expected_sha256: &str,
        _cancel: &AtomicBool,
        _on_progress: &(dyn Fn(u64, u64) + Send + Sync),
    ) -> AppResult<()> { todo!() }

    /// Lowercase hex SHA-256 of a file (streamed).
    pub fn sha256_file(_p: &Path) -> AppResult<String> { todo!() }

    /// Extract a runtime archive into `dest_dir` (tar.gz incl. symlinks, or zip). Rejects
    /// entries that escape dest_dir. On Unix, sets 0o755 on the server binary.
    pub fn extract(_archive: &Path, _kind: ArchiveKind, _dest_dir: &Path) -> AppResult<()> { todo!() }
}

// ---------------------------------------------------------------------------
// runtime  (llama-server sidecar)
// ---------------------------------------------------------------------------
pub mod runtime {
    use super::*;
    /// Find llama-server, in order: env `PRR_LLAMA_SERVER` (file must exist), the installed
    /// runtime `paths::runtime_dir(id)/server_rel_path`, then `llama-server[.exe]` on PATH.
    pub fn server_path(_installed: Option<&CatalogRuntime>) -> Option<PathBuf> { todo!() }

    /// Pure. ctx_size = 4096, reduced to 2048 when model.requirements.ram_gb + 0.5 > ceiling.ram_gb,
    /// never above model.max_context. threads = ceiling.threads. gpu_layers = 999 if ceiling.gpu
    /// else 0. batch_size = 512 (256 when ctx_size == 2048). parallel = 1.
    pub fn plan(_model: &CatalogModel, _ceiling: &Ceiling) -> RuntimePlan { todo!() }

    /// Command-line args for llama-server from a plan:
    /// ["--model", <path>, "--host", "127.0.0.1", "--port", <port>, "--ctx-size", N,
    ///  "--threads", N, "--n-gpu-layers", N, "--batch-size", N, "--parallel", "1",
    ///  "--api-key", <key>, "--no-webui"] (+ "--embedding" when `embedding`).
    pub fn server_args(_model_path: &Path, _plan: &RuntimePlan, _port: u16, _api_key: &str, _embedding: bool) -> Vec<String> { todo!() }
}
