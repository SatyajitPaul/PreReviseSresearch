//! Pure-Rust LaTeX revision diffing (`latexdiff`-style) from project snapshots.
//!
//! Compares two versions of a LaTeX paper (a snapshot commit vs. another snapshot or the
//! current working tree), inlines `\input` / `\include` files, runs a fast Myers diff on
//! prose tokens while keeping structural LaTeX commands, math, citations, and environments
//! intact, and compiles the marked-up `.tex` via Tectonic.

use crate::error::{AppError, AppResult};
use crate::projects::logparse::Problem;
use git2::{Repository, Tree};
use once_cell::sync::Lazy;
use regex::Regex;
use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::Path;

const MAX_INCLUDE_DEPTH: usize = 4;
const MAX_MYERS_D: usize = 600;
const MAX_INLINE_HUNK_TOKENS: usize = 900;

const PROTECTED_ENVS: &[&str] = &[
    "equation",
    "equation*",
    "align",
    "align*",
    "gather",
    "gather*",
    "multline",
    "multline*",
    "eqnarray",
    "eqnarray*",
    "flalign",
    "flalign*",
    "tabular",
    "tabular*",
    "tabularx",
    "longtable",
    "array",
    "matrix",
    "bmatrix",
    "pmatrix",
    "vmatrix",
    "cases",
    "tikzpicture",
    "lstlisting",
    "verbatim",
    "minted",
    "thebibliography",
    "algorithm",
    "algorithmic",
];

const ARG_PROTECTED_CMDS: &[&str] = &[
    "ref",
    "eqref",
    "pageref",
    "autoref",
    "cref",
    "Cref",
    "vref",
    "nameref",
    "label",
    "includegraphics",
    "bibliography",
    "bibliographystyle",
    "addbibresource",
];

static INCLUDE_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\\(input|include)\s*\{([^}]+)\}").unwrap());
static USEPACKAGE_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\\usepackage(?:\[[^\]]*\])?\{([^}]+)\}").unwrap());

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionDiffResult {
    pub tex_path: String,
    pub pdf_path: Option<String>,
    pub additions: usize,
    pub deletions: usize,
    pub success: bool,
    pub problems: Vec<Problem>,
    pub output: String,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TokenKind {
    ProseWord,
    Whitespace,
    Protected,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Token<'a> {
    kind: TokenKind,
    text: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DiffOp<T> {
    Equal(T),
    Delete(T),
    Insert(T),
}

/// Generate a marked-up LaTeX diff between `old_tex` and `new_tex`.
///
/// Returns `(diff_tex, additions, deletions)` where `additions` and `deletions`
/// count added and deleted prose words.
pub fn generate_latex_diff(old_tex: &str, new_tex: &str) -> (String, usize, usize) {
    let (new_preamble, new_begin_doc, new_body) = split_at_begin_document(new_tex);
    let (_, _, old_body) = split_at_begin_document(old_tex);

    let (diff_body, additions, deletions) = diff_latex_body(old_body, new_body);

    if new_begin_doc.is_empty() {
        return (diff_body, additions, deletions);
    }

    let preamble = inject_diff_preamble(new_preamble);
    let mut out = String::with_capacity(preamble.len() + new_begin_doc.len() + diff_body.len() + 4);
    out.push_str(&preamble);
    out.push_str(new_begin_doc);
    out.push_str(&diff_body);
    (out, additions, deletions)
}

/// Build a marked-up revision diff `.tex` and compile it to PDF via Tectonic.
pub fn build_revision_diff_pdf(
    project_dir: &Path,
    main_file: &str,
    from_commit: &str,
    to_commit: Option<&str>,
) -> AppResult<RevisionDiffResult> {
    let (old_tex, new_tex, from_short, to_label) = {
        let lock = super::snapshots::project_lock(project_dir);
        let _guard = super::snapshots::hold(&lock);
        let repo = super::snapshots::open_repo(project_dir)?
            .ok_or_else(|| AppError::msg("This project has no snapshots yet"))?;

        let from_c = find_commit(&repo, from_commit)?;
        let from_short = short_oid(from_c.id());
        let from_tree = from_c.tree()?;

        let to_trimmed = to_commit.map(str::trim).filter(|s| !s.is_empty());
        let (to_tree_opt, to_label) = match to_trimmed {
            Some(id) => {
                let to_c = find_commit(&repo, id)?;
                let label = short_oid(to_c.id());
                (Some(to_c.tree()?), label)
            }
            None => (None, "working".to_string()),
        };

        let old_src = TexSource::GitTree(&repo, &from_tree);
        let mut visited_old = HashSet::new();
        let old_tex = inline_includes(&old_src, main_file, 0, &mut visited_old).ok_or_else(|| {
            AppError::msg(format!(
                "Main file {main_file} not found in snapshot {from_short}"
            ))
        })?;

        let mut visited_new = HashSet::new();
        let new_tex = match to_tree_opt.as_ref() {
            Some(tree) => {
                let new_src = TexSource::GitTree(&repo, tree);
                inline_includes(&new_src, main_file, 0, &mut visited_new).ok_or_else(|| {
                    AppError::msg(format!(
                        "Main file {main_file} not found in snapshot {to_label}"
                    ))
                })?
            }
            None => {
                let new_src = TexSource::Workdir(project_dir);
                inline_includes(&new_src, main_file, 0, &mut visited_new).ok_or_else(|| {
                    AppError::msg(format!("Main file {main_file} not found in project folder"))
                })?
            }
        };
        (old_tex, new_tex, from_short, to_label)
    };

    let (diff_tex, additions, deletions) = generate_latex_diff(&old_tex, &new_tex);
    let rel_tex = format!("reviews/diff-{from_short}-{to_label}/diff.tex");
    let abs_tex = crate::projects::safe_join(project_dir, &rel_tex)?;
    super::letter::write_atomic(&abs_tex, &diff_tex)?;

    let compiled = crate::projects::compile::compile(project_dir, &rel_tex, false, |_| {})?;
    Ok(RevisionDiffResult {
        tex_path: rel_tex,
        pdf_path: compiled.pdf_path,
        additions,
        deletions,
        success: compiled.success,
        problems: compiled.problems,
        output: compiled.output,
        duration_ms: compiled.duration_ms,
    })
}

fn find_commit<'r>(repo: &'r Repository, id: &str) -> AppResult<git2::Commit<'r>> {
    repo.revparse_single(id.trim())
        .and_then(|o| o.peel_to_commit())
        .map_err(|_| AppError::msg(format!("Snapshot {id} not found")))
}

