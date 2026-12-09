//! M10 Paper Intelligence (Phases 2 & 3) — per-document indexing and isolated chat history.
//!
//! Every PDF (`kind = 'paper', ref_id = item_id`) and every writing project
//! (`kind = 'project', ref_id = project_id`) has its own independent `pi_documents` row,
//! its own `pi_units` / `pi_units_fts` entries, and its own `pi_chat_messages` history.
//!
//! - PDFs rarely change, so indexing is cached by streaming SHA-256 of the PDF file on disk:
//!   subsequent chats on the same PDF reuse the stored index instantly with zero re-extraction.
//! - LaTeX projects are indexed incrementally per `.tex` file (following `\input`/`\include`
//!   in reading order), tracking section breadcrumbs and exact 1-based line ranges.
use super::*;
use crate::db::Library;
use once_cell::sync::Lazy;
use regex::Regex;
use rusqlite::{params, OptionalExtension};
use std::collections::{BTreeMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

/// Bumped whenever the unit schema or chunking rules change so stale caches auto-refresh.
pub const INDEX_VERSION: u32 = 1;

/// Maximum unit text stored per chunk (prevents huge unsegmented blobs on malformed PDFs).
const MAX_UNIT_CHARS: usize = 900;
/// Target soft character limit when splitting long LaTeX paragraphs into sentence groups.
const LATEX_CHUNK_TARGET_CHARS: usize = 460;
/// Maximum `\input`/`\include` recursion depth.
const MAX_INCLUDE_DEPTH: usize = 6;

/// Streaming SHA-256 of a file on disk (constant 64 KB buffer — safe on 4 GB RAM devices).
pub fn file_sha256(path: &Path) -> AppResult<String> {
    use sha2::{Digest, Sha256};
    let mut f = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65_536];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(to_hex(&hasher.finalize()))
}

fn paper_pdf_path(lib: &Library, item_id: i64) -> AppResult<Option<PathBuf>> {
    let rel: Option<String> = lib
        .conn
        .query_row("SELECT pdf_path FROM items WHERE id = ?1", [item_id], |r| r.get(0))
        .optional()?
        .flatten();
    Ok(rel
        .filter(|s| !s.trim().is_empty())
        .map(|s| lib.root.join(s)))
}

