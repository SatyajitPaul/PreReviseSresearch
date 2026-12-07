//! Pure-Rust 3-way line merge, tree diffing, LaTeX main-file detection,
//! GitHub URL/username parsing, and Base64 utilities for GitHub collaboration.

use crate::error::{AppError, AppResult};
use crate::tracker::snapshots::{DiffLine, FileDiff};
use std::collections::{BTreeMap, BTreeSet};

const MAX_MYERS_D: usize = 4000;
const DIFF_CONTEXT_LINES: usize = 3;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Merge3Outcome {
    Clean(String),
    Conflict,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LineOp {
    Equal(usize, usize),
    Delete(usize),
    Insert(usize),
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct EditHunk<'a> {
    base_start: usize,
    base_end: usize,
    replacement: Vec<&'a str>,
}

/// Deterministic 3-way line merge.
///
/// - Fast-paths identical or single-sided changes.
/// - Computes minimal line-level edit hunks for `base -> local` and `base -> remote`.
/// - Merges non-overlapping (or identical) hunks into `Merge3Outcome::Clean`.
/// - Returns `Merge3Outcome::Conflict` whenever two differing hunks overlap.
pub fn merge3(base: &str, local: &str, remote: &str) -> Merge3Outcome {
    if local == remote {
        return Merge3Outcome::Clean(local.to_string());
    }
    if local == base {
        return Merge3Outcome::Clean(remote.to_string());
    }
    if remote == base {
        return Merge3Outcome::Clean(local.to_string());
    }

    let base_lines = split_lines(base);
    let local_lines = split_lines(local);
    let remote_lines = split_lines(remote);

    let local_hunks = compute_hunks(&base_lines, &local_lines);
    let remote_hunks = compute_hunks(&base_lines, &remote_lines);

    let mut merged: Vec<&str> = Vec::with_capacity(local_lines.len().max(remote_lines.len()));
    let mut base_cursor = 0usize;
    let mut li = 0usize;
    let mut ri = 0usize;

    while li < local_hunks.len() || ri < remote_hunks.len() {
        match (local_hunks.get(li), remote_hunks.get(ri)) {
            (Some(lh), Some(rh)) => {
                if lh == rh {
                    if base_cursor < lh.base_start {
                        merged.extend_from_slice(&base_lines[base_cursor..lh.base_start]);
                    }
                    merged.extend_from_slice(&lh.replacement);
                    base_cursor = lh.base_end;
                    li += 1;
                    ri += 1;
                } else if hunks_overlap(lh, rh) {
                    return Merge3Outcome::Conflict;
                } else if (lh.base_start, lh.base_end) < (rh.base_start, rh.base_end) {
                    if base_cursor < lh.base_start {
                        merged.extend_from_slice(&base_lines[base_cursor..lh.base_start]);
                    }
                    merged.extend_from_slice(&lh.replacement);
                    base_cursor = lh.base_end;
                    li += 1;
                } else {
                    if base_cursor < rh.base_start {
                        merged.extend_from_slice(&base_lines[base_cursor..rh.base_start]);
                    }
                    merged.extend_from_slice(&rh.replacement);
                    base_cursor = rh.base_end;
                    ri += 1;
                }
            }
            (Some(lh), None) => {
                if base_cursor < lh.base_start {
                    merged.extend_from_slice(&base_lines[base_cursor..lh.base_start]);
                }
                merged.extend_from_slice(&lh.replacement);
                base_cursor = lh.base_end;
                li += 1;
            }
            (None, Some(rh)) => {
                if base_cursor < rh.base_start {
                    merged.extend_from_slice(&base_lines[base_cursor..rh.base_start]);
                }
                merged.extend_from_slice(&rh.replacement);
                base_cursor = rh.base_end;
                ri += 1;
            }
            (None, None) => break,
        }
    }

    if base_cursor < base_lines.len() {
        merged.extend_from_slice(&base_lines[base_cursor..]);
    }

    let sep = if local.contains("\r\n") || remote.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let trailing_nl = if base.ends_with('\n') && (!local.ends_with('\n') || !remote.ends_with('\n')) {
        false
    } else {
        local.ends_with('\n') || remote.ends_with('\n')
    };

    if merged.is_empty() {
        return Merge3Outcome::Clean(String::new());
    }

    let mut out = merged.join(sep);
    if trailing_nl {
        out.push_str(sep);
    }
    Merge3Outcome::Clean(out)
}

fn split_lines(s: &str) -> Vec<&str> {
    if s.is_empty() {
        return Vec::new();
    }
    s.lines().collect()
}

fn hunks_overlap(a: &EditHunk<'_>, b: &EditHunk<'_>) -> bool {
    let a_empty = a.base_start == a.base_end;
    let b_empty = b.base_start == b.base_end;
    match (a_empty, b_empty) {
        (true, true) => a.base_start == b.base_start,
        (true, false) => b.base_start < a.base_start && a.base_start < b.base_end,
        (false, true) => a.base_start < b.base_start && b.base_start < a.base_end,
        (false, false) => a.base_start < b.base_end && b.base_start < a.base_end,
    }
}

fn compute_hunks<'a>(base: &[&'a str], target: &[&'a str]) -> Vec<EditHunk<'a>> {
    let ops = diff_lines(base, target);
    let mut hunks = Vec::new();
    let mut i = 0;
    let mut base_pos = 0usize;

    while i < ops.len() {
        match ops[i] {
            LineOp::Equal(bi, _) => {
                base_pos = bi + 1;
                i += 1;
            }
            LineOp::Delete(_) | LineOp::Insert(_) => {
                let start = base_pos;
                let mut end = base_pos;
                let mut replacement = Vec::new();
                while i < ops.len() {
                    match ops[i] {
                        LineOp::Delete(bi) => {
                            end = bi + 1;
                            base_pos = end;
                            i += 1;
                        }
                        LineOp::Insert(ti) => {
                            replacement.push(target[ti]);
                            i += 1;
                        }
                        LineOp::Equal(_, _) => break,
                    }
                }
                hunks.push(EditHunk {
                    base_start: start,
                    base_end: end,
                    replacement,
                });
            }
        }
    }

    hunks
}

/// Computes a minimal line edit script (LCS-equivalent) between `a` and `b`.
/// Trims common prefix/suffix first, then runs Myers O(ND) diff.
fn diff_lines(a: &[&str], b: &[&str]) -> Vec<LineOp> {
    let n = a.len();
    let m = b.len();

    let mut prefix = 0;
    while prefix < n && prefix < m && a[prefix] == b[prefix] {
        prefix += 1;
    }

    let mut suffix = 0;
    while suffix < (n - prefix)
        && suffix < (m - prefix)
        && a[n - 1 - suffix] == b[m - 1 - suffix]
    {
        suffix += 1;
    }

    let mut ops = Vec::with_capacity(n + m);
    for idx in 0..prefix {
        ops.push(LineOp::Equal(idx, idx));
    }

    let a_mid = &a[prefix..n - suffix];
    let b_mid = &b[prefix..m - suffix];
    if !a_mid.is_empty() || !b_mid.is_empty() {
        let mid_ops = myers_diff_lines(a_mid, b_mid);
        for op in mid_ops {
            match op {
                LineOp::Equal(ai, bi) => ops.push(LineOp::Equal(prefix + ai, prefix + bi)),
                LineOp::Delete(ai) => ops.push(LineOp::Delete(prefix + ai)),
                LineOp::Insert(bi) => ops.push(LineOp::Insert(prefix + bi)),
            }
        }
    }

    let a_tail = n - suffix;
    let b_tail = m - suffix;
    for k in 0..suffix {
        ops.push(LineOp::Equal(a_tail + k, b_tail + k));
    }

    ops
}

fn myers_diff_lines(a: &[&str], b: &[&str]) -> Vec<LineOp> {
    let n = a.len();
    let m = b.len();
    if n == 0 {
        return (0..m).map(LineOp::Insert).collect();
    }
    if m == 0 {
        return (0..n).map(LineOp::Delete).collect();
    }

    let max_d = (n + m).min(MAX_MYERS_D);
    let offset = max_d as isize;
    let mut v = vec![0usize; 2 * max_d + 1];
    let mut trace: Vec<Vec<usize>> = Vec::new();

    let mut found_d = None;
    'outer: for d in 0..=max_d {
        let d_isize = d as isize;
        // Store slice covering diagonals -d..=d before step d updates it.
        let slice_start = (offset - d_isize) as usize;
        let slice_end = (offset + d_isize) as usize;
        trace.push(v[slice_start..=slice_end].to_vec());

        let mut k = -d_isize;
        while k <= d_isize {
            let idx = (k + offset) as usize;
            let mut x = if k == -d_isize || (k != d_isize && v[idx - 1] < v[idx + 1]) {
                v[idx + 1]
            } else {
                v[idx - 1] + 1
            };
            let mut y = (x as isize - k) as usize;

            while x < n && y < m && a[x] == b[y] {
                x += 1;
                y += 1;
            }
            v[idx] = x;

            if x == n && y == m {
                found_d = Some(d);
                break 'outer;
            }
            k += 2;
        }
    }

    let Some(final_d) = found_d else {
        // Fallback for extremely large diffs exceeding MAX_MYERS_D.
        let mut fallback = Vec::with_capacity(n + m);
        for i in 0..n {
            fallback.push(LineOp::Delete(i));
        }
        for j in 0..m {
            fallback.push(LineOp::Insert(j));
        }
        return fallback;
    };

    // Backtrack from (n, m) to (0, 0).
    let mut ops = Vec::with_capacity(n + m);
    let mut x = n;
    let mut y = m;

    for d in (1..=final_d).rev() {
        let d_isize = d as isize;
        let prev_v = &trace[d];
        let prev_base = -d_isize;
        let get_prev = |diag: isize| -> usize { prev_v[(diag - prev_base) as usize] };

        let k = x as isize - y as isize;
        let prev_k = if k == -d_isize || (k != d_isize && get_prev(k - 1) < get_prev(k + 1)) {
            k + 1
        } else {
            k - 1
        };

        let prev_x = get_prev(prev_k);
        let prev_y = (prev_x as isize - prev_k) as usize;

        while x > prev_x && y > prev_y {
            x -= 1;
            y -= 1;
            ops.push(LineOp::Equal(x, y));
        }

        if x == prev_x {
            y -= 1;
            ops.push(LineOp::Insert(y));
        } else {
            x -= 1;
            ops.push(LineOp::Delete(x));
        }
    }

    while x > 0 && y > 0 {
        x -= 1;
        y -= 1;
        ops.push(LineOp::Equal(x, y));
    }

    ops.reverse();
    ops
}