fn short_oid(id: git2::Oid) -> String {
    let s = id.to_string();
    s[..s.len().min(7)].to_string()
}

// ---------- Multi-file \input / \include inlining ----------

enum TexSource<'a> {
    GitTree(&'a Repository, &'a Tree<'a>),
    Workdir(&'a Path),
}

impl TexSource<'_> {
    fn read_tex(&self, rel: &str) -> Option<String> {
        let cleaned = normalize_rel_tex(rel)?;
        let candidates = if cleaned.ends_with(".tex") {
            vec![cleaned]
        } else {
            vec![cleaned.clone(), format!("{cleaned}.tex")]
        };
        for cand in candidates {
            if let Some(text) = self.read_exact(&cand) {
                return Some(text);
            }
        }
        None
    }

    fn read_exact(&self, rel: &str) -> Option<String> {
        match self {
            TexSource::GitTree(repo, tree) => {
                let entry = tree.get_path(Path::new(rel)).ok()?;
                let blob = repo.find_blob(entry.id()).ok()?;
                Some(String::from_utf8_lossy(blob.content()).into_owned())
            }
            TexSource::Workdir(root) => {
                let abs = crate::projects::safe_join(root, rel).ok()?;
                fs::read_to_string(abs).ok()
            }
        }
    }
}

fn normalize_rel_tex(raw: &str) -> Option<String> {
    let trimmed = raw.trim().replace('\\', "/");
    let stripped = trimmed.strip_prefix("./").unwrap_or(&trimmed);
    if stripped.is_empty() || stripped.starts_with('/') || stripped.contains(':') {
        return None;
    }
    for part in stripped.split('/') {
        if part == ".." || part.is_empty() {
            return None;
        }
    }
    Some(stripped.to_string())
}

fn inline_includes(
    src: &TexSource<'_>,
    rel: &str,
    depth: usize,
    visited: &mut HashSet<String>,
) -> Option<String> {
    if depth > MAX_INCLUDE_DEPTH {
        return None;
    }
    let key = normalize_rel_tex(rel)?;
    if !visited.insert(key.clone()) {
        return None;
    }
    let content = match src.read_tex(&key) {
        Some(c) => c,
        None => {
            visited.remove(&key);
            return None;
        }
    };

    let mut out = String::with_capacity(content.len());
    for line in content.split_inclusive('\n') {
        let comment_pos = find_unescaped_percent(line);
        let code_part = match comment_pos {
            Some(pos) => &line[..pos],
            None => line,
        };
        let rest_part = match comment_pos {
            Some(pos) => &line[pos..],
            None => "",
        };

        if !code_part.contains("\\input") && !code_part.contains("\\include") {
            out.push_str(line);
            continue;
        }

        let mut last = 0;
        let mut replaced = false;
        for cap in INCLUDE_RE.captures_iter(code_part) {
            let m = cap.get(0).unwrap();
            let target = cap[2].trim();
            if let Some(child_text) = inline_includes(src, target, depth + 1, visited) {
                out.push_str(&code_part[last..m.start()]);
                out.push_str(&child_text);
                if !child_text.ends_with('\n') {
                    out.push('\n');
                }
                last = m.end();
                replaced = true;
            }
        }
        if replaced {
            out.push_str(&code_part[last..]);
            out.push_str(rest_part);
        } else {
            out.push_str(line);
        }
    }

    visited.remove(&key);
    Some(out)
}

// ---------- Preamble splitting & injection ----------

fn split_at_begin_document(tex: &str) -> (&str, &str, &str) {
    let needle = "\\begin{document}";
    let mut offset = 0;
    for line in tex.split_inclusive('\n') {
        let limit = find_unescaped_percent(line).unwrap_or(line.len());
        if let Some(rel_idx) = line[..limit].find(needle) {
            let start = offset + rel_idx;
            let end = start + needle.len();
            return (&tex[..start], &tex[start..end], &tex[end..]);
        }
        offset += line.len();
    }
    ("", "", tex)
}

