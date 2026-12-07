//! Thin Tauri IPC commands for GitHub authentication, repository import/publish,
//! collaborator management, safe 3-way sync, commit history, visual diffs,
//! revision diff PDFs, and commit restore.
//!
//! All network calls run asynchronously without ever holding `state.library`
//! across an `.await` boundary.

use crate::commands::AppState;
use crate::error::{AppError, AppResult};
use crate::github::{
    self, ConflictResolution, GitHubAuthStatus, GitHubCollaborator, GitHubCommitEntry,
    GitHubDevicePoll, GitHubDeviceStart, GitHubImportResult, GitHubInvitation, GitHubRepoSummary,
    GitHubSyncResult,
};
use crate::projects::{safe_join, Project};
use crate::tracker::latexdiff::RevisionDiffResult;
use crate::tracker::snapshots::{self, FileDiff, Snapshot};
use std::path::PathBuf;
use tauri::State;

struct LinkedProjectInfo {
    dir: PathBuf,
    main_file: String,
    owner: String,
    repo: String,
    branch: String,
    last_sha: Option<String>,
    private: bool,
}

fn require_linked_project(state: &AppState, project_id: i64) -> AppResult<LinkedProjectInfo> {
    state.with_lib(|l| {
        let p = l.get_project(project_id)?;
        let owner = p
            .github_owner
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::msg("This paper is not linked to a GitHub repository yet."))?
            .to_string();
        let repo = p
            .github_repo
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::msg("This paper is not linked to a GitHub repository yet."))?
            .to_string();
        let branch = if p.github_branch.trim().is_empty() {
            "main".to_string()
        } else {
            p.github_branch.trim().to_string()
        };
        Ok(LinkedProjectInfo {
            dir: l.project_dir(&p),
            main_file: p.main_file,
            owner,
            repo,
            branch,
            last_sha: p.github_last_sha,
            private: p.github_private,
        })
    })
}

// ---------- Authentication ----------

#[tauri::command]
pub async fn github_auth_status() -> AppResult<GitHubAuthStatus> {
    Ok(github::auth_status())
}

#[tauri::command]
pub async fn github_set_client_id(client_id: String) -> AppResult<GitHubAuthStatus> {
    github::set_client_id(&client_id)
}

#[tauri::command]
pub async fn github_start_device_login() -> AppResult<GitHubDeviceStart> {
    github::start_device_login().await
}

#[tauri::command]
pub async fn github_poll_device_login(device_code: String) -> AppResult<GitHubDevicePoll> {
    github::poll_device_login(&device_code).await
}

#[tauri::command]
pub async fn github_sign_in_with_token(token: String) -> AppResult<GitHubAuthStatus> {
    github::sign_in_with_token(&token).await
}

#[tauri::command]
pub async fn github_sign_out() -> AppResult<()> {
    github::sign_out()
}

// ---------- Repositories, Invitations & Import ----------

#[tauri::command]
pub async fn github_list_repos() -> AppResult<Vec<GitHubRepoSummary>> {
    github::list_repos().await
}

#[tauri::command]
pub async fn github_list_invitations() -> AppResult<Vec<GitHubInvitation>> {
    github::list_invitations().await
}

#[tauri::command]
pub async fn github_accept_and_import_invitation(
    state: State<'_, AppState>,
    invitation_id: u64,
    owner: String,
    repo: String,
    import_bib: Option<bool>,
) -> AppResult<GitHubImportResult> {
    github::accept_invitation(invitation_id).await?;
    import_repo_impl(
        &state,
        &format!("{owner}/{repo}"),
        None,
        None,
        import_bib.unwrap_or(true),
    )
    .await
}

#[tauri::command]
pub async fn github_import_repo(
    state: State<'_, AppState>,
    repo_url_or_full_name: String,
    branch: Option<String>,
    subpath: Option<String>,
    import_bib: Option<bool>,
) -> AppResult<GitHubImportResult> {
    import_repo_impl(
        &state,
        &repo_url_or_full_name,
        branch.as_deref(),
        subpath.as_deref(),
        import_bib.unwrap_or(true),
    )
    .await
}