/// Detect whether a byte slice should be treated as binary (contains NUL or invalid UTF-8).
pub fn is_binary(bytes: &[u8]) -> bool {
    bytes.contains(&0) || std::str::from_utf8(bytes).is_err()
}

/// Compute unified-style `FileDiff`s between two file trees (sorted by path).
pub fn diff_file_maps(
    old_files: &BTreeMap<String, Vec<u8>>,
    new_files: &BTreeMap<String, Vec<u8>>,
) -> Vec<FileDiff> {
    let mut all_paths: BTreeSet<&str> = BTreeSet::new();
    for p in old_files.keys() {
        all_paths.insert(p.as_str());
    }
    for p in new_files.keys() {
        all_paths.insert(p.as_str());
    }

    let mut out = Vec::new();
    for path in all_paths {
        match (old_files.get(path), new_files.get(path)) {
            (None, Some(new_bytes)) => {
                let binary = is_binary(new_bytes);
                let lines = if binary {
                    Vec::new()
                } else {
                    let text = std::str::from_utf8(new_bytes).unwrap_or("");
                    let new_lines = split_lines(text);
                    if new_lines.is_empty() {
                        Vec::new()
                    } else {
                        let mut dl = Vec::with_capacity(new_lines.len() + 1);
                        dl.push(DiffLine {
                            kind: "hunk".into(),
                            old_line: None,
                            new_line: None,
                            text: format!("@@ -0,0 +1,{} @@", new_lines.len()),
                        });
                        for (idx, line) in new_lines.iter().enumerate() {
                            dl.push(DiffLine {
                                kind: "add".into(),
                                old_line: None,
                                new_line: Some((idx + 1) as u32),
                                text: (*line).to_string(),
                            });
                        }
                        dl
                    }
                };
                out.push(FileDiff {
                    path: path.to_string(),
                    status: "added".into(),
                    binary,
                    lines,
                });
            }
            (Some(old_bytes), None) => {
                let binary = is_binary(old_bytes);
                let lines = if binary {
                    Vec::new()
                } else {
                    let text = std::str::from_utf8(old_bytes).unwrap_or("");
                    let old_lines = split_lines(text);
                    if old_lines.is_empty() {
                        Vec::new()
                    } else {
                        let mut dl = Vec::with_capacity(old_lines.len() + 1);
                        dl.push(DiffLine {
                            kind: "hunk".into(),
                            old_line: None,
                            new_line: None,
                            text: format!("@@ -1,{} +0,0 @@", old_lines.len()),
                        });
                        for (idx, line) in old_lines.iter().enumerate() {
                            dl.push(DiffLine {
                                kind: "del".into(),
                                old_line: Some((idx + 1) as u32),
                                new_line: None,
                                text: (*line).to_string(),
                            });
                        }
                        dl
                    }
                };
                out.push(FileDiff {
                    path: path.to_string(),
                    status: "deleted".into(),
                    binary,
                    lines,
                });
            }
            (Some(old_bytes), Some(new_bytes)) => {
                if old_bytes == new_bytes {
                    continue;
                }
                let binary = is_binary(old_bytes) || is_binary(new_bytes);
                let lines = if binary {
                    Vec::new()
                } else {
                    let old_text = std::str::from_utf8(old_bytes).unwrap_or("");
                    let new_text = std::str::from_utf8(new_bytes).unwrap_or("");
                    unified_diff_lines(old_text, new_text, DIFF_CONTEXT_LINES)
                };
                out.push(FileDiff {
                    path: path.to_string(),
                    status: "modified".into(),
                    binary,
                    lines,
                });
            }
            (None, None) => {}
        }
    }

    out
}

