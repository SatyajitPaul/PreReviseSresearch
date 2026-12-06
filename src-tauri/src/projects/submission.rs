//! Double-blind anonymizer, leak scanner, universal offline AI pre-submission check,
//! PDF metadata scrubber, and pure-Rust ZIP exporter for journal/conference submissions.

use crate::error::{AppError, AppResult};
use flate2::{write::DeflateEncoder, Compression};
use once_cell::sync::Lazy;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmissionLeak {
    pub file: String,
    pub line: usize,
    pub kind: String,     // "author" | "affiliation" | "acknowledgment" | "email" | "url" | "path"
    pub severity: String, // "high" | "medium"
    pub message: String,
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmissionScanReport {
    pub leaks: Vec<SubmissionLeak>,
    pub ai_score: Option<i64>,
    pub ai_high_spans: usize,
    pub tex_file_count: usize,
    pub has_compiled_pdf: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmissionExportOptions {
    pub strip_comments: bool,
    pub anonymize_authors: bool,
    pub scrub_pdf_metadata: bool,
    pub include_pdf: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmissionExportResult {
    pub zip_path: String,
    pub files_included: usize,
    pub bytes_written: u64,
    pub comments_stripped: usize,
    pub pdf_scrubbed: bool,
}

static AUTHOR_CMD_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\\author\*?(?:\[[^\]]*\])?\s*\{").unwrap());
static THANKS_CMD_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\\thanks\s*\{").unwrap());
static AFFILIATION_CMD_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\\(?:affiliation|affil|institute|institution|address|department|orcid|orcidlink|email)\*?(?:\[[^\]]*\])?\s*\{")
        .unwrap()
});
static ACK_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(?:\\(?:section|subsection|paragraph|chapter)\*?\s*\{[^}]*acknowledg[^}]*\}|\\begin\{(?:acknowledgments?|acknowledgements?|acks)\}|\\acks\s*\{|\b(?:supported|funded)\s+by\s+(?:the\s+)?(?:grant|nsf|nih|erc|darpa|award|project))")
        .unwrap()
});
static EMAIL_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}").unwrap());
static URL_LEAK_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(?:https?://(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org|orcid\.org)/[^\s}\])\x22']+|(?:^|[\s{(/])(?:github\.com|gitlab\.com|bitbucket\.org)/[^\s}\])\x22']+|https?://[^\s}\])\x22']*/~[A-Za-z0-9_.-]+)")
        .unwrap()
});
static LOCAL_PATH_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(?:/Users/[A-Za-z0-9._-]+|/home/[A-Za-z0-9._-]+|[A-Za-z]:[/\\]Users[/\\][A-Za-z0-9._-]+)")
        .unwrap()
});

/// Scan a LaTeX project for double-blind anonymity leaks and run the offline AI detector.
pub fn scan_project(project_dir: &Path, main_file: &str) -> AppResult<SubmissionScanReport> {
    if !project_dir.is_dir() {
        return Err(AppError::msg("Project folder not found"));
    }

    let mut tex_files = Vec::new();
    collect_project_files(project_dir, project_dir, None, &mut tex_files)?;
    tex_files.retain(|(_, abs)| abs.extension().is_some_and(|e| e == "tex"));
    tex_files.sort_by(|a, b| a.0.cmp(&b.0));

    let mut leaks = Vec::new();
    for (rel, abs) in &tex_files {
        let Ok(src) = fs::read_to_string(abs) else {
            continue;
        };
        scan_tex_source(rel, &src, &mut leaks);
    }

    let stem = Path::new(main_file)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "main".into());
    let has_compiled_pdf = project_dir
        .join("build")
        .join(format!("{stem}.pdf"))
        .is_file();

    let ai_report = crate::ai_detector::analyze_project_dir(project_dir, main_file);
    let ai_high_spans = ai_report
        .spans
        .iter()
        .filter(|s| s.confidence == "high")
        .count();

    Ok(SubmissionScanReport {
        leaks,
        ai_score: ai_report.overall_score,
        ai_high_spans,
        tex_file_count: tex_files.len(),
        has_compiled_pdf,
    })
}