fn preamble_has_package(preamble: &str, pkg: &str) -> bool {
    for line in preamble.lines() {
        let code = match find_unescaped_percent(line) {
            Some(pos) => &line[..pos],
            None => line,
        };
        for cap in USEPACKAGE_RE.captures_iter(code) {
            if cap[1].split(',').any(|p| p.trim() == pkg) {
                return true;
            }
        }
    }
    false
}

fn inject_diff_preamble(preamble: &str) -> String {
    let mut out = String::with_capacity(preamble.len() + 256);
    out.push_str(preamble);
    if !out.is_empty() && !out.ends_with('\n') {
        out.push('\n');
    }
    if !preamble_has_package(preamble, "xcolor") {
        out.push_str("\\usepackage{xcolor}\n");
    }
    if !preamble_has_package(preamble, "ulem") {
        out.push_str("\\usepackage[normalem]{ulem}\n");
    }
    if !preamble.contains("\\DIFadd") {
        out.push_str("\\providecommand{\\DIFadd}[1]{{\\protect\\color{blue}\\uwave{#1}}}\n");
    }
    if !preamble.contains("\\DIFdel") {
        out.push_str("\\providecommand{\\DIFdel}[1]{{\\protect\\color{red}\\sout{#1}}}\n");
    }
    out
}

fn find_unescaped_percent(s: &str) -> Option<usize> {
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let mut bs = 0;
            let mut j = i;
            while j > 0 && bytes[j - 1] == b'\\' {
                bs += 1;
                j -= 1;
            }
            if bs % 2 == 0 {
                return Some(i);
            }
        }
        i += 1;
    }
    None
}

// ---------- Safe LaTeX Body Tokenizer ----------

fn tokenize_body(src: &str) -> Vec<Token<'_>> {
    let bytes = src.as_bytes();
    let len = bytes.len();
    let mut tokens = Vec::with_capacity(len / 5 + 8);
    let mut i = 0;

    while i < len {
        let b = bytes[i];

        // 1. Whitespace run
        if b.is_ascii_whitespace() {
            let start = i;
            while i < len && bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            tokens.push(Token {
                kind: TokenKind::Whitespace,
                text: &src[start..i],
            });
            continue;
        }

        // 2. Comment (% up to newline)
        if b == b'%' {
            let start = i;
            while i < len && bytes[i] != b'\n' {
                i += 1;
            }
            tokens.push(Token {
                kind: TokenKind::Protected,
                text: &src[start..i],
            });
            continue;
        }

        // 3. Display / inline dollar math ($$...$$ or $...$)
        if b == b'$' {
            let start = i;
            if i + 1 < len && bytes[i + 1] == b'$' {
                i += 2;
                i = scan_until_delim(bytes, i, b"$$");
            } else {
                i += 1;
                i = scan_inline_dollar(bytes, i);
            }
            tokens.push(Token {
                kind: TokenKind::Protected,
                text: &src[start..i],
            });
            continue;
        }

        // 4. Braces and table alignment markers are always structural/protected
        if matches!(b, b'{' | b'}' | b'&') {
            tokens.push(Token {
                kind: TokenKind::Protected,
                text: &src[i..i + 1],
            });
            i += 1;
            continue;
        }

        // 5. Backslash commands, math delimiters, environments, citations, refs
        if b == b'\\' {
            let start = i;
            i = scan_backslash_token(src, i);
            tokens.push(Token {
                kind: TokenKind::Protected,
                text: &src[start..i],
            });
            continue;
        }

        // 6. Prose word (stop before whitespace or LaTeX special delimiters)
        let start = i;
        while i < len {
            let ch = bytes[i];
            if ch.is_ascii_whitespace() || matches!(ch, b'%' | b'$' | b'\\' | b'{' | b'}' | b'&') {
                break;
            }
            i += 1;
        }
        tokens.push(Token {
            kind: TokenKind::ProseWord,
            text: &src[start..i],
        });
    }

    tokens
}

fn scan_until_delim(bytes: &[u8], mut i: usize, delim: &[u8]) -> usize {
    let len = bytes.len();
    let dlen = delim.len();
    while i + dlen <= len {
        if &bytes[i..i + dlen] == delim && !is_escaped(bytes, i) {
            return i + dlen;
        }
        i += 1;
    }
    len
}

fn scan_inline_dollar(bytes: &[u8], mut i: usize) -> usize {
    let len = bytes.len();
    while i < len {
        if bytes[i] == b'$' && !is_escaped(bytes, i) {
            return i + 1;
        }
        // Guard against unclosed `$` spanning across paragraph breaks
        if bytes[i] == b'\n' && i + 1 < len && bytes[i + 1] == b'\n' {
            return i;
        }
        i += 1;
    }
    len
}

fn is_escaped(bytes: &[u8], pos: usize) -> bool {
    let mut bs = 0;
    let mut j = pos;
    while j > 0 && bytes[j - 1] == b'\\' {
        bs += 1;
        j -= 1;
    }
    bs % 2 == 1
}

