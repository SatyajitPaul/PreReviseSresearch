//! App-side orchestration for the assistant_* commands: runtime state (jobs, cached device
//! profile, the llama-server slot), status derivation, download and calibration jobs.
//!
//! Locking rule: the settings mutex is only held for lock → clone/mutate+save → unlock, never
//! across an await or slow I/O. The library mutex is never touched.
use super::*;
use crate::commands::AppState;
use std::process::Child;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub const EVENT_PROGRESS: &str = "assistant://progress";
pub const EVENT_STATE: &str = "assistant://state";

struct ActiveJob {
    progress: JobProgress,
    cancel: Arc<AtomicBool>,
}

struct Shared {
    job: Mutex<Option<ActiveJob>>,
    profile: Mutex<Option<DeviceProfile>>,
    server: Arc<Mutex<Option<Child>>>,
    pool: provider::LocalServerPool,
    counter: AtomicU64,
}

impl Default for Shared {
    fn default() -> Self {
        let server = Arc::new(Mutex::new(None));
        let pool = provider::LocalServerPool::new(server.clone());
        Self {
            job: Mutex::new(None),
            profile: Mutex::new(None),
            server,
            pool,
            counter: AtomicU64::new(0),
        }
    }
}

/// Managed Tauri state (`app.manage(AssistantRuntime::default())`). Cheap to clone.
#[derive(Clone, Default)]
pub struct AssistantRuntime(Arc<Shared>);

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn join_err(e: impl std::fmt::Display) -> AppError {
    AppError::msg(e.to_string())
}

impl AssistantRuntime {
    /// Cancel any job and kill any llama-server (app exit, disable).
    pub fn shutdown(&self) {
        self.cancel_active();
        self.0.pool.stop();
    }

    fn cancel_active(&self) {
        if let Some(j) = lock(&self.0.job).as_ref() {
            j.cancel.store(true, Ordering::Relaxed);
        }
    }

    pub fn active_progress(&self) -> Option<JobProgress> {
        lock(&self.0.job).as_ref().map(|j| j.progress.clone())
    }

    /// Cancel the job with this id (unknown ids are ignored: the job already ended).
    pub fn cancel_job(&self, job_id: &str) {
        if let Some(j) = lock(&self.0.job).as_ref().filter(|j| j.progress.job_id == job_id) {
            j.cancel.store(true, Ordering::Relaxed);
        }
    }

    fn new_job_id(&self, kind: &str) -> String {
        let n = self.0.counter.fetch_add(1, Ordering::Relaxed);
        let ms = chrono::Utc::now().timestamp_millis();
        format!("{kind}-{ms}-{n}")
    }

    /// Register a job; Err if another one is running (returns the running job's progress).
    fn begin_job(&self, progress: JobProgress) -> Result<Arc<AtomicBool>, JobProgress> {
        let mut g = lock(&self.0.job);
        if let Some(j) = g.as_ref() {
            return Err(j.progress.clone());
        }
        let cancel = Arc::new(AtomicBool::new(false));
        *g = Some(ActiveJob { progress, cancel: cancel.clone() });
        Ok(cancel)
    }

    fn update_job(&self, job_id: &str, f: impl FnOnce(&mut JobProgress)) -> Option<JobProgress> {
        let mut g = lock(&self.0.job);
        let j = g.as_mut().filter(|j| j.progress.job_id == job_id)?;
        f(&mut j.progress);
        Some(j.progress.clone())
    }

    fn end_job(&self, job_id: &str) {
        let mut g = lock(&self.0.job);
        if g.as_ref().is_some_and(|j| j.progress.job_id == job_id) {
            *g = None;
        }
    }