fn unified_diff_lines(old_text: &str, new_text: &str, context: usize) -> Vec<DiffLine> {
    let old_lines = split_lines(old_text);
    let new_lines = split_lines(new_text);
    let ops = diff_lines(&old_lines, &new_lines);

    // Collect indices of non-equal ops.
    let change_indices: Vec<usize> = ops
        .iter()
        .enumerate()
        .filter_map(|(i, op)| match op {
            LineOp::Equal(_, _) => None,
            _ => Some(i),
        })
        .collect();

    if change_indices.is_empty() {
        return Vec::new();
    }

    // Group changes into hunks with `context` lines before and after.
    let mut ranges: Vec<(usize, usize)> = Vec::new();
    for idx in change_indices {
        let start = idx.saturating_sub(context);
        let end = (idx + context + 1).min(ops.len());
        if let Some(last) = ranges.last_mut() {
            if start <= last.1 {
                last.1 = last.1.max(end);
                continue;
            }
        }
        ranges.push((start, end));
    }

    let mut out = Vec::new();
    for (start, end) in ranges {
        let slice = &ops[start..end];
        let mut old_start: Option<u32> = None;
        let mut new_start: Option<u32> = None;
        let mut old_count = 0u32;
        let mut new_count = 0u32;
        let mut body = Vec::with_capacity(slice.len());

        for &op in slice {
            match op {
                LineOp::Equal(oi, ni) => {
                    let o = (oi + 1) as u32;
                    let n = (ni + 1) as u32;
                    if old_start.is_none() {
                        old_start = Some(o);
                    }
                    if new_start.is_none() {
                        new_start = Some(n);
                    }
                    old_count += 1;
                    new_count += 1;
                    body.push(DiffLine {
                        kind: "context".into(),
                        old_line: Some(o),
                        new_line: Some(n),
                        text: old_lines[oi].to_string(),
                    });
                }
                LineOp::Delete(oi) => {
                    let o = (oi + 1) as u32;
                    if old_start.is_none() {
                        old_start = Some(o);
                    }
                    old_count += 1;
                    body.push(DiffLine {
                        kind: "del".into(),
                        old_line: Some(o),
                        new_line: None,
                        text: old_lines[oi].to_string(),
                    });
                }
                LineOp::Insert(ni) => {
                    let n = (ni + 1) as u32;
                    if new_start.is_none() {
                        new_start = Some(n);
                    }
                    new_count += 1;
                    body.push(DiffLine {
                        kind: "add".into(),
                        old_line: None,
                        new_line: Some(n),
                        text: new_lines[ni].to_string(),
                    });
                }
            }
        }

        out.push(DiffLine {
            kind: "hunk".into(),
            old_line: None,
            new_line: None,
            text: format!(
                "@@ -{},{} +{},{} @@",
                old_start.unwrap_or(0),
                old_count,
                new_start.unwrap_or(0),
                new_count
            ),
        });
        out.extend(body);
    }

    out
}

