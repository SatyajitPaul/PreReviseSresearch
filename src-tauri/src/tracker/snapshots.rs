//! Project snapshots: one git repository per project directory (via libgit2, so no
//! git install is needed). The user's git identity and config are never used for commits.

use crate::error::{AppError, AppResult};
use git2::{
    build::CheckoutBuilder, Delta, DiffFindOptions, DiffOptions, ErrorCode, IndexAddOption, Oid,
    Repository, RepositoryInitOptions, Signature, Sort, StatusOptions,
};
use serde::Serialize;
use std::fs;
use std::path::Path;

pub const MAX_SNAPSHOTS: usize = 200;
const AUTHOR_NAME: &str = "PreReviseResearch";
const AUTHOR_EMAIL: &str = "snapshots@prerevise.local";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    /// Full sha.
    pub id: String,
    /// First 7 characters of the sha.
    pub short_id: String,
    pub message: String,
    /// RFC 3339 UTC.
    pub at: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    /// "hunk" | "context" | "add" | "del"
    pub kind: String,
    pub old_line: Option<u32>,
    pub new_line: Option<u32>,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub path: String,
    /// "added" | "deleted" | "modified" | "renamed"
    pub status: String,
    pub binary: bool,
    pub lines: Vec<DiffLine>,
}

fn short(id: Oid) -> String {
    id.to_string()[..7].to_string()
}

fn to_snapshot(c: &git2::Commit) -> Snapshot {
    let at = chrono::DateTime::from_timestamp(c.time().seconds(), 0)
        .unwrap_or_default()
        .format("%Y-%m-%dT%H:%M:%SZ")
        .to_string();
    Snapshot {
        id: c.id().to_string(),
        short_id: short(c.id()),
        message: c.message().unwrap_or("").trim_end().to_string(),
        at,
    }
}

/// Open the repository that lives exactly at `dir` (never a parent's).
fn open(dir: &Path) -> AppResult<Option<Repository>> {
    if !dir.join(".git").exists() {
        return Ok(None);
    }
    Ok(Some(Repository::open(dir)?))
}

fn open_or_init(dir: &Path) -> AppResult<Repository> {
    if !dir.is_dir() {
        return Err(AppError::msg("The project folder is missing"));
    }
    if let Some(r) = open(dir)? {
        return Ok(r);
    }
    let mut opts = RepositoryInitOptions::new();
    opts.initial_head("main").no_reinit(true);
    Ok(Repository::init_opts(dir, &opts)?)
}

fn require_repo(dir: &Path) -> AppResult<Repository> {
    open(dir)?.ok_or_else(|| AppError::msg("This project has no snapshots yet"))
}

/// Make sure build output is never snapshotted.
fn ensure_gitignore(dir: &Path) -> AppResult<()> {
    let path = dir.join(".gitignore");
    let existing = fs::read_to_string(&path).unwrap_or_default();
    let has = existing
        .lines()
        .map(str::trim)
        .any(|l| matches!(l, "build/" | "build" | "/build/" | "/build"));
    if !has {
        let mut s = existing;
        if !s.is_empty() && !s.ends_with('\n') {
            s.push('\n');
        }
        s.push_str("build/\n");
        super::letter::write_atomic(&path, &s)?;
    }
    Ok(())
}

fn signature() -> AppResult<Signature<'static>> {
    Ok(Signature::now(AUTHOR_NAME, AUTHOR_EMAIL)?)
}