    /// Wait (bounded) for the active job to finish after cancelling it.
    async fn cancel_and_wait(&self, max: Duration) {
        self.cancel_active();
        let start = std::time::Instant::now();
        while lock(&self.0.job).is_some() && start.elapsed() < max {
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }

    /// Cached device profile (probed once per app session).
    pub async fn profile(&self) -> AppResult<DeviceProfile> {
        if let Some(p) = lock(&self.0.profile).clone() {
            return Ok(p);
        }
        self.fresh_profile().await
    }

    /// Re-probe the device and update the cache.
    pub async fn fresh_profile(&self) -> AppResult<DeviceProfile> {
        let p = tauri::async_runtime::spawn_blocking(device::profile_device)
            .await
            .map_err(join_err)?;
        *lock(&self.0.profile) = Some(p.clone());
        Ok(p)
    }

    /// Cached profile with the free-disk figure refreshed (downloads change it).
    async fn profile_fresh_disk(&self) -> AppResult<DeviceProfile> {
        let mut p = self.profile().await?;
        let free = tauri::async_runtime::spawn_blocking(|| {
            device::free_disk_bytes(&crate::settings::config_dir())
        })
        .await
        .map_err(join_err)?;
        if let Some(b) = free {
            p.free_disk_gb = b as f64 / DISK_BYTES_PER_GB;
            if let Some(c) = lock(&self.0.profile).as_mut() {
                c.free_disk_gb = p.free_disk_gb;
            }
        }
        Ok(p)
    }

    /// Profile whose `free_disk_gb` also counts the disk Paper Intelligence already uses
    /// (its own files are part of its budget), the same view `derive_state` takes.
    async fn profile_effective_disk(&self) -> AppResult<DeviceProfile> {
        let mut p = self.profile_fresh_disk().await?;
        let used = tauri::async_runtime::spawn_blocking(|| paths::dir_size(&paths::data_dir()))
            .await
            .map_err(join_err)?;
        p.free_disk_gb += used as f64 / DISK_BYTES_PER_GB;
        Ok(p)
    }
}

// ---------------------------------------------------------------------------
// settings helpers
// ---------------------------------------------------------------------------

fn pi_snapshot(app: &AppHandle) -> PaperIntelligenceSettings {
    lock(&app.state::<AppState>().settings).paper_intelligence.clone()
}

fn update_pi<T>(app: &AppHandle, f: impl FnOnce(&mut PaperIntelligenceSettings) -> T) -> AppResult<T> {
    let state = app.state::<AppState>();
    let mut s = lock(&state.settings);
    let out = f(&mut s.paper_intelligence);
    s.save()?;
    Ok(out)
}

fn rt(app: &AppHandle) -> AssistantRuntime {
    app.state::<AssistantRuntime>().inner().clone()
}

// ---------------------------------------------------------------------------
// installed files / runtime
// ---------------------------------------------------------------------------

/// Catalog file names present in models_dir with the expected size (they only get there
/// through a verified rename, so size is enough here).
pub fn installed_files(c: &Catalog) -> Vec<String> {
    let dir = paths::models_dir();
    let mut out: Vec<String> = c
        .models
        .iter()
        .flat_map(|m| m.files.iter())
        .filter(|f| {
            std::fs::metadata(dir.join(&f.file_name)).is_ok_and(|md| md.is_file() && md.len() == f.size_bytes)
        })
        .map(|f| f.file_name.clone())
        .collect();
    out.sort();
    out.dedup();
    out
}

/// The catalog runtime for this build's OS/arch (no hardware probing).
fn platform_runtime(c: &Catalog) -> Option<&CatalogRuntime> {
    catalog::runtime_for(c, std::env::consts::OS, std::env::consts::ARCH)
}

/// §16.5: a runtime exists for `os`/`arch`. Pure, never probes hardware.
pub fn platform_supported(c: &Catalog, os: &str, arch: &str) -> bool {
    catalog::runtime_for(c, os, arch).is_some()
}

/// The platform runtime is extracted (or a developer `PRR_LLAMA_SERVER` override is set).
pub fn runtime_installed(c: &Catalog) -> bool {
    runtime::env_override().is_some()
        || platform_runtime(c).is_some_and(|r| runtime::installed_server_path(r).is_file())
}

// ---------------------------------------------------------------------------
// status
// ---------------------------------------------------------------------------

/// State derivation (§16.2), first match wins. Pure.
pub fn derive_state(
    pi: &PaperIntelligenceSettings,
    profile: &DeviceProfile,
    c: &Catalog,
    installed: &[String],
    disk_used_bytes: u64,
    active: Option<&JobProgress>,
) -> (AssistantState, Option<SafeModeReason>) {
    if !pi.enabled {
        return (AssistantState::Off, None);
    }
    match active.map(|j| j.kind) {
        Some(JobKind::Download) => return (AssistantState::Downloading, None),
        Some(JobKind::Calibrate) => return (AssistantState::Calibrating, None),
        _ => {}
    }
    if profile.device_class == DeviceClass::Unsupported {
        return (AssistantState::SafeMode, Some(SafeModeReason::UnsupportedPlatform));
    }
    // Disk already used by Paper Intelligence counts as available to it.
    let mut budget_profile = profile.clone();
    budget_profile.free_disk_gb += disk_used_bytes as f64 / DISK_BYTES_PER_GB;
    let max = ceiling::propose(&budget_profile, CeilingMode::Performance).ceiling;
    let any_fits = c.models.iter().filter(|m| m.role == ModelRole::Generator).any(|m| {
        if catalog::is_installed(m, installed) {
            catalog::support_installed(m, &max, &budget_profile).supported
        } else {
            catalog::support(m, &max, &budget_profile).supported
        }
    });
    if !any_fits {
        return (AssistantState::SafeMode, Some(SafeModeReason::DeviceBelowMinimum));
    }
    if let Some(fp) = &pi.hardware_fingerprint {
        if device::hardware_downgraded(fp, &profile.fingerprint) {
            return (AssistantState::SafeMode, Some(SafeModeReason::HardwareChanged));
        }
    }
    if !pi.setup_complete {
        return (AssistantState::NeedsSetup, None);
    }
    let (Some(ceiling), Some(gen_id)) = (&pi.ceiling, &pi.generator_model_id) else {
        return (AssistantState::NeedsSetup, None);
    };
    let Some(model) = c.models.iter().find(|m| &m.id == gen_id) else {
        return (AssistantState::NeedsSetup, None);
    };
    if !catalog::is_installed(model, installed) {
        // The model files were removed outside the app: the wizard must download them again.
        return (AssistantState::NeedsSetup, None);
    }
    if !catalog::support_installed(model, ceiling, profile).supported {
        return (AssistantState::SafeMode, Some(SafeModeReason::ModelExceedsCeiling));
    }
    (AssistantState::Ready, None)
}

pub async fn status(app: &AppHandle) -> AppResult<AssistantStatus> {
    let runtime = rt(app);
    let pi = pi_snapshot(app);
    let active = runtime.active_progress();
    status_with(pi, active, || runtime.profile()).await
}

/// Status from a settings snapshot. `get_profile` (hardware probing: sysinfo, pmset,
/// PowerShell) is only called when Paper Intelligence is enabled (§16.5).
pub async fn status_with<F, Fut>(
    pi: PaperIntelligenceSettings,
    active: Option<JobProgress>,
    get_profile: F,
) -> AppResult<AssistantStatus>
where
    F: FnOnce() -> Fut,
    Fut: std::future::Future<Output = AppResult<DeviceProfile>>,
{
    let c = catalog::load_bundled()?;
    let (installed, disk_used, rt_installed) = tauri::async_runtime::spawn_blocking({
        let c = c.clone();
        move || (installed_files(&c), paths::dir_size(&paths::data_dir()), runtime_installed(&c))
    })
    .await
    .map_err(join_err)?;
    let (state, reason) = if pi.enabled {
        let profile = get_profile().await?;
        derive_state(&pi, &profile, &c, &installed, disk_used, active.as_ref())
    } else {
        (AssistantState::Off, None)
    };
    let installed_model_ids = c
        .models
        .iter()
        .filter(|m| catalog::is_installed(m, &installed))
        .map(|m| m.id.clone())
        .collect();
    Ok(AssistantStatus {
        enabled: pi.enabled,
        setup_complete: pi.setup_complete,
        state,
        safe_mode_reason: reason,
        mode: pi.mode,
        ceiling: pi.ceiling,
        setup_ceiling: pi.setup_ceiling,
        generator_model_id: pi.generator_model_id,
        embedder_model_id: pi.embedder_model_id,
        runtime_installed: rt_installed,
        installed_model_ids,
        calibration: pi.calibration,
        active_job: active,
        platform_supported: platform_supported(&c, std::env::consts::OS, std::env::consts::ARCH),
        catalog_version: c.catalog_version,
        policy_version: POLICY_VERSION.to_string(),
        disk_used_bytes: disk_used,
    })
}

/// Compute the status and emit it on `assistant://state`.
pub async fn emit_state(app: &AppHandle) -> AppResult<AssistantStatus> {
    let s = status(app).await?;
    let _ = app.emit(EVENT_STATE, &s);
    Ok(s)
}

// ---------------------------------------------------------------------------
// setup / ceiling
// ---------------------------------------------------------------------------

pub async fn propose_ceiling(app: &AppHandle, mode: CeilingMode) -> AppResult<CeilingProposal> {
    let p = rt(app).profile_effective_disk().await?;
    Ok(ceiling::propose(&p, mode))
}

/// Disk tolerance when validating the setup pick, so free-disk drift between the proposal
/// shown and the click doesn't reject it.
const SETUP_DISK_TOLERANCE_GB: f64 = 0.5;

pub async fn start_setup(app: &AppHandle, c: Ceiling) -> AppResult<AssistantStatus> {
    let profile = rt(app).profile_effective_disk().await?;
    if profile.device_class == DeviceClass::Unsupported {
        return Err(AppError::msg("Paper Intelligence isn't available on this platform yet."));
    }
    let mut max = ceiling::propose(&profile, CeilingMode::Performance).ceiling;
    max.disk_gb += SETUP_DISK_TOLERANCE_GB;
    ceiling::validate_within(&c, &max)?;
    update_pi(app, |pi| {
        pi.enabled = true;
        pi.auto_download_declined = false;
        pi.mode = c.mode;
        pi.setup_ceiling = Some(c.clone());
        pi.ceiling = Some(c);
        pi.hardware_fingerprint = Some(profile.fingerprint.clone());
        pi.setup_complete = false;
    })?;
    emit_state(app).await
}

pub async fn set_ceiling(app: &AppHandle, c: Ceiling) -> AppResult<AssistantStatus> {
    let max = pi_snapshot(app)
        .setup_ceiling
        .ok_or_else(|| AppError::msg("Run Paper Intelligence setup first."))?;
    ceiling::validate_within(&c, &max)?;
    update_pi(app, |pi| {
        pi.mode = c.mode;
        pi.ceiling = Some(c);
    })?;
    emit_state(app).await
}

pub async fn reset_safe_defaults(app: &AppHandle) -> AppResult<AssistantStatus> {
    let max = pi_snapshot(app)
        .setup_ceiling
        .ok_or_else(|| AppError::msg("Run Paper Intelligence setup first."))?;
    let profile = rt(app).profile_effective_disk().await?;
    let c = ceiling::safe_defaults(&profile, &max);
    update_pi(app, |pi| {
        pi.mode = c.mode;
        pi.ceiling = Some(c);
    })?;
    emit_state(app).await
}

pub async fn list_models(app: &AppHandle) -> AppResult<ModelList> {
    let profile = rt(app).profile_fresh_disk().await?;
    let pi = pi_snapshot(app);
    let c = catalog::load_bundled()?;
    let ceiling = pi
        .ceiling
        .clone()
        .unwrap_or_else(|| ceiling::propose(&profile, CeilingMode::Balanced).ceiling);
    let installed = installed_files(&c);
    let rt_installed = runtime_installed(&c);
    Ok(catalog::model_list(&c, &ceiling, &profile, &installed, rt_installed, pi.calibration.as_ref()))
}

/// §16.5: `enabled = true`, keeping setup, models and calibration. A hardware downgrade
/// shows up on the next status as safeMode / hardwareChanged.
pub fn apply_enable(pi: &mut PaperIntelligenceSettings) {
    pi.enabled = true;
    pi.auto_download_declined = false;
}

pub async fn enable(app: &AppHandle) -> AppResult<AssistantStatus> {
    update_pi(app, apply_enable)?;
    emit_state(app).await
}

pub async fn disable(app: &AppHandle) -> AppResult<AssistantStatus> {
    rt(app).shutdown();
    update_pi(app, |pi| {
        pi.enabled = false;
        pi.auto_download_declined = true;
    })?;
    emit_state(app).await
}

fn remove_dir_if_exists(p: &Path) -> AppResult<()> {
    match std::fs::remove_dir_all(p) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(AppError::msg(format!(
            "Couldn't delete {} ({e}). Close anything using it and try again.",
            p.display()
        ))),
    }
}