/// Detect the main `.tex` file in a repository file map.
///
/// Priority:
/// 1. Root `main.tex` containing `\documentclass` and `\begin{document}`
/// 2. Root `paper.tex` containing `\documentclass` and `\begin{document}`
/// 3. Shallowest `.tex` containing `\documentclass` and `\begin{document}`
/// 4. Shallowest `.tex` containing `\documentclass`
/// 5. Root `main.tex` or `paper.tex` if present
/// 6. First `.tex` (shallowest, then alphabetical)
/// 7. Fallback `"main.tex"`
pub fn detect_main_tex(paths: &BTreeMap<String, Vec<u8>>) -> String {
    let mut tex_files: Vec<(&str, &[u8])> = paths
        .iter()
        .filter(|(p, _)| p.to_ascii_lowercase().ends_with(".tex"))
        .map(|(p, b)| (p.as_str(), b.as_slice()))
        .collect();

    if tex_files.is_empty() {
        return "main.tex".to_string();
    }

    tex_files.sort_by(|(a, _), (b, _)| {
        let da = a.matches('/').count();
        let db = b.matches('/').count();
        da.cmp(&db).then_with(|| a.cmp(b))
    });

    let has_full = |bytes: &[u8]| {
        let text = String::from_utf8_lossy(bytes);
        let mut saw_docclass = false;
        let mut saw_begin = false;
        for line in text.lines() {
            let trimmed = line.trim_start();
            if trimmed.starts_with('%') {
                continue;
            }
            if trimmed.contains("\\documentclass") {
                saw_docclass = true;
            }
            if trimmed.contains("\\begin{document}") {
                saw_begin = true;
            }
            if saw_docclass && saw_begin {
                return true;
            }
        }
        false
    };

    let has_docclass = |bytes: &[u8]| {
        let text = String::from_utf8_lossy(bytes);
        text.lines().any(|line| {
            let trimmed = line.trim_start();
            !trimmed.starts_with('%') && trimmed.contains("\\documentclass")
        })
    };

    for preferred in ["main.tex", "paper.tex"] {
        if tex_files.iter().any(|(p, b)| *p == preferred && has_full(b)) {
            return preferred.to_string();
        }
    }

    if let Some((path, _)) = tex_files.iter().find(|(_, bytes)| has_full(bytes)) {
        return (*path).to_string();
    }

    for preferred in ["main.tex", "paper.tex"] {
        if tex_files.iter().any(|(p, b)| *p == preferred && has_docclass(b)) {
            return preferred.to_string();
        }
    }

    if let Some((path, _)) = tex_files.iter().find(|(_, bytes)| has_docclass(bytes)) {
        return (*path).to_string();
    }

    for preferred in ["main.tex", "paper.tex"] {
        if tex_files.iter().any(|(p, _)| *p == preferred) {
            return preferred.to_string();
        }
    }

    tex_files[0].0.to_string()
}

