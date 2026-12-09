//! M10 Paper Intelligence IPC commands (Phase 1: setup). Thin async wrappers over
//! `assistant::service`; none needs a library open and none touches the library mutex.
//! Events: `assistant://progress` (JobProgress) and `assistant://state` (AssistantStatus).

use crate::assistant::service::{self, AssistantRuntime};
use crate::assistant::types::*;
use crate::error::AppResult;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn assistant_get_status(app: AppHandle) -> AppResult<AssistantStatus> {
    service::status(&app).await
}

#[tauri::command]
pub async fn assistant_profile_device(rt: State<'_, AssistantRuntime>) -> AppResult<DeviceProfile> {
    rt.fresh_profile().await
}

#[tauri::command]
pub async fn assistant_propose_ceiling(app: AppHandle, mode: CeilingMode) -> AppResult<CeilingProposal> {
    service::propose_ceiling(&app, mode).await
}

#[tauri::command]
pub async fn assistant_start_setup(app: AppHandle, ceiling: Ceiling) -> AppResult<AssistantStatus> {
    service::start_setup(&app, ceiling).await
}

#[tauri::command]
pub async fn assistant_list_models(app: AppHandle) -> AppResult<ModelList> {
    service::list_models(&app).await
}

#[tauri::command]
pub async fn assistant_download_model(app: AppHandle, model_id: String) -> AppResult<String> {
    service::start_download(&app, model_id).await
}

/// Quietly downloads the tiny starter model in the background if no generator is installed yet.
#[tauri::command]
pub async fn assistant_ensure_starter_model(app: AppHandle) -> AppResult<Option<String>> {
    service::ensure_starter_model(&app).await
}

#[tauri::command]
pub async fn assistant_cancel_job(rt: State<'_, AssistantRuntime>, job_id: String) -> AppResult<()> {
    rt.cancel_job(&job_id);
    Ok(())
}

#[tauri::command]
pub async fn assistant_calibrate(app: AppHandle, model_id: String) -> AppResult<CalibrationResult> {
    service::calibrate(&app, model_id).await
}

#[tauri::command]
pub async fn assistant_set_ceiling(app: AppHandle, ceiling: Ceiling) -> AppResult<AssistantStatus> {
    service::set_ceiling(&app, ceiling).await
}

#[tauri::command]
pub async fn assistant_reset_safe_defaults(app: AppHandle) -> AppResult<AssistantStatus> {
    service::reset_safe_defaults(&app).await
}

#[tauri::command]
pub async fn assistant_disable(app: AppHandle) -> AppResult<AssistantStatus> {
    service::disable(&app).await
}

/// Re-enable after Disable, keeping setup, models and calibration (§16.5).
#[tauri::command]
pub async fn assistant_enable(app: AppHandle) -> AppResult<AssistantStatus> {
    service::enable(&app).await
}

#[tauri::command]
pub async fn assistant_remove_data(app: AppHandle, scope: RemoveScope) -> AppResult<AssistantStatus> {
    service::remove_data(&app, scope).await
}

#[tauri::command]
pub async fn assistant_hf_auth_status() -> AppResult<HfAuthStatus> {
    Ok(service::hf_auth_status())
}

#[tauri::command]
pub async fn assistant_set_hf_token(token: String) -> AppResult<HfAuthStatus> {
    service::set_hf_token(token).await
}

#[tauri::command]
pub async fn assistant_clear_hf_token() -> AppResult<HfAuthStatus> {
    service::clear_hf_token()
}