fn scan_tex_source(rel_path: &str, src: &str, leaks: &mut Vec<SubmissionLeak>) {
    for (idx, raw_line) in src.lines().enumerate() {
        let line_no = idx + 1;
        let code = match find_unescaped_percent(raw_line) {
            Some(pos) => &raw_line[..pos],
            None => raw_line,
        };
        if code.trim().is_empty() {
            continue;
        }
        let snippet = make_snippet(code);

        if let Some(m) = AUTHOR_CMD_RE.find(code) {
            let arg = extract_brace_content(code, m.end() - 1).unwrap_or("");
            if !is_anonymous_placeholder(arg) {
                leaks.push(SubmissionLeak {
                    file: rel_path.to_string(),
                    line: line_no,
                    kind: "author".into(),
                    severity: "high".into(),
                    message: "Non-anonymous \\author command may reveal author identities".into(),
                    snippet: snippet.clone(),
                });
            }
        }

        if THANKS_CMD_RE.is_match(code) {
            leaks.push(SubmissionLeak {
                file: rel_path.to_string(),
                line: line_no,
                kind: "author".into(),
                severity: "high".into(),
                message: "\\thanks footnote may reveal author or funding details".into(),
                snippet: snippet.clone(),
            });
        }

        if let Some(m) = AFFILIATION_CMD_RE.find(code) {
            let arg = extract_brace_content(code, m.end() - 1).unwrap_or("");
            if !is_anonymous_placeholder(arg) {
                leaks.push(SubmissionLeak {
                    file: rel_path.to_string(),
                    line: line_no,
                    kind: "affiliation".into(),
                    severity: "high".into(),
                    message: "Affiliation, institution, ORCID, or email macro detected".into(),
                    snippet: snippet.clone(),
                });
            }
        }

        if ACK_RE.is_match(code) {
            leaks.push(SubmissionLeak {
                file: rel_path.to_string(),
                line: line_no,
                kind: "acknowledgment".into(),
                severity: "medium".into(),
                message: "Acknowledgment or funding statement may identify authors".into(),
                snippet: snippet.clone(),
            });
        }

        if let Some(m) = EMAIL_RE.find(code) {
            let email = m.as_str().to_ascii_lowercase();
            if !email.starts_with("anonymous@") && !email.contains("redacted") {
                leaks.push(SubmissionLeak {
                    file: rel_path.to_string(),
                    line: line_no,
                    kind: "email".into(),
                    severity: "high".into(),
                    message: format!("Email address found: {}", m.as_str()),
                    snippet: snippet.clone(),
                });
            }
        }

        if let Some(m) = URL_LEAK_RE.find(code) {
            let url = m.as_str().trim();
            if !url.to_ascii_lowercase().contains("anonymous.4open.science") {
                leaks.push(SubmissionLeak {
                    file: rel_path.to_string(),
                    line: line_no,
                    kind: "url".into(),
                    severity: "medium".into(),
                    message: format!("Potentially identifying repository or homepage URL: {url}"),
                    snippet: snippet.clone(),
                });
            }
        }

        if let Some(m) = LOCAL_PATH_RE.find(code) {
            leaks.push(SubmissionLeak {
                file: rel_path.to_string(),
                line: line_no,
                kind: "path".into(),
                severity: "medium".into(),
                message: format!("Local filesystem path leaks username: {}", m.as_str()),
                snippet,
            });
        }
    }
}

fn is_anonymous_placeholder(arg: &str) -> bool {
    let lower = arg.trim().to_ascii_lowercase();
    lower.is_empty()
        || lower.contains("anonymous")
        || lower.contains("redacted")
        || lower.contains("blind review")
}

fn make_snippet(s: &str) -> String {
    let trimmed = s.trim();
    if trimmed.chars().count() <= 140 {
        return trimmed.to_string();
    }
    let mut out: String = trimmed.chars().take(137).collect();
    out.push_str("...");
    out
}