fn scan_backslash_token(src: &str, start: usize) -> usize {
    let bytes = src.as_bytes();
    let len = bytes.len();
    if start + 1 >= len {
        return len;
    }

    // \[ ... \] or \( ... \)
    if bytes[start + 1] == b'[' {
        return scan_until_delim(bytes, start + 2, b"\\]");
    }
    if bytes[start + 1] == b'(' {
        return scan_until_delim(bytes, start + 2, b"\\)");
    }

    // Non-letter single-character command like \\, \%, \_, \{, \}, \,
    if !bytes[start + 1].is_ascii_alphabetic() {
        let mut end = start + 1;
        // Advance one UTF-8 character safely
        if let Some(ch) = src[end..].chars().next() {
            end += ch.len_utf8();
        }
        return end;
    }

    // Read command name letters
    let mut i = start + 1;
    while i < len && bytes[i].is_ascii_alphabetic() {
        i += 1;
    }
    let cmd = &src[start + 1..i];
    if i < len && bytes[i] == b'*' {
        i += 1;
    }

    // \verb|...|
    if cmd == "verb" && i < len {
        let delim = bytes[i];
        i += 1;
        while i < len && bytes[i] != delim && bytes[i] != b'\n' {
            i += 1;
        }
        if i < len && bytes[i] == delim {
            i += 1;
        }
        return i;
    }

    // \begin{env}...\end{env}
    if cmd == "begin" {
        if let Some((env_name, after_brace)) = parse_brace_group(src, skip_hspaces(bytes, i)) {
            if PROTECTED_ENVS.contains(&env_name) {
                return scan_protected_env(src, env_name, after_brace);
            }
            // Keep \begin{env} + optional [...] intact as one protected delimiter
            let mut end = after_brace;
            if let Some(after_opt) = parse_bracket_group(src, skip_hspaces(bytes, end)) {
                end = after_opt;
            }
            return end;
        }
    }

    // \end{env}
    if cmd == "end" {
        if let Some((_, after_brace)) = parse_brace_group(src, skip_hspaces(bytes, i)) {
            return after_brace;
        }
    }

    // Citations: \cite, \citep, \citet, \parencite, \nocite, etc.
    if is_cite_cmd(cmd) || ARG_PROTECTED_CMDS.contains(&cmd) {
        let mut pos = i;
        // Up to two optional [...] groups
        for _ in 0..2 {
            let next = skip_hspaces(bytes, pos);
            if let Some(after_opt) = parse_bracket_group(src, next) {
                pos = after_opt;
            } else {
                break;
            }
        }
        let next = skip_hspaces(bytes, pos);
        if let Some((_, after_brace)) = parse_brace_group(src, next) {
            return after_brace;
        }
    }

    i
}

fn is_cite_cmd(cmd: &str) -> bool {
    cmd == "nocite" || cmd.to_ascii_lowercase().contains("cite")
}

fn skip_hspaces(bytes: &[u8], mut i: usize) -> usize {
    while i < bytes.len() && matches!(bytes[i], b' ' | b'\t') {
        i += 1;
    }
    i
}

fn parse_brace_group(src: &str, start: usize) -> Option<(&str, usize)> {
    let bytes = src.as_bytes();
    if start >= bytes.len() || bytes[start] != b'{' {
        return None;
    }
    let mut depth = 0usize;
    let mut i = start;
    while i < bytes.len() {
        if bytes[i] == b'{' && !is_escaped(bytes, i) {
            depth += 1;
        } else if bytes[i] == b'}' && !is_escaped(bytes, i) {
            depth -= 1;
            if depth == 0 {
                return Some((&src[start + 1..i], i + 1));
            }
        }
        i += 1;
    }
    None
}

fn parse_bracket_group(src: &str, start: usize) -> Option<usize> {
    let bytes = src.as_bytes();
    if start >= bytes.len() || bytes[start] != b'[' {
        return None;
    }
    let mut depth = 0usize;
    let mut i = start;
    while i < bytes.len() {
        if bytes[i] == b'[' && !is_escaped(bytes, i) {
            depth += 1;
        } else if bytes[i] == b']' && !is_escaped(bytes, i) {
            depth -= 1;
            if depth == 0 {
                return Some(i + 1);
            }
        }
        i += 1;
    }
    None
}

fn scan_protected_env(src: &str, env_name: &str, start: usize) -> usize {
    let begin_tag = format!("\\begin{{{env_name}}}");
    let end_tag = format!("\\end{{{env_name}}}");
    let mut depth = 1usize;
    let mut i = start;
    while i < src.len() {
        let rest = &src[i..];
        let next_begin = rest.find(&begin_tag);
        let next_end = rest.find(&end_tag);
        match (next_begin, next_end) {
            (Some(b), Some(e)) if b < e => {
                depth += 1;
                i += b + begin_tag.len();
            }
            (_, Some(e)) => {
                depth -= 1;
                i += e + end_tag.len();
                if depth == 0 {
                    return i;
                }
            }
            _ => return src.len(),
        }
    }
    src.len()
}

// ---------- Paragraph-chunked Myers Diff & LaTeX Emission ----------