fn project_info(lib: &Library, project_id: i64) -> AppResult<(PathBuf, String)> {
    let (slug, main_file): (String, String) = lib
        .conn
        .query_row(
            "SELECT slug, main_file FROM projects WHERE id = ?1",
            [project_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .ok_or_else(|| AppError::msg(format!("Project {project_id} not found")))?;
    let dir = lib.root.join("projects").join(slug);
    Ok((dir, main_file))
}

struct DocRow {
    id: i64,
    content_hash: String,
    index_version: u32,
    unit_count: u32,
    indexed_at: String,
}

fn get_doc_row(lib: &Library, scope: &AskScope) -> AppResult<Option<DocRow>> {
    lib.conn
        .query_row(
            "SELECT id, content_hash, index_version, unit_count, indexed_at
             FROM pi_documents
             WHERE kind = ?1 AND ref_id = ?2",
            params![scope.kind_str(), scope.ref_id()],
            |r| {
                Ok(DocRow {
                    id: r.get(0)?,
                    content_hash: r.get(1)?,
                    index_version: r.get::<_, i64>(2)?.max(0) as u32,
                    unit_count: r.get::<_, i64>(3)?.max(0) as u32,
                    indexed_at: r.get(4)?,
                })
            },
        )
        .optional()
        .map_err(Into::into)
}

fn upsert_doc_row(
    tx: &rusqlite::Transaction<'_>,
    scope: &AskScope,
    content_hash: &str,
    unit_count: u32,
) -> AppResult<(i64, String)> {
    let now = chrono::Utc::now().to_rfc3339();
    tx.execute(
        "INSERT INTO pi_documents (kind, ref_id, content_hash, embed_model_id, index_version, status, unit_count, indexed_at)
         VALUES (?1, ?2, ?3, '', ?4, 'ready', ?5, ?6)
         ON CONFLICT(kind, ref_id) DO UPDATE SET
           content_hash = excluded.content_hash,
           index_version = excluded.index_version,
           status = 'ready',
           unit_count = excluded.unit_count,
           indexed_at = excluded.indexed_at",
        params![
            scope.kind_str(),
            scope.ref_id(),
            content_hash,
            INDEX_VERSION as i64,
            unit_count as i64,
            now
        ],
    )?;
    let doc_id: i64 = tx.query_row(
        "SELECT id FROM pi_documents WHERE kind = ?1 AND ref_id = ?2",
        params![scope.kind_str(), scope.ref_id()],
        |r| r.get(0),
    )?;
    Ok((doc_id, now))
}

fn hash_pdf_units(units: &[PdfUnitInput]) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    for u in units {
        h.update(u.page.to_le_bytes());
        h.update(u.section.as_bytes());
        h.update(b"\x1f");
        h.update(u.text.as_bytes());
        h.update(b"\x1e");
    }
    to_hex(&h.finalize())
}

fn normalize_text(s: &str) -> String {
    let mut out = String::with_capacity(s.len().min(MAX_UNIT_CHARS));
    let mut prev_space = false;
    for ch in s.trim().chars() {
        let is_ws = ch.is_whitespace();
        if is_ws {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(ch);
            prev_space = false;
        }
        if out.len() >= MAX_UNIT_CHARS {
            break;
        }
    }
    out.trim().to_string()
}

// ---------------------------------------------------------------------------
// PDF Indexing (Phase 2)
// ---------------------------------------------------------------------------

/// Cheaply check whether a PDF is already indexed and matches the file hash on disk.
pub fn paper_index_status(lib: &Library, item_id: i64) -> AppResult<IndexStatus> {
    let scope = AskScope::Paper { item_id };
    let doc = get_doc_row(lib, &scope)?;
    let current_hash = paper_pdf_path(lib, item_id)?
        .filter(|p| p.is_file())
        .and_then(|p| file_sha256(&p).ok());

    match doc {
        Some(d) => {
            let stale = d.index_version != INDEX_VERSION
                || d.unit_count == 0
                || current_hash
                    .as_deref()
                    .is_some_and(|h| !h.is_empty() && h != d.content_hash);
            Ok(IndexStatus {
                scope,
                indexed: d.unit_count > 0,
                stale,
                changed_files: u32::from(stale),
                unit_count: d.unit_count,
                content_hash: Some(d.content_hash),
                indexed_at: Some(d.indexed_at),
                index_version: d.index_version,
            })
        }
        None => Ok(IndexStatus {
            scope,
            indexed: false,
            stale: true,
            changed_files: 0,
            unit_count: 0,
            content_hash: current_hash,
            indexed_at: None,
            index_version: INDEX_VERSION,
        }),
    }
}

/// Persist extracted PDF passages for `item_id` (skipped if the PDF content hash already matches).
pub fn index_paper_units(
    lib: &Library,
    item_id: i64,
    units: &[PdfUnitInput],
) -> AppResult<IndexStatus> {
    let scope = AskScope::Paper { item_id };
    let content_hash = match paper_pdf_path(lib, item_id)? {
        Some(p) if p.is_file() => file_sha256(&p)?,
        _ => hash_pdf_units(units),
    };

    if let Some(existing) = get_doc_row(lib, &scope)? {
        if existing.content_hash == content_hash
            && existing.index_version == INDEX_VERSION
            && existing.unit_count > 0
        {
            return Ok(IndexStatus {
                scope,
                indexed: true,
                stale: false,
                changed_files: 0,
                unit_count: existing.unit_count,
                content_hash: Some(existing.content_hash),
                indexed_at: Some(existing.indexed_at),
                index_version: existing.index_version,
            });
        }
    }

    let cleaned: Vec<(u32, String, u32, String, String, String)> = units
        .iter()
        .enumerate()
        .filter_map(|(i, u)| {
            let text = normalize_text(&u.text);
            if text.len() < 8 {
                return None;
            }
            let section = normalize_text(&u.section);
            let text_hash = sha256_hex(format!("{}|{}|{}", u.page, section, text).as_bytes());
            let rects_json = serde_json::to_string(&u.rects).unwrap_or_else(|_| "[]".into());
            Some((i as u32, section, u.page.max(1), text, text_hash, rects_json))
        })
        .collect();

    let tx = lib.conn.unchecked_transaction()?;
    let unit_count = cleaned.len() as u32;
    let (doc_id, indexed_at) = upsert_doc_row(&tx, &scope, &content_hash, unit_count)?;

    // Strictly scoped to this single document_id.
    tx.execute("DELETE FROM pi_units_fts WHERE document_id = ?1", [doc_id])?;
    tx.execute("DELETE FROM pi_units WHERE document_id = ?1", [doc_id])?;

    {
        let mut ins_unit = tx.prepare(
            "INSERT INTO pi_units (document_id, ord, section, file, page, start_line, end_line, text, text_hash, rects_json)
             VALUES (?1, ?2, ?3, NULL, ?4, NULL, NULL, ?5, ?6, ?7)",
        )?;
        let mut ins_fts = tx.prepare(
            "INSERT INTO pi_units_fts (text, section, document_id, unit_id) VALUES (?1, ?2, ?3, ?4)",
        )?;

        for (ord, section, page, text, text_hash, rects_json) in &cleaned {
            ins_unit.execute(params![
                doc_id,
                *ord as i64,
                section,
                *page as i64,
                text,
                text_hash,
                rects_json
            ])?;
            let unit_id = tx.last_insert_rowid();
            ins_fts.execute(params![text, section, doc_id, unit_id])?;
        }
    }

    tx.commit()?;

    Ok(IndexStatus {
        scope,
        indexed: unit_count > 0,
        stale: false,
        changed_files: 0,
        unit_count,
        content_hash: Some(content_hash),
        indexed_at: Some(indexed_at),
        index_version: INDEX_VERSION,
    })
}

// ---------------------------------------------------------------------------
// LaTeX Project Indexing (Phase 3)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedLatexUnit {
    pub file: String,
    pub section: String,
    pub start_line: u32,
    pub end_line: u32,
    pub text: String,
    pub text_hash: String,
}