pub async fn remove_data(app: &AppHandle, scope: RemoveScope) -> AppResult<AssistantStatus> {
    let runtime = rt(app);
    runtime.cancel_and_wait(Duration::from_secs(10)).await;
    runtime.0.pool.stop();
    match scope {
        RemoveScope::Index => {
            let _ = app
                .state::<AppState>()
                .with_lib(index::clear_all_indexes);
        }
        RemoveScope::Models => {
            tauri::async_runtime::spawn_blocking(|| -> AppResult<()> {
                remove_dir_if_exists(&paths::models_dir())?;
                remove_dir_if_exists(&paths::data_dir().join("runtime"))
            })
            .await
            .map_err(join_err)??;
            update_pi(app, |pi| {
                pi.generator_model_id = None;
                pi.embedder_model_id = None;
                pi.runtime_id = None;
                pi.calibration = None;
                pi.setup_complete = false;
            })?;
        }
        RemoveScope::All => {
            let _ = app
                .state::<AppState>()
                .with_lib(index::clear_all_indexes);
            tauri::async_runtime::spawn_blocking(|| remove_dir_if_exists(&paths::data_dir()))
                .await
                .map_err(join_err)??;
            update_pi(app, |pi| {
                *pi = PaperIntelligenceSettings {
                    auto_download_declined: true,
                    ..Default::default()
                };
            })?;
        }
    }
    emit_state(app).await
}

// ---------------------------------------------------------------------------
// download job
// ---------------------------------------------------------------------------

#[derive(Clone)]
enum PartKind {
    Runtime(Box<CatalogRuntime>),
    ModelFile,
}

#[derive(Clone)]
struct Part {
    name: String,
    target_id: String,
    url: String,
    size: u64,
    sha256: String,
    dest: PathBuf,
    kind: PartKind,
}

fn model_parts(m: &CatalogModel, installed: &[String]) -> Vec<Part> {
    m.files
        .iter()
        .filter(|f| !installed.contains(&f.file_name))
        .map(|f| Part {
            name: m.name.clone(),
            target_id: m.id.clone(),
            url: f.url.clone(),
            size: f.size_bytes,
            sha256: f.sha256.clone(),
            dest: paths::models_dir().join(&f.file_name),
            kind: PartKind::ModelFile,
        })
        .collect()
}

fn emit_progress(app: &AppHandle, p: &JobProgress) {
    let _ = app.emit(EVENT_PROGRESS, p);
}