/// Strip LaTeX `%` comments while preserving escaped `\%` and `%!TEX` magic lines.
///
/// Returns `(cleaned_source, comments_stripped)`.
pub fn strip_latex_comments(src: &str) -> (String, usize) {
    let mut out = String::with_capacity(src.len());
    let mut stripped = 0usize;

    for raw_line in src.split_inclusive('\n') {
        let (line_body, line_end) = if let Some(s) = raw_line.strip_suffix("\r\n") {
            (s, "\r\n")
        } else if let Some(s) = raw_line.strip_suffix('\n') {
            (s, "\n")
        } else {
            (raw_line, "")
        };

        let trimmed_start = line_body.trim_start();
        let lower_start = trimmed_start.to_ascii_lowercase();
        if lower_start.starts_with("%!tex") || lower_start.starts_with("% !tex") {
            out.push_str(raw_line);
            continue;
        }

        if let Some(pos) = find_unescaped_percent(line_body) {
            stripped += 1;
            let before = &line_body[..pos];
            if before.trim().is_empty() {
                // Full-line comment: remove the whole line so no spurious paragraph break appears.
                continue;
            }
            out.push_str(before.trim_end_matches([' ', '\t']));
            out.push_str(line_end);
        } else {
            out.push_str(raw_line);
        }
    }

    (out, stripped)
}

