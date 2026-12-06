//! Tauri IPC commands for the submission and revision tracker (M7). Thin wrappers.
//! Git work (snapshots) runs on a blocking thread without holding the library lock.

use crate::ai_detector::{self, AiReport};
use crate::commands::AppState;
use crate::error::{AppError, AppResult};
use crate::projects::Project;
use crate::tracker::git_remote::{self, GitRemoteStatus, GitSyncResult};
use crate::tracker::hub::{
    self, BrainstormItem, DiscussionEntry, ProjectNote, ProjectReadiness, ProjectTask,
};
use crate::tracker::latexdiff::{self, RevisionDiffResult};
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

// ---------- M9: Offline Hybrid AI Detector ----------

#[tauri::command]
pub async fn analyze_project_ai(state: State<'_, AppState>, project_id: i64) -> AppResult<AiReport> {
    let (dir, main_file) = state.with_lib(|l| {
        let p = l.get_project(project_id)?;
        Ok((l.project_dir(&p), p.main_file))
    })?;
    let report = blocking(move || Ok(ai_detector::analyze_project_dir(&dir, &main_file))).await?;
    let score = report.overall_score;
    let scanned_at = report.scanned_at.clone();
    state.with_lib(|l| l.set_project_ai_score(project_id, score, &scanned_at))?;
    Ok(report)
}

#[tauri::command]
pub async fn analyze_item_ai(state: State<'_, AppState>, item_id: i64) -> AppResult<AiReport> {
    let fulltext = state.with_lib(|l| l.get_item_fulltext(item_id))?;
    let report = blocking(move || Ok(ai_detector::analyze_plain_text(&fulltext))).await?;
    let score = report.overall_score;
    let scanned_at = report.scanned_at.clone();
    state.with_lib(|l| l.set_item_ai_score(item_id, score, &scanned_at))?;
    Ok(report)
}

// ---------- M9: Project Tracker Research Hub ----------

#[tauri::command]
pub fn get_project_note(state: State<AppState>, project_id: i64) -> AppResult<Option<ProjectNote>> {
    state.with_lib(|l| l.get_project_note(project_id))
}

#[tauri::command]
pub fn save_project_note(
    state: State<AppState>,
    project_id: i64,
    body: String,
) -> AppResult<ProjectNote> {
    state.with_lib(|l| l.save_project_note(project_id, &body))
}

#[tauri::command]
pub fn list_brainstorm_items(
    state: State<AppState>,
    project_id: i64,
) -> AppResult<Vec<BrainstormItem>> {
    state.with_lib(|l| l.list_brainstorm_items(project_id))
}

#[tauri::command]
pub fn create_brainstorm_item(
    state: State<AppState>,
    project_id: i64,
    section: String,
    title: String,
    body: String,
    status: String,
) -> AppResult<BrainstormItem> {
    state.with_lib(|l| l.create_brainstorm_item(project_id, &section, &title, &body, &status))
}

#[tauri::command]
pub fn update_brainstorm_item(
    state: State<AppState>,
    id: i64,
    section: String,
    title: String,
    body: String,
    status: String,
) -> AppResult<BrainstormItem> {
    state.with_lib(|l| l.update_brainstorm_item(id, &section, &title, &body, &status))
}

#[tauri::command]
pub fn delete_brainstorm_item(state: State<AppState>, id: i64) -> AppResult<()> {
    state.with_lib(|l| l.delete_brainstorm_item(id))
}

#[tauri::command]
pub fn list_discussions(
    state: State<AppState>,
    project_id: i64,
) -> AppResult<Vec<DiscussionEntry>> {
    state.with_lib(|l| l.list_discussions(project_id))
}