static INPUT_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\\(?:input|include)\s*\{([^}]+)\}").unwrap());
static HEADING_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\\(chapter|section|subsection|subsubsection|paragraph|title)\*?(?:\[[^\]]*\])?\{([^}]*)\}")
        .unwrap()
});
static INLINE_FMT_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\\(?:textbf|textit|emph|texttt|textrm|textsc|underline|text|mathrm|mathbf)\{([^{}]*)\}")
        .unwrap()
});
static STRIP_CMD_NO_ARG_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\\(?:noindent|centering|newpage|clearpage|medskip|bigskip|smallskip|hfill|vfill|hline|toprule|midrule|bottomrule|item)\b")
        .unwrap()
});
static SKIP_ENV_LINE_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\\(?:begin|end)\{(?:figure\*?|table\*?|tabular|itemize|enumerate|description|center|minipage|equation\*?|align\*?|gather\*?|split|document)\}(?:\[[^\]]*\])?(?:\{[^}]*\})?")
        .unwrap()
});
static SPACE_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\s+").unwrap());

fn strip_tex_comment(line: &str) -> &str {
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let mut backslashes = 0usize;
            let mut j = i;
            while j > 0 && bytes[j - 1] == b'\\' {
                backslashes += 1;
                j -= 1;
            }
            if backslashes.is_multiple_of(2) {
                return &line[..i];
            }
        }
        i += 1;
    }
    line
}

fn clean_latex_text(raw: &str) -> String {
    let mut s = raw.replace("\\\\", " ").replace('~', " ");
    // Unwrap nested formatting commands like \textbf{\emph{...}} up to 3 passes.
    for _ in 0..3 {
        let next = INLINE_FMT_RE.replace_all(&s, "$1").into_owned();
        if next == s {
            break;
        }
        s = next;
    }
    s = SKIP_ENV_LINE_RE.replace_all(&s, " ").into_owned();
    s = STRIP_CMD_NO_ARG_RE.replace_all(&s, " ").into_owned();
    // Preserve \cite{...}, \ref{...}, \eqref{...}, \label{...} as readable anchors,
    // while removing stray braces from simple commands.
    s = s.replace("\\&", "&").replace("\\%", "%").replace("\\_", "_");
    let collapsed = SPACE_RE.replace_all(s.trim(), " ").into_owned();
    collapsed.trim().to_string()
}