/// Replace `\author{...}` (balanced braces) with `\author{Anonymous Author(s)}` and
/// comment out `\thanks`, `\affiliation`, `\affil`, `\institute`, `\institution`, `\email`,
/// and `\orcid` / `\orcidlink` commands.
pub fn anonymize_latex_authors(src: &str) -> String {
    let bytes = src.as_bytes();
    let len = bytes.len();
    let mut out = String::with_capacity(len + 64);
    let mut i = 0;

    while i < len {
        // Copy unescaped `%` comments verbatim to end of line
        if bytes[i] == b'%' && !is_escaped(bytes, i) {
            let start = i;
            while i < len && bytes[i] != b'\n' {
                i += 1;
            }
            out.push_str(&src[start..i]);
            continue;
        }

        if bytes[i] == b'\\' {
            if let Some((cmd, cmd_end)) = read_cmd_name(src, i) {
                if cmd == "author" {
                    if let Some(span_end) = match_cmd_opt_and_brace(src, cmd_end) {
                        out.push_str("\\author{Anonymous Author(s)}");
                        i = span_end;
                        continue;
                    }
                } else if matches!(
                    cmd,
                    "thanks"
                        | "affiliation"
                        | "affil"
                        | "institute"
                        | "institution"
                        | "email"
                        | "orcid"
                        | "orcidlink"
                ) {
                    if let Some(span_end) = match_cmd_opt_and_brace(src, cmd_end) {
                        let span = &src[i..span_end];
                        comment_out_span(span, &mut out);
                        i = span_end;
                        continue;
                    }
                }
            }
        }

        // Advance one UTF-8 character safely
        let ch = src[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }

    out
}

fn comment_out_span(span: &str, out: &mut String) {
    for (idx, line) in span.split('\n').enumerate() {
        if idx > 0 {
            out.push('\n');
        }
        out.push_str("% [anonymized] ");
        out.push_str(line);
    }
}

fn read_cmd_name(src: &str, backslash_pos: usize) -> Option<(&str, usize)> {
    let bytes = src.as_bytes();
    let mut i = backslash_pos + 1;
    let start = i;
    while i < bytes.len() && bytes[i].is_ascii_alphabetic() {
        i += 1;
    }
    if i == start {
        return None;
    }
    let name = &src[start..i];
    if i < bytes.len() && bytes[i] == b'*' {
        i += 1;
    }
    Some((name, i))
}

fn match_cmd_opt_and_brace(src: &str, mut pos: usize) -> Option<usize> {
    let bytes = src.as_bytes();
    pos = skip_ws(bytes, pos);
    if pos < bytes.len() && bytes[pos] == b'[' {
        pos = find_matching_delim(bytes, pos, b'[', b']')?;
        pos = skip_ws(bytes, pos);
    }
    if pos < bytes.len() && bytes[pos] == b'{' {
        return find_matching_delim(bytes, pos, b'{', b'}');
    }
    None
}

fn skip_ws(bytes: &[u8], mut i: usize) -> usize {
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    i
}

fn find_matching_delim(bytes: &[u8], start: usize, open: u8, close: u8) -> Option<usize> {
    if start >= bytes.len() || bytes[start] != open {
        return None;
    }
    let mut depth = 0usize;
    let mut i = start;
    while i < bytes.len() {
        if bytes[i] == open && !is_escaped(bytes, i) {
            depth += 1;
        } else if bytes[i] == close && !is_escaped(bytes, i) {
            depth -= 1;
            if depth == 0 {
                return Some(i + 1);
            }
        }
        i += 1;
    }
    None
}

fn extract_brace_content(src: &str, open_brace: usize) -> Option<&str> {
    let end = find_matching_delim(src.as_bytes(), open_brace, b'{', b'}')?;
    Some(&src[open_brace + 1..end - 1])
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

fn find_unescaped_percent(s: &str) -> Option<usize> {
    let bytes = s.as_bytes();
    for (i, &b) in bytes.iter().enumerate() {
        if b == b'%' && !is_escaped(bytes, i) {
            return Some(i);
        }
    }
    None
}

/// Scrub identifying PDF metadata in-place using ASCII spaces of the exact same byte length
/// so all PDF cross-reference (`xref`) byte offsets remain 100% intact.
pub fn scrub_pdf_metadata(bytes: &[u8]) -> (Vec<u8>, bool) {
    let mut out = bytes.to_vec();
    let mut modified = false;

    const PDF_KEYS: &[&[u8]] = &[b"/Author", b"/Creator", b"/Producer", b"/Keywords"];
    for key in PDF_KEYS {
        if scrub_pdf_info_key(&mut out, key) {
            modified = true;
        }
    }

    const XML_TAGS: &[(&[u8], &[u8])] = &[
        (b"<dc:creator>", b"</dc:creator>"),
        (b"<pdf:Keywords>", b"</pdf:Keywords>"),
        (b"<pdf:Producer>", b"</pdf:Producer>"),
        (b"<xmp:CreatorTool>", b"</xmp:CreatorTool>"),
    ];
    for (open, close) in XML_TAGS {
        if scrub_xml_tag_body(&mut out, open, close) {
            modified = true;
        }
    }

    (out, modified)
}

fn scrub_pdf_info_key(buf: &mut [u8], key: &[u8]) -> bool {
    let mut modified = false;
    let mut i = 0;
    let klen = key.len();
    while i + klen < buf.len() {
        if &buf[i..i + klen] == key {
            let after_key = i + klen;
            // Ensure key boundary (not a prefix of a longer PDF Name token)
            if after_key < buf.len() && buf[after_key].is_ascii_alphanumeric() {
                i += 1;
                continue;
            }
            let mut p = after_key;
            while p < buf.len() && matches!(buf[p], b' ' | b'\t' | b'\r' | b'\n') {
                p += 1;
            }
            if p < buf.len() && buf[p] == b'(' {
                if let Some(end) = find_pdf_literal_end(buf, p) {
                    for slot in &mut buf[p + 1..end] {
                        if *slot != b' ' {
                            *slot = b' ';
                            modified = true;
                        }
                    }
                    i = end + 1;
                    continue;
                }
            } else if p < buf.len() && buf[p] == b'<' && (p + 1 >= buf.len() || buf[p + 1] != b'<')
            {
                if let Some(rel_end) = buf[p + 1..].iter().position(|&b| b == b'>') {
                    let end = p + 1 + rel_end;
                    for slot in &mut buf[p + 1..end] {
                        if *slot != b' ' {
                            *slot = b' ';
                            modified = true;
                        }
                    }
                    i = end + 1;
                    continue;
                }
            }
        }
        i += 1;
    }
    modified
}

fn find_pdf_literal_end(buf: &[u8], open_paren: usize) -> Option<usize> {
    let mut depth = 0usize;
    let mut i = open_paren;
    while i < buf.len() {
        if buf[i] == b'\\' {
            i += 2;
            continue;
        }
        if buf[i] == b'(' {
            depth += 1;
        } else if buf[i] == b')' {
            depth -= 1;
            if depth == 0 {
                return Some(i);
            }
        }
        i += 1;
    }
    None
}

fn scrub_xml_tag_body(buf: &mut [u8], open: &[u8], close: &[u8]) -> bool {
    let mut modified = false;
    let mut i = 0;
    while i + open.len() <= buf.len() {
        if &buf[i..i + open.len()] == open {
            let body_start = i + open.len();
            if let Some(rel_close) = find_subslice(&buf[body_start..], close) {
                let body_end = body_start + rel_close;
                for slot in &mut buf[body_start..body_end] {
                    if *slot != b' ' {
                        *slot = b' ';
                        modified = true;
                    }
                }
                i = body_end + close.len();
                continue;
            }
        }
        i += 1;
    }
    modified
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

/// Export a clean submission ZIP archive (optional comment stripping, author anonymization,
/// and length-preserving PDF metadata scrubbing).
pub fn export_submission_zip(
    project_dir: &Path,
    main_file: &str,
    dest_zip_path: &Path,
    options: &SubmissionExportOptions,
) -> AppResult<SubmissionExportResult> {
    if !project_dir.is_dir() {
        return Err(AppError::msg("Project folder not found"));
    }

    let mut files = Vec::new();
    collect_project_files(project_dir, project_dir, Some(dest_zip_path), &mut files)?;
    files.sort_by(|a, b| a.0.cmp(&b.0));

    let stem = Path::new(main_file)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "main".into());
    let root_pdf_name = format!("{stem}.pdf");
    let compiled_pdf_path = project_dir.join("build").join(&root_pdf_name);
    let will_add_compiled_pdf = options.include_pdf && compiled_pdf_path.is_file();

    let mut zip = ZipWriter::new();
    let mut comments_stripped = 0usize;
    let mut added_names = HashSet::new();

    for (rel, abs) in files {
        if will_add_compiled_pdf && rel == root_pdf_name {
            // Prefer the fresh compiled PDF at root when `include_pdf` is enabled.
            continue;
        }
        let is_tex = abs.extension().is_some_and(|e| e == "tex");
        let data = if is_tex && (options.anonymize_authors || options.strip_comments) {
            match fs::read_to_string(&abs) {
                Ok(mut text) => {
                    if options.anonymize_authors {
                        text = anonymize_latex_authors(&text);
                    }
                    if options.strip_comments {
                        let (cleaned, n) = strip_latex_comments(&text);
                        text = cleaned;
                        comments_stripped += n;
                    }
                    text.into_bytes()
                }
                Err(_) => fs::read(&abs)?,
            }
        } else {
            fs::read(&abs)?
        };
        if added_names.insert(rel.clone()) {
            zip.add_file(&rel, &data)?;
        }
    }

    let mut pdf_scrubbed = false;
    if will_add_compiled_pdf {
        let raw_pdf = fs::read(&compiled_pdf_path)?;
        let pdf_bytes = if options.scrub_pdf_metadata {
            let (scrubbed, did_scrub) = scrub_pdf_metadata(&raw_pdf);
            pdf_scrubbed = did_scrub;
            scrubbed
        } else {
            raw_pdf
        };
        if added_names.insert(root_pdf_name.clone()) {
            zip.add_file(&root_pdf_name, &pdf_bytes)?;
        }
    }

    let files_included = zip.entries.len();
    let archive_bytes = zip.finish();

    if let Some(parent) = dest_zip_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)?;
        }
    }
    fs::write(dest_zip_path, &archive_bytes)?;

    Ok(SubmissionExportResult {
        zip_path: dest_zip_path.to_string_lossy().into_owned(),
        files_included,
        bytes_written: archive_bytes.len() as u64,
        comments_stripped,
        pdf_scrubbed,
    })
}