fn split_paragraphs(src: &str) -> Vec<&str> {
    let mut paras = Vec::new();
    let bytes = src.as_bytes();
    let len = bytes.len();
    let mut start = 0;
    let mut i = 0;

    while i < len {
        if bytes[i] == b'\n' {
            let mut j = i + 1;
            while j < len && matches!(bytes[j], b' ' | b'\t' | b'\r') {
                j += 1;
            }
            if j < len && bytes[j] == b'\n' {
                // Consume all consecutive blank lines into the trailing separator of this paragraph
                let mut sep_end = j + 1;
                while sep_end < len {
                    let mut k = sep_end;
                    while k < len && matches!(bytes[k], b' ' | b'\t' | b'\r') {
                        k += 1;
                    }
                    if k < len && bytes[k] == b'\n' {
                        sep_end = k + 1;
                    } else {
                        break;
                    }
                }
                paras.push(&src[start..sep_end]);
                start = sep_end;
                i = sep_end;
                continue;
            }
        }
        i += 1;
    }
    if start < len {
        paras.push(&src[start..len]);
    }
    paras
}

fn diff_latex_body(old_body: &str, new_body: &str) -> (String, usize, usize) {
    if old_body == new_body {
        return (new_body.to_string(), 0, 0);
    }

    let old_paras = split_paragraphs(old_body);
    let new_paras = split_paragraphs(new_body);
    let para_ops = myers_diff(&old_paras, &new_paras, MAX_MYERS_D);

    let mut out = String::with_capacity(new_body.len() + new_body.len() / 4 + 64);
    let mut additions = 0usize;
    let mut deletions = 0usize;

    let mut idx = 0;
    while idx < para_ops.len() {
        match para_ops[idx] {
            DiffOp::Equal(p) => {
                out.push_str(p);
                idx += 1;
            }
            DiffOp::Delete(_) | DiffOp::Insert(_) => {
                let mut del_chunk = Vec::new();
                let mut ins_chunk = Vec::new();
                while idx < para_ops.len() {
                    match para_ops[idx] {
                        DiffOp::Delete(p) => {
                            del_chunk.push(p);
                            idx += 1;
                        }
                        DiffOp::Insert(p) => {
                            ins_chunk.push(p);
                            idx += 1;
                        }
                        DiffOp::Equal(_) => break,
                    }
                }
                diff_paragraph_hunk(&del_chunk, &ins_chunk, &mut out, &mut additions, &mut deletions);
            }
        }
    }

    (out, additions, deletions)
}

fn diff_paragraph_hunk(
    del_paras: &[&str],
    ins_paras: &[&str],
    out: &mut String,
    additions: &mut usize,
    deletions: &mut usize,
) {
    if del_paras.is_empty() {
        for p in ins_paras {
            let toks = tokenize_body(p);
            let ops: Vec<DiffOp<Token<'_>>> = toks.into_iter().map(DiffOp::Insert).collect();
            render_token_ops(&ops, out, additions, deletions);
        }
        return;
    }
    if ins_paras.is_empty() {
        for p in del_paras {
            let toks = tokenize_body(p);
            let ops: Vec<DiffOp<Token<'_>>> = toks.into_iter().map(DiffOp::Delete).collect();
            render_token_ops(&ops, out, additions, deletions);
        }
        return;
    }

    // Small hunk: join so split/merged paragraphs align smoothly across boundaries.
    if del_paras.len() + ins_paras.len() <= 6 {
        let old_joined = del_paras.concat();
        let new_joined = ins_paras.concat();
        let old_toks = tokenize_body(&old_joined);
        let new_toks = tokenize_body(&new_joined);
        if old_toks.len() + new_toks.len() <= MAX_INLINE_HUNK_TOKENS {
            let ops = diff_tokens(&old_toks, &new_toks);
            render_token_ops(&ops, out, additions, deletions);
            return;
        }
    }

    // Large hunk: align paragraph-by-paragraph to stay strictly fast on huge documents.
    let paired = del_paras.len().min(ins_paras.len());
    for (old_p, new_p) in del_paras.iter().zip(ins_paras.iter()) {
        let old_toks = tokenize_body(old_p);
        let new_toks = tokenize_body(new_p);
        let ops = diff_tokens(&old_toks, &new_toks);
        render_token_ops(&ops, out, additions, deletions);
    }
    for p in &del_paras[paired..] {
        let toks = tokenize_body(p);
        let ops: Vec<DiffOp<Token<'_>>> = toks.into_iter().map(DiffOp::Delete).collect();
        render_token_ops(&ops, out, additions, deletions);
    }
    for p in &ins_paras[paired..] {
        let toks = tokenize_body(p);
        let ops: Vec<DiffOp<Token<'_>>> = toks.into_iter().map(DiffOp::Insert).collect();
        render_token_ops(&ops, out, additions, deletions);
    }
}