/// Quietly downloads the tiny starter model (`STARTER_MODEL_ID`) in the background if no
/// generator model is installed yet, keeping the installer small while making Paper
/// Intelligence work out of the box even on 4 GB RAM devices.
///
/// Returns `Ok(Some(job_id))` when a background download was started, or `Ok(None)` when
/// skipped (already installed, user declined/disabled, active job, unsupported platform,
/// or insufficient free disk space).
pub async fn ensure_starter_model(app: &AppHandle) -> AppResult<Option<String>> {
    let runtime = rt(app);
    if runtime.active_progress().is_some() {
        return Ok(None);
    }
    let pi = pi_snapshot(app);
    if pi.auto_download_declined {
        return Ok(None);
    }
    let c = catalog::load_bundled()?;
    if !platform_supported(&c, std::env::consts::OS, std::env::consts::ARCH) {
        return Ok(None);
    }
    let installed = tauri::async_runtime::spawn_blocking({
        let c = c.clone();
        move || installed_files(&c)
    })
    .await
    .map_err(join_err)?;

    // Already have at least one generator on disk: nothing to auto-fetch.
    if c.models
        .iter()
        .any(|m| m.role == ModelRole::Generator && catalog::is_installed(m, &installed))
    {
        return Ok(None);
    }

    let Some(starter) = c.models.iter().find(|m| m.id == STARTER_MODEL_ID) else {
        return Ok(None);
    };

    let profile = runtime.profile_effective_disk().await?;
    if profile.device_class == DeviceClass::Unsupported {
        return Ok(None);
    }
    let proposal = ceiling::propose(&profile, CeilingMode::Balanced);
    // Keep at least 2 GB of extra disk buffer beyond the starter model so we never crowd a tight drive.
    if !catalog::support(starter, &proposal.ceiling, &profile).supported
        || profile.free_disk_gb < starter.requirements.disk_gb + 2.0
    {
        return Ok(None);
    }

    if !pi.enabled || pi.ceiling.is_none() || pi.setup_ceiling.is_none() {
        let mut prepared = false;
        update_pi(app, |pi| {
            if pi.auto_download_declined {
                return;
            }
            pi.enabled = true;
            if pi.setup_ceiling.is_none() {
                pi.setup_ceiling = Some(proposal.ceiling.clone());
            }
            if pi.ceiling.is_none() {
                pi.mode = proposal.ceiling.mode;
                pi.ceiling = Some(proposal.ceiling.clone());
            }
            if pi.hardware_fingerprint.is_none() {
                pi.hardware_fingerprint = Some(profile.fingerprint.clone());
            }
            prepared = true;
        })?;
        if !prepared {
            return Ok(None);
        }
    }

    match start_download(app, STARTER_MODEL_ID.to_string()).await {
        Ok(job_id) => Ok(Some(job_id)),
        Err(_) => Ok(None),
    }
}

/// Start (or join) the download job for `model_id`. Returns the job id. The job is
/// registered before this returns, so `status` reports `downloading` right away.
pub async fn start_download(app: &AppHandle, model_id: String) -> AppResult<String> {
    let runtime = rt(app);
    if let Some(active) = runtime.active_progress() {
        return match active.kind {
            JobKind::Download => Ok(active.job_id),
            _ => Err(AppError::msg("Calibration is running. Try again when it finishes.")),
        };
    }
    let pi = pi_snapshot(app);
    let ceiling = match (&pi.enabled, &pi.ceiling) {
        (true, Some(c)) => c.clone(),
        _ => return Err(AppError::msg("Set up Paper Intelligence first (choose a resource ceiling).")),
    };
    let profile = runtime.profile_fresh_disk().await?;
    let c = catalog::load_bundled()?;
    let model = c
        .models
        .iter()
        .find(|m| m.id == model_id)
        .cloned()
        .ok_or_else(|| AppError::msg(format!("Unknown model \"{model_id}\".")))?;
    let installed = installed_files(&c);
    let sup = if catalog::is_installed(&model, &installed) {
        catalog::support_installed(&model, &ceiling, &profile)
    } else {
        catalog::support(&model, &ceiling, &profile)
    };
    if !sup.supported {
        return Err(AppError::msg(sup.reason.unwrap_or_else(|| "This model doesn't fit your ceiling.".into())));
    }

    let mut parts = Vec::new();
    if !runtime_installed(&c) {
        let r = platform_runtime(&c)
            .ok_or_else(|| AppError::msg("Paper Intelligence isn't available on this platform yet."))?;
        let ext = match r.archive {
            ArchiveKind::TarGz => "tar.gz",
            ArchiveKind::Zip => "zip",
        };
        parts.push(Part {
            name: "the Paper Intelligence runtime".into(),
            target_id: r.id.clone(),
            url: r.url.clone(),
            size: r.size_bytes,
            sha256: r.sha256.clone(),
            dest: paths::data_dir().join("runtime").join(format!("{}.{ext}", r.id)),
            kind: PartKind::Runtime(Box::new(r.clone())),
        });
    }
    let embedder = c.models.iter().find(|m| m.id == c.default_embedder_id).cloned();
    if model.role == ModelRole::Generator {
        if let Some(e) = &embedder {
            parts.extend(model_parts(e, &installed));
        }
    }
    parts.extend(model_parts(&model, &installed));

    let total: u64 = parts.iter().map(|p| p.size).sum();
    let already_part: u64 = parts
        .iter()
        .map(|p| {
            let mut name = p.dest.file_name().map(|n| n.to_os_string()).unwrap_or_default();
            name.push(".part");
            let part = p.dest.with_file_name(name);
            std::fs::metadata(&part).map(|m| m.len().min(p.size)).unwrap_or(0)
        })
        .sum();
    let needed_gb = total.saturating_sub(already_part) as f64 / DISK_BYTES_PER_GB;
    if needed_gb > profile.free_disk_gb + 0.01 {
        return Err(AppError::msg(format!(
            "Not enough free disk space: needs about {} GB, {} GB is free.",
            fmt_num(needed_gb),
            fmt_num(profile.free_disk_gb)
        )));
    }

    let job_id = runtime.new_job_id("download");
    let first = JobProgress {
        job_id: job_id.clone(),
        kind: JobKind::Download,
        phase: JobPhase::Running,
        label: format!("Preparing {}", model.name),
        target_id: Some(model.id.clone()),
        done_bytes: 0,
        total_bytes: total,
        error: None,
    };
    let cancel = match runtime.begin_job(first.clone()) {
        Ok(c) => c,
        Err(active) if active.kind == JobKind::Download => return Ok(active.job_id),
        Err(_) => return Err(AppError::msg("Calibration is running. Try again when it finishes.")),
    };
    emit_progress(app, &first);
    let _ = emit_state(app).await;

    let app2 = app.clone();
    let id2 = job_id.clone();
    tauri::async_runtime::spawn(async move {
        let result = run_download(&app2, &id2, &parts, total, &model, embedder.as_ref(), &cancel).await;
        let runtime = rt(&app2);
        let final_p = runtime.update_job(&id2, |p| match &result {
            Ok(()) => {
                p.phase = JobPhase::Done;
                p.label = format!("{} is ready", model.name);
                p.done_bytes = p.total_bytes;
            }
            Err(e) if e.to_string() == "cancelled" => {
                p.phase = JobPhase::Cancelled;
                p.label = "Download paused".into();
            }
            Err(e) => {
                p.phase = JobPhase::Error;
                p.error = Some(e.to_string());
                p.label = "Download failed".into();
            }
        });
        runtime.end_job(&id2);
        if let Some(p) = final_p {
            emit_progress(&app2, &p);
        }
        let _ = emit_state(&app2).await;
    });
    Ok(job_id)
}