fn collect_project_files(
    root: &Path,
    dir: &Path,
    skip_dest: Option<&Path>,
    out: &mut Vec<(String, PathBuf)>,
) -> AppResult<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if matches!(
            name.as_str(),
            ".git" | ".prr-snapshots" | ".DS_Store" | "Thumbs.db"
        ) || name.ends_with(".prr-tmp")
        {
            continue;
        }
        if dir == root && matches!(name.as_str(), "build" | "reviews") {
            continue;
        }
        let path = entry.path();
        if skip_dest.is_some_and(|d| d == path) {
            continue;
        }
        let meta = entry.metadata()?;
        if meta.is_dir() {
            collect_project_files(root, &path, skip_dest, out)?;
        } else if meta.is_file() {
            out.push((super::rel_path(root, &path), path));
        }
    }
    Ok(())
}

// ---------- Minimal Pure-Rust CRC32 + PKZIP Writer ----------

static CRC32_TABLE: Lazy<[u32; 256]> = Lazy::new(|| {
    let mut table = [0u32; 256];
    for (i, slot) in table.iter_mut().enumerate() {
        let mut crc = i as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                0xEDB8_8320 ^ (crc >> 1)
            } else {
                crc >> 1
            };
        }
        *slot = crc;
    }
    table
});

fn crc32_ieee(data: &[u8]) -> u32 {
    let table = &*CRC32_TABLE;
    let mut crc = 0xFFFF_FFFFu32;
    for &b in data {
        crc = table[((crc ^ u32::from(b)) & 0xFF) as usize] ^ (crc >> 8);
    }
    !crc
}