fn diff_tokens<'a>(old: &[Token<'a>], new: &[Token<'a>]) -> Vec<DiffOp<Token<'a>>> {
    let mut prefix = 0;
    let min_len = old.len().min(new.len());
    while prefix < min_len && old[prefix] == new[prefix] {
        prefix += 1;
    }
    let mut suffix = 0;
    while suffix < (min_len - prefix)
        && old[old.len() - 1 - suffix] == new[new.len() - 1 - suffix]
    {
        suffix += 1;
    }

    let mut out = Vec::with_capacity(old.len() + new.len());
    for tok in &old[..prefix] {
        out.push(DiffOp::Equal(tok.clone()));
    }

    let old_mid = &old[prefix..old.len() - suffix];
    let new_mid = &new[prefix..new.len() - suffix];
    if !old_mid.is_empty() || !new_mid.is_empty() {
        let mid_ops = myers_diff(old_mid, new_mid, MAX_MYERS_D);
        out.extend(mid_ops);
    }

    for tok in &old[old.len() - suffix..] {
        out.push(DiffOp::Equal(tok.clone()));
    }
    coalesce_prose_hunks(out)
}

fn is_inline_ws(tok: &Token<'_>) -> bool {
    tok.kind == TokenKind::Whitespace && !is_paragraph_break(tok.text)
}

fn is_prose_change(op: &DiffOp<Token<'_>>) -> bool {
    match op {
        DiffOp::Delete(t) | DiffOp::Insert(t) => {
            t.kind == TokenKind::ProseWord || is_inline_ws(t)
        }
        DiffOp::Equal(_) => false,
    }
}

/// Coalesce adjacent prose-change hunks separated only by inline whitespace so
/// multi-word replacements render as `\DIFdel{old phrase} \DIFadd{new phrase}`
/// instead of alternating word-by-word macros.
fn coalesce_prose_hunks<'a>(ops: Vec<DiffOp<Token<'a>>>) -> Vec<DiffOp<Token<'a>>> {
    let mut out = Vec::with_capacity(ops.len());
    let len = ops.len();
    let mut i = 0;

    while i < len {
        if !is_prose_change(&ops[i]) {
            out.push(ops[i].clone());
            i += 1;
            continue;
        }

        // Collect a maximal run of prose changes bridged by single inline-whitespace Equals.
        let mut run_end = i;
        while run_end < len {
            match &ops[run_end] {
                op if is_prose_change(op) => run_end += 1,
                DiffOp::Equal(t)
                    if is_inline_ws(t)
                        && run_end + 1 < len
                        && is_prose_change(&ops[run_end + 1]) =>
                {
                    run_end += 1;
                }
                _ => break,
            }
        }

        let run = &ops[i..run_end];
        let mut dels: Vec<Token<'a>> = Vec::new();
        let mut ins: Vec<Token<'a>> = Vec::new();

        for (rel_idx, op) in run.iter().enumerate() {
            match op {
                DiffOp::Delete(t) => dels.push(t.clone()),
                DiffOp::Insert(t) => ins.push(t.clone()),
                DiffOp::Equal(ws) => {
                    let del_before = dels.iter().any(|t| t.kind == TokenKind::ProseWord);
                    let del_after = run[rel_idx + 1..]
                        .iter()
                        .any(|o| matches!(o, DiffOp::Delete(t) if t.kind == TokenKind::ProseWord));
                    if del_before && del_after {
                        dels.push(ws.clone());
                    }
                    let ins_before = ins.iter().any(|t| t.kind == TokenKind::ProseWord);
                    let ins_after = run[rel_idx + 1..]
                        .iter()
                        .any(|o| matches!(o, DiffOp::Insert(t) if t.kind == TokenKind::ProseWord));
                    if ins_before && ins_after {
                        ins.push(ws.clone());
                    }
                }
            }
        }

        for t in dels {
            out.push(DiffOp::Delete(t));
        }
        for t in ins {
            out.push(DiffOp::Insert(t));
        }
        i = run_end;
    }

    out
}