fn install_runtime(r: &CatalogRuntime, archive: &Path) -> AppResult<()> {
    let final_dir = paths::runtime_dir(&r.id);
    let tmp = final_dir.with_file_name(format!("{}.extracting", r.id));
    remove_dir_if_exists(&tmp)?;
    if let Err(e) = download::extract(archive, r.archive, &tmp) {
        let _ = std::fs::remove_dir_all(&tmp);
        let _ = std::fs::remove_file(archive);
        return Err(e);
    }
    remove_dir_if_exists(&final_dir)?;
    std::fs::rename(&tmp, &final_dir)?;
    let _ = std::fs::remove_file(archive);
    if !runtime::installed_server_path(r).is_file() {
        return Err(AppError::msg(
            "The runtime download didn't contain llama-server. Please try again.",
        ));
    }
    Ok(())
}

pub fn hf_auth_status() -> HfAuthStatus {
    hf_auth::status()
}

pub async fn set_hf_token(token: String) -> AppResult<HfAuthStatus> {
    hf_auth::set_token(&token).await
}

pub fn clear_hf_token() -> AppResult<HfAuthStatus> {
    hf_auth::clear_token()
}

/// Whether a download error is a transient network drop worth automatically resuming.
pub(crate) fn is_transient_download_error(msg: &str) -> bool {
    let lower = msg.to_ascii_lowercase();
    if lower == "cancelled"
        || lower.contains("integrity")
        || lower.contains("not enough free disk")
        || lower.contains("https://")
        || lower.contains("larger than expected")
        || lower.contains("rejected your token")
        || lower.contains("rate-limited")
    {
        return false;
    }
    lower.contains("was interrupted")
        || lower.contains("ended early")
        || lower.contains("couldn't reach the download server")
        || lower.contains("http 5")
        || lower.contains("http 429")
        || lower.contains("http 408")
}

async fn run_download(
    app: &AppHandle,
    job_id: &str,
    parts: &[Part],
    total: u64,
    model: &CatalogModel,
    embedder: Option<&CatalogModel>,
    cancel: &AtomicBool,
) -> AppResult<()> {
    const MAX_AUTO_RETRIES: u32 = 3;
    let runtime = rt(app);
    let n = parts.len();
    let mut base = 0u64;
    for (i, part) in parts.iter().enumerate() {
        let label = format!("Downloading {} ({} of {})", part.name, i + 1, n);
        if let Some(p) = runtime.update_job(job_id, |p| {
            p.label = label.clone();
            p.target_id = Some(part.target_id.clone());
            p.done_bytes = base;
        }) {
            emit_progress(app, &p);
        }
        let on_progress = |done: u64, _t: u64| {
            if let Some(p) = runtime.update_job(job_id, |p| p.done_bytes = (base + done).min(total)) {
                emit_progress(app, &p);
            }
        };
        let hf_token = if hf_auth::is_hf_hub_url(&part.url) {
            hf_auth::resolve_token()
        } else {
            None
        };
        let mut attempt = 0u32;
        loop {
            match download::download_file_with_auth(
                &part.url,
                &part.dest,
                part.size,
                &part.sha256,
                hf_token.as_deref(),
                cancel,
                &on_progress,
            )
            .await
            {
                Ok(()) => break,
                Err(e) => {
                    let msg = e.to_string();
                    if attempt < MAX_AUTO_RETRIES && !cancel.load(Ordering::Relaxed) && is_transient_download_error(&msg) {
                        attempt += 1;
                        let wait_secs = 1u64 << (attempt - 1); // 1s, 2s, 4s
                        if let Some(p) = runtime.update_job(job_id, |p| {
                            p.label = format!(
                                "Connection interrupted — resuming {} (retry {attempt}/{MAX_AUTO_RETRIES})",
                                part.name
                            );
                        }) {
                            emit_progress(app, &p);
                        }
                        tokio::time::sleep(Duration::from_secs(wait_secs)).await;
                        if cancel.load(Ordering::Relaxed) {
                            return Err(AppError::msg("cancelled"));
                        }
                        continue;
                    }
                    return Err(e);
                }
            }
        }
        if let PartKind::Runtime(r) = &part.kind {
            if let Some(p) = runtime.update_job(job_id, |p| p.label = "Installing the Paper Intelligence runtime".into()) {
                emit_progress(app, &p);
            }
            let (r2, archive) = ((**r).clone(), part.dest.clone());
            tauri::async_runtime::spawn_blocking(move || install_runtime(&r2, &archive))
                .await
                .map_err(join_err)??;
            let id = r.id.clone();
            if cancel.load(Ordering::Relaxed) {
                return Err(AppError::msg("cancelled"));
            }
            update_pi(app, |pi| {
                if pi.enabled {
                    pi.runtime_id = Some(id);
                }
            })?;
        }
        base += part.size;
    }

    if cancel.load(Ordering::Relaxed) {
        return Err(AppError::msg("cancelled"));
    }

    // Everything is on disk: make this model the active one (only if still enabled).
    let c = catalog::load_bundled()?;
    let installed = installed_files(&c);
    update_pi(app, |pi| {
        if !pi.enabled {
            return;
        }
        match model.role {
            ModelRole::Generator => {
                if pi.generator_model_id.as_deref() != Some(model.id.as_str()) {
                    // A different generator needs its own calibration before it is ready.
                    pi.setup_complete = false;
                }
                pi.generator_model_id = Some(model.id.clone());
                if let Some(e) = embedder.filter(|e| catalog::is_installed(e, &installed)) {
                    pi.embedder_model_id = Some(e.id.clone());
                }
            }
            ModelRole::Embedder => pi.embedder_model_id = Some(model.id.clone()),
        }
        if pi.runtime_id.is_none() {
            pi.runtime_id = platform_runtime_id(&c);
        }
    })?;
    Ok(())
}