struct ZipEntryMeta {
    name: Vec<u8>,
    method: u16,
    crc: u32,
    comp_size: u32,
    uncomp_size: u32,
    local_offset: u32,
}

struct ZipWriter {
    buf: Vec<u8>,
    entries: Vec<ZipEntryMeta>,
}

impl ZipWriter {
    fn new() -> Self {
        Self {
            buf: Vec::new(),
            entries: Vec::new(),
        }
    }

    fn add_file(&mut self, name: &str, data: &[u8]) -> AppResult<()> {
        let name_bytes = name.as_bytes().to_vec();
        let crc = crc32_ieee(data);
        let uncomp_size = u32::try_from(data.len())
            .map_err(|_| AppError::msg(format!("File {name} exceeds 4 GiB ZIP limit")))?;

        let mut encoder = DeflateEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(data)?;
        let deflated = encoder.finish()?;

        let (method, payload): (u16, &[u8]) = if deflated.len() < data.len() {
            (8, &deflated)
        } else {
            (0, data)
        };
        let comp_size = u32::try_from(payload.len())
            .map_err(|_| AppError::msg(format!("Compressed {name} exceeds 4 GiB ZIP limit")))?;
        let local_offset = u32::try_from(self.buf.len())
            .map_err(|_| AppError::msg("ZIP archive exceeds 4 GiB limit"))?;
        let version_needed: u16 = if method == 8 { 20 } else { 10 };
        let flags: u16 = 0x0800; // UTF-8 filename encoding
        let mod_date: u16 = 0x0021; // 1980-01-01

        // Local File Header (0x04034b50)
        self.buf.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        self.buf.extend_from_slice(&version_needed.to_le_bytes());
        self.buf.extend_from_slice(&flags.to_le_bytes());
        self.buf.extend_from_slice(&method.to_le_bytes());
        self.buf.extend_from_slice(&0u16.to_le_bytes()); // mod_time
        self.buf.extend_from_slice(&mod_date.to_le_bytes());
        self.buf.extend_from_slice(&crc.to_le_bytes());
        self.buf.extend_from_slice(&comp_size.to_le_bytes());
        self.buf.extend_from_slice(&uncomp_size.to_le_bytes());
        self.buf
            .extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        self.buf.extend_from_slice(&0u16.to_le_bytes()); // extra len
        self.buf.extend_from_slice(&name_bytes);
        self.buf.extend_from_slice(payload);

        self.entries.push(ZipEntryMeta {
            name: name_bytes,
            method,
            crc,
            comp_size,
            uncomp_size,
            local_offset,
        });
        Ok(())
    }