fn head_commit(repo: &Repository) -> AppResult<Option<git2::Commit<'_>>> {
    match repo.head() {
        Ok(h) => Ok(Some(h.peel_to_commit()?)),
        Err(e) if matches!(e.code(), ErrorCode::UnbornBranch | ErrorCode::NotFound) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

fn commit_tree(repo: &Repository, tree_id: Oid, message: &str) -> AppResult<Snapshot> {
    let tree = repo.find_tree(tree_id)?;
    let sig = signature()?;
    let parent = head_commit(repo)?;
    let parents: Vec<&git2::Commit> = parent.iter().collect();
    let id = repo.commit(Some("HEAD"), &sig, &sig, message, &tree, &parents)?;
    Ok(to_snapshot(&repo.find_commit(id)?))
}

/// Commit the whole project (respecting .gitignore, including deletions). Commits
/// even when nothing changed, so the snapshot marks the moment.
pub fn snapshot(dir: &Path, message: &str) -> AppResult<Snapshot> {
    let repo = open_or_init(dir)?;
    ensure_gitignore(dir)?;
    let mut index = repo.index()?;
    index.add_all(["*"].iter(), IndexAddOption::DEFAULT, None)?;
    index.update_all(["*"].iter(), None)?;
    index.write()?;
    let tree_id = index.write_tree()?;
    let message = if message.trim().is_empty() { "Snapshot" } else { message.trim() };
    commit_tree(&repo, tree_id, message)
}

/// Newest first, at most [`MAX_SNAPSHOTS`]. Empty when the project has no repository.
pub fn list_snapshots(dir: &Path) -> AppResult<Vec<Snapshot>> {
    let Some(repo) = open(dir)? else { return Ok(vec![]) };
    if head_commit(&repo)?.is_none() {
        return Ok(vec![]);
    }
    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)?;
    walk.push_head()?;
    let mut out = vec![];
    for id in walk.take(MAX_SNAPSHOTS) {
        out.push(to_snapshot(&repo.find_commit(id?)?));
    }
    Ok(out)
}

fn find_commit<'r>(repo: &'r Repository, id: &str) -> AppResult<git2::Commit<'r>> {
    repo.revparse_single(id.trim())
        .and_then(|o| o.peel_to_commit())
        .map_err(|_| AppError::msg(format!("Snapshot {id} not found")))
}

fn text(bytes: &[u8]) -> String {
    let s = String::from_utf8_lossy(bytes);
    s.trim_end_matches('\n').trim_end_matches('\r').to_string()
}