#[tauri::command]
pub fn create_discussion(
    state: State<AppState>,
    project_id: i64,
    author: String,
    kind: String,
    body: String,
    linked_file: Option<String>,
    linked_line: Option<i64>,
) -> AppResult<DiscussionEntry> {
    state.with_lib(|l| l.create_discussion(project_id, &author, &kind, &body, linked_file, linked_line))
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn update_discussion(
    state: State<AppState>,
    id: i64,
    author: String,
    kind: String,
    body: String,
    resolved: bool,
    linked_file: Option<String>,
    linked_line: Option<i64>,
) -> AppResult<DiscussionEntry> {
    state.with_lib(|l| {
        l.update_discussion(id, &author, &kind, &body, resolved, linked_file, linked_line)
    })
}

#[tauri::command]
pub fn delete_discussion(state: State<AppState>, id: i64) -> AppResult<()> {
    state.with_lib(|l| l.delete_discussion(id))
}

#[tauri::command]
pub fn list_project_tasks(
    state: State<AppState>,
    project_id: i64,
    kind: Option<String>,
) -> AppResult<Vec<ProjectTask>> {
    state.with_lib(|l| l.list_project_tasks(project_id, kind.as_deref()))
}

#[tauri::command]
pub fn create_project_task(
    state: State<AppState>,
    project_id: i64,
    kind: String,
    category: String,
    title: String,
) -> AppResult<ProjectTask> {
    state.with_lib(|l| l.create_project_task(project_id, &kind, &category, &title))
}

#[tauri::command]
pub fn update_project_task(
    state: State<AppState>,
    id: i64,
    title: String,
    category: String,
    done: bool,
) -> AppResult<ProjectTask> {
    state.with_lib(|l| l.update_project_task(id, &title, &category, done))
}

#[tauri::command]
pub fn delete_project_task(state: State<AppState>, id: i64) -> AppResult<()> {
    state.with_lib(|l| l.delete_project_task(id))
}

#[tauri::command]
pub async fn get_project_readiness(
    state: State<'_, AppState>,
    project_id: i64,
) -> AppResult<ProjectReadiness> {
    let (dir, ai_score, papers, open_comments) = state.with_lib(|l| {
        let (p, papers, open_comments) = l.project_readiness_db_part(project_id)?;
        let dir = l.project_dir(&p);
        Ok((dir, p.ai_score, papers, open_comments))
    })?;
    blocking(move || {
        let (word_count, undef_refs, missing_figs) = hub::scan_tex_readiness(&dir);
        let snap_count = snapshots::list_snapshots(&dir).map_or(0, |v| v.len());
        Ok(hub::build_readiness(
            ai_score,
            &papers,
            open_comments,
            word_count,
            undef_refs,
            missing_figs,
            snap_count,
        ))
    })
    .await
}

// ---------- v0.2 Free features: Revision Diff PDF (latexdiff) & Git Remote Sync ----------

#[tauri::command]
pub async fn generate_revision_diff_pdf(
    state: State<'_, AppState>,
    project_id: i64,
    from_commit: String,
    to_commit: Option<String>,
) -> AppResult<RevisionDiffResult> {
    let (dir, main_file) = state.with_lib(|l| {
        let p = l.get_project(project_id)?;
        Ok((l.project_dir(&p), p.main_file))
    })?;
    blocking(move || {
        latexdiff::build_revision_diff_pdf(&dir, &main_file, &from_commit, to_commit.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn get_git_remote_status(
    state: State<'_, AppState>,
    project_id: i64,
) -> AppResult<GitRemoteStatus> {
    let dir = state.with_lib(|l| {
        let p = l.get_project(project_id)?;
        Ok(l.project_dir(&p))
    })?;
    blocking(move || git_remote::remote_status(&dir)).await
}

#[tauri::command]
pub async fn set_git_remote(
    state: State<'_, AppState>,
    project_id: i64,
    url: String,
    branch: String,
) -> AppResult<GitRemoteStatus> {
    let dir = state.with_lib(|l| {
        let p = l.get_project(project_id)?;
        Ok(l.project_dir(&p))
    })?;
    blocking(move || git_remote::configure_remote(&dir, &url, &branch)).await
}

#[tauri::command]
pub async fn git_push_remote(
    state: State<'_, AppState>,
    project_id: i64,
    commit_message: String,
    token: Option<String>,
) -> AppResult<GitSyncResult> {
    let dir = state.with_lib(|l| {
        let p = l.get_project(project_id)?;
        Ok(l.project_dir(&p))
    })?;
    blocking(move || git_remote::push_remote(&dir, &commit_message, token.as_deref())).await
}

#[tauri::command]
pub async fn git_pull_remote(
    state: State<'_, AppState>,
    project_id: i64,
    token: Option<String>,
) -> AppResult<GitSyncResult> {
    let dir = state.with_lib(|l| {
        let p = l.get_project(project_id)?;
        Ok(l.project_dir(&p))
    })?;
    blocking(move || git_remote::pull_remote(&dir, token.as_deref())).await
}