    fn finish(mut self) -> Vec<u8> {
        let cd_offset = self.buf.len() as u32;
        let flags: u16 = 0x0800;
        let mod_date: u16 = 0x0021;
        let ext_attr: u32 = 0o100_644 << 16;

        for e in &self.entries {
            let version_needed: u16 = if e.method == 8 { 20 } else { 10 };
            // Central Directory Header (0x02014b50)
            self.buf.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
            self.buf.extend_from_slice(&0x0314u16.to_le_bytes()); // Unix + v2.0
            self.buf.extend_from_slice(&version_needed.to_le_bytes());
            self.buf.extend_from_slice(&flags.to_le_bytes());
            self.buf.extend_from_slice(&e.method.to_le_bytes());
            self.buf.extend_from_slice(&0u16.to_le_bytes());
            self.buf.extend_from_slice(&mod_date.to_le_bytes());
            self.buf.extend_from_slice(&e.crc.to_le_bytes());
            self.buf.extend_from_slice(&e.comp_size.to_le_bytes());
            self.buf.extend_from_slice(&e.uncomp_size.to_le_bytes());
            self.buf
                .extend_from_slice(&(e.name.len() as u16).to_le_bytes());
            self.buf.extend_from_slice(&0u16.to_le_bytes()); // extra len
            self.buf.extend_from_slice(&0u16.to_le_bytes()); // comment len
            self.buf.extend_from_slice(&0u16.to_le_bytes()); // disk start
            self.buf.extend_from_slice(&0u16.to_le_bytes()); // internal attrs
            self.buf.extend_from_slice(&ext_attr.to_le_bytes());
            self.buf.extend_from_slice(&e.local_offset.to_le_bytes());
            self.buf.extend_from_slice(&e.name);
        }

        let cd_size = (self.buf.len() as u32) - cd_offset;
        let count = self.entries.len() as u16;

        // End of Central Directory Record (0x06054b50)
        self.buf.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
        self.buf.extend_from_slice(&0u16.to_le_bytes());
        self.buf.extend_from_slice(&0u16.to_le_bytes());
        self.buf.extend_from_slice(&count.to_le_bytes());
        self.buf.extend_from_slice(&count.to_le_bytes());
        self.buf.extend_from_slice(&cd_size.to_le_bytes());
        self.buf.extend_from_slice(&cd_offset.to_le_bytes());
        self.buf.extend_from_slice(&0u16.to_le_bytes());

        self.buf
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::read::DeflateDecoder;
    use std::io::Read;

    #[test]
    fn strips_comments_preserving_escaped_percent_and_magic_lines() {
        let src = "%!TEX program = pdflatex\n\
% Full-line TODO comment\n\
We achieved 95\\% accuracy % inline note\n\
Line break \\\\% comment after linebreak\n\
Plain line.\n";
        let (cleaned, count) = strip_latex_comments(src);
        assert_eq!(count, 3);
        assert!(cleaned.contains("%!TEX program = pdflatex"));
        assert!(!cleaned.contains("Full-line TODO"));
        assert!(cleaned.contains("We achieved 95\\% accuracy\n"));
        assert!(cleaned.contains("Line break \\\\\n"));
        assert!(cleaned.contains("Plain line.\n"));
    }

    #[test]
    fn anonymizes_authors_and_affiliations_with_nested_braces() {
        let src = "\\documentclass{article}\n\
\\author{Jane Doe\\thanks{MIT CSAIL} and John Smith}\n\
\\affiliation{Department of CS, MIT}\n\
\\email{jane@mit.edu}\n\
\\begin{document}\nHello.\n\\end{document}\n";
        let anon = anonymize_latex_authors(src);
        assert!(anon.contains("\\author{Anonymous Author(s)}"));
        assert!(!anon.contains("Jane Doe"));
        assert!(anon.contains("% [anonymized] \\affiliation{Department of CS, MIT}"));
        assert!(anon.contains("% [anonymized] \\email{jane@mit.edu}"));
    }

    #[test]
    fn detects_double_blind_leaks_and_skips_anonymous() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        fs::write(
            dir.join("main.tex"),
            "\\documentclass{article}\n\
\\author{Alice Researcher}\n\
\\institute{Stanford University}\n\
\\begin{document}\n\
Contact alice@stanford.edu or visit https://github.com/alice/repo.\n\
Data loaded from /Users/alice/exp/data.csv.\n\
\\section*{Acknowledgments}\n\
This work was supported by grant NSF-12345.\n\
\\end{document}\n",
        )
        .unwrap();

        let report = scan_project(dir, "main.tex").unwrap();
        assert_eq!(report.tex_file_count, 1);
        assert!(!report.has_compiled_pdf);
        let kinds: HashSet<&str> = report.leaks.iter().map(|l| l.kind.as_str()).collect();
        assert!(kinds.contains("author"));
        assert!(kinds.contains("affiliation"));
        assert!(kinds.contains("email"));
        assert!(kinds.contains("url"));
        assert!(kinds.contains("path"));
        assert!(kinds.contains("acknowledgment"));
    }