/// Bounded Myers shortest-edit-script diff.
/// Falls back cleanly to delete-all + insert-all if edit distance exceeds `max_d`.
fn myers_diff<T: Eq + Clone>(old: &[T], new: &[T], max_d: usize) -> Vec<DiffOp<T>> {
    let n = old.len();
    let m = new.len();
    if n == 0 {
        return new.iter().cloned().map(DiffOp::Insert).collect();
    }
    if m == 0 {
        return old.iter().cloned().map(DiffOp::Delete).collect();
    }

    let max = (n + m).min(max_d);
    let offset = max as isize;
    let mut v = vec![0usize; 2 * max + 1];
    let mut trace: Vec<Vec<usize>> = Vec::new();
    let mut found_d: Option<usize> = None;

    'outer: for d in 0..=max {
        trace.push(v.clone());
        let d_isize = d as isize;
        let mut k = -d_isize;
        while k <= d_isize {
            let idx = (k + offset) as usize;
            let mut x = if k == -d_isize || (k != d_isize && v[idx - 1] < v[idx + 1]) {
                v[idx + 1]
            } else {
                v[idx - 1] + 1
            };
            let mut y = (x as isize - k) as usize;
            while x < n && y < m && old[x] == new[y] {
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
        let mut fallback = Vec::with_capacity(n + m);
        fallback.extend(old.iter().cloned().map(DiffOp::Delete));
        fallback.extend(new.iter().cloned().map(DiffOp::Insert));
        return fallback;
    };

    let mut rev_ops = Vec::with_capacity(n + m);
    let mut x = n;
    let mut y = m;

    for d in (1..=final_d).rev() {
        let prev_v = &trace[d];
        let k = x as isize - y as isize;
        let d_isize = d as isize;
        let idx = (k + offset) as usize;

        let prev_k = if k == -d_isize || (k != d_isize && prev_v[idx - 1] < prev_v[idx + 1]) {
            k + 1
        } else {
            k - 1
        };
        let prev_x = prev_v[(prev_k + offset) as usize];
        let prev_y = (prev_x as isize - prev_k) as usize;

        while x > prev_x && y > prev_y {
            x -= 1;
            y -= 1;
            rev_ops.push(DiffOp::Equal(old[x].clone()));
        }
        if x == prev_x {
            y -= 1;
            rev_ops.push(DiffOp::Insert(new[y].clone()));
        } else {
            x -= 1;
            rev_ops.push(DiffOp::Delete(old[x].clone()));
        }
    }

    while x > 0 && y > 0 {
        x -= 1;
        y -= 1;
        rev_ops.push(DiffOp::Equal(old[x].clone()));
    }
    while x > 0 {
        x -= 1;
        rev_ops.push(DiffOp::Delete(old[x].clone()));
    }
    while y > 0 {
        y -= 1;
        rev_ops.push(DiffOp::Insert(new[y].clone()));
    }

    rev_ops.reverse();
    rev_ops
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ChangeKind {
    Add,
    Del,
}

fn is_paragraph_break(ws: &str) -> bool {
    let mut newlines = 0usize;
    for b in ws.bytes() {
        if b == b'\n' {
            newlines += 1;
            if newlines >= 2 {
                return true;
            }
        }
    }
    false
}

fn flush_pending(
    kind: &mut Option<ChangeKind>,
    buf: &mut Vec<Token<'_>>,
    out: &mut String,
) -> (bool, bool) {
    let Some(k) = kind.take() else {
        buf.clear();
        return (false, false);
    };
    let first_word = buf.iter().position(|t| t.kind == TokenKind::ProseWord);
    let last_word = buf.iter().rposition(|t| t.kind == TokenKind::ProseWord);

    let (Some(first), Some(last)) = (first_word, last_word) else {
        let mut had_ws = false;
        if k == ChangeKind::Add {
            for t in buf.iter() {
                out.push_str(t.text);
                had_ws = true;
            }
        }
        buf.clear();
        return (false, had_ws);
    };

    for t in &buf[..first] {
        out.push_str(t.text);
    }
    match k {
        ChangeKind::Add => out.push_str("\\DIFadd{"),
        ChangeKind::Del => out.push_str("\\DIFdel{"),
    }
    for t in &buf[first..=last] {
        out.push_str(t.text);
    }
    out.push('}');

    let had_trailing_ws = last + 1 < buf.len();
    for t in &buf[last + 1..] {
        out.push_str(t.text);
    }
    buf.clear();
    (true, had_trailing_ws)
}

fn render_token_ops(
    ops: &[DiffOp<Token<'_>>],
    out: &mut String,
    additions: &mut usize,
    deletions: &mut usize,
) {
    let mut pending_kind: Option<ChangeKind> = None;
    let mut pending_buf: Vec<Token<'_>> = Vec::new();

    for op in ops {
        match op {
            DiffOp::Equal(tok) => {
                flush_pending(&mut pending_kind, &mut pending_buf, out);
                out.push_str(tok.text);
            }
            DiffOp::Delete(tok) => match tok.kind {
                TokenKind::ProseWord => {
                    *deletions += 1;
                    if pending_kind != Some(ChangeKind::Del) {
                        flush_pending(&mut pending_kind, &mut pending_buf, out);
                        pending_kind = Some(ChangeKind::Del);
                    }
                    pending_buf.push(tok.clone());
                }
                TokenKind::Whitespace => {
                    if is_paragraph_break(tok.text) {
                        flush_pending(&mut pending_kind, &mut pending_buf, out);
                    } else if pending_kind == Some(ChangeKind::Del) {
                        pending_buf.push(tok.clone());
                    } else if pending_kind.is_none() {
                        pending_kind = Some(ChangeKind::Del);
                        pending_buf.push(tok.clone());
                    }
                }
                TokenKind::Protected => {
                    // Never emit deleted structural commands/math/braces — preserves valid TeX.
                    flush_pending(&mut pending_kind, &mut pending_buf, out);
                }
            },
            DiffOp::Insert(tok) => match tok.kind {
                TokenKind::ProseWord => {
                    *additions += 1;
                    if pending_kind != Some(ChangeKind::Add) {
                        let was_del = pending_kind == Some(ChangeKind::Del);
                        let (emitted_macro, had_trailing_ws) =
                            flush_pending(&mut pending_kind, &mut pending_buf, out);
                        if was_del && emitted_macro && !had_trailing_ws {
                            out.push(' ');
                        }
                        pending_kind = Some(ChangeKind::Add);
                    }
                    pending_buf.push(tok.clone());
                }
                TokenKind::Whitespace => {
                    if is_paragraph_break(tok.text) {
                        flush_pending(&mut pending_kind, &mut pending_buf, out);
                        out.push_str(tok.text);
                    } else if pending_kind == Some(ChangeKind::Add) {
                        pending_buf.push(tok.clone());
                    } else {
                        flush_pending(&mut pending_kind, &mut pending_buf, out);
                        out.push_str(tok.text);
                    }
                }
                TokenKind::Protected => {
                    flush_pending(&mut pending_kind, &mut pending_buf, out);
                    out.push_str(tok.text);
                }
            },
        }
    }

    flush_pending(&mut pending_kind, &mut pending_buf, out);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn injects_preamble_macros_once_and_diffs_words() {
        let old = r"\documentclass{article}
\begin{document}
We propose a simple method for fast training.
\end{document}
";
        let new = r"\documentclass{article}
\begin{document}
We propose an efficient novel method for fast training.
\end{document}
";
        let (diff, adds, dels) = generate_latex_diff(old, new);
        assert!(diff.contains("\\usepackage{xcolor}"));
        assert!(diff.contains("\\usepackage[normalem]{ulem}"));
        assert!(diff.contains("\\providecommand{\\DIFadd}[1]"));
        assert!(diff.contains("\\providecommand{\\DIFdel}[1]"));
        assert!(diff.contains("\\DIFdel{a simple} \\DIFadd{an efficient novel}"));
        assert_eq!(dels, 2);
        assert_eq!(adds, 3);
    }

    #[test]
    fn skips_duplicate_xcolor_and_ulem_injection() {
        let old = "\\documentclass{article}\n\\usepackage{xcolor}\n\\usepackage[normalem]{ulem}\n\\begin{document}\nHello world.\n\\end{document}\n";
        let new = "\\documentclass{article}\n\\usepackage{xcolor}\n\\usepackage[normalem]{ulem}\n\\begin{document}\nHello universe.\n\\end{document}\n";
        let (diff, adds, dels) = generate_latex_diff(old, new);
        assert_eq!(diff.matches("xcolor").count(), 1);
        assert_eq!(diff.matches("ulem").count(), 1);
        assert_eq!(adds, 1);
        assert_eq!(dels, 1);
    }

    #[test]
    fn never_wraps_math_citations_or_environments() {
        let old = r"\documentclass{article}
\begin{document}
As shown by \cite{smith2020}, the loss $L = x + 1$ decreases.
\begin{equation}
y = a x + b
\end{equation}
\end{document}
";
        let new = r"\documentclass{article}
\begin{document}
As demonstrated by \cite{jones2024}, the loss $L = x^2 + 1$ converges quickly.
\begin{equation}
y = a x^2 + c
\end{equation}
\end{document}
";
        let (diff, adds, dels) = generate_latex_diff(old, new);
        assert!(diff.contains("\\cite{jones2024}"));
        assert!(!diff.contains("\\DIFadd{\\cite"));
        assert!(!diff.contains("\\DIFdel{\\cite"));
        assert!(!diff.contains("\\DIFadd{$"));
        assert!(!diff.contains("\\DIFdel{$"));
        assert!(!diff.contains("\\DIFadd{\\begin{equation}"));
        assert!(diff.contains("\\begin{equation}\ny = a x^2 + c\n\\end{equation}"));
        assert!(diff.contains("\\DIFdel{shown} \\DIFadd{demonstrated}"));
        assert!(diff.contains("\\DIFdel{decreases.} \\DIFadd{converges quickly.}"));
        assert_eq!(dels, 2);
        assert_eq!(adds, 3);
    }

    #[test]
    fn git_snapshot_inline_diff_round_trip() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        fs::create_dir_all(dir.join("sections")).unwrap();
        fs::write(
            dir.join("main.tex"),
            "\\documentclass{article}\n\\begin{document}\n\\input{sections/intro}\n\\end{document}\n",
        )
        .unwrap();
        fs::write(dir.join("sections/intro.tex"), "Initial draft text.\n").unwrap();

        let s1 = super::super::snapshots::snapshot(dir, "v1").unwrap();

        fs::write(
            dir.join("sections/intro.tex"),
            "Revised camera-ready text.\n",
        )
        .unwrap();
        let s2 = super::super::snapshots::snapshot(dir, "v2").unwrap();

        let repo = super::super::snapshots::open_repo(dir).unwrap().unwrap();
        let t1 = find_commit(&repo, &s1.id).unwrap().tree().unwrap();
        let t2 = find_commit(&repo, &s2.id).unwrap().tree().unwrap();

        let mut v1 = HashSet::new();
        let old_inlined = inline_includes(&TexSource::GitTree(&repo, &t1), "main.tex", 0, &mut v1).unwrap();
        let mut v2 = HashSet::new();
        let new_inlined = inline_includes(&TexSource::GitTree(&repo, &t2), "main.tex", 0, &mut v2).unwrap();

        assert!(old_inlined.contains("Initial draft text."));
        assert!(new_inlined.contains("Revised camera-ready text."));

        let (diff, adds, dels) = generate_latex_diff(&old_inlined, &new_inlined);
        assert!(diff.contains("\\DIFdel{Initial draft} \\DIFadd{Revised camera-ready}"));
        assert_eq!(dels, 2);
        assert_eq!(adds, 2);
    }
}