async fn import_repo_impl(
    state: &AppState,
    repo_url_or_full_name: &str,
    branch: Option<&str>,
    subpath: Option<&str>,
    import_bib: bool,
) -> AppResult<GitHubImportResult> {
    let (owner, repo) = github::merge::parse_github_repo(repo_url_or_full_name)?;
    let token = github::optional_token();

    let repo_info = github::get_repo_info(token.as_deref(), &owner, &repo).await?;
    let target_branch = branch
        .map(str::trim)
        .filter(|b| !b.is_empty())
        .map(String::from)
        .unwrap_or(repo_info.default_branch);

    let (head_sha, files) = github::fetch_tree_files(
        token.as_deref(),
        &owner,
        &repo,
        &target_branch,
        subpath,
    )
    .await?;

    let detected_main_file = github::merge::detect_main_tex(&files);
    let title = files
        .get(&detected_main_file)
        .and_then(|b| github::extract_tex_title(b))
        .unwrap_or_else(|| repo.clone());

    // Create DB entry and empty project folder briefly under lock.
    let (project, project_dir) = state.with_lib(|l| {
        let p = l.create_imported_project(
            &title,
            &detected_main_file,
            &owner,
            &repo,
            &target_branch,
            Some(&head_sha),
            repo_info.private,
        )?;
        let dir = l.project_dir(&p);
        Ok((p, dir))
    })?;

    // Write all downloaded files safely to disk.
    let files_imported = files.len();
    let mut bib_rel_paths: Vec<String> = Vec::new();
    for (rel, bytes) in &files {
        github::write_file_bytes_atomic(&project_dir, rel, bytes)?;
        if rel.to_ascii_lowercase().ends_with(".bib") {
            let is_generated = std::str::from_utf8(bytes)
                .map(|s| s.starts_with("% Generated by PreReviseResearch"))
                .unwrap_or(false);
            if !is_generated {
                bib_rel_paths.push(rel.clone());
            }
        }
    }

    // Record an initial local snapshot for instant offline undo/diff.
    let _ = snapshots::snapshot(
        &project_dir,
        &format!("Imported from GitHub ({owner}/{repo})"),
    );

    // Optionally import .bib entries into the user's reference library.
    let mut bib_imported_count = 0usize;
    if import_bib && !bib_rel_paths.is_empty() {
        for rel in bib_rel_paths {
            if let Ok(abs) = safe_join(&project_dir, &rel) {
                if let Ok(summary) =
                    state.with_lib(|l| l.import_bibtex(&abs, None, &mut |_, _| {}))
                {
                    bib_imported_count += summary.added;
                }
            }
        }
    }

    Ok(GitHubImportResult {
        project,
        files_imported,
        bib_imported_count,
        detected_main_file,
    })
}

// ---------- Publish & Unlink ----------

#[tauri::command]
pub async fn github_publish_project(
    state: State<'_, AppState>,
    project_id: i64,
    repo_name: String,
    is_private: Option<bool>,
    description: Option<String>,
) -> AppResult<Project> {
    let (token, _) = github::require_token()?;
    let (project_dir, project_title) = state.with_lib(|l| {
        let p = l.get_project(project_id)?;
        Ok((l.project_dir(&p), p.title))
    })?;

    let files = github::read_local_project_files(&project_dir)?;
    if files.is_empty() {
        return Err(AppError::msg("This project has no files to publish yet."));
    }

    let desc = description
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| format!("LaTeX manuscript: {project_title}"));

    let created = github::create_repo(&repo_name, is_private.unwrap_or(true), &desc).await?;
    let branch = if created.default_branch.trim().is_empty() {
        "main".to_string()
    } else {
        created.default_branch.clone()
    };

    let head_sha = github::push_files_commit(
        &token,
        &created.owner,
        &created.name,
        &branch,
        None,
        None,
        &files,
        "Initial manuscript upload from PreReviseResearch",
        &[],
    )
    .await?;

    let _ = snapshots::snapshot(
        &project_dir,
        &format!("Published to GitHub ({}/{})", created.owner, created.name),
    );

    let now = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
    state.with_lib(|l| {
        l.set_project_github(
            project_id,
            Some(&created.owner),
            Some(&created.name),
            &branch,
            Some(&head_sha),
            Some(&now),
            created.private,
        )
    })
}

