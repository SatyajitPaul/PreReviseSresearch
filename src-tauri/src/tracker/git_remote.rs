//! Git Remote Sync (GitHub / GitLab / Overleaf Git) via system `git` CLI.
//!
//! Operates exclusively on `<project_dir>/.git`, keeping PreReviseResearch's private
//! `<project_dir>/.prr-snapshots/` store completely separate. All `git` invocations run
//! non-interactively with `GIT_TERMINAL_PROMPT=0`, and optional HTTPS tokens are passed
//! ephemerally per command without ever being written to `.git/config` or surfaced in logs.

use crate::error::{AppError, AppResult};
use serde::Serialize;
use std::fs;
use std::path::Path;
use std::process::{Command, Stdio};

const REQUIRED_GITIGNORE: &[&str] = &[
    "build/",
    ".prr-snapshots/",
    "*.synctex.gz",
    "*.prr-tmp",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRemoteStatus {
    pub git_available: bool,
    pub initialized: bool,
    pub remote_url: Option<String>,
    pub branch: String,
    pub ahead: u32,
    pub behind: u32,
    pub dirty_files: usize,
    pub last_commit: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitSyncResult {
    pub ok: bool,
    pub summary: String,
    pub conflicts: Vec<String>,
}

struct CmdOutput {
    success: bool,
    stdout: String,
    stderr: String,
}

fn git_command(cwd: Option<&Path>) -> Command {
    let mut cmd = Command::new("git");
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    cmd.env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd
}

fn run_git(cwd: &Path, args: &[&str]) -> AppResult<CmdOutput> {
    let output = git_command(Some(cwd))
        .args(args)
        .output()
        .map_err(|e| AppError::msg(format!("Could not invoke git: {e}")))?;
    Ok(CmdOutput {
        success: output.status.success(),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    })
}

fn run_git_with_token(cwd: &Path, args: &[&str], token: Option<&str>) -> AppResult<CmdOutput> {
    let clean_token = token.map(str::trim).filter(|t| !t.is_empty());
    let mut cmd = git_command(Some(cwd));
    let mut redact_secrets: Vec<String> = Vec::new();

    if let Some(tok) = clean_token {
        let b64 = base64_encode(format!("x-access-token:{tok}").as_bytes());
        cmd.arg("-c")
            .arg(format!("http.extraHeader=AUTHORIZATION: basic {b64}"));
        redact_secrets.push(tok.to_string());
        redact_secrets.push(b64);
    }

    cmd.args(args);
    let output = cmd
        .output()
        .map_err(|e| AppError::msg(format!("Could not invoke git: {e}")))?;

    let mut stdout = String::from_utf8_lossy(&output.stdout).into_owned();
    let mut stderr = String::from_utf8_lossy(&output.stderr).into_owned();
    for secret in &redact_secrets {
        if !secret.is_empty() {
            stdout = stdout.replace(secret, "[REDACTED]");
            stderr = stderr.replace(secret, "[REDACTED]");
        }
    }

    Ok(CmdOutput {
        success: output.status.success(),
        stdout,
        stderr,
    })
}

fn is_git_available() -> bool {
    git_command(None)
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

fn validate_remote_url(url: &str) -> AppResult<String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err(AppError::msg("Remote repository URL cannot be empty"));
    }
    if trimmed.starts_with('-') {
        return Err(AppError::msg(
            "Invalid remote URL: must not start with '-'",
        ));
    }
    if trimmed.chars().any(|c| matches!(c, '\n' | '\r' | '\0')) {
        return Err(AppError::msg(
            "Invalid remote URL: contains control characters",
        ));
    }
    Ok(trimmed.to_string())
}

fn validate_branch(branch: &str) -> AppResult<String> {
    let trimmed = branch.trim();
    let name = if trimmed.is_empty() { "main" } else { trimmed };
    if name.starts_with('-') || name.starts_with('/') || name.ends_with('/') || name.ends_with('.') {
        return Err(AppError::msg(format!("Invalid Git branch name: {name}")));
    }
    if name.contains("..")
        || name.ends_with(".lock")
        || name.chars().any(|c| {
            c.is_whitespace()
                || c.is_control()
                || matches!(c, '~' | '^' | ':' | '?' | '*' | '[' | '\\')
        })
    {
        return Err(AppError::msg(format!("Invalid Git branch name: {name}")));
    }
    Ok(name.to_string())
}

fn current_branch(project_dir: &Path) -> String {
    if let Ok(out) = run_git(project_dir, &["symbolic-ref", "--short", "HEAD"]) {
        let b = out.stdout.trim();
        if out.success && !b.is_empty() {
            return b.to_string();
        }
    }
    if let Ok(out) = run_git(project_dir, &["rev-parse", "--abbrev-ref", "HEAD"]) {
        let b = out.stdout.trim();
        if out.success && !b.is_empty() && b != "HEAD" {
            return b.to_string();
        }
    }
    "main".to_string()
}

fn ensure_gitignore(project_dir: &Path) -> AppResult<()> {
    let path = project_dir.join(".gitignore");
    let existing = fs::read_to_string(&path).unwrap_or_default();
    let existing_lines: Vec<&str> = existing.lines().map(str::trim).collect();
    let mut additions = Vec::new();
    for rule in REQUIRED_GITIGNORE {
        if !existing_lines.contains(rule) {
            additions.push(*rule);
        }
    }
    if additions.is_empty() {
        return Ok(());
    }
    let mut updated = existing;
    if !updated.is_empty() && !updated.ends_with('\n') {
        updated.push('\n');
    }
    for rule in additions {
        updated.push_str(rule);
        updated.push('\n');
    }
    super::letter::write_atomic(&path, &updated)?;
    Ok(())
}

fn ensure_git_identity(project_dir: &Path) -> AppResult<()> {
    let has_name = run_git(project_dir, &["config", "user.name"])
        .map(|o| o.success && !o.stdout.trim().is_empty())
        .unwrap_or(false);
    if !has_name {
        let _ = run_git(project_dir, &["config", "user.name", "PreReviseResearch"])?;
    }
    let has_email = run_git(project_dir, &["config", "user.email"])
        .map(|o| o.success && !o.stdout.trim().is_empty())
        .unwrap_or(false);
    if !has_email {
        let _ = run_git(
            project_dir,
            &["config", "user.email", "author@prerevise.local"],
        )?;
    }
    Ok(())
}

fn has_head_commit(project_dir: &Path) -> bool {
    run_git(project_dir, &["rev-parse", "--verify", "HEAD"])
        .map(|o| o.success)
        .unwrap_or(false)
}

fn parse_ahead_behind(project_dir: &Path, branch: &str) -> (u32, u32) {
    let specs = [
        "HEAD...@{upstream}".to_string(),
        format!("HEAD...origin/{branch}"),
    ];
    for spec in &specs {
        if let Ok(out) = run_git(project_dir, &["rev-list", "--left-right", "--count", spec]) {
            if out.success {
                let mut parts = out.stdout.split_whitespace();
                if let (Some(a), Some(b)) = (parts.next(), parts.next()) {
                    let ahead = a.parse::<u32>().unwrap_or(0);
                    let behind = b.parse::<u32>().unwrap_or(0);
                    return (ahead, behind);
                }
            }
        }
    }
    (0, 0)
}

/// Inspect `<project_dir>/.git` availability, configured remote, branch, ahead/behind
/// counts, dirty file count, and latest commit summary.
pub fn remote_status(project_dir: &Path) -> AppResult<GitRemoteStatus> {
    if !is_git_available() {
        return Ok(GitRemoteStatus {
            git_available: false,
            initialized: false,
            remote_url: None,
            branch: "main".into(),
            ahead: 0,
            behind: 0,
            dirty_files: 0,
            last_commit: None,
        });
    }

    if !project_dir.join(".git").exists() {
        return Ok(GitRemoteStatus {
            git_available: true,
            initialized: false,
            remote_url: None,
            branch: "main".into(),
            ahead: 0,
            behind: 0,
            dirty_files: 0,
            last_commit: None,
        });
    }

    let remote_url = run_git(project_dir, &["remote", "get-url", "origin"])
        .ok()
        .filter(|o| o.success)
        .map(|o| o.stdout.trim().to_string())
        .filter(|s| !s.is_empty());

    let branch = current_branch(project_dir);

    let dirty_files = run_git(project_dir, &["status", "--porcelain"])
        .ok()
        .filter(|o| o.success)
        .map(|o| o.stdout.lines().filter(|l| !l.trim().is_empty()).count())
        .unwrap_or(0);

    let last_commit = run_git(project_dir, &["log", "-1", "--pretty=%h %s"])
        .ok()
        .filter(|o| o.success)
        .map(|o| o.stdout.trim().to_string())
        .filter(|s| !s.is_empty());

    let (ahead, behind) = if last_commit.is_some() {
        parse_ahead_behind(project_dir, &branch)
    } else {
        (0, 0)
    };

    Ok(GitRemoteStatus {
        git_available: true,
        initialized: true,
        remote_url,
        branch,
        ahead,
        behind,
        dirty_files,
        last_commit,
    })
}

/// Initialize `<project_dir>/.git` if needed, ensure `.gitignore` ignores build/snapshot
/// artifacts, configure `origin` remote URL, and set the active branch.
pub fn configure_remote(
    project_dir: &Path,
    url: &str,
    branch: &str,
) -> AppResult<GitRemoteStatus> {
    let clean_url = validate_remote_url(url)?;
    let clean_branch = validate_branch(branch)?;

    if !is_git_available() {
        return Err(AppError::msg(
            "Git is not installed or not available on PATH",
        ));
    }
    if !project_dir.is_dir() {
        return Err(AppError::msg("Project folder not found"));
    }

    if !project_dir.join(".git").exists() {
        let init = run_git(project_dir, &["init", "-b", &clean_branch])?;
        if !init.success {
            // Fallback for older Git versions (< 2.28) without `init -b`
            let fallback = run_git(project_dir, &["init"])?;
            if !fallback.success {
                return Err(AppError::msg(format!(
                    "Failed to initialize Git repository: {}",
                    first_err_line(&fallback)
                )));
            }
            let ref_name = format!("refs/heads/{clean_branch}");
            let _ = run_git(project_dir, &["symbolic-ref", "HEAD", &ref_name])?;
        }
    } else if current_branch(project_dir) != clean_branch {
        if has_head_commit(project_dir) {
            let co = run_git(project_dir, &["checkout", "-B", &clean_branch])?;
            if !co.success {
                return Err(AppError::msg(format!(
                    "Could not switch to branch {clean_branch}: {}",
                    first_err_line(&co)
                )));
            }
        } else {
            let ref_name = format!("refs/heads/{clean_branch}");
            let _ = run_git(project_dir, &["symbolic-ref", "HEAD", &ref_name])?;
        }
    }

    ensure_gitignore(project_dir)?;
    ensure_git_identity(project_dir)?;
    let _ = run_git(project_dir, &["config", "core.autocrlf", "false"]);

    let has_origin = run_git(project_dir, &["remote", "get-url", "origin"])
        .map(|o| o.success)
        .unwrap_or(false);
    let remote_res = if has_origin {
        run_git(project_dir, &["remote", "set-url", "origin", &clean_url])?
    } else {
        run_git(project_dir, &["remote", "add", "origin", &clean_url])?
    };
    if !remote_res.success {
        return Err(AppError::msg(format!(
            "Could not configure origin remote: {}",
            first_err_line(&remote_res)
        )));
    }

    remote_status(project_dir)
}

/// Stage and commit any local changes, then push to `origin <branch>`.
/// If `token` is provided, passes it ephemerally via `-c http.extraHeader=...`.
pub fn push_remote(
    project_dir: &Path,
    commit_message: &str,
    token: Option<&str>,
) -> AppResult<GitSyncResult> {
    require_configured_repo(project_dir)?;
    ensure_gitignore(project_dir)?;
    ensure_git_identity(project_dir)?;
    let _ = run_git(project_dir, &["config", "core.autocrlf", "false"]);

    let branch = validate_branch(&current_branch(project_dir))?;
    let status = run_git(project_dir, &["status", "--porcelain"])?;
    if status.success && !status.stdout.trim().is_empty() {
        let add = run_git(project_dir, &["add", "-A"])?;
        if !add.success {
            return Ok(GitSyncResult {
                ok: false,
                summary: format!("Failed to stage changes: {}", first_err_line(&add)),
                conflicts: vec![],
            });
        }
        let staged_clean = run_git(project_dir, &["diff", "--cached", "--quiet"])
            .map(|o| o.success)
            .unwrap_or(false);
        if !staged_clean {
            let msg = if commit_message.trim().is_empty() {
                "Update manuscript"
            } else {
                commit_message.trim()
            };
            let commit = run_git(project_dir, &["commit", "-m", msg])?;
            if !commit.success {
                return Ok(GitSyncResult {
                    ok: false,
                    summary: format!("Failed to create commit: {}", first_err_line(&commit)),
                    conflicts: vec![],
                });
            }
        }
    }

    if !has_head_commit(project_dir) {
        return Ok(GitSyncResult {
            ok: false,
            summary: "Nothing to push yet — add a file to the project first.".into(),
            conflicts: vec![],
        });
    }

    let push = run_git_with_token(project_dir, &["push", "-u", "origin", &branch], token)?;
    if push.success {
        Ok(GitSyncResult {
            ok: true,
            summary: format!("Pushed changes to origin/{branch}"),
            conflicts: vec![],
        })
    } else {
        Ok(GitSyncResult {
            ok: false,
            summary: format!("Push failed: {}", first_err_line(&push)),
            conflicts: vec![],
        })
    }
}

/// Pull latest changes from `origin <branch>` with `--no-edit` and report any merge conflicts.
pub fn pull_remote(project_dir: &Path, token: Option<&str>) -> AppResult<GitSyncResult> {
    require_configured_repo(project_dir)?;
    ensure_git_identity(project_dir)?;

    let branch = validate_branch(&current_branch(project_dir))?;

    // If this is an unborn repo whose only untracked .gitignore is our auto-generated default,
    // temporarily remove it so `git pull` won't refuse to overwrite a remote .gitignore.
    let gitignore_path = project_dir.join(".gitignore");
    let default_ignore = format!("{}\n", REQUIRED_GITIGNORE.join("\n"));
    let stashed_default_ignore = !has_head_commit(project_dir)
        && fs::read_to_string(&gitignore_path)
            .map(|c| c == default_ignore)
            .unwrap_or(false);
    if stashed_default_ignore {
        let _ = fs::remove_file(&gitignore_path);
    }

    let pull = run_git_with_token(
        project_dir,
        &["pull", "--no-edit", "origin", &branch],
        token,
    )?;

    if stashed_default_ignore {
        let _ = ensure_gitignore(project_dir);
    }

    let conflicts = unmerged_conflict_paths(project_dir);
    if !conflicts.is_empty() {
        return Ok(GitSyncResult {
            ok: false,
            summary: format!(
                "Pull completed with {} merge conflict(s)",
                conflicts.len()
            ),
            conflicts,
        });
    }

    if pull.success {
        let note = if pull.stdout.contains("Already up to date") {
            format!("Already up to date with origin/{branch}")
        } else {
            format!("Pulled latest changes from origin/{branch}")
        };
        Ok(GitSyncResult {
            ok: true,
            summary: note,
            conflicts: vec![],
        })
    } else {
        Ok(GitSyncResult {
            ok: false,
            summary: format!("Pull failed: {}", first_err_line(&pull)),
            conflicts: vec![],
        })
    }
}

fn require_configured_repo(project_dir: &Path) -> AppResult<()> {
    if !is_git_available() {
        return Err(AppError::msg(
            "Git is not installed or not available on PATH",
        ));
    }
    if !project_dir.join(".git").exists() {
        return Err(AppError::msg(
            "Git remote is not configured for this project yet",
        ));
    }
    let has_origin = run_git(project_dir, &["remote", "get-url", "origin"])
        .map(|o| o.success && !o.stdout.trim().is_empty())
        .unwrap_or(false);
    if !has_origin {
        return Err(AppError::msg("No 'origin' remote is configured"));
    }
    Ok(())
}

fn unmerged_conflict_paths(project_dir: &Path) -> Vec<String> {
    run_git(project_dir, &["diff", "--name-only", "--diff-filter=U"])
        .ok()
        .filter(|o| o.success)
        .map(|o| {
            o.stdout
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .map(|l| l.replace('\\', "/"))
                .collect()
        })
        .unwrap_or_default()
}

fn first_err_line(out: &CmdOutput) -> String {
    let text = if !out.stderr.trim().is_empty() {
        out.stderr.trim()
    } else {
        out.stdout.trim()
    };
    text.lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("Unknown git error")
        .to_string()
}

/// Standard RFC 4648 Base64 encoder (zero external dependencies).
fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = u32::from(chunk[0]);
        let b1 = if chunk.len() > 1 { u32::from(chunk[1]) } else { 0 };
        let b2 = if chunk.len() > 2 { u32::from(chunk[2]) } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((triple >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(triple & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_argument_injection_in_url_and_branch() {
        assert!(validate_remote_url("").is_err());
        assert!(validate_remote_url("   ").is_err());
        assert!(validate_remote_url("--upload-pack=evil").is_err());
        assert!(validate_remote_url("-uhttps://example.com").is_err());
        assert!(validate_remote_url("https://github.com/user/repo.git\nevil").is_err());
        assert_eq!(
            validate_remote_url("  https://github.com/user/repo.git  ").unwrap(),
            "https://github.com/user/repo.git"
        );

        assert!(validate_branch("-f").is_err());
        assert!(validate_branch("main..evil").is_err());
        assert!(validate_branch("bad branch").is_err());
        assert_eq!(validate_branch("").unwrap(), "main");
        assert_eq!(validate_branch("feature/revision-1").unwrap(), "feature/revision-1");
    }

    #[test]
    fn base64_encodes_rfc4648_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foob"), "Zm9vYg==");
        assert_eq!(base64_encode(b"fooba"), "Zm9vYmE=");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
        assert_eq!(
            base64_encode(b"x-access-token:ghp_test123"),
            "eC1hY2Nlc3MtdG9rZW46Z2hwX3Rlc3QxMjM="
        );
    }

    #[test]
    fn bare_remote_configure_push_pull_round_trip() {
        if !is_git_available() {
            eprintln!("git not available on PATH; skipping round-trip test");
            return;
        }

        let tmp = tempfile::tempdir().unwrap();
        let bare = tmp.path().join("origin.git");
        let repo_a = tmp.path().join("project_a");
        let repo_b = tmp.path().join("project_b");
        fs::create_dir_all(&bare).unwrap();
        fs::create_dir_all(&repo_a).unwrap();
        fs::create_dir_all(&repo_b).unwrap();

        let init_bare = run_git(&bare, &["init", "--bare", "-b", "main"]).unwrap();
        if !init_bare.success {
            assert!(run_git(&bare, &["init", "--bare"]).unwrap().success);
            let _ = run_git(&bare, &["symbolic-ref", "HEAD", "refs/heads/main"]);
        }

        let bare_url = bare.to_string_lossy().into_owned();
        let st_before = remote_status(&repo_a).unwrap();
        assert!(st_before.git_available);
        assert!(!st_before.initialized);

        fs::write(repo_a.join("main.tex"), "\\documentclass{article}\n").unwrap();
        fs::create_dir_all(repo_a.join("build")).unwrap();
        fs::write(repo_a.join("build/main.pdf"), "ignored").unwrap();

        let st_cfg = configure_remote(&repo_a, &bare_url, "main").unwrap();
        assert!(st_cfg.initialized);
        assert_eq!(st_cfg.branch, "main");
        assert_eq!(st_cfg.remote_url.as_deref(), Some(bare_url.as_str()));
        let gitignore = fs::read_to_string(repo_a.join(".gitignore")).unwrap();
        assert!(gitignore.contains("build/"));
        assert!(gitignore.contains(".prr-snapshots/"));

        let push1 = push_remote(&repo_a, "Initial commit", None).unwrap();
        assert!(push1.ok, "push1 failed: {}", push1.summary);

        let st_after_push = remote_status(&repo_a).unwrap();
        assert_eq!(st_after_push.dirty_files, 0);
        assert!(st_after_push
            .last_commit
            .as_deref()
            .is_some_and(|c| c.contains("Initial commit")));

        // Pull into second project folder
        configure_remote(&repo_b, &bare_url, "main").unwrap();
        let pull1 = pull_remote(&repo_b, None).unwrap();
        assert!(pull1.ok, "pull1 failed: {}", pull1.summary);
        assert_eq!(
            fs::read_to_string(repo_b.join("main.tex")).unwrap(),
            "\\documentclass{article}\n"
        );
        assert!(!repo_b.join("build/main.pdf").exists());
    }
}
