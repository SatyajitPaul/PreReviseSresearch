//! Project snapshots via libgit2 (no git install needed).
//!
//! Each project gets a **private** git dir at `<project>/.prr-snapshots/` with the
//! project folder as its working tree. A user's own `<project>/.git` (e.g. an Overleaf
//! clone), their branch, index and `.gitignore` are never used or modified. Our ignore
//! rules live in the private repo's `info/exclude`. Commits always use a fixed identity.
//!
//! All git work on a project is serialized by a per-directory process lock, and lock
//! files left behind by a crash are cleared before writing.

use crate::error::{AppError, AppResult};
use git2::{
    build::CheckoutBuilder, Delta, DiffFindOptions, DiffOptions, ErrorCode, IndexAddOption, Oid,
    Repository, RepositoryInitOptions, Signature, Sort, StatusOptions,
};
use once_cell::sync::Lazy;
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

pub const MAX_SNAPSHOTS: usize = 200;
/// Private git dir, relative to the project folder.
pub const SNAPSHOT_DIR: &str = ".prr-snapshots";
const AUTHOR_NAME: &str = "PreReviseResearch";
const AUTHOR_EMAIL: &str = "snapshots@prerevise.local";
const BRANCH: &str = "main";
/// Written to `<gitdir>/info/exclude`.
pub const EXCLUDE_RULES: &str =
    "# Managed by PreReviseResearch\nbuild/\n.prr-snapshots/\n.git/\n.git\n.DS_Store\n*.synctex.gz\n*.prr-tmp\n";
/// A git lock file older than this is left over from a crash (we hold our own process lock).
const STALE_LOCK_AGE: Duration = Duration::from_secs(120);

static LOCKS: Lazy<Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>> = Lazy::new(Default::default);

/// Per-project-dir lock serializing all snapshot work in this process.
pub(crate) fn project_lock(dir: &Path) -> Arc<Mutex<()>> {
    let key = dir.canonicalize().unwrap_or_else(|_| dir.to_path_buf());
    let mut map = LOCKS.lock().unwrap_or_else(|e| e.into_inner());
    map.entry(key).or_default().clone()
}

pub(crate) fn hold(lock: &Mutex<()>) -> MutexGuard<'_, ()> {
    // A panic while holding the lock leaves nothing half-done in memory; carry on.
    lock.lock().unwrap_or_else(|e| e.into_inner())
}

/// Remove `index.lock`, `HEAD.lock` and `refs/heads/*.lock` older than [`STALE_LOCK_AGE`].
fn clear_stale_locks(gitdir: &Path) {
    let mut candidates = vec![gitdir.join("index.lock"), gitdir.join("HEAD.lock")];
    if let Ok(entries) = fs::read_dir(gitdir.join("refs").join("heads")) {
        candidates.extend(
            entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.extension().is_some_and(|x| x == "lock")),
        );
    }
    for p in candidates {
        let stale = p
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age > STALE_LOCK_AGE);
        if stale {
            let _ = fs::remove_file(&p);
        }
    }
}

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

fn gitdir(dir: &Path) -> PathBuf {
    dir.join(SNAPSHOT_DIR)
}

/// Open the private snapshot repo of a project, with the project folder as working
/// tree. The repo is stored bare, so no absolute path is written anywhere (sync-safe);
/// the working tree is attached in memory on every open.
pub fn open_repo(dir: &Path) -> AppResult<Option<Repository>> {
    let gd = gitdir(dir);
    if !gd.join("HEAD").is_file() {
        return Ok(None);
    }
    let repo = Repository::open_bare(&gd)?;
    repo.set_workdir(dir, false)?;
    Ok(Some(repo))
}

fn open_or_init(dir: &Path) -> AppResult<Repository> {
    if !dir.is_dir() {
        return Err(AppError::msg("The project folder is missing"));
    }
    if open_repo(dir)?.is_none() {
        let mut opts = RepositoryInitOptions::new();
        opts.bare(true).initial_head(BRANCH).no_reinit(true);
        let repo = Repository::init_opts(gitdir(dir), &opts)?;
        // Keep line endings byte-exact across macOS and Windows restores.
        if let Ok(mut cfg) = repo.config() {
            let _ = cfg.set_bool("core.autocrlf", false);
        }
    }
    ensure_exclude(dir)?;
    open_repo(dir)?.ok_or_else(|| AppError::msg("Could not create the snapshot store"))
}