#[tauri::command]
pub async fn github_unlink_project(
    state: State<'_, AppState>,
    project_id: i64,
) -> AppResult<Project> {
    state.with_lib(|l| l.set_project_github(project_id, None, None, "main", None, None, true))
}

// ---------- Collaborators ----------

#[tauri::command]
pub async fn github_list_collaborators(
    state: State<'_, AppState>,
    project_id: i64,
) -> AppResult<Vec<GitHubCollaborator>> {
    let info = require_linked_project(&state, project_id)?;
    github::list_collaborators(&info.owner, &info.repo).await
}

#[tauri::command]
pub async fn github_invite_collaborator(
    state: State<'_, AppState>,
    project_id: i64,
    username_or_url: String,
) -> AppResult<Vec<GitHubCollaborator>> {
    let info = require_linked_project(&state, project_id)?;
    github::invite_collaborator(&info.owner, &info.repo, &username_or_url).await
}

#[tauri::command]
pub async fn github_remove_collaborator(
    state: State<'_, AppState>,
    project_id: i64,
    username: String,
    invitation_id: Option<u64>,
) -> AppResult<Vec<GitHubCollaborator>> {
    let info = require_linked_project(&state, project_id)?;
    github::remove_collaborator(&info.owner, &info.repo, &username, invitation_id).await
}

// ---------- Sync, History, Diff & Restore ----------

#[tauri::command]
pub async fn github_sync_project(
    state: State<'_, AppState>,
    project_id: i64,
    commit_message: Option<String>,
    co_authors: Option<Vec<String>>,
    resolutions: Option<Vec<ConflictResolution>>,
) -> AppResult<GitHubSyncResult> {
    let info = require_linked_project(&state, project_id)?;
    let msg = commit_message.unwrap_or_default();
    let authors = co_authors.unwrap_or_default();
    let res = resolutions.unwrap_or_default();

    let result = github::sync_project_files(
        &info.dir,
        &info.owner,
        &info.repo,
        &info.branch,
        info.last_sha.as_deref(),
        &msg,
        &authors,
        &res,
    )
    .await?;

    if result.status != "conflict" {
        if let Some(ref sha) = result.new_sha {
            let now = chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string();
            let _ = state.with_lib(|l| {
                l.set_project_github(
                    project_id,
                    Some(&info.owner),
                    Some(&info.repo),
                    &info.branch,
                    Some(sha),
                    Some(&now),
                    info.private,
                )
            })?;
        }
    }

    Ok(result)
}

#[tauri::command]
pub async fn github_list_commits(
    state: State<'_, AppState>,
    project_id: i64,
) -> AppResult<Vec<GitHubCommitEntry>> {
    let info = require_linked_project(&state, project_id)?;
    github::list_commits(&info.owner, &info.repo, &info.branch).await
}

#[tauri::command]
pub async fn github_diff_commits(
    state: State<'_, AppState>,
    project_id: i64,
    from_sha: String,
    to_sha: Option<String>,
) -> AppResult<Vec<FileDiff>> {
    let info = require_linked_project(&state, project_id)?;
    github::diff_commits(&info.dir, &info.owner, &info.repo, &from_sha, to_sha.as_deref()).await
}

#[tauri::command]
pub async fn github_generate_revision_diff_pdf(
    state: State<'_, AppState>,
    project_id: i64,
    from_sha: String,
    to_sha: Option<String>,
) -> AppResult<RevisionDiffResult> {
    let info = require_linked_project(&state, project_id)?;
    github::generate_revision_diff_pdf(
        &info.dir,
        &info.main_file,
        &info.owner,
        &info.repo,
        &from_sha,
        to_sha.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn github_restore_commit(
    state: State<'_, AppState>,
    project_id: i64,
    sha: String,
) -> AppResult<Snapshot> {
    let info = require_linked_project(&state, project_id)?;
    github::restore_commit(&info.dir, &info.owner, &info.repo, &sha).await
}