fn platform_runtime_id(c: &Catalog) -> Option<String> {
    catalog::runtime_for(c, std::env::consts::OS, std::env::consts::ARCH)
        .filter(|r| runtime::installed_server_path(r).is_file())
        .map(|r| r.id.clone())
}

// ---------------------------------------------------------------------------
// calibration job
// ---------------------------------------------------------------------------

pub async fn calibrate(app: &AppHandle, model_id: String) -> AppResult<CalibrationResult> {
    let runtime = rt(app);
    let pi = pi_snapshot(app);
    let ceiling = pi
        .ceiling
        .clone()
        .ok_or_else(|| AppError::msg("Run Paper Intelligence setup first."))?;
    let profile = runtime.profile().await?;
    let c = catalog::load_bundled()?;
    let model = c
        .models
        .iter()
        .find(|m| m.id == model_id)
        .cloned()
        .ok_or_else(|| AppError::msg(format!("Unknown model \"{model_id}\".")))?;
    if model.role != ModelRole::Generator {
        return Err(AppError::msg("Only answer models can be calibrated."));
    }
    let installed = installed_files(&c);
    if !catalog::is_installed(&model, &installed) {
        return Err(AppError::msg(format!("Download {} before calibrating it.", model.name)));
    }
    let server = runtime::server_path(platform_runtime(&c)).ok_or_else(|| {
        AppError::msg("The Paper Intelligence runtime isn't installed. Download a model to install it.")
    })?;
    let model_path = paths::models_dir().join(&model.files[0].file_name);
    let mut plan = runtime::plan_for_device(&model, &ceiling, &profile);
    runtime.0.pool.stop();

    let job_id = runtime.new_job_id("calibrate");
    let first = JobProgress {
        job_id: job_id.clone(),
        kind: JobKind::Calibrate,
        phase: JobPhase::Running,
        label: format!("Measuring the speed of {}", model.name),
        target_id: Some(model.id.clone()),
        done_bytes: 0,
        total_bytes: 0,
        error: None,
    };
    let cancel = runtime
        .begin_job(first.clone())
        .map_err(|_| AppError::msg("Another Paper Intelligence task is running. Try again when it finishes."))?;
    emit_progress(app, &first);
    let _ = emit_state(app).await;

    let mut used_cpu_fallback = false;
    let mut measured = calibrate::run(&server, &model_path, &plan, runtime.0.server.clone(), &cancel).await;
    if measured.is_err() && plan.gpu_layers > 0 && !cancel.load(Ordering::Relaxed) {
        // GPU backend failed to initialize or ran out of VRAM (e.g. outdated Vulkan driver).
        // Retry once on CPU so the feature stays usable on any PC.
        let mut cpu_plan = plan.clone();
        cpu_plan.gpu_layers = 0;
        cpu_plan.threads = ceiling.threads.clamp(1, 16);
        if let Some(p) = runtime.update_job(&job_id, |p| {
            p.label = format!("Retrying {} on CPU", model.name);
        }) {
            emit_progress(app, &p);
        }
        let retry = calibrate::run(&server, &model_path, &cpu_plan, runtime.0.server.clone(), &cancel).await;
        if retry.is_ok() {
            plan = cpu_plan;
            used_cpu_fallback = true;
            measured = retry;
        }
    }

    let outcome: AppResult<CalibrationResult> = measured.and_then(|m| {
        let calibration = Calibration {
            model_id: model.id.clone(),
            tokens_per_second: m.tokens_per_second,
            prompt_tokens_per_second: m.prompt_tokens_per_second,
            peak_ram_gb: m.peak_ram_gb,
            plan: plan.clone(),
            measured_at: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        };
        let fast_enough = m.tokens_per_second >= MIN_TOKENS_PER_SECOND;
        let fits = m.peak_ram_gb <= ceiling.ram_gb;
        let supported = fast_enough && fits;
        let suggestion = if supported {
            None
        } else {
            catalog::next_smaller_supported(&c, &model.id, &ceiling, &profile)
        };
        let tps = fmt_num(m.tokens_per_second);
        let mut message = if supported {
            if used_cpu_fallback {
                format!(
                    "{} answers at about {tps} tokens per second on this computer (using CPU fallback).",
                    model.name
                )
            } else {
                format!("{} answers at about {tps} tokens per second on this computer.", model.name)
            }
        } else if !fast_enough {
            format!(
                "{} is too slow on this computer ({tps} tokens per second; at least {} is needed).",
                model.name,
                fmt_num(MIN_TOKENS_PER_SECOND)
            )
        } else {
            format!(
                "{} used about {} GB of memory, above your ceiling of {} GB.",
                model.name,
                fmt_num(m.peak_ram_gb),
                fmt_num(ceiling.ram_gb)
            )
        };
        if !supported {
            match suggestion.as_ref().and_then(|s| c.models.iter().find(|m| &m.id == s)) {
                Some(s) => message.push_str(&format!(" Try the smaller {} instead.", s.name)),
                None => message.push_str(" No smaller model fits your ceiling."),
            }
        }
        if supported && !cancel.load(Ordering::Relaxed) {
            let embedder_id = c
                .models
                .iter()
                .find(|e| e.id == c.default_embedder_id && catalog::is_installed(e, &installed))
                .map(|e| e.id.clone());
            let cal = calibration.clone();
            update_pi(app, |pi| {
                if !pi.enabled {
                    return;
                }
                pi.calibration = Some(cal);
                pi.setup_complete = true;
                pi.generator_model_id = Some(model.id.clone());
                if embedder_id.is_some() {
                    pi.embedder_model_id = embedder_id;
                }
                if pi.runtime_id.is_none() {
                    pi.runtime_id = platform_runtime_id(&c);
                }
            })?;
        }
        Ok(CalibrationResult { calibration, supported, suggestion, message })
    });

    let final_p = runtime.update_job(&job_id, |p| match &outcome {
        Ok(r) => {
            p.phase = JobPhase::Done;
            p.label = r.message.clone();
        }
        Err(e) if e.to_string() == "cancelled" => {
            p.phase = JobPhase::Cancelled;
            p.label = "Calibration cancelled".into();
        }
        Err(e) => {
            p.phase = JobPhase::Error;
            p.error = Some(e.to_string());
            p.label = "Calibration failed".into();
        }
    });
    runtime.end_job(&job_id);
    if let Some(p) = final_p {
        emit_progress(app, &p);
    }
    let _ = emit_state(app).await;
    outcome.map_err(|e| {
        if e.to_string() == "cancelled" {
            AppError::msg("Calibration was cancelled.")
        } else {
            e
        }
    })
}