fn require_repo(dir: &Path) -> AppResult<Repository> {
    open_repo(dir)?.ok_or_else(|| AppError::msg("This project has no snapshots yet"))
}

/// Our ignore rules, kept in the private repo so the user's `.gitignore` is untouched.
fn ensure_exclude(dir: &Path) -> AppResult<()> {
    let path = gitdir(dir).join("info").join("exclude");
    if fs::read_to_string(&path).ok().as_deref() != Some(EXCLUDE_RULES) {
        super::letter::write_atomic(&path, EXCLUDE_RULES)?;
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

/// Commit the whole project (respecting our excludes and the user's .gitignore,
/// including deletions). Commits even when nothing changed, so the snapshot marks the moment.
pub fn snapshot(dir: &Path, message: &str) -> AppResult<Snapshot> {
    let lock = project_lock(dir);
    let _guard = hold(&lock);
    snapshot_unlocked(dir, message)
}

fn snapshot_unlocked(dir: &Path, message: &str) -> AppResult<Snapshot> {
    let repo = open_or_init(dir)?;
    clear_stale_locks(&gitdir(dir));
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
    let lock = project_lock(dir);
    let _guard = hold(&lock);
    let Some(repo) = open_repo(dir)? else { return Ok(vec![]) };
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
    let lock = project_lock(dir);
    let _guard = hold(&lock);
    let repo = require_repo(dir)?;
    if to.is_none() {
        ensure_exclude(dir)?;
    }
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
/// commit on the current branch. Excluded paths (`.git/`, `.prr-snapshots/`, `build/`,
/// and anything the user's `.gitignore` ignores) are never touched.
pub fn restore_snapshot(dir: &Path, id: &str) -> AppResult<Snapshot> {
    let lock = project_lock(dir);
    let _guard = hold(&lock);
    let repo = require_repo(dir)?;
    let target = find_commit(&repo, id)?;
    let short_id = short(target.id());
    ensure_exclude(dir)?;
    clear_stale_locks(&gitdir(dir));
    if has_changes(&repo)? {
        snapshot_unlocked(dir, &format!("Before restoring {short_id}"))?;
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

    fn repo(dir: &Path) -> Repository {
        open_repo(dir).unwrap().expect("snapshot repo")
    }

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
        assert!(!dir.join(".gitignore").exists(), "user .gitignore must not be created");
        assert!(!dir.join(".git").exists());
        assert_eq!(fs::read_to_string(dir.join(".prr-snapshots/info/exclude")).unwrap(), EXCLUDE_RULES);

        // Empty commit allowed.
        let s2 = snapshot(dir, "again").unwrap();
        assert_ne!(s1.id, s2.id);
        assert!(diff_snapshots(dir, &s1.id, Some(&s2.id)).unwrap().is_empty());
        assert!(diff_snapshots(dir, &s2.id, None).unwrap().is_empty(), "build/ and .prr-snapshots/ ignored");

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
        let repo = repo(dir);
        assert!(!has_changes(&repo).unwrap());
        assert!(repo.head().unwrap().is_branch());
        assert_eq!(repo.head().unwrap().shorthand(), Some("main"));
    }

    fn index_entries(r: &Repository) -> Vec<(Vec<u8>, Oid)> {
        r.index().unwrap().iter().map(|e| (e.path, e.id)).collect()
    }

    #[test]
    fn user_git_repo_is_never_touched() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        // The user's own repo (e.g. an Overleaf clone): a commit, a staged file, an untracked file.
        let user = Repository::init(dir).unwrap();
        fs::write(dir.join("main.tex"), "v1\n").unwrap();
        let sig = Signature::now("Student", "student@example.com").unwrap();
        let mut idx = user.index().unwrap();
        idx.add_path(Path::new("main.tex")).unwrap();
        idx.write().unwrap();
        let tree = user.find_tree(idx.write_tree().unwrap()).unwrap();
        user.commit(Some("HEAD"), &sig, &sig, "user commit", &tree, &[]).unwrap();
        fs::write(dir.join("staged.tex"), "staged\n").unwrap();
        idx.add_path(Path::new("staged.tex")).unwrap();
        idx.write().unwrap();
        fs::write(dir.join("untracked.tex"), "mine\n").unwrap();
        let head_before = user.head().unwrap().target().unwrap();
        let branch_before = user.head().unwrap().name().unwrap().to_string();
        let index_before = index_entries(&user);
        let config_before = fs::read(dir.join(".git/config")).unwrap();

        let s1 = snapshot(dir, "one").unwrap();
        let snap_repo = repo(dir);
        let snap_tree = snap_repo.find_commit(Oid::from_str(&s1.id).unwrap()).unwrap().tree().unwrap();
        assert!(snap_tree.get_path(Path::new("untracked.tex")).is_ok());
        assert!(snap_tree.get_path(Path::new(".git")).is_err(), "user's .git must not be snapshotted");
        assert!(snap_tree.get_path(Path::new(".prr-snapshots")).is_err());
        fs::write(dir.join("main.tex"), "v2\n").unwrap();
        fs::write(dir.join("later.tex"), "later\n").unwrap();
        snapshot(dir, "two").unwrap();
        restore_snapshot(dir, &s1.id).unwrap();

        assert_eq!(fs::read_to_string(dir.join("main.tex")).unwrap(), "v1\n");
        assert!(!dir.join("later.tex").exists());
        assert_eq!(fs::read_to_string(dir.join("untracked.tex")).unwrap(), "mine\n");
        assert!(!dir.join(".gitignore").exists());

        let user = Repository::open(dir).unwrap();
        assert_eq!(user.head().unwrap().target().unwrap(), head_before);
        assert_eq!(user.head().unwrap().name().unwrap(), branch_before);
        assert_eq!(index_entries(&user), index_before);
        assert_eq!(fs::read(dir.join(".git/config")).unwrap(), config_before);
        let mut opts = StatusOptions::new();
        opts.include_untracked(true);
        let untracked: Vec<String> = user
            .statuses(Some(&mut opts))
            .unwrap()
            .iter()
            .filter(|e| e.status().is_wt_new())
            .filter_map(|e| e.path().map(String::from))
            .collect();
        assert!(untracked.contains(&"untracked.tex".to_string()), "{untracked:?}");
    }

    #[test]
    fn concurrent_snapshots_all_succeed() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().to_path_buf();
        fs::write(dir.join("main.tex"), "x\n").unwrap();
        let handles: Vec<_> = (0..8)
            .map(|i| {
                let dir = dir.clone();
                std::thread::spawn(move || {
                    fs::write(dir.join(format!("f{i}.tex")), format!("{i}\n")).unwrap();
                    snapshot(&dir, &format!("t{i}")).map(|_| ())
                })
            })
            .collect();
        for h in handles {
            h.join().unwrap().unwrap();
        }
        assert_eq!(list_snapshots(&dir).unwrap().len(), 8);
    }

    #[test]
    fn stale_index_lock_is_recovered() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        fs::write(dir.join("main.tex"), "x\n").unwrap();
        snapshot(dir, "one").unwrap();
        let lock = dir.join(".prr-snapshots/index.lock");
        let old = std::time::SystemTime::now() - Duration::from_secs(600);
        for p in [lock.clone(), dir.join(".prr-snapshots/refs/heads/main.lock")] {
            fs::File::create(&p).unwrap().set_modified(old).unwrap();
        }
        fs::write(dir.join("main.tex"), "y\n").unwrap();
        snapshot(dir, "two").unwrap();
        assert!(!lock.exists());
        assert_eq!(list_snapshots(dir).unwrap().len(), 2);

        // A fresh lock might belong to a live git process: it is left alone.
        fs::File::create(&lock).unwrap();
        clear_stale_locks(&dir.join(".prr-snapshots"));
        assert!(lock.exists());
    }
}