fn update_section_stack(stack: &mut Vec<(u8, String)>, kind: &str, raw_title: &str) {
    let title = clean_latex_text(raw_title);
    if title.is_empty() {
        return;
    }
    let level: u8 = match kind {
        "chapter" => 1,
        "section" => 2,
        "subsection" => 3,
        "subsubsection" => 4,
        "paragraph" => 5,
        _ => 2,
    };
    while stack.last().is_some_and(|(l, _)| *l >= level) {
        stack.pop();
    }
    stack.push((level, title));
}

fn section_path_from(stack: &[(u8, String)], in_abstract: bool) -> String {
    if in_abstract {
        return "Abstract".into();
    }
    stack
        .iter()
        .map(|(_, t)| t.as_str())
        .collect::<Vec<_>>()
        .join(" > ")
}

fn split_long_paragraph(
    file: &str,
    section: &str,
    lines: &[(u32, String)],
    out: &mut Vec<ParsedLatexUnit>,
) {
    if lines.is_empty() {
        return;
    }
    let mut cur_start = lines[0].0;
    let mut cur_end = lines[0].0;
    let mut cur_buf = String::new();

    let flush = |start: u32, end: u32, buf: &mut String, out: &mut Vec<ParsedLatexUnit>| {
        let text = normalize_text(buf);
        buf.clear();
        if text.len() < 8 {
            return;
        }
        let text_hash = sha256_hex(format!("{file}|{start}|{end}|{section}|{text}").as_bytes());
        out.push(ParsedLatexUnit {
            file: file.to_string(),
            section: section.to_string(),
            start_line: start,
            end_line: end,
            text,
            text_hash,
        });
    };

    for (ln, piece) in lines {
        if !cur_buf.is_empty() && cur_buf.len() + piece.len() + 1 > LATEX_CHUNK_TARGET_CHARS {
            flush(cur_start, cur_end, &mut cur_buf, out);
            cur_start = *ln;
        }
        if cur_buf.is_empty() {
            cur_start = *ln;
        } else {
            cur_buf.push(' ');
        }
        cur_buf.push_str(piece);
        cur_end = *ln;
    }
    flush(cur_start, cur_end, &mut cur_buf, out);
}