/// Parse a GitHub repository reference into `(owner, repo)`.
///
/// Accepts `owner/repo`, `https://github.com/owner/repo[.git]`,
/// `git@github.com:owner/repo[.git]`, and sub-URLs like `/tree/main/...`.
pub fn parse_github_repo(input: &str) -> AppResult<(String, String)> {
    let raw = input.trim();
    if raw.is_empty() {
        return Err(AppError::msg(
            "Please enter a GitHub repository (for example, owner/repo or https://github.com/owner/repo).",
        ));
    }

    let remainder = if let Some(rest) = raw.strip_prefix("git@github.com:") {
        rest
    } else if let Some(rest) = raw
        .strip_prefix("https://")
        .or_else(|| raw.strip_prefix("http://"))
        .or_else(|| raw.strip_prefix("ssh://git@"))
    {
        let rest = rest.strip_prefix("www.").unwrap_or(rest);
        if let Some(after_host) = rest.strip_prefix("github.com/") {
            after_host
        } else {
            return Err(AppError::msg(
                "Only github.com repository URLs are supported.",
            ));
        }
    } else if let Some(rest) = raw
        .strip_prefix("www.github.com/")
        .or_else(|| raw.strip_prefix("github.com/"))
    {
        rest
    } else if raw.contains("://") || raw.contains('@') {
        return Err(AppError::msg(
            "Only github.com repository URLs are supported.",
        ));
    } else {
        raw
    };

    let cleaned = remainder
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .trim_matches('/');

    let mut parts = cleaned.split('/').filter(|p| !p.is_empty());
    let owner = parts.next().ok_or_else(|| {
        AppError::msg("Could not find repository owner. Use the format owner/repo.")
    })?;
    let repo_raw = parts.next().ok_or_else(|| {
        AppError::msg("Could not find repository name. Use the format owner/repo.")
    })?;
    let repo = repo_raw.strip_suffix(".git").unwrap_or(repo_raw);

    validate_github_owner(owner)?;
    validate_github_repo_name(repo)?;

    Ok((owner.to_string(), repo.to_string()))
}

