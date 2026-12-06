//! Tauri IPC commands for the submission and revision tracker (M7). Thin wrappers.
//! Git work (snapshots) runs on a blocking thread without holding the library lock.

use crate::commands::AppState;
use crate::error::{AppError, AppResult};
use crate::projects::Project;
use crate::tracker::snapshots::{self, FileDiff, Snapshot};
use crate::tracker::{
    split, CommentDraft, DeadlineAlert, ReviewComment, ReviewCommentUpdate, ReviewRound,
    StageEvent, TrackerCard,
};
use tauri::State;

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
pub fn list_tracker_cards(state: State<AppState>) -> AppResult<Vec<TrackerCard>> {
    state.with_lib(|l| l.list_tracker_cards())
}

#[tauri::command]
pub async fn set_project_stage(
    state: State<'_, AppState>,
    id: i64,
    stage: String,
    note: String,
) -> AppResult<Project> {
    // The DB update is quick; the automatic snapshot runs after the lock is released.
    let (project, snap) = state.with_lib(|l| l.apply_stage_change(id, &stage, &note))?;
    if let Some((dir, message)) = snap {
        let res = blocking(move || snapshots::snapshot(&dir, &message)).await;
        if let Err(e) = res {
            eprintln!("automatic snapshot of project {id} failed: {e}");
        }
    }
    Ok(project)
}

#[tauri::command]
pub fn list_stage_history(state: State<AppState>, project_id: i64) -> AppResult<Vec<StageEvent>> {
    state.with_lib(|l| l.list_stage_history(project_id))
}

#[tauri::command]
pub fn list_review_rounds(state: State<AppState>, project_id: i64) -> AppResult<Vec<ReviewRound>> {
    state.with_lib(|l| l.list_review_rounds(project_id))
}

#[tauri::command]
pub fn create_review_round(
    state: State<AppState>,
    project_id: i64,
    received_at: Option<String>,
    due_at: Option<String>,
) -> AppResult<ReviewRound> {
    state.with_lib(|l| l.create_review_round(project_id, received_at, due_at))
}

#[tauri::command]
pub fn update_review_round(
    state: State<AppState>,
    id: i64,
    received_at: Option<String>,
    due_at: Option<String>,
    decision: String,
) -> AppResult<ReviewRound> {
    state.with_lib(|l| l.update_review_round(id, received_at, due_at, decision))
}

#[tauri::command]
pub fn delete_review_round(state: State<AppState>, id: i64) -> AppResult<()> {
    state.with_lib(|l| l.delete_review_round(id))
}

#[tauri::command]
pub fn list_review_comments(state: State<AppState>, round_id: i64) -> AppResult<Vec<ReviewComment>> {
    state.with_lib(|l| l.list_review_comments(round_id))
}

#[tauri::command]
pub fn split_review_text(text: String) -> Vec<CommentDraft> {
    split::split_review_text(&text)
}

#[tauri::command]
pub fn add_review_comments(
    state: State<AppState>,
    round_id: i64,
    drafts: Vec<CommentDraft>,
) -> AppResult<Vec<ReviewComment>> {
    state.with_lib(|l| l.add_review_comments(round_id, drafts))
}

#[tauri::command]
pub fn update_review_comment(
    state: State<AppState>,
    update: ReviewCommentUpdate,
) -> AppResult<ReviewComment> {
    state.with_lib(|l| l.update_review_comment(update))
}

#[tauri::command]
pub fn delete_review_comment(state: State<AppState>, id: i64) -> AppResult<()> {
    state.with_lib(|l| l.delete_review_comment(id))
}

#[tauri::command]
pub fn reorder_review_comments(state: State<AppState>, round_id: i64, ids: Vec<i64>) -> AppResult<()> {
    state.with_lib(|l| l.reorder_review_comments(round_id, ids))
}

/// Returns the project-relative path of the generated `.tex`.
#[tauri::command]
pub fn generate_response_letter(state: State<AppState>, round_id: i64) -> AppResult<String> {
    state.with_lib(|l| l.generate_response_letter(round_id))
}

#[tauri::command]
pub fn upcoming_deadlines(state: State<AppState>, within_days: i64) -> AppResult<Vec<DeadlineAlert>> {
    let today = chrono::Local::now().date_naive();
    state.with_lib(|l| l.upcoming_deadlines(within_days, today))
}

#[tauri::command]
pub async fn snapshot_project(
    state: State<'_, AppState>,
    project_id: i64,
    message: String,
) -> AppResult<Snapshot> {
    let dir = state.with_lib(|l| l.project_dir_by_id(project_id))?;
    blocking(move || snapshots::snapshot(&dir, &message)).await
}

#[tauri::command]
pub async fn list_snapshots(state: State<'_, AppState>, project_id: i64) -> AppResult<Vec<Snapshot>> {
    let dir = state.with_lib(|l| l.project_dir_by_id(project_id))?;
    blocking(move || snapshots::list_snapshots(&dir)).await
}

#[tauri::command]
pub async fn diff_snapshots(
    state: State<'_, AppState>,
    project_id: i64,
    from: String,
    to: Option<String>,
) -> AppResult<Vec<FileDiff>> {
    let dir = state.with_lib(|l| l.project_dir_by_id(project_id))?;
    blocking(move || snapshots::diff_snapshots(&dir, &from, to.as_deref())).await
}

#[tauri::command]
pub async fn restore_snapshot(
    state: State<'_, AppState>,
    project_id: i64,
    id: String,
) -> AppResult<Snapshot> {
    let dir = state.with_lib(|l| l.project_dir_by_id(project_id))?;
    blocking(move || snapshots::restore_snapshot(&dir, &id)).await
}