/// Pure LaTeX parser: tracks section breadcrumbs, strips comments/markup while preserving
/// `\cite`/`\ref`/`\label`, and records exact 1-based line ranges per indexed passage.
pub fn parse_latex_file(rel_path: &str, source: &str) -> Vec<ParsedLatexUnit> {
    let mut out = Vec::new();
    let has_begin_doc = source.contains("\\begin{document}");
    let mut in_body = !has_begin_doc;
    let mut in_abstract = false;
    let mut stack: Vec<(u8, String)> = Vec::new();
    let mut para_lines: Vec<(u32, String)> = Vec::new();

    for (idx, raw_line) in source.lines().enumerate() {
        let line_no = (idx + 1) as u32;
        let line = strip_tex_comment(raw_line).trim();

        if line.contains("\\begin{document}") {
            in_body = true;
            continue;
        }
        if line.contains("\\end{document}") {
            split_long_paragraph(
                rel_path,
                &section_path_from(&stack, in_abstract),
                &para_lines,
                &mut out,
            );
            para_lines.clear();
            break;
        }

        // Capture \title{...} even in the preamble so title questions always find it.
        if let Some(cap) = HEADING_RE.captures(line) {
            let kind = &cap[1];
            let title = &cap[2];
            if kind == "title" {
                let cleaned = clean_latex_text(title);
                if !cleaned.is_empty() {
                    let text = format!("Title: {cleaned}");
                    let text_hash =
                        sha256_hex(format!("{rel_path}|{line_no}|{line_no}|Title|{text}").as_bytes());
                    out.push(ParsedLatexUnit {
                        file: rel_path.to_string(),
                        section: "Title".into(),
                        start_line: line_no,
                        end_line: line_no,
                        text,
                        text_hash,
                    });
                }
                continue;
            }
            if in_body {
                split_long_paragraph(
                    rel_path,
                    &section_path_from(&stack, in_abstract),
                    &para_lines,
                    &mut out,
                );
                para_lines.clear();
                in_abstract = false;
                update_section_stack(&mut stack, kind, title);
                continue;
            }
        }

        if !in_body {
            continue;
        }

        if line.contains("\\begin{abstract}") {
            split_long_paragraph(
                rel_path,
                &section_path_from(&stack, in_abstract),
                &para_lines,
                &mut out,
            );
            para_lines.clear();
            in_abstract = true;
            continue;
        }
        if line.contains("\\end{abstract}") {
            split_long_paragraph(
                rel_path,
                &section_path_from(&stack, in_abstract),
                &para_lines,
                &mut out,
            );
            para_lines.clear();
            in_abstract = false;
            continue;
        }

        // Skip pure metadata/formatting lines and blank paragraph separators.
        if line.is_empty() {
            split_long_paragraph(
                rel_path,
                &section_path_from(&stack, in_abstract),
                &para_lines,
                &mut out,
            );
            para_lines.clear();
            continue;
        }
        if line.starts_with("\\maketitle")
            || line.starts_with("\\bibliographystyle")
            || line.starts_with("\\bibliography")
            || line.starts_with("\\printbibliography")
            || line.starts_with("\\usepackage")
            || line.starts_with("\\documentclass")
            || line.starts_with("\\input{")
            || line.starts_with("\\include{")
        {
            continue;
        }

        let cleaned = clean_latex_text(line);
        if cleaned.is_empty() {
            continue;
        }
        para_lines.push((line_no, cleaned));
    }

    split_long_paragraph(
        rel_path,
        &section_path_from(&stack, in_abstract),
        &para_lines,
        &mut out,
    );

    out
}

fn normalize_rel(p: &str) -> String {
    p.replace('\\', "/")
        .trim_start_matches("./")
        .to_string()
}

fn resolve_tex_target(root: &Path, current_rel: &str, raw_target: &str) -> Option<String> {
    let trimmed = raw_target.trim().trim_matches('"');
    if trimmed.is_empty() || trimmed.contains("..") {
        return None;
    }
    let parent = Path::new(current_rel).parent().unwrap_or_else(|| Path::new(""));
    let candidates = [
        parent.join(trimmed),
        parent.join(format!("{trimmed}.tex")),
        PathBuf::from(trimmed),
        PathBuf::from(format!("{trimmed}.tex")),
    ];
    for c in candidates {
        let rel = normalize_rel(&c.to_string_lossy());
        if crate::projects::safe_join(root, &rel)
            .ok()
            .is_some_and(|p| p.is_file())
        {
            return Some(rel);
        }
    }
    None
}

fn walk_tex_includes(
    root: &Path,
    rel: &str,
    depth: usize,
    seen: &mut HashSet<String>,
    ordered: &mut Vec<(String, String, String)>,
) {
    if depth > MAX_INCLUDE_DEPTH {
        return;
    }
    let rel_norm = normalize_rel(rel);
    if !seen.insert(rel_norm.clone()) {
        return;
    }
    let Ok(abs) = crate::projects::safe_join(root, &rel_norm) else {
        return;
    };
    let Ok(content) = std::fs::read_to_string(&abs) else {
        return;
    };
    let hash = sha256_hex(content.as_bytes());
    ordered.push((rel_norm.clone(), content.clone(), hash));

    for line in content.lines() {
        let code = strip_tex_comment(line);
        for cap in INPUT_RE.captures_iter(code) {
            if let Some(child) = resolve_tex_target(root, &rel_norm, &cap[1]) {
                walk_tex_includes(root, &child, depth + 1, seen, ordered);
            }
        }
    }
}