// ---------------------------------------------------------------------------
// Phases 2 & 3: per-document indexing, isolated chat history, grounded Ask
// ---------------------------------------------------------------------------

pub fn index_paper_units(
    app: &AppHandle,
    item_id: i64,
    units: &[PdfUnitInput],
) -> AppResult<IndexStatus> {
    app.state::<AppState>()
        .with_lib(|lib| index::index_paper_units(lib, item_id, units))
}

pub fn reindex_project(app: &AppHandle, project_id: i64) -> AppResult<IndexStatus> {
    app.state::<AppState>()
        .with_lib(|lib| index::index_project(lib, project_id))
}

pub fn index_status(app: &AppHandle, scope: &AskScope) -> AppResult<IndexStatus> {
    app.state::<AppState>()
        .with_lib(|lib| index::index_status(lib, scope))
}

pub fn list_chat(app: &AppHandle, scope: &AskScope) -> AppResult<Vec<ChatMessage>> {
    app.state::<AppState>()
        .with_lib(|lib| index::list_chat_messages(lib, scope))
}

pub fn clear_chat(app: &AppHandle, scope: &AskScope) -> AppResult<()> {
    app.state::<AppState>()
        .with_lib(|lib| index::clear_chat_history(lib, scope))
}

/// Resolve an installed generator + runtime + device-appropriate plan for local Q&A.
async fn resolve_local_generator(
    app: &AppHandle,
) -> AppResult<Option<(PathBuf, CatalogModel, PathBuf, RuntimePlan)>> {
    let pi = pi_snapshot(app);
    let c = catalog::load_bundled()?;
    let installed = tauri::async_runtime::spawn_blocking({
        let c = c.clone();
        move || installed_files(&c)
    })
    .await
    .map_err(join_err)?;

    let server_bin = runtime::server_path(platform_runtime(&c));
    let Some(server_bin) = server_bin else {
        return Ok(None);
    };

    // Prefer the configured generator if installed; otherwise fall back to any installed generator
    // (including the tiny starter model) so Ask works seamlessly out of the box.
    let model = pi
        .generator_model_id
        .as_deref()
        .and_then(|id| c.models.iter().find(|m| m.id == id && m.role == ModelRole::Generator))
        .filter(|m| catalog::is_installed(m, &installed))
        .or_else(|| {
            c.models
                .iter()
                .filter(|m| m.role == ModelRole::Generator && catalog::is_installed(m, &installed))
                .min_by(|a, b| {
                    a.requirements
                        .ram_gb
                        .partial_cmp(&b.requirements.ram_gb)
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
        })
        .cloned();

    let Some(model) = model else {
        return Ok(None);
    };

    let Some(first_file) = model.files.first() else {
        return Ok(None);
    };
    let model_path = paths::models_dir().join(&first_file.file_name);
    if !model_path.is_file() {
        return Ok(None);
    }

    let profile = rt(app).profile().await?;
    let ceiling = pi
        .ceiling
        .clone()
        .unwrap_or_else(|| ceiling::propose(&profile, CeilingMode::Balanced).ceiling);

    // Enforce the hardware ceiling: never run a model that exceeds the user's configured ceiling.
    if !catalog::support_installed(&model, &ceiling, &profile).supported {
        return Ok(None);
    }

    let plan = pi
        .calibration
        .as_ref()
        .filter(|cal| cal.model_id == model.id)
        .map(|cal| cal.plan.clone())
        .unwrap_or_else(|| runtime::plan_for_device(&model, &ceiling, &profile));

    Ok(Some((server_bin, model, model_path, plan)))
}

/// Ask a grounded question scoped strictly to one PDF (`AskScope::Paper`) or one writing
/// project (`AskScope::Project`).
///
/// Locking discipline: SQLite `library` lock is acquired briefly for retrieval, released before
/// any async inference, then re-acquired briefly to persist the chat turn.
pub async fn ask(app: &AppHandle, scope: AskScope, question: String) -> AppResult<ChatMessage> {
    let q = question.trim().to_string();
    if q.is_empty() {
        return Err(AppError::msg("Please enter a question."));
    }

    // 1. Synchronous SQLite step (auto-reindex project if stale, then strictly scoped retrieval).
    let retrieval = app.state::<AppState>().with_lib(|lib| {
        if let AskScope::Project { project_id } = scope {
            let st = index::project_index_status(lib, project_id)?;
            if !st.indexed || st.stale {
                index::index_project(lib, project_id)?;
            }
        }
        retrieve::retrieve_for_scope(lib, &scope, &q, retrieve::DEFAULT_TOP_K)
    })?;

    // 2. Async answer pipeline (library mutex is NOT held here!).
    let evidence: Vec<Evidence> = retrieval.units.iter().map(|u| u.evidence.clone()).collect();
    let answer = if !retrieval.gate_passed || evidence.is_empty() {
        let res = AnswerResult {
            answerable: false,
            claims: vec![],
            confidence: (retrieval.top_score * 0.5).clamp(0.0, 1.0),
            abstained: true,
            abstain_reason: Some(AbstainReason::NotInDocument),
            index_version: retrieval.index_version,
            provider: ProviderKind::Local,
        };
        verifier::build_chat_answer(res, &evidence, false)
    } else if let Some((server_bin, model, model_path, plan)) = resolve_local_generator(app).await? {
        let ctx_size = plan.ctx_size;
        let local_provider = provider::LocalProvider {
            pool: rt(app).0.pool.clone(),
            server_bin,
            model_id: model.id,
            model_path,
            plan,
        };
        provider::run_answer_pipeline(&local_provider, &scope, &q, &retrieval, ctx_size).await?
    } else {
        // Safe-mode / pre-download graceful fallback: return exact matching passages with
        // clickable jump links without fabricating any generated prose.
        let res = AnswerResult {
            answerable: false,
            claims: vec![],
            confidence: retrieval.top_score.clamp(0.0, 1.0),
            abstained: true,
            abstain_reason: Some(AbstainReason::LowConfidence),
            index_version: retrieval.index_version,
            provider: ProviderKind::Local,
        };
        verifier::build_chat_answer(res, &evidence, true)
    };

    let summary_text = if answer.result.answerable && !answer.result.claims.is_empty() {
        answer
            .result
            .claims
            .iter()
            .map(|c| c.text.as_str())
            .collect::<Vec<_>>()
            .join(" ")
    } else if answer.retrieval_only {
        "Local model is not ready yet — showing the closest matching passages from this document."
            .to_string()
    } else {
        match answer.result.abstain_reason {
            Some(AbstainReason::NotInDocument) => {
                "I couldn't find enough information in this document to answer that without guessing."
                    .to_string()
            }
            _ => "I wasn't confident enough in the retrieved passages to give a verified answer."
                .to_string(),
        }
    };

    // 3. Persist the user question and verified assistant answer strictly under `(kind, ref_id)`.
    let assistant_msg = app.state::<AppState>().with_lib(|lib| {
        index::append_chat_message(lib, &scope, "user", &q, None)?;
        index::append_chat_message(lib, &scope, "assistant", &summary_text, Some(&answer))
    })?;

    Ok(assistant_msg)
}

#[cfg(test)]
mod unit {
    use super::*;

    fn profile(ram: f64, cores: u32, free: f64) -> DeviceProfile {
        let gpu = GpuInfo { kind: GpuKind::AppleMetal, name: Some("Apple M2 GPU".into()), vram_gb: None };
        DeviceProfile {
            os: "macos".into(),
            arch: "aarch64".into(),
            cpu_brand: "Apple M2".into(),
            physical_cores: cores,
            logical_cores: cores,
            avx2: false,
            total_ram_gb: ram,
            available_ram_gb: ram / 2.0,
            gpu: gpu.clone(),
            free_disk_gb: free,
            on_battery: None,
            device_class: DeviceClass::AppleSilicon,
            fingerprint: HardwareFingerprint {
                hash: "h".into(),
                total_ram_gb: ram,
                physical_cores: cores,
                gpu_kind: GpuKind::AppleMetal,
            },
        }
    }

    fn ready_settings(p: &DeviceProfile, gen: &str) -> PaperIntelligenceSettings {
        let c = ceiling::propose(p, CeilingMode::Balanced).ceiling;
        PaperIntelligenceSettings {
            enabled: true,
            mode: CeilingMode::Balanced,
            setup_ceiling: Some(c.clone()),
            ceiling: Some(c),
            hardware_fingerprint: Some(p.fingerprint.clone()),
            setup_complete: true,
            generator_model_id: Some(gen.into()),
            ..Default::default()
        }
    }

    fn files_of(c: &Catalog, id: &str) -> Vec<String> {
        c.models.iter().find(|m| m.id == id).unwrap().files.iter().map(|f| f.file_name.clone()).collect()
    }

    #[test]
    fn derive_state_order() {
        let c = catalog::load_bundled().unwrap();
        let p = profile(16.0, 8, 100.0);
        let installed = files_of(&c, "qwen3-4b-q4km");
        let mut pi = ready_settings(&p, "qwen3-4b-q4km");
        assert_eq!(derive_state(&pi, &p, &c, &installed, 0, None), (AssistantState::Ready, None));

        let job = JobProgress {
            job_id: "j".into(),
            kind: JobKind::Download,
            phase: JobPhase::Running,
            label: String::new(),
            target_id: None,
            done_bytes: 0,
            total_bytes: 0,
            error: None,
        };
        assert_eq!(derive_state(&pi, &p, &c, &installed, 0, Some(&job)).0, AssistantState::Downloading);

        // Ceiling lowered below the model's needs.
        pi.ceiling = Some(Ceiling { ram_gb: 2.0, ..pi.ceiling.clone().unwrap() });
        assert_eq!(
            derive_state(&pi, &p, &c, &installed, 0, None),
            (AssistantState::SafeMode, Some(SafeModeReason::ModelExceedsCeiling))
        );

        // Hardware downgrade wins over setup state.
        let mut smaller = profile(8.0, 8, 100.0);
        smaller.fingerprint.total_ram_gb = 8.0;
        assert_eq!(
            derive_state(&pi, &smaller, &c, &installed, 0, None).1,
            Some(SafeModeReason::HardwareChanged)
        );

        // Tiny machine (2 GB RAM): nothing fits even at the maximum.
        let tiny = profile(2.0, 2, 100.0);
        assert_eq!(derive_state(&pi, &tiny, &c, &[], 0, None).1, Some(SafeModeReason::DeviceBelowMinimum));

        pi.setup_complete = false;
        assert_eq!(derive_state(&pi, &p, &c, &installed, 0, None).0, AssistantState::NeedsSetup);
        pi.enabled = false;
        assert_eq!(derive_state(&pi, &p, &c, &installed, 0, None).0, AssistantState::Off);
    }

    #[test]
    fn installed_model_on_full_disk_is_not_below_minimum() {
        let c = catalog::load_bundled().unwrap();
        // 5.5 GB free after downloading ~2.8 GB: the feature's own files count as available.
        let p = profile(16.0, 8, 5.5);
        let installed = files_of(&c, "qwen3-4b-q4km");
        let pi = ready_settings(&profile(16.0, 8, 12.0), "qwen3-4b-q4km");
        let used = (2.8 * DISK_BYTES_PER_GB) as u64;
        assert_eq!(derive_state(&pi, &p, &c, &installed, used, None).0, AssistantState::Ready);
    }

    #[test]
    fn unsupported_platform_is_safe_mode() {
        let c = catalog::load_bundled().unwrap();
        let mut p = profile(16.0, 8, 100.0);
        p.device_class = DeviceClass::Unsupported;
        let pi = ready_settings(&profile(16.0, 8, 100.0), "qwen3-4b-q4km");
        assert_eq!(derive_state(&pi, &p, &c, &[], 0, None).1, Some(SafeModeReason::UnsupportedPlatform));
    }
}