/// Changed files between snapshot `from` and snapshot `to` (or the current files
/// when `to` is `None`), with 3 lines of context, sorted by path.
pub fn diff_snapshots(dir: &Path, from: &str, to: Option<&str>) -> AppResult<Vec<FileDiff>> {
    let repo = require_repo(dir)?;
    let old_tree = find_commit(&repo, from)?.tree()?;
    let mut opts = DiffOptions::new();
    opts.context_lines(3);
    let mut diff = match to {
        Some(to) => {
            let new_tree = find_commit(&repo, to)?.tree()?;
            repo.diff_tree_to_tree(Some(&old_tree), Some(&new_tree), Some(&mut opts))?
        }
        None => {
            opts.include_untracked(true)
                .recurse_untracked_dirs(true)
                .show_untracked_content(true);
            repo.diff_tree_to_workdir_with_index(Some(&old_tree), Some(&mut opts))?
        }
    };
    diff.find_similar(Some(DiffFindOptions::new().renames(true)))?;

    let mut out = vec![];
    for idx in 0..diff.deltas().len() {
        let delta = diff.get_delta(idx).expect("delta index in range");
        let status = match delta.status() {
            Delta::Added | Delta::Untracked | Delta::Copied => "added",
            Delta::Deleted => "deleted",
            Delta::Renamed => "renamed",
            Delta::Modified | Delta::Typechange => "modified",
            _ => continue,
        };
        let file = if delta.status() == Delta::Deleted { delta.old_file() } else { delta.new_file() };
        let path = file
            .path()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        let patch = git2::Patch::from_diff(&diff, idx)?;
        let binary = delta.flags().is_binary() || patch.as_ref().map(|p| p.delta().flags().is_binary()).unwrap_or(false);
        let mut lines = vec![];
        if let (false, Some(patch)) = (binary, patch.as_ref()) {
            for h in 0..patch.num_hunks() {
                let (hunk, n) = patch.hunk(h)?;
                lines.push(DiffLine {
                    kind: "hunk".into(),
                    old_line: None,
                    new_line: None,
                    text: format!(
                        "@@ -{},{} +{},{} @@",
                        hunk.old_start(),
                        hunk.old_lines(),
                        hunk.new_start(),
                        hunk.new_lines()
                    ),
                });
                for l in 0..n {
                    let line = patch.line_in_hunk(h, l)?;
                    let kind = match line.origin() {
                        ' ' => "context",
                        '+' => "add",
                        '-' => "del",
                        _ => continue, // "\ No newline at end of file" markers
                    };
                    lines.push(DiffLine {
                        kind: kind.into(),
                        old_line: line.old_lineno(),
                        new_line: line.new_lineno(),
                        text: text(line.content()),
                    });
                }
            }
        }
        // A rename with identical content and a mode-only change have nothing to show; keep them.
        out.push(FileDiff { path, status: status.into(), binary, lines });
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

/// True when the working files differ from the last snapshot (ignored files excluded).
fn has_changes(repo: &Repository) -> AppResult<bool> {
    let mut opts = StatusOptions::new();
    opts.include_untracked(true).recurse_untracked_dirs(true).include_ignored(false);
    Ok(!repo.statuses(Some(&mut opts))?.is_empty())
}

/// Bring the working files back to snapshot `id`. Unsaved differences are kept in a
/// "Before restoring …" snapshot first. History stays linear: the restore is a new
/// commit on the current branch.
pub fn restore_snapshot(dir: &Path, id: &str) -> AppResult<Snapshot> {
    let repo = require_repo(dir)?;
    let target = find_commit(&repo, id)?;
    let short_id = short(target.id());
    ensure_gitignore(dir)?;
    if has_changes(&repo)? {
        snapshot(dir, &format!("Before restoring {short_id}"))?;
    }
    let tree = target.tree()?;
    let mut co = CheckoutBuilder::new();
    co.force().remove_untracked(true).remove_ignored(false);
    repo.checkout_tree(tree.as_object(), Some(&mut co))?;
    let mut index = repo.index()?;
    index.read_tree(&tree)?;
    index.write()?;
    commit_tree(&repo, tree.id(), &format!("Restored snapshot {short_id}"))
}

#[cfg(test)]
mod unit_tests {
    use super::*;

    #[test]
    fn snapshot_diff_restore_round_trip() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        assert!(list_snapshots(dir).unwrap().is_empty());
        fs::write(dir.join("main.tex"), "a\nb\nc\n").unwrap();
        fs::create_dir_all(dir.join("build")).unwrap();
        fs::write(dir.join("build/main.pdf"), "pdf").unwrap();
        let s1 = snapshot(dir, "first").unwrap();
        assert_eq!(s1.short_id.len(), 7);
        assert!(fs::read_to_string(dir.join(".gitignore")).unwrap().contains("build/"));

        // Empty commit allowed.
        let s2 = snapshot(dir, "again").unwrap();
        assert_ne!(s1.id, s2.id);
        assert!(diff_snapshots(dir, &s1.id, Some(&s2.id)).unwrap().is_empty());

        fs::write(dir.join("main.tex"), "a\nB\nc\n").unwrap();
        fs::write(dir.join("new.tex"), "new\n").unwrap();
        let d = diff_snapshots(dir, &s1.short_id, None).unwrap();
        assert_eq!(d.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), ["main.tex", "new.tex"]);
        assert_eq!(d[0].status, "modified");
        assert_eq!(d[1].status, "added");
        assert_eq!(d[0].lines[0].text, "@@ -1,3 +1,3 @@");
        assert!(d[0].lines.iter().any(|l| l.kind == "del" && l.text == "b" && l.old_line == Some(2)));
        assert!(d[0].lines.iter().any(|l| l.kind == "add" && l.text == "B" && l.new_line == Some(2)));

        let r = restore_snapshot(dir, &s1.id).unwrap();
        assert_eq!(r.message, format!("Restored snapshot {}", s1.short_id));
        assert!(!dir.join("new.tex").exists());
        assert_eq!(fs::read_to_string(dir.join("main.tex")).unwrap(), "a\nb\nc\n");
        assert!(dir.join("build/main.pdf").exists());
        let list = list_snapshots(dir).unwrap();
        let msgs: Vec<_> = list.iter().map(|s| s.message.as_str()).collect();
        assert_eq!(
            msgs,
            [
                format!("Restored snapshot {}", s1.short_id).as_str(),
                &format!("Before restoring {}", s1.short_id),
                "again",
                "first"
            ]
        );
        // The backup holds the pre-restore content.
        let back = diff_snapshots(dir, &list[0].id, Some(&list[1].id)).unwrap();
        assert_eq!(back.len(), 2);
        // Nothing changed after restore -> no extra backup next time.
        let repo = Repository::open(dir).unwrap();
        assert!(!has_changes(&repo).unwrap());
        assert!(repo.head().unwrap().is_branch());
    }
}