fn collect_all_tex_in_dir(root: &Path, dir: &Path, out: &mut Vec<String>) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    let mut entries: Vec<PathBuf> = rd.flatten().map(|e| e.path()).collect();
    entries.sort();
    for p in entries {
        let name = p.file_name().and_then(|s| s.to_str()).unwrap_or("");
        if name.starts_with('.') || name == "build" || name == "target" {
            continue;
        }
        if p.is_dir() {
            collect_all_tex_in_dir(root, &p, out);
        } else if p.extension().is_some_and(|e| e.eq_ignore_ascii_case("tex")) {
            if let Ok(rel) = p.strip_prefix(root) {
                out.push(normalize_rel(&rel.to_string_lossy()));
            }
        }
    }
}

/// Collect all `.tex` files for a project in manuscript reading order (`main_file` + `\input`/`\include`),
/// followed by any unreferenced `.tex` files in the project folder.
pub fn collect_project_tex_files(
    project_dir: &Path,
    main_file: &str,
) -> Vec<(String, String, String)> {
    let mut seen = HashSet::new();
    let mut ordered = Vec::new();
    walk_tex_includes(project_dir, main_file, 0, &mut seen, &mut ordered);

    let mut extra = Vec::new();
    collect_all_tex_in_dir(project_dir, project_dir, &mut extra);
    for rel in extra {
        if seen.insert(rel.clone()) {
            if let Ok(abs) = crate::projects::safe_join(project_dir, &rel) {
                if let Ok(content) = std::fs::read_to_string(&abs) {
                    let hash = sha256_hex(content.as_bytes());
                    ordered.push((rel, content, hash));
                }
            }
        }
    }
    ordered
}

fn combined_project_hash(files: &[(String, String, String)]) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    for (rel, _, fhash) in files {
        h.update(rel.as_bytes());
        h.update(b"=");
        h.update(fhash.as_bytes());
        h.update(b"\n");
    }
    to_hex(&h.finalize())
}