    #[test]
    fn scrubs_pdf_metadata_preserving_exact_byte_length() {
        let fake_pdf = b"%PDF-1.5\n1 0 obj\n<< /Author (Alice Smith) /Creator (LaTeX with hyperref) /Producer (Tectonic 0.15) /Keywords (secret, leak) /Title (Keep Me) >>\nendobj\n<dc:creator>Alice Smith</dc:creator>\n%%EOF\n";
        let (scrubbed, changed) = scrub_pdf_metadata(fake_pdf);
        assert!(changed);
        assert_eq!(scrubbed.len(), fake_pdf.len());
        let text = String::from_utf8(scrubbed).unwrap();
        assert!(!text.contains("Alice Smith"));
        assert!(!text.contains("Tectonic"));
        assert!(!text.contains("secret"));
        assert!(text.contains("/Title (Keep Me)"));
        assert!(text.contains("<dc:creator>           </dc:creator>"));
    }

    #[test]
    fn exports_valid_submission_zip_with_scrubbed_pdf() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        fs::write(
            dir.join("main.tex"),
            "\\author{Alice}\n% secret note\n\\begin{document}\nHello world!\n\\end{document}\n",
        )
        .unwrap();
        fs::create_dir_all(dir.join("build")).unwrap();
        fs::write(
            dir.join("build/main.pdf"),
            b"%PDF-1.4\n<< /Author (Alice) >>\n%%EOF\n",
        )
        .unwrap();
        fs::create_dir_all(dir.join("reviews")).unwrap();
        fs::write(dir.join("reviews/internal.tex"), "do not include").unwrap();

        let dest = tmp.path().join("submission.zip");
        let res = export_submission_zip(
            dir,
            "main.tex",
            &dest,
            &SubmissionExportOptions {
                strip_comments: true,
                anonymize_authors: true,
                scrub_pdf_metadata: true,
                include_pdf: true,
            },
        )
        .unwrap();

        assert_eq!(res.files_included, 2); // main.tex + main.pdf (reviews/ and build/ skipped)
        assert_eq!(res.comments_stripped, 1);
        assert!(res.pdf_scrubbed);

        let bytes = fs::read(&dest).unwrap();
        assert_eq!(&bytes[0..4], &0x0403_4b50u32.to_le_bytes()); // PK\x03\x04
        // EOCD is the last 22 bytes (zero comment)
        let eocd = &bytes[bytes.len() - 22..];
        assert_eq!(&eocd[0..4], &0x0605_4b50u32.to_le_bytes());
        let total_entries = u16::from_le_bytes([eocd[10], eocd[11]]);
        assert_eq!(total_entries, 2);

        // Verify first entry payload can be read/inflated cleanly
        let method = u16::from_le_bytes([bytes[8], bytes[9]]);
        let comp_len = u32::from_le_bytes([bytes[18], bytes[19], bytes[20], bytes[21]]) as usize;
        let name_len = u16::from_le_bytes([bytes[26], bytes[27]]) as usize;
        let payload = &bytes[30 + name_len..30 + name_len + comp_len];
        let unpacked = if method == 8 {
            let mut dec = DeflateDecoder::new(payload);
            let mut s = Vec::new();
            dec.read_to_end(&mut s).unwrap();
            s
        } else {
            payload.to_vec()
        };
        let unpacked_str = String::from_utf8(unpacked).unwrap();
        assert!(unpacked_str.contains("Anonymous Author(s)"));
        assert!(!unpacked_str.contains("secret note"));
    }
}