/// Parse a GitHub username from `username`, `@username`, or `https://github.com/username`.
pub fn parse_github_username(input: &str) -> AppResult<String> {
    let raw = input.trim();
    if raw.is_empty() {
        return Err(AppError::msg("Please enter a GitHub username or profile URL."));
    }

    let candidate = if let Some(rest) = raw
        .strip_prefix("https://")
        .or_else(|| raw.strip_prefix("http://"))
    {
        let rest = rest.strip_prefix("www.").unwrap_or(rest);
        let Some(after) = rest.strip_prefix("github.com/") else {
            return Err(AppError::msg(
                "Please enter a GitHub username or https://github.com/<username> link.",
            ));
        };
        after
            .split(['?', '#'])
            .next()
            .unwrap_or("")
            .trim_matches('/')
    } else if let Some(rest) = raw
        .strip_prefix("www.github.com/")
        .or_else(|| raw.strip_prefix("github.com/"))
    {
        rest.split(['?', '#'])
            .next()
            .unwrap_or("")
            .trim_matches('/')
    } else {
        raw.trim_start_matches('@')
    };

    if candidate.contains('/') {
        return Err(AppError::msg(
            "Please enter a GitHub username (not a repository path).",
        ));
    }

    validate_github_username_format(candidate)?;
    Ok(candidate.to_string())
}

fn validate_github_owner(owner: &str) -> AppResult<()> {
    if owner.is_empty()
        || owner.len() > 39
        || owner.starts_with('-')
        || owner.ends_with('-')
        || !owner.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err(AppError::msg(format!(
            "'{owner}' is not a valid GitHub username or organization name."
        )));
    }
    Ok(())
}

fn validate_github_username_format(username: &str) -> AppResult<()> {
    if username.is_empty()
        || username.len() > 39
        || username.starts_with('-')
        || username.ends_with('-')
        || username.contains("--")
        || !username
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err(AppError::msg(format!(
            "'{username}' is not a valid GitHub username."
        )));
    }
    Ok(())
}

fn validate_github_repo_name(repo: &str) -> AppResult<()> {
    if repo.is_empty()
        || repo.len() > 100
        || repo == "."
        || repo == ".."
        || !repo
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
    {
        return Err(AppError::msg(format!(
            "'{repo}' is not a valid GitHub repository name."
        )));
    }
    Ok(())
}