fn stored_file_hashes(lib: &Library, doc_id: i64) -> AppResult<BTreeMap<String, String>> {
    let mut stmt = lib
        .conn
        .prepare("SELECT file, file_hash FROM pi_document_files WHERE document_id = ?1")?;
    let rows = stmt.query_map([doc_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    let mut map = BTreeMap::new();
    for r in rows {
        let (f, h) = r?;
        map.insert(f, h);
    }
    Ok(map)
}

/// Check whether a LaTeX writing project's index is up to date or how many `.tex` files changed.
pub fn project_index_status(lib: &Library, project_id: i64) -> AppResult<IndexStatus> {
    let scope = AskScope::Project { project_id };
    let (dir, main_file) = project_info(lib, project_id)?;
    let files = collect_project_tex_files(&dir, &main_file);
    let current_hash = combined_project_hash(&files);

    match get_doc_row(lib, &scope)? {
        Some(d) => {
            let stored = stored_file_hashes(lib, d.id)?;
            let mut changed = 0u32;
            let current_map: BTreeMap<&str, &str> =
                files.iter().map(|(f, _, h)| (f.as_str(), h.as_str())).collect();
            for (f, h) in &current_map {
                if stored.get(*f).map(|s| s.as_str()) != Some(*h) {
                    changed += 1;
                }
            }
            for f in stored.keys() {
                if !current_map.contains_key(f.as_str()) {
                    changed += 1;
                }
            }
            let stale = d.index_version != INDEX_VERSION || changed > 0 || d.content_hash != current_hash;
            Ok(IndexStatus {
                scope,
                indexed: d.unit_count > 0 || !stored.is_empty(),
                stale,
                changed_files: changed,
                unit_count: d.unit_count,
                content_hash: Some(d.content_hash),
                indexed_at: Some(d.indexed_at),
                index_version: d.index_version,
            })
        }
        None => Ok(IndexStatus {
            scope,
            indexed: false,
            stale: true,
            changed_files: files.len() as u32,
            unit_count: 0,
            content_hash: Some(current_hash),
            indexed_at: None,
            index_version: INDEX_VERSION,
        }),
    }
}

/// Incrementally index a LaTeX writing project: unchanged `.tex` files keep their existing units.
pub fn index_project(lib: &Library, project_id: i64) -> AppResult<IndexStatus> {
    let scope = AskScope::Project { project_id };
    let (dir, main_file) = project_info(lib, project_id)?;
    let files = collect_project_tex_files(&dir, &main_file);
    let content_hash = combined_project_hash(&files);

    let existing = get_doc_row(lib, &scope)?;
    let stored = match &existing {
        Some(d) if d.index_version == INDEX_VERSION => stored_file_hashes(lib, d.id)?,
        _ => BTreeMap::new(),
    };

    if let Some(d) = &existing {
        if d.index_version == INDEX_VERSION && d.content_hash == content_hash && !stored.is_empty() {
            return Ok(IndexStatus {
                scope,
                indexed: d.unit_count > 0,
                stale: false,
                changed_files: 0,
                unit_count: d.unit_count,
                content_hash: Some(d.content_hash.clone()),
                indexed_at: Some(d.indexed_at.clone()),
                index_version: d.index_version,
            });
        }
    }

    let current_set: HashSet<&str> = files.iter().map(|(f, _, _)| f.as_str()).collect();
    let tx = lib.conn.unchecked_transaction()?;
    let (doc_id, indexed_at) = upsert_doc_row(&tx, &scope, &content_hash, 0)?;

    // If index_version bumped, wipe all old units for this project.
    if existing.as_ref().is_some_and(|d| d.index_version != INDEX_VERSION) {
        tx.execute("DELETE FROM pi_units_fts WHERE document_id = ?1", [doc_id])?;
        tx.execute("DELETE FROM pi_units WHERE document_id = ?1", [doc_id])?;
        tx.execute("DELETE FROM pi_document_files WHERE document_id = ?1", [doc_id])?;
    }

    // Remove deleted files' units.
    for old_file in stored.keys() {
        if !current_set.contains(old_file.as_str()) {
            tx.execute(
                "DELETE FROM pi_units_fts WHERE unit_id IN (SELECT id FROM pi_units WHERE document_id = ?1 AND file = ?2)",
                params![doc_id, old_file],
            )?;
            tx.execute(
                "DELETE FROM pi_units WHERE document_id = ?1 AND file = ?2",
                params![doc_id, old_file],
            )?;
            tx.execute(
                "DELETE FROM pi_document_files WHERE document_id = ?1 AND file = ?2",
                params![doc_id, old_file],
            )?;
        }
    }

    // Re-parse only new or changed `.tex` files!
    let mut ord_base: i64 = 0;
    for (file_idx, (rel, content, fhash)) in files.iter().enumerate() {
        let unchanged = stored.get(rel).is_some_and(|h| h == fhash);
        if unchanged {
            ord_base = ((file_idx as i64) + 1) * 100_000;
            continue;
        }
        tx.execute(
            "DELETE FROM pi_units_fts WHERE unit_id IN (SELECT id FROM pi_units WHERE document_id = ?1 AND file = ?2)",
            params![doc_id, rel],
        )?;
        tx.execute(
            "DELETE FROM pi_units WHERE document_id = ?1 AND file = ?2",
            params![doc_id, rel],
        )?;

        let parsed = parse_latex_file(rel, content);
        {
            let mut ins_unit = tx.prepare(
                "INSERT INTO pi_units (document_id, ord, section, file, page, start_line, end_line, text, text_hash, rects_json)
                 VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6, ?7, ?8, '[]')",
            )?;
            let mut ins_fts = tx.prepare(
                "INSERT INTO pi_units_fts (text, section, document_id, unit_id) VALUES (?1, ?2, ?3, ?4)",
            )?;
            for (u_idx, u) in parsed.iter().enumerate() {
                let ord = ord_base + u_idx as i64;
                ins_unit.execute(params![
                    doc_id,
                    ord,
                    u.section,
                    u.file,
                    u.start_line as i64,
                    u.end_line as i64,
                    u.text,
                    u.text_hash
                ])?;
                let unit_id = tx.last_insert_rowid();
                ins_fts.execute(params![u.text, u.section, doc_id, unit_id])?;
            }
        }

        tx.execute(
            "INSERT INTO pi_document_files (document_id, file, file_hash)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(document_id, file) DO UPDATE SET file_hash = excluded.file_hash",
            params![doc_id, rel, fhash],
        )?;
        ord_base = ((file_idx as i64) + 1) * 100_000;
    }

    let unit_count: u32 = tx
        .query_row(
            "SELECT count(*) FROM pi_units WHERE document_id = ?1",
            [doc_id],
            |r| r.get::<_, i64>(0),
        )?
        .max(0) as u32;
    tx.execute(
        "UPDATE pi_documents SET unit_count = ?1 WHERE id = ?2",
        params![unit_count as i64, doc_id],
    )?;

    tx.commit()?;

    Ok(IndexStatus {
        scope,
        indexed: unit_count > 0,
        stale: false,
        changed_files: 0,
        unit_count,
        content_hash: Some(content_hash),
        indexed_at: Some(indexed_at),
        index_version: INDEX_VERSION,
    })
}

pub fn index_status(lib: &Library, scope: &AskScope) -> AppResult<IndexStatus> {
    match scope {
        AskScope::Paper { item_id } => paper_index_status(lib, *item_id),
        AskScope::Project { project_id } => project_index_status(lib, *project_id),
    }
}

// ---------------------------------------------------------------------------
// Per-document isolated chat history & cleanup
// ---------------------------------------------------------------------------

pub fn list_chat_messages(lib: &Library, scope: &AskScope) -> AppResult<Vec<ChatMessage>> {
    let mut stmt = lib.conn.prepare(
        "SELECT id, role, content, answer_json, created_at
         FROM pi_chat_messages
         WHERE kind = ?1 AND ref_id = ?2
         ORDER BY id ASC",
    )?;
    let rows = stmt.query_map(params![scope.kind_str(), scope.ref_id()], |r| {
        let answer_json: Option<String> = r.get(3)?;
        let answer = answer_json
            .as_deref()
            .and_then(|s| serde_json::from_str::<ChatAnswer>(s).ok());
        Ok(ChatMessage {
            id: r.get(0)?,
            role: r.get(1)?,
            content: r.get(2)?,
            answer,
            created_at: r.get(4)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn append_chat_message(
    lib: &Library,
    scope: &AskScope,
    role: &str,
    content: &str,
    answer: Option<&ChatAnswer>,
) -> AppResult<ChatMessage> {
    let answer_json = answer.map(serde_json::to_string).transpose()?;
    let now = chrono::Utc::now().to_rfc3339();
    lib.conn.execute(
        "INSERT INTO pi_chat_messages (kind, ref_id, role, content, answer_json, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            scope.kind_str(),
            scope.ref_id(),
            role,
            content,
            answer_json,
            now
        ],
    )?;
    let id = lib.conn.last_insert_rowid();
    Ok(ChatMessage {
        id,
        role: role.to_string(),
        content: content.to_string(),
        answer: answer.cloned(),
        created_at: now,
    })
}

pub fn clear_chat_history(lib: &Library, scope: &AskScope) -> AppResult<()> {
    lib.conn.execute(
        "DELETE FROM pi_chat_messages WHERE kind = ?1 AND ref_id = ?2",
        params![scope.kind_str(), scope.ref_id()],
    )?;
    Ok(())
}

/// Remove all Paper Intelligence index & chat data from the open library (`RemoveScope::Index | All`).
pub fn clear_all_indexes(lib: &Library) -> AppResult<()> {
    let tx = lib.conn.unchecked_transaction()?;
    tx.execute("DELETE FROM pi_units_fts", [])?;
    tx.execute("DELETE FROM pi_units", [])?;
    tx.execute("DELETE FROM pi_document_files", [])?;
    tx.execute("DELETE FROM pi_figures", [])?;
    tx.execute("DELETE FROM pi_documents", [])?;
    tx.execute("DELETE FROM pi_chat_messages", [])?;
    tx.commit()?;
    Ok(())
}