const B64_ALPHABET: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Standard RFC 4648 Base64 encoding.
pub fn base64_encode(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;

        out.push(B64_ALPHABET[((n >> 18) & 0x3F) as usize] as char);
        out.push(B64_ALPHABET[((n >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(B64_ALPHABET[((n >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(B64_ALPHABET[(n & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

/// Standard RFC 4648 Base64 decoding; ignores embedded ASCII whitespace/newlines
/// (such as the 60-char line wraps returned by GitHub's Blob API).
pub fn base64_decode(s: &str) -> AppResult<Vec<u8>> {
    let cleaned: Vec<u8> = s
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();

    if cleaned.is_empty() {
        return Ok(Vec::new());
    }
    if !cleaned.len().is_multiple_of(4) {
        return Err(AppError::msg("Invalid Base64 data: unexpected length"));
    }

    let mut out = Vec::with_capacity((cleaned.len() / 4) * 3);
    let num_chunks = cleaned.len() / 4;

    for (chunk_idx, chunk) in cleaned.as_chunks::<4>().0.iter().enumerate() {
        let is_last = chunk_idx + 1 == num_chunks;
        let v0 = decode_b64_byte(chunk[0])?;
        let v1 = decode_b64_byte(chunk[1])?;
        let pad2 = chunk[2] == b'=';
        let pad3 = chunk[3] == b'=';

        if (pad2 || pad3) && !is_last {
            return Err(AppError::msg("Invalid Base64 data: unexpected padding"));
        }
        if pad2 && !pad3 {
            return Err(AppError::msg("Invalid Base64 data: malformed padding"));
        }

        let v2 = if pad2 { 0 } else { decode_b64_byte(chunk[2])? };
        let v3 = if pad3 { 0 } else { decode_b64_byte(chunk[3])? };

        let n = ((v0 as u32) << 18) | ((v1 as u32) << 12) | ((v2 as u32) << 6) | (v3 as u32);
        out.push(((n >> 16) & 0xFF) as u8);
        if !pad2 {
            out.push(((n >> 8) & 0xFF) as u8);
        }
        if !pad3 {
            out.push((n & 0xFF) as u8);
        }
    }

    Ok(out)
}

fn decode_b64_byte(b: u8) -> AppResult<u8> {
    match b {
        b'A'..=b'Z' => Ok(b - b'A'),
        b'a'..=b'z' => Ok(b - b'a' + 26),
        b'0'..=b'9' => Ok(b - b'0' + 52),
        b'+' => Ok(62),
        b'/' => Ok(63),
        _ => Err(AppError::msg(format!(
            "Invalid Base64 character: 0x{b:02x}"
        ))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merge3_fast_paths_and_identical_edits() {
        assert_eq!(
            merge3("a\nb\n", "a\nb\n", "a\nb\n"),
            Merge3Outcome::Clean("a\nb\n".into())
        );
        assert_eq!(
            merge3("a\nb\n", "a\nb\n", "a\nB\n"),
            Merge3Outcome::Clean("a\nB\n".into())
        );
        assert_eq!(
            merge3("a\nb\n", "A\nb\n", "a\nb\n"),
            Merge3Outcome::Clean("A\nb\n".into())
        );
        assert_eq!(
            merge3("a\nb\n", "A\nb\n", "A\nb\n"),
            Merge3Outcome::Clean("A\nb\n".into())
        );
    }

    #[test]
    fn merge3_non_overlapping_edits_merge_cleanly() {
        let base = "\\section{Intro}\nOld intro.\n\n\\section{Method}\nOld method.\n";
        let local = "\\section{Intro}\nNew intro by student.\n\n\\section{Method}\nOld method.\n";
        let remote = "\\section{Intro}\nOld intro.\n\n\\section{Method}\nImproved method by advisor.\n";
        let expected = "\\section{Intro}\nNew intro by student.\n\n\\section{Method}\nImproved method by advisor.\n";

        assert_eq!(merge3(base, local, remote), Merge3Outcome::Clean(expected.into()));
    }

    #[test]
    fn merge3_overlapping_edits_return_conflict() {
        let base = "line 1\nline 2\nline 3\n";
        let local = "line 1\nstudent edit\nline 3\n";
        let remote = "line 1\nprofessor edit\nline 3\n";

        assert_eq!(merge3(base, local, remote), Merge3Outcome::Conflict);
    }

    #[test]
    fn merge3_same_insertion_point_different_text_conflicts() {
        let base = "top\nbottom\n";
        let local = "top\nlocal insert\nbottom\n";
        let remote = "top\nremote insert\nbottom\n";

        assert_eq!(merge3(base, local, remote), Merge3Outcome::Conflict);
    }

    #[test]
    fn merge3_identical_hunk_plus_independent_hunk_is_clean() {
        let base = "a\nb\nc\nd\n";
        let local = "A\nb\nc\nd\n";
        let remote = "A\nb\nc\nD\n";

        assert_eq!(
            merge3(base, local, remote),
            Merge3Outcome::Clean("A\nb\nc\nD\n".into())
        );
    }

    #[test]
    fn diff_file_maps_detects_added_deleted_modified_and_binary() {
        let mut old_map = BTreeMap::new();
        old_map.insert("keep.tex".into(), b"same\n".to_vec());
        old_map.insert("gone.tex".into(), b"bye\n".to_vec());
        old_map.insert("main.tex".into(), b"a\nb\nc\n".to_vec());
        old_map.insert("fig.png".into(), vec![0x89, b'P', b'N', b'G', 0x00, 0x01]);

        let mut new_map = BTreeMap::new();
        new_map.insert("keep.tex".into(), b"same\n".to_vec());
        new_map.insert("added.tex".into(), b"hello\nworld\n".to_vec());
        new_map.insert("main.tex".into(), b"a\nB\nc\n".to_vec());
        new_map.insert("fig.png".into(), vec![0x89, b'P', b'N', b'G', 0x00, 0x02]);

        let diffs = diff_file_maps(&old_map, &new_map);
        let names: Vec<_> = diffs.iter().map(|d| (d.path.as_str(), d.status.as_str(), d.binary)).collect();
        assert_eq!(
            names,
            vec![
                ("added.tex", "added", false),
                ("fig.png", "modified", true),
                ("gone.tex", "deleted", false),
                ("main.tex", "modified", false),
            ]
        );

        let main_diff = diffs.iter().find(|d| d.path == "main.tex").unwrap();
        assert_eq!(main_diff.lines[0].kind, "hunk");
        assert!(main_diff
            .lines
            .iter()
            .any(|l| l.kind == "del" && l.text == "b" && l.old_line == Some(2)));
        assert!(main_diff
            .lines
            .iter()
            .any(|l| l.kind == "add" && l.text == "B" && l.new_line == Some(2)));

        let fig_diff = diffs.iter().find(|d| d.path == "fig.png").unwrap();
        assert!(fig_diff.binary);
        assert!(fig_diff.lines.is_empty());
    }

    #[test]
    fn detect_main_tex_follows_priority_order() {
        let mut files = BTreeMap::new();
        files.insert("sections/intro.tex".into(), b"\\section{Intro}".to_vec());
        files.insert(
            "paper.tex".into(),
            b"\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}".to_vec(),
        );
        assert_eq!(detect_main_tex(&files), "paper.tex");

        files.insert(
            "main.tex".into(),
            b"\\documentclass{article}\n\\begin{document}\nMain\n\\end{document}".to_vec(),
        );
        assert_eq!(detect_main_tex(&files), "main.tex");

        let mut nested = BTreeMap::new();
        nested.insert(
            "sub/deep.tex".into(),
            b"\\documentclass{article}\n\\begin{document}\nDeep\n\\end{document}".to_vec(),
        );
        nested.insert(
            "manuscript.tex".into(),
            b"\\documentclass{article}\n\\begin{document}\nRoot\n\\end{document}".to_vec(),
        );
        assert_eq!(detect_main_tex(&nested), "manuscript.tex");

        let empty = BTreeMap::new();
        assert_eq!(detect_main_tex(&empty), "main.tex");
    }

    #[test]
    fn parse_github_repo_handles_all_formats_and_rejects_bad() {
        assert_eq!(
            parse_github_repo("alice/my-paper").unwrap(),
            ("alice".into(), "my-paper".into())
        );
        assert_eq!(
            parse_github_repo("https://github.com/alice/my-paper").unwrap(),
            ("alice".into(), "my-paper".into())
        );
        assert_eq!(
            parse_github_repo("https://github.com/alice/my-paper.git").unwrap(),
            ("alice".into(), "my-paper".into())
        );
        assert_eq!(
            parse_github_repo("git@github.com:alice/my-paper.git").unwrap(),
            ("alice".into(), "my-paper".into())
        );
        assert_eq!(
            parse_github_repo("https://github.com/alice/my-paper/tree/main/sections").unwrap(),
            ("alice".into(), "my-paper".into())
        );

        assert!(parse_github_repo("").is_err());
        assert!(parse_github_repo("just-one").is_err());
        assert!(parse_github_repo("https://gitlab.com/alice/my-paper").is_err());
        assert!(parse_github_repo("bad owner/repo").is_err());
        assert!(parse_github_repo("alice/..").is_err());
    }

    #[test]
    fn parse_github_username_handles_formats_and_rejects_bad() {
        assert_eq!(parse_github_username("prof-smith").unwrap(), "prof-smith");
        assert_eq!(parse_github_username("@prof-smith").unwrap(), "prof-smith");
        assert_eq!(
            parse_github_username("https://github.com/prof-smith/").unwrap(),
            "prof-smith"
        );

        assert!(parse_github_username("").is_err());
        assert!(parse_github_username("-bad").is_err());
        assert!(parse_github_username("bad--name").is_err());
        assert!(parse_github_username("alice/repo").is_err());
        assert!(parse_github_username("https://gitlab.com/alice").is_err());
    }

    #[test]
    fn base64_roundtrip_and_multiline_decode() {
        let samples: &[&[u8]] = &[
            b"",
            b"f",
            b"fo",
            b"foo",
            b"foob",
            b"fooba",
            b"foobar",
            b"\x00\x01\x02\xff\xfe\xfdHello LaTeX \\cite{a}!\n",
        ];
        for s in samples {
            let enc = base64_encode(s);
            let dec = base64_decode(&enc).unwrap();
            assert_eq!(dec.as_slice(), *s);
        }

        // GitHub Blob API wraps base64 with newlines every 60 chars.
        let payload = b"The quick brown fox jumps over the lazy dog 1234567890!";
        let enc = base64_encode(payload);
        let wrapped = format!("{}\n{}\r\n", &enc[..12], &enc[12..]);
        assert_eq!(base64_decode(&wrapped).unwrap(), payload);

        assert!(base64_decode("abc").is_err());
        assert!(base64_decode("ab$d").is_err());
    }
}
