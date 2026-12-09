//! Non-destructive ISO 32000-1 PDF incremental-update annotation embedder.
//!
//! Appends standard PDF annotation objects (`/Highlight`, `/Text`, `/Square`)
//! and updated `/Page` dictionaries as an incremental update after the original
//! PDF bytes so fonts, streams, images, and signatures/structure before the
//! update remain byte-for-byte untouched.

use super::{Annotation, Rect};
use crate::error::{AppError, AppResult};
use flate2::read::{DeflateDecoder, ZlibDecoder};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt::Write as FmtWrite;
use std::io::Read;
use std::path::Path;

/// Maximum decompressed bytes read from a single PDF `/XRef` or `/ObjStm` stream.
const MAX_DECOMPRESSED_STREAM_BYTES: u64 = 64 * 1024 * 1024;

/// Maximum nesting depth when parsing PDF values (dicts/arrays).
const MAX_PARSE_DEPTH: usize = 64;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfAnnotExportResult {
    pub out_path: String,
    pub annotations_written: usize,
    pub pages_updated: usize,
    pub bytes_written: u64,
}

/// Embeds `annotations` into `src_pdf` using an ISO 32000-1 incremental update.
///
/// Returns `(output_pdf_bytes, annotations_written, pages_updated)`.
/// If `annotations` is empty (or none target a valid page with finite geometry),
/// returns an exact copy of `src_pdf` with `(0, 0)`.
fn build_incremental_suffix(
    src_pdf: &[u8],
    annotations: &[Annotation],
) -> AppResult<(Vec<u8>, usize, usize)> {
    if annotations.is_empty() {
        return Ok((Vec::new(), 0, 0));
    }

    let mut index = PdfIndex::parse(src_pdf)?;
    if index.encrypted {
        return Err(AppError::msg(
            "Cannot embed annotations into an encrypted or password-protected PDF.",
        ));
    }
    let pages = index.collect_pages()?;
    if pages.is_empty() {
        return Err(AppError::msg("PDF contains no readable pages"));
    }

    // Group formatted annotation dictionaries by 0-based page index.
    let mut by_page: BTreeMap<usize, Vec<String>> = BTreeMap::new();
    for annot in annotations {
        if annot.page < 1 {
            continue;
        }
        let page_idx = (annot.page - 1) as usize;
        let Some(page) = pages.get(page_idx) else {
            continue;
        };
        if let Some(dict_str) = build_annotation_dict(annot, page.obj_num, page.gen) {
            by_page.entry(page_idx).or_default().push(dict_str);
        }
    }

    if by_page.is_empty() {
        return Ok((Vec::new(), 0, 0));
    }

    let (root_num, root_gen) = index
        .root
        .ok_or_else(|| AppError::msg("Could not determine PDF /Root object"))?;

    let base_len = src_pdf.len();
    let mut suffix = Vec::with_capacity(by_page.len() * 512 + 256);
    if !src_pdf.ends_with(b"\n") && !src_pdf.ends_with(b"\r") {
        suffix.push(b'\n');
    }

    let mut next_obj_num = index.next_obj_num();
    let mut written_xref: BTreeMap<u32, (usize, u16)> = BTreeMap::new();
    let mut annotations_written = 0usize;
    let mut pages_updated = 0usize;

    for (page_idx, annot_dicts) in by_page {
        let page = &pages[page_idx];
        let mut new_refs = Vec::with_capacity(annot_dicts.len());

        for dict_str in annot_dicts {
            let obj_num = next_obj_num;
            next_obj_num = next_obj_num
                .checked_add(1)
                .ok_or_else(|| AppError::msg("PDF object number overflow"))?;

            let offset = base_len + suffix.len();
            written_xref.insert(obj_num, (offset, 0));
            let _ = writeln!(out_str_sink(&mut suffix), "{obj_num} 0 obj");
            suffix.extend_from_slice(dict_str.as_bytes());
            suffix.extend_from_slice(b"\nendobj\n");

            new_refs.push(obj_num);
            annotations_written += 1;
        }

        let updated_page_dict =
            patch_page_dict_annots(&page.dict_bytes, &new_refs, &mut index)?;

        let page_offset = base_len + suffix.len();
        written_xref.insert(page.obj_num, (page_offset, page.gen));
        let _ = writeln!(out_str_sink(&mut suffix), "{} {} obj", page.obj_num, page.gen);
        suffix.extend_from_slice(&updated_page_dict);
        suffix.extend_from_slice(b"\nendobj\n");
        pages_updated += 1;
    }

    let xref_offset = base_len + suffix.len();
    if index.prev_is_xref_stream {
        // ISO 32000-1 §7.5.8: when the previous cross-reference section is an XRef stream,
        // the incremental update must also use an XRef stream.
        let xref_obj_num = next_obj_num;
        next_obj_num = next_obj_num
            .checked_add(1)
            .ok_or_else(|| AppError::msg("PDF object number overflow"))?;
        written_xref.insert(xref_obj_num, (xref_offset, 0));

        let entries: Vec<(u32, usize, u16)> = written_xref
            .into_iter()
            .map(|(obj, (off, gen))| (obj, off, gen))
            .collect();

        let mut index_str = String::new();
        let mut stream_bytes = Vec::with_capacity(entries.len() * 11);
        let mut run_start = 0usize;
        while run_start < entries.len() {
            let mut run_end = run_start + 1;
            while run_end < entries.len() && entries[run_end].0 == entries[run_end - 1].0 + 1 {
                run_end += 1;
            }
            let first_obj = entries[run_start].0;
            let count = run_end - run_start;
            if !index_str.is_empty() {
                index_str.push(' ');
            }
            let _ = write!(index_str, "{first_obj} {count}");
            for &(_, off, gen) in &entries[run_start..run_end] {
                stream_bytes.push(1u8); // type 1: uncompressed in-use object
                stream_bytes.extend_from_slice(&(off as u64).to_be_bytes());
                stream_bytes.extend_from_slice(&gen.to_be_bytes());
            }
            run_start = run_end;
        }

        let mut dict = format!(
            "{xref_obj_num} 0 obj\n<< /Type /XRef /Size {next_obj_num} /W [1 8 2] /Index [{index_str}] /Length {} /Root {root_num} {root_gen} R",
            stream_bytes.len()
        );
        if let Some((info_num, info_gen)) = index.info {
            let _ = write!(dict, " /Info {info_num} {info_gen} R");
        }
        let _ = write!(dict, " /Prev {} >>\nstream\n", index.prev_xref);
        suffix.extend_from_slice(dict.as_bytes());
        suffix.extend_from_slice(&stream_bytes);
        let _ = write!(
            out_str_sink(&mut suffix),
            "\nendstream\nendobj\nstartxref\n{xref_offset}\n%%EOF\n"
        );
    } else {
        // Write ISO 32000-1 incremental xref table with exact 20-byte entries.
        suffix.extend_from_slice(b"xref\n");

        let entries: Vec<(u32, usize, u16)> = written_xref
            .into_iter()
            .map(|(obj, (off, gen))| (obj, off, gen))
            .collect();

        let mut run_start = 0usize;
        while run_start < entries.len() {
            let mut run_end = run_start + 1;
            while run_end < entries.len() && entries[run_end].0 == entries[run_end - 1].0 + 1 {
                run_end += 1;
            }
            let first_obj = entries[run_start].0;
            let count = run_end - run_start;
            let _ = writeln!(out_str_sink(&mut suffix), "{first_obj} {count}");
            for &(_, off, gen) in &entries[run_start..run_end] {
                let _ = writeln!(out_str_sink(&mut suffix), "{off:010} {gen:05} n ");
            }
            run_start = run_end;
        }

        // Write trailer, startxref, and %%EOF.
        let mut trailer = format!(
            "trailer\n<< /Size {next_obj_num} /Root {root_num} {root_gen} R"
        );
        if let Some((info_num, info_gen)) = index.info {
            let _ = write!(trailer, " /Info {info_num} {info_gen} R");
        }
        let _ = write!(
            trailer,
            " /Prev {} >>\nstartxref\n{xref_offset}\n%%EOF\n",
            index.prev_xref
        );
        suffix.extend_from_slice(trailer.as_bytes());
    }

    Ok((suffix, annotations_written, pages_updated))
}

#[cfg_attr(not(test), allow(dead_code))]
pub fn embed_annotations_in_pdf(
    src_pdf: &[u8],
    annotations: &[Annotation],
) -> AppResult<(Vec<u8>, usize, usize)> {
    let (suffix, annotations_written, pages_updated) =
        build_incremental_suffix(src_pdf, annotations)?;
    let mut out = Vec::with_capacity(src_pdf.len() + suffix.len());
    out.extend_from_slice(src_pdf);
    out.extend_from_slice(&suffix);
    Ok((out, annotations_written, pages_updated))
}

/// Reads `src_pdf_path`, embeds `annotations` as a non-destructive incremental update,
/// and writes the resulting PDF to `dest_pdf_path`.
pub fn export_annotated_pdf(
    src_pdf_path: &Path,
    dest_pdf_path: &Path,
    annotations: &[Annotation],
) -> AppResult<PdfAnnotExportResult> {
    let src_bytes = std::fs::read(src_pdf_path)?;
    let (suffix, annotations_written, pages_updated) =
        build_incremental_suffix(&src_bytes, annotations)?;

    if let Some(parent) = dest_pdf_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    let file_name = dest_pdf_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("export.pdf");
    let tmp = dest_pdf_path.with_file_name(format!(".{file_name}.{}.prr-tmp", std::process::id()));
    let write_res = (|| -> std::io::Result<u64> {
        use std::io::Write;
        let mut f = std::io::BufWriter::new(std::fs::File::create(&tmp)?);
        f.write_all(&src_bytes)?;
        f.write_all(&suffix)?;
        f.flush()?;
        Ok((src_bytes.len() + suffix.len()) as u64)
    })();
    let bytes_written = match write_res {
        Ok(n) => n,
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            return Err(e.into());
        }
    };
    if let Err(e) = std::fs::rename(&tmp, dest_pdf_path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.into());
    }

    Ok(PdfAnnotExportResult {
        out_path: dest_pdf_path.to_string_lossy().into_owned(),
        annotations_written,
        pages_updated,
        bytes_written,
    })
}

/// Thin `std::fmt::Write` adapter over a `Vec<u8>` for zero-allocation ASCII formatting.
struct ByteFmtSink<'a>(&'a mut Vec<u8>);

fn out_str_sink(buf: &mut Vec<u8>) -> ByteFmtSink<'_> {
    ByteFmtSink(buf)
}

impl FmtWrite for ByteFmtSink<'_> {
    fn write_str(&mut self, s: &str) -> std::fmt::Result {
        self.0.extend_from_slice(s.as_bytes());
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Annotation formatting & PDF string encoding
// ---------------------------------------------------------------------------

fn color_to_rgb(color: &str) -> (f64, f64, f64) {
    match color.trim().to_ascii_lowercase().as_str() {
        "yellow" => (1.0, 0.88, 0.25),
        "green" => (0.35, 0.85, 0.45),
        "blue" => (0.35, 0.65, 1.0),
        "pink" => (1.0, 0.45, 0.65),
        "purple" => (0.70, 0.48, 1.0),
        _ => (1.0, 0.88, 0.25),
    }
}

fn format_pdf_num(v: f64) -> String {
    if !v.is_finite() {
        return "0".to_string();
    }
    let s = format!("{v:.4}");
    let trimmed = s.trim_end_matches('0').trim_end_matches('.');
    if trimmed.is_empty() || trimmed == "-0" {
        "0".to_string()
    } else {
        trimmed.to_string()
    }
}

/// Encodes a Rust string for PDF `/Contents` or `/T`.
///
/// Pure printable ASCII (plus `\n`, `\r`, `\t`) uses a literal string `(...)`
/// with proper backslash escaping; any non-ASCII or control text is encoded as
/// a UTF-16BE hex string with BOM `<FEFF...>` per ISO 32000-1 §7.9.2.2.
fn encode_pdf_string(text: &str) -> String {
    let is_plain_ascii = text.bytes().all(|b| {
        matches!(b, b'\n' | b'\r' | b'\t') || (0x20..=0x7E).contains(&b)
    });

    if is_plain_ascii {
        let mut out = String::with_capacity(text.len() + 2);
        out.push('(');
        for ch in text.chars() {
            match ch {
                '\\' => out.push_str("\\\\"),
                '(' => out.push_str("\\("),
                ')' => out.push_str("\\)"),
                '\n' => out.push_str("\\n"),
                '\r' => out.push_str("\\r"),
                '\t' => out.push_str("\\t"),
                c => out.push(c),
            }
        }
        out.push(')');
        out
    } else {
        let mut out = String::with_capacity(6 + text.len() * 4);
        out.push_str("<FEFF");
        for unit in text.encode_utf16() {
            let _ = write!(out, "{unit:04X}");
        }
        out.push('>');
        out
    }
}

fn build_annotation_dict(annot: &Annotation, page_obj: u32, page_gen: u16) -> Option<String> {
    let rects: Vec<Rect> = annot
        .rects
        .iter()
        .copied()
        .filter(|r| {
            r.x1.is_finite() && r.y1.is_finite() && r.x2.is_finite() && r.y2.is_finite()
        })
        .map(Rect::normalized)
        .collect();

    if rects.is_empty() {
        return None;
    }

    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    for r in &rects {
        min_x = min_x.min(r.x1);
        min_y = min_y.min(r.y1);
        max_x = max_x.max(r.x2);
        max_y = max_y.max(r.y2);
    }

    let kind = annot.kind.trim().to_ascii_lowercase();
    if kind == "note" {
        if (max_x - min_x).abs() < 1e-6 {
            max_x = min_x + 20.0;
        }
        if (max_y - min_y).abs() < 1e-6 {
            max_y = min_y + 20.0;
        }
    }

    let (cr, cg, cb) = color_to_rgb(&annot.color);
    let rect_str = format!(
        "[{} {} {} {}]",
        format_pdf_num(min_x),
        format_pdf_num(min_y),
        format_pdf_num(max_x),
        format_pdf_num(max_y)
    );
    let color_str = format!(
        "[{} {} {}]",
        format_pdf_num(cr),
        format_pdf_num(cg),
        format_pdf_num(cb)
    );

    let contents_text = if !annot.comment.trim().is_empty() {
        Some(annot.comment.trim())
    } else if !annot.quote.trim().is_empty() {
        Some(annot.quote.trim())
    } else {
        None
    };

    let mut dict = String::with_capacity(256);
    match kind.as_str() {
        "note" => {
            let _ = write!(
                dict,
                "<< /Type /Annot /Subtype /Text /Name /Comment /Rect {rect_str} /C {color_str} /F 4 /T (PreReviseResearch) /P {page_obj} {page_gen} R"
            );
        }
        "area" => {
            let _ = write!(
                dict,
                "<< /Type /Annot /Subtype /Square /Rect {rect_str} /C {color_str} /BS << /W 1.5 >> /F 4 /T (PreReviseResearch) /P {page_obj} {page_gen} R"
            );
        }
        _ => {
            // Default & "highlight"
            let mut quads = String::with_capacity(rects.len() * 48);
            for (idx, r) in rects.iter().enumerate() {
                if idx > 0 {
                    quads.push(' ');
                }
                let x1 = format_pdf_num(r.x1);
                let y1 = format_pdf_num(r.y1);
                let x2 = format_pdf_num(r.x2);
                let y2 = format_pdf_num(r.y2);
                // ISO 32000-1 / Acrobat order: top-left, top-right, bottom-left, bottom-right.
                let _ = write!(quads, "{x1} {y2} {x2} {y2} {x1} {y1} {x2} {y1}");
            }
            let _ = write!(
                dict,
                "<< /Type /Annot /Subtype /Highlight /Rect {rect_str} /QuadPoints [{quads}] /C {color_str} /CA 0.45 /F 4 /T (PreReviseResearch) /P {page_obj} {page_gen} R"
            );
        }
    }

    if let Some(text) = contents_text {
        let encoded = encode_pdf_string(text);
        let _ = write!(dict, " /Contents {encoded}");
    }
    dict.push_str(" >>");
    Some(dict)
}

/// Patches a page dictionary's `/Annots` entry while keeping every other key byte-identical.
fn patch_page_dict_annots(
    page_dict_bytes: &[u8],
    new_annot_refs: &[u32],
    index: &mut PdfIndex<'_>,
) -> AppResult<Vec<u8>> {
    let mut parser = PdfParser::new(page_dict_bytes);
    let (_dict_start, dict_end, entries) = parser
        .parse_dict_with_spans()
        .ok_or_else(|| AppError::msg("Failed to parse PDF page dictionary"))?;

    let mut refs_str = String::with_capacity(new_annot_refs.len() * 10);
    for (i, &obj_num) in new_annot_refs.iter().enumerate() {
        if i > 0 {
            refs_str.push(' ');
        }
        let _ = write!(refs_str, "{obj_num} 0 R");
    }

    if let Some(annots_entry) = entries.iter().find(|e| e.key == "Annots") {
        match &annots_entry.val {
            PdfVal::Array(_) => {
                // Splice new refs right before the closing `]` of the inline array.
                let close_pos = annots_entry
                    .val_end
                    .checked_sub(1)
                    .filter(|&p| page_dict_bytes.get(p) == Some(&b']'))
                    .ok_or_else(|| AppError::msg("Malformed inline /Annots array"))?;

                let mut out = Vec::with_capacity(page_dict_bytes.len() + refs_str.len() + 2);
                out.extend_from_slice(&page_dict_bytes[..close_pos]);
                if close_pos > annots_entry.val_start + 1 {
                    out.push(b' ');
                }
                out.extend_from_slice(refs_str.as_bytes());
                out.extend_from_slice(&page_dict_bytes[close_pos..]);
                return Ok(out);
            }
            PdfVal::Ref(arr_obj, _) => {
                let existing_inner = index
                    .resolve_object(*arr_obj)
                    .and_then(|(_, raw)| extract_array_inner_bytes(&raw));

                let mut replacement = Vec::with_capacity(refs_str.len() + 32);
                replacement.push(b'[');
                if let Some(inner) = existing_inner {
                    let trimmed = trim_pdf_ws(&inner);
                    if !trimmed.is_empty() {
                        replacement.extend_from_slice(trimmed);
                        replacement.push(b' ');
                    }
                }
                replacement.extend_from_slice(refs_str.as_bytes());
                replacement.push(b']');

                let mut out = Vec::with_capacity(page_dict_bytes.len() + replacement.len());
                out.extend_from_slice(&page_dict_bytes[..annots_entry.val_start]);
                out.extend_from_slice(&replacement);
                out.extend_from_slice(&page_dict_bytes[annots_entry.val_end..]);
                return Ok(out);
            }
            _ => {
                let mut out = Vec::with_capacity(page_dict_bytes.len() + refs_str.len() + 4);
                out.extend_from_slice(&page_dict_bytes[..annots_entry.val_start]);
                out.push(b'[');
                out.extend_from_slice(refs_str.as_bytes());
                out.push(b']');
                out.extend_from_slice(&page_dict_bytes[annots_entry.val_end..]);
                return Ok(out);
            }
        }
    }

    // No `/Annots` key yet — insert right before the closing `>>`.
    let insert_pos = dict_end
        .checked_sub(2)
        .filter(|&p| page_dict_bytes.get(p..dict_end) == Some(b">>"))
        .ok_or_else(|| AppError::msg("Malformed PDF page dictionary terminator"))?;

    let mut out = Vec::with_capacity(page_dict_bytes.len() + refs_str.len() + 16);
    out.extend_from_slice(&page_dict_bytes[..insert_pos]);
    out.extend_from_slice(b" /Annots [");
    out.extend_from_slice(refs_str.as_bytes());
    out.extend_from_slice(b"] ");
    out.extend_from_slice(&page_dict_bytes[insert_pos..]);
    Ok(out)
}

fn extract_array_inner_bytes(raw: &[u8]) -> Option<Vec<u8>> {
    let mut parser = PdfParser::new(raw);
    let (open_pos, close_pos) = parser.parse_array_span()?;
    (close_pos > open_pos).then(|| raw[open_pos + 1..close_pos].to_vec())
}

fn trim_pdf_ws(bytes: &[u8]) -> &[u8] {
    let start = bytes.iter().position(|&b| !is_ws(b)).unwrap_or(bytes.len());
    let end = bytes
        .iter()
        .rposition(|&b| !is_ws(b))
        .map_or(start, |i| i + 1);
    &bytes[start..end]
}

// ---------------------------------------------------------------------------
// PDF Index, XRef (classic + /XRef stream), /ObjStm & Page Tree Resolution
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy)]
enum ObjLocation {
    Direct { offset: usize, gen: u16 },
    Compressed { stream_obj: u32 },
    Free,
}

#[derive(Debug, Clone)]
struct PageInfo {
    obj_num: u32,
    gen: u16,
    dict_bytes: Vec<u8>,
}

struct PdfIndex<'a> {
    src: &'a [u8],
    prev_xref: usize,
    trailer_size: u32,
    root: Option<(u32, u16)>,
    info: Option<(u32, u16)>,
    prev_is_xref_stream: bool,
    encrypted: bool,
    objects: HashMap<u32, ObjLocation>,
    objstm_cache: HashMap<u32, HashMap<u32, Vec<u8>>>,
    scanned_fallback: bool,
}

impl<'a> PdfIndex<'a> {
    fn parse(src: &'a [u8]) -> AppResult<Self> {
        let header_limit = src.len().min(1024);
        if find_subslice(&src[..header_limit], b"%PDF-").is_none() {
            return Err(AppError::msg("Input is not a valid PDF document"));
        }

        let prev_xref = find_last_startxref(src)
            .ok_or_else(|| AppError::msg("PDF is missing a valid startxref offset"))?;

        let mut index = Self {
            src,
            prev_xref,
            trailer_size: 0,
            root: None,
            info: None,
            prev_is_xref_stream: false,
            encrypted: false,
            objects: HashMap::new(),
            objstm_cache: HashMap::new(),
            scanned_fallback: false,
        };

        // Walk the cross-reference chain from newest (prev_xref) back through /Prev.
        let mut queue = vec![prev_xref];
        let mut visited = HashSet::new();
        while let Some(xref_pos) = queue.pop() {
            if !visited.insert(xref_pos) || xref_pos >= src.len() {
                continue;
            }
            let mut next_refs = index.parse_xref_at(xref_pos);
            // Push in reverse so earlier-discovered links (e.g. XRefStm before Prev) are processed nicely.
            while let Some(next_pos) = next_refs.pop() {
                if !visited.contains(&next_pos) {
                    queue.push(next_pos);
                }
            }
        }

        // If /Root was not found via xref/trailer, fall back to direct object scanning.
        if index.root.is_none() {
            index.run_fallback_scan();
            index.find_root_by_scan();
        }

        if index.root.is_none() {
            return Err(AppError::msg("Could not locate PDF /Root catalog"));
        }

        Ok(index)
    }

    fn next_obj_num(&self) -> u32 {
        let max_known = self.objects.keys().copied().max().unwrap_or(0);
        self.trailer_size.max(max_known.saturating_add(1)).max(1)
    }

    /// Parses either a classic `xref` table + `trailer` OR a PDF 1.5+ `/Type /XRef` stream.
    /// Returns any follow-up xref offsets (`/XRefStm`, `/Prev`) to parse next.
    fn parse_xref_at(&mut self, xref_pos: usize) -> Vec<usize> {
        let mut parser = PdfParser::new_at(self.src, xref_pos);
        parser.skip_ws_and_comments();

        if parser.starts_with(b"xref")
            && parser
                .peek_at(4)
                .is_none_or(|b| is_ws(b) || b == b'%')
        {
            self.parse_classic_xref(&mut parser)
        } else {
            if xref_pos == self.prev_xref {
                self.prev_is_xref_stream = true;
            }
            self.parse_xref_stream(&mut parser)
        }
    }

    fn parse_classic_xref(&mut self, parser: &mut PdfParser<'a>) -> Vec<usize> {
        parser.pos += 4; // skip "xref"
        parser.skip_ws_and_comments();

        loop {
            parser.skip_ws_and_comments();
            if parser.starts_with(b"trailer")
                && parser
                    .peek_at(7)
                    .is_none_or(|b| is_ws(b) || is_delim(b))
            {
                parser.pos += 7;
                break;
            }

            let Some(first_obj) = parser.read_u32() else {
                break;
            };
            let Some(count) = parser.read_u32() else {
                break;
            };

            for i in 0..count {
                let Some(offset) = parser.read_usize() else {
                    break;
                };
                let Some(gen) = parser.read_u16() else {
                    break;
                };
                parser.skip_ws_and_comments();
                let flag = match parser.peek() {
                    Some(b'n') => {
                        parser.pos += 1;
                        b'n'
                    }
                    Some(b'f') => {
                        parser.pos += 1;
                        b'f'
                    }
                    _ => break,
                };
                let obj_num = first_obj.saturating_add(i);
                if flag == b'n' && offset > 0 && offset < self.src.len() {
                    self.objects
                        .entry(obj_num)
                        .or_insert(ObjLocation::Direct { offset, gen });
                } else if flag == b'f' {
                    self.objects.entry(obj_num).or_insert(ObjLocation::Free);
                }
            }
        }

        parser.skip_ws_and_comments();
        let Some(trailer) = parser.parse_value() else {
            return Vec::new();
        };

        self.ingest_trailer_meta(&trailer);

        let mut follow = Vec::new();
        if let Some(xref_stm) = trailer.dict_get("XRefStm").and_then(PdfVal::as_usize) {
            follow.push(xref_stm);
        }
        if let Some(prev) = trailer.dict_get("Prev").and_then(PdfVal::as_usize) {
            follow.push(prev);
        }
        follow
    }

    fn parse_xref_stream(&mut self, parser: &mut PdfParser<'a>) -> Vec<usize> {
        if parser.parse_indirect_obj_header().is_none() {
            return Vec::new();
        }
        let Some(dict) = parser.parse_value() else {
            return Vec::new();
        };
        let after_dict_pos = parser.pos;

        self.ingest_trailer_meta(&dict);

        let Some(w_arr) = dict.dict_get("W").and_then(PdfVal::as_array) else {
            return Vec::new();
        };
        if w_arr.len() != 3 {
            return Vec::new();
        }
        let Some(w1) = w_arr[0].as_usize() else {
            return Vec::new();
        };
        let Some(w2) = w_arr[1].as_usize() else {
            return Vec::new();
        };
        let Some(w3) = w_arr[2].as_usize() else {
            return Vec::new();
        };
        let entry_len = w1.saturating_add(w2).saturating_add(w3);
        if entry_len == 0 || w1 > 8 || w2 > 8 || w3 > 8 {
            return Vec::new();
        }

        let size = dict
            .dict_get("Size")
            .and_then(PdfVal::as_u32)
            .unwrap_or(0);

        let mut ranges: Vec<(u32, u32)> = Vec::new();
        if let Some(idx_arr) = dict.dict_get("Index").and_then(PdfVal::as_array) {
            let mut i = 0;
            while i + 1 < idx_arr.len() {
                if let (Some(first), Some(count)) =
                    (idx_arr[i].as_u32(), idx_arr[i + 1].as_u32())
                {
                    ranges.push((first, count));
                }
                i += 2;
            }
        } else if size > 0 {
            ranges.push((0, size));
        }

        if let Some(stream_bytes) = self.extract_stream_bytes(after_dict_pos, &dict) {
            let mut cursor = 0usize;
            for (first_obj, count) in ranges {
                for i in 0..count {
                    if cursor + entry_len > stream_bytes.len() {
                        break;
                    }
                    let slice = &stream_bytes[cursor..cursor + entry_len];
                    cursor += entry_len;

                    // Per ISO 32000-1 Table 18: if w1 == 0, default entry type is 1.
                    let entry_type = if w1 == 0 {
                        1u64
                    } else {
                        read_be_uint(&slice[..w1])
                    };
                    let field2 = read_be_uint(&slice[w1..w1 + w2]);
                    let field3 = read_be_uint(&slice[w1 + w2..entry_len]);

                    let obj_num = first_obj.saturating_add(i);
                    match entry_type {
                        0 => {
                            self.objects.entry(obj_num).or_insert(ObjLocation::Free);
                        }
                        1 => {
                            let offset = field2 as usize;
                            let gen = field3 as u16;
                            if offset > 0 && offset < self.src.len() {
                                self.objects
                                    .entry(obj_num)
                                    .or_insert(ObjLocation::Direct { offset, gen });
                            }
                        }
                        2 => {
                            let stream_obj = field2 as u32;
                            self.objects
                                .entry(obj_num)
                                .or_insert(ObjLocation::Compressed { stream_obj });
                        }
                        _ => {}
                    }
                }
            }
        }

        let mut follow = Vec::new();
        if let Some(prev) = dict.dict_get("Prev").and_then(PdfVal::as_usize) {
            follow.push(prev);
        }
        follow
    }

    fn ingest_trailer_meta(&mut self, dict: &PdfVal) {
        if let Some(sz) = dict.dict_get("Size").and_then(PdfVal::as_u32) {
            self.trailer_size = self.trailer_size.max(sz);
        }
        if self.root.is_none() {
            self.root = dict.dict_get("Root").and_then(PdfVal::as_ref);
        }
        if self.info.is_none() {
            self.info = dict.dict_get("Info").and_then(PdfVal::as_ref);
        }
        if dict.dict_get("Encrypt").is_some() {
            self.encrypted = true;
        }
    }

    fn extract_stream_bytes(&mut self, after_dict_pos: usize, dict: &PdfVal) -> Option<Vec<u8>> {
        let mut parser = PdfParser::new_at(self.src, after_dict_pos);
        parser.skip_ws_and_comments();
        if !parser.starts_with(b"stream") {
            return None;
        }
        parser.pos += 6;
        if parser.starts_with(b"\r\n") {
            parser.pos += 2;
        } else if parser.starts_with(b"\n") || parser.starts_with(b"\r") {
            parser.pos += 1;
        } else {
            return None;
        }

        let stream_start = parser.pos;
        let declared_len = match dict.dict_get("Length") {
            Some(PdfVal::Int(n)) if *n >= 0 => Some(*n as usize),
            Some(PdfVal::Ref(len_obj, _)) => self.resolve_int_object(*len_obj),
            _ => None,
        };

        let raw_stream: &[u8] = if let Some(end) = declared_len
            .and_then(|len| stream_start.checked_add(len))
            .filter(|&end| end <= self.src.len())
        {
            let mut check = PdfParser::new_at(self.src, end);
            check.skip_ws_and_comments();
            if check.starts_with(b"endstream") {
                &self.src[stream_start..end]
            } else {
                find_endstream_slice(self.src, stream_start)?
            }
        } else {
            find_endstream_slice(self.src, stream_start)?
        };

        let decoded = decode_stream_filter(raw_stream, dict)?;
        apply_decode_parms(decoded, dict)
    }

    fn resolve_int_object(&mut self, obj_num: u32) -> Option<usize> {
        let (_, body) = self.resolve_object(obj_num)?;
        let mut p = PdfParser::new(&body);
        p.parse_value()?.as_usize()
    }

    fn resolve_object(&mut self, obj_num: u32) -> Option<(u16, Vec<u8>)> {
        let loc = match self.objects.get(&obj_num).copied() {
            Some(l) => l,
            None => {
                if !self.scanned_fallback {
                    self.run_fallback_scan();
                    self.objects.get(&obj_num).copied()?
                } else {
                    return None;
                }
            }
        };

        match loc {
            ObjLocation::Direct { offset, gen } => {
                if let Some(body) = extract_direct_object_body(self.src, offset, obj_num) {
                    return Some((gen, body));
                }
                if !self.scanned_fallback {
                    self.run_fallback_scan();
                    if let Some(ObjLocation::Direct { offset: new_off, gen: new_gen }) =
                        self.objects.get(&obj_num).copied()
                    {
                        if let Some(body) =
                            extract_direct_object_body(self.src, new_off, obj_num)
                        {
                            return Some((new_gen, body));
                        }
                    }
                }
                None
            }
            ObjLocation::Compressed { stream_obj } => {
                self.load_objstm(stream_obj)?;
                let body = self.objstm_cache.get(&stream_obj)?.get(&obj_num)?.clone();
                Some((0, body))
            }
            ObjLocation::Free => None,
        }
    }

    fn load_objstm(&mut self, stream_obj: u32) -> Option<()> {
        if self.objstm_cache.contains_key(&stream_obj) {
            return Some(());
        }

        let offset = match self.objects.get(&stream_obj).copied() {
            Some(ObjLocation::Direct { offset, .. }) => offset,
            _ => {
                if !self.scanned_fallback {
                    self.run_fallback_scan();
                }
                match self.objects.get(&stream_obj).copied() {
                    Some(ObjLocation::Direct { offset, .. }) => offset,
                    _ => return None,
                }
            }
        };

        let mut parser = PdfParser::new_at(self.src, offset);
        let (parsed_num, _) = parser.parse_indirect_obj_header()?;
        if parsed_num != stream_obj {
            return None;
        }
        let dict = parser.parse_value()?;
        let after_dict_pos = parser.pos;

        let count = dict.dict_get("N").and_then(PdfVal::as_usize)?;
        let first = dict.dict_get("First").and_then(PdfVal::as_usize)?;

        let data = self.extract_stream_bytes(after_dict_pos, &dict)?;
        if first > data.len() {
            return None;
        }

        let mut hdr = PdfParser::new(&data[..first]);
        let safe_count = count.min(first / 2);
        let mut entries: Vec<(u32, usize)> = Vec::with_capacity(safe_count);
        for _ in 0..safe_count {
            let Some(obj_num) = hdr.read_u32() else {
                break;
            };
            let Some(rel_off) = hdr.read_usize() else {
                break;
            };
            entries.push((obj_num, rel_off));
        }

        let mut map = HashMap::with_capacity(entries.len());
        for (i, &(obj_num, rel_off)) in entries.iter().enumerate() {
            let start = first.saturating_add(rel_off);
            let end = entries
                .get(i + 1)
                .map_or(data.len(), |&(_, next_rel)| first.saturating_add(next_rel));
            if start <= end && end <= data.len() {
                map.insert(obj_num, data[start..end].to_vec());
            }
        }

        self.objstm_cache.insert(stream_obj, map);
        Some(())
    }

    /// Fallback byte scanner: discovers all top-level indirect objects `N G obj`
    /// (skipping stream bodies) and decompresses any `/Type /ObjStm` streams found.
    fn run_fallback_scan(&mut self) {
        if self.scanned_fallback {
            return;
        }
        self.scanned_fallback = true;

        let mut found_objstms = Vec::new();
        let mut scanned: HashMap<u32, ObjLocation> = HashMap::new();
        let bytes = self.src;
        let mut i = 0usize;

        while i < bytes.len() {
            // Only consider object headers starting at line boundary or whitespace.
            if (i == 0 || matches!(bytes[i - 1], b'\n' | b'\r' | b' ' | b'\t'))
                && bytes[i].is_ascii_digit()
            {
                let mut p = PdfParser::new_at(bytes, i);
                if let Some((obj_num, gen)) = p.parse_indirect_obj_header() {
                    // Later occurrences in incremental PDFs supersede earlier ones.
                    scanned.insert(obj_num, ObjLocation::Direct { offset: i, gen });

                    let mut peek = PdfParser::new_at(bytes, p.pos);
                    if let Some(val) = peek.parse_value() {
                        if val.dict_get("Type").and_then(PdfVal::as_name) == Some("ObjStm") {
                            found_objstms.push(obj_num);
                        }
                        peek.skip_ws_and_comments();
                        if peek.starts_with(b"stream") {
                            // Skip over binary stream content to avoid false matches.
                            if let Some(rel_end) =
                                find_subslice(&bytes[peek.pos + 6..], b"endstream")
                            {
                                i = peek.pos + 6 + rel_end + 9;
                                continue;
                            }
                        }
                    }
                    i = p.pos;
                    continue;
                }
            }
            i += 1;
        }

        for (obj_num, loc) in scanned {
            self.objects.entry(obj_num).or_insert(loc);
        }

        for stm_obj in found_objstms {
            let loaded_keys: Vec<u32> = self
                .load_objstm(stm_obj)
                .and_then(|()| self.objstm_cache.get(&stm_obj))
                .map(|map| map.keys().copied().collect())
                .unwrap_or_default();
            for obj_num in loaded_keys {
                self.objects
                    .entry(obj_num)
                    .or_insert(ObjLocation::Compressed { stream_obj: stm_obj });
            }
        }
    }

    fn find_root_by_scan(&mut self) {
        let obj_nums: Vec<u32> = self.objects.keys().copied().collect();
        for obj_num in obj_nums {
            if let Some((gen, body)) = self.resolve_object(obj_num) {
                let mut p = PdfParser::new(&body);
                if let Some(val) = p.parse_value() {
                    if val.dict_get("Type").and_then(PdfVal::as_name) == Some("Catalog") {
                        self.root = Some((obj_num, gen));
                        return;
                    }
                }
            }
        }
    }

    fn collect_pages(&mut self) -> AppResult<Vec<PageInfo>> {
        let (root_num, _) = self
            .root
            .ok_or_else(|| AppError::msg("PDF /Root catalog is missing"))?;

        let (_, root_body) = self
            .resolve_object(root_num)
            .ok_or_else(|| AppError::msg("Could not read PDF /Root catalog object"))?;
        let mut root_parser = PdfParser::new(&root_body);
        let root_val = root_parser
            .parse_value()
            .ok_or_else(|| AppError::msg("Could not parse PDF /Root catalog dictionary"))?;

        let (pages_obj_num, _) = root_val
            .dict_get("Pages")
            .and_then(PdfVal::as_ref)
            .ok_or_else(|| AppError::msg("PDF /Root catalog is missing /Pages reference"))?;

        let mut pages = Vec::new();
        let mut visited = HashSet::new();
        self.walk_page_tree(pages_obj_num, &mut visited, &mut pages)?;
        Ok(pages)
    }

    fn walk_page_tree(
        &mut self,
        node_obj: u32,
        visited: &mut HashSet<u32>,
        out: &mut Vec<PageInfo>,
    ) -> AppResult<()> {
        if !visited.insert(node_obj) {
            return Ok(());
        }

        let (gen, body) = self
            .resolve_object(node_obj)
            .ok_or_else(|| AppError::msg(format!("Could not read page tree object {node_obj}")))?;

        let mut parser = PdfParser::new(&body);
        let (dict_start, dict_end, entries) = parser.parse_dict_with_spans().ok_or_else(|| {
            AppError::msg(format!("Invalid dictionary in page tree object {node_obj}"))
        })?;

        let node_type = entries
            .iter()
            .find(|e| e.key == "Type")
            .and_then(|e| e.val.as_name());

        let kids = entries
            .iter()
            .find(|e| e.key == "Kids")
            .and_then(|e| e.val.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(PdfVal::as_ref)
                    .map(|(obj, _)| obj)
                    .collect::<Vec<u32>>()
            });

        if node_type == Some("Pages") || kids.is_some() {
            if let Some(kid_objs) = kids {
                for kid in kid_objs {
                    self.walk_page_tree(kid, visited, out)?;
                }
            }
        } else {
            out.push(PageInfo {
                obj_num: node_obj,
                gen,
                dict_bytes: body[dict_start..dict_end].to_vec(),
            });
        }

        Ok(())
    }
}

fn extract_direct_object_body(src: &[u8], offset: usize, expected_obj_num: u32) -> Option<Vec<u8>> {
    let mut parser = PdfParser::new_at(src, offset);
    let (parsed_num, _) = parser.parse_indirect_obj_header()?;
    if parsed_num != expected_obj_num {
        return None;
    }
    parser.skip_ws_and_comments();
    let val_start = parser.pos;
    // Parse one full PDF value so we get exact bounds even if `endobj` is missing or far.
    parser.parse_value()?;
    let val_end = parser.pos;
    Some(src[val_start..val_end].to_vec())
}

fn find_endstream_slice(src: &[u8], stream_start: usize) -> Option<&[u8]> {
    let rel_end = find_subslice(&src[stream_start..], b"endstream")?;
    let mut end = stream_start + rel_end;
    if end >= stream_start + 2 && &src[end - 2..end] == b"\r\n" {
        end -= 2;
    } else if end > stream_start && matches!(src[end - 1], b'\n' | b'\r') {
        end -= 1;
    }
    Some(&src[stream_start..end])
}

fn decode_stream_filter(raw: &[u8], dict: &PdfVal) -> Option<Vec<u8>> {
    let filter_name = match dict.dict_get("Filter") {
        None | Some(PdfVal::Null) => return Some(raw.to_vec()),
        Some(PdfVal::Name(name)) => Some(name.as_str()),
        Some(PdfVal::Array(arr)) if arr.is_empty() => return Some(raw.to_vec()),
        Some(PdfVal::Array(arr)) if arr.len() == 1 => arr[0].as_name(),
        _ => None,
    };

    match filter_name {
        Some("FlateDecode" | "Fl") => flate_decompress(raw),
        _ => None,
    }
}

fn flate_decompress(raw: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let res = ZlibDecoder::new(raw)
        .take(MAX_DECOMPRESSED_STREAM_BYTES)
        .read_to_end(&mut out);
    if res.is_ok() {
        return Some(out);
    }

    // Fallback: some non-compliant PDFs emit raw deflate without zlib wrapper.
    let mut raw_out = Vec::new();
    if DeflateDecoder::new(raw)
        .take(MAX_DECOMPRESSED_STREAM_BYTES)
        .read_to_end(&mut raw_out)
        .is_ok()
    {
        return Some(raw_out);
    }

    (!out.is_empty()).then_some(out)
}

fn apply_decode_parms(data: Vec<u8>, dict: &PdfVal) -> Option<Vec<u8>> {
    let parms = match dict.dict_get("DecodeParms") {
        Some(d @ PdfVal::Dict(_)) => d,
        Some(PdfVal::Array(arr)) => match arr.first() {
            Some(d @ PdfVal::Dict(_)) => d,
            _ => return Some(data),
        },
        _ => return Some(data),
    };

    let predictor = parms
        .dict_get("Predictor")
        .and_then(PdfVal::as_usize)
        .unwrap_or(1);
    if predictor <= 1 {
        return Some(data);
    }

    let columns = parms
        .dict_get("Columns")
        .and_then(PdfVal::as_usize)
        .unwrap_or(1);
    let colors = parms
        .dict_get("Colors")
        .and_then(PdfVal::as_usize)
        .unwrap_or(1);
    let bpc = parms
        .dict_get("BitsPerComponent")
        .and_then(PdfVal::as_usize)
        .unwrap_or(8);

    if columns == 0 || colors == 0 || bpc == 0 {
        return None;
    }

    let cb = colors.checked_mul(bpc)?;
    let bpp = cb.div_ceil(8).max(1);
    let row_bytes = columns.checked_mul(cb)?.div_ceil(8);
    if row_bytes == 0 {
        return Some(Vec::new());
    }
    if row_bytes > data.len() {
        return None;
    }

    if predictor == 2 && bpc == 8 {
        let mut out = data;
        let mut row_start = 0;
        while row_start + row_bytes <= out.len() {
            for i in colors..row_bytes {
                out[row_start + i] = out[row_start + i].wrapping_add(out[row_start + i - colors]);
            }
            row_start += row_bytes;
        }
        return Some(out);
    }

    if (10..=15).contains(&predictor) {
        let stride = row_bytes + 1;
        let mut out = Vec::with_capacity(data.len());
        let mut prev_row = vec![0u8; row_bytes];
        let mut curr_row = vec![0u8; row_bytes];
        let mut pos = 0;

        while pos + stride <= data.len() {
            let filter_type = data[pos];
            let raw_row = &data[pos + 1..pos + stride];
            pos += stride;

            for i in 0..row_bytes {
                let raw_b = raw_row[i];
                let left = if i >= bpp { curr_row[i - bpp] } else { 0 };
                let up = prev_row[i];
                let up_left = if i >= bpp { prev_row[i - bpp] } else { 0 };

                curr_row[i] = match filter_type {
                    0 => raw_b,
                    1 => raw_b.wrapping_add(left),
                    2 => raw_b.wrapping_add(up),
                    3 => raw_b.wrapping_add(((u16::from(left) + u16::from(up)) / 2) as u8),
                    4 => raw_b.wrapping_add(paeth_predictor(left, up, up_left)),
                    _ => return None,
                };
            }

            out.extend_from_slice(&curr_row);
            prev_row.copy_from_slice(&curr_row);
        }
        return Some(out);
    }

    None
}

fn paeth_predictor(a: u8, b: u8, c: u8) -> u8 {
    let ai = i32::from(a);
    let bi = i32::from(b);
    let ci = i32::from(c);
    let p = ai + bi - ci;
    let pa = (p - ai).abs();
    let pb = (p - bi).abs();
    let pc = (p - ci).abs();
    if pa <= pb && pa <= pc {
        a
    } else if pb <= pc {
        b
    } else {
        c
    }
}

fn read_be_uint(bytes: &[u8]) -> u64 {
    let mut v = 0u64;
    for &b in bytes {
        v = (v << 8) | u64::from(b);
    }
    v
}

/// Locates the byte offset recorded by the final `startxref` in the PDF.
fn find_last_startxref(src: &[u8]) -> Option<usize> {
    let needle = b"startxref";
    if src.len() < needle.len() {
        return None;
    }

    // Search backwards; real PDFs place startxref within the final ~1 KiB.
    let mut pos = src.len() - needle.len();
    loop {
        if &src[pos..pos + needle.len()] == needle {
            let boundary_before = pos == 0 || is_ws(src[pos - 1]);
            let after_pos = pos + needle.len();
            let boundary_after = after_pos < src.len() && is_ws(src[after_pos]);
            if boundary_before && boundary_after {
                let mut parser = PdfParser::new_at(src, after_pos);
                if let Some(offset) = parser.read_usize() {
                    return Some(offset);
                }
            }
        }
        if pos == 0 {
            break;
        }
        pos -= 1;
    }
    None
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

// ---------------------------------------------------------------------------
// Minimal ISO 32000-1 PDF Value Lexer / Parser
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
enum PdfVal {
    Null,
    Int(i64),
    Name(String),
    Array(Vec<PdfVal>),
    Dict(Vec<(String, PdfVal)>),
    Ref(u32, u16),
    Other,
}

impl PdfVal {
    fn dict_get(&self, key: &str) -> Option<&PdfVal> {
        match self {
            PdfVal::Dict(entries) => entries.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    fn as_array(&self) -> Option<&[PdfVal]> {
        match self {
            PdfVal::Array(arr) => Some(arr),
            _ => None,
        }
    }

    fn as_u32(&self) -> Option<u32> {
        match self {
            PdfVal::Int(n) => u32::try_from(*n).ok(),
            _ => None,
        }
    }

    fn as_usize(&self) -> Option<usize> {
        match self {
            PdfVal::Int(n) => usize::try_from(*n).ok(),
            _ => None,
        }
    }

    fn as_name(&self) -> Option<&str> {
        match self {
            PdfVal::Name(s) => Some(s.as_str()),
            _ => None,
        }
    }

    fn as_ref(&self) -> Option<(u32, u16)> {
        match self {
            PdfVal::Ref(n, g) => Some((*n, *g)),
            _ => None,
        }
    }
}

struct DictEntrySpan {
    key: String,
    val_start: usize,
    val_end: usize,
    val: PdfVal,
}

fn is_ws(b: u8) -> bool {
    matches!(b, 0x00 | 0x09 | 0x0A | 0x0C | 0x0D | 0x20)
}

fn is_delim(b: u8) -> bool {
    matches!(
        b,
        b'(' | b')' | b'<' | b'>' | b'[' | b']' | b'{' | b'}' | b'/' | b'%'
    )
}

struct PdfParser<'a> {
    data: &'a [u8],
    pos: usize,
    depth: usize,
}

impl<'a> PdfParser<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self {
            data,
            pos: 0,
            depth: 0,
        }
    }

    fn new_at(data: &'a [u8], pos: usize) -> Self {
        Self {
            data,
            pos: pos.min(data.len()),
            depth: 0,
        }
    }

    fn peek(&self) -> Option<u8> {
        self.data.get(self.pos).copied()
    }

    fn peek_at(&self, delta: usize) -> Option<u8> {
        self.data.get(self.pos.checked_add(delta)?).copied()
    }

    fn starts_with(&self, prefix: &[u8]) -> bool {
        self.data[self.pos..].starts_with(prefix)
    }

    fn skip_ws_and_comments(&mut self) {
        while let Some(b) = self.peek() {
            if is_ws(b) {
                self.pos += 1;
            } else if b == b'%' {
                self.pos += 1;
                while let Some(cb) = self.peek() {
                    self.pos += 1;
                    if cb == b'\n' || cb == b'\r' {
                        break;
                    }
                }
            } else {
                break;
            }
        }
    }

    fn read_u32(&mut self) -> Option<u32> {
        self.skip_ws_and_comments();
        let start = self.pos;
        while self.peek().is_some_and(|b| b.is_ascii_digit()) {
            self.pos += 1;
        }
        if self.pos == start {
            return None;
        }
        std::str::from_utf8(&self.data[start..self.pos])
            .ok()?
            .parse::<u32>()
            .ok()
    }

    fn read_u16(&mut self) -> Option<u16> {
        self.read_u32().and_then(|v| u16::try_from(v).ok())
    }

    fn read_usize(&mut self) -> Option<usize> {
        self.skip_ws_and_comments();
        let start = self.pos;
        while self.peek().is_some_and(|b| b.is_ascii_digit()) {
            self.pos += 1;
        }
        if self.pos == start {
            return None;
        }
        std::str::from_utf8(&self.data[start..self.pos])
            .ok()?
            .parse::<usize>()
            .ok()
    }

    fn parse_indirect_obj_header(&mut self) -> Option<(u32, u16)> {
        let saved = self.pos;
        let obj_num = self.read_u32()?;
        let gen = self.read_u16()?;
        self.skip_ws_and_comments();
        if self.starts_with(b"obj")
            && self
                .peek_at(3)
                .is_none_or(|b| is_ws(b) || is_delim(b))
        {
            self.pos += 3;
            Some((obj_num, gen))
        } else {
            self.pos = saved;
            None
        }
    }

    fn parse_value(&mut self) -> Option<PdfVal> {
        if self.depth >= MAX_PARSE_DEPTH {
            return None;
        }
        self.skip_ws_and_comments();
        let b = self.peek()?;
        match b {
            b'/' => self.parse_name().map(PdfVal::Name),
            b'(' => self.skip_literal_string().map(|()| PdfVal::Other),
            b'<' => {
                if self.peek_at(1) == Some(b'<') {
                    self.depth += 1;
                    let res = self.parse_dict_with_spans().map(|(_, _, entries)| {
                        PdfVal::Dict(entries.into_iter().map(|e| (e.key, e.val)).collect())
                    });
                    self.depth -= 1;
                    res
                } else {
                    self.skip_hex_string().map(|()| PdfVal::Other)
                }
            }
            b'[' => {
                self.depth += 1;
                let res = self.parse_array();
                self.depth -= 1;
                res
            }
            _ => self.parse_atom_or_ref(),
        }
    }

    fn parse_dict_with_spans(&mut self) -> Option<(usize, usize, Vec<DictEntrySpan>)> {
        self.skip_ws_and_comments();
        if !self.starts_with(b"<<") {
            return None;
        }
        let dict_start = self.pos;
        self.pos += 2;

        let mut entries = Vec::new();
        loop {
            self.skip_ws_and_comments();
            if self.starts_with(b">>") {
                self.pos += 2;
                return Some((dict_start, self.pos, entries));
            }
            let key = self.parse_name()?;
            self.skip_ws_and_comments();
            let val_start = self.pos;
            let val = self.parse_value()?;
            let val_end = self.pos;
            entries.push(DictEntrySpan {
                key,
                val_start,
                val_end,
                val,
            });
        }
    }

    fn parse_array(&mut self) -> Option<PdfVal> {
        if self.peek() != Some(b'[') {
            return None;
        }
        self.pos += 1;
        let mut items = Vec::new();
        loop {
            self.skip_ws_and_comments();
            if self.peek() == Some(b']') {
                self.pos += 1;
                return Some(PdfVal::Array(items));
            }
            let val = self.parse_value()?;
            items.push(val);
        }
    }

    fn parse_array_span(&mut self) -> Option<(usize, usize)> {
        self.skip_ws_and_comments();
        if self.peek() != Some(b'[') {
            return None;
        }
        let open_pos = self.pos;
        self.pos += 1;
        loop {
            self.skip_ws_and_comments();
            if self.peek() == Some(b']') {
                let close_pos = self.pos;
                self.pos += 1;
                return Some((open_pos, close_pos));
            }
            self.parse_value()?;
        }
    }

    fn parse_name(&mut self) -> Option<String> {
        if self.peek() != Some(b'/') {
            return None;
        }
        self.pos += 1;
        let mut out = Vec::new();
        while let Some(b) = self.peek() {
            if is_ws(b) || is_delim(b) {
                break;
            }
            if b == b'#' {
                if let (Some(h1), Some(h2)) = (self.peek_at(1), self.peek_at(2)) {
                    if let (Some(v1), Some(v2)) = (hex_nibble(h1), hex_nibble(h2)) {
                        out.push((v1 << 4) | v2);
                        self.pos += 3;
                        continue;
                    }
                }
            }
            out.push(b);
            self.pos += 1;
        }
        Some(String::from_utf8_lossy(&out).into_owned())
    }

    fn skip_literal_string(&mut self) -> Option<()> {
        if self.peek() != Some(b'(') {
            return None;
        }
        self.pos += 1;
        let mut parens = 1usize;

        while let Some(b) = self.peek() {
            self.pos += 1;
            match b {
                b'\\' => {
                    let esc = self.peek()?;
                    self.pos += 1;
                    if esc == b'\r' && self.peek() == Some(b'\n') {
                        self.pos += 1;
                    }
                }
                b'(' => {
                    parens += 1;
                }
                b')' => {
                    parens -= 1;
                    if parens == 0 {
                        return Some(());
                    }
                }
                _ => {}
            }
        }
        None
    }

    fn skip_hex_string(&mut self) -> Option<()> {
        if self.peek() != Some(b'<') {
            return None;
        }
        self.pos += 1;
        while let Some(b) = self.peek() {
            self.pos += 1;
            if b == b'>' {
                return Some(());
            }
            if is_ws(b) {
                continue;
            }
            hex_nibble(b)?;
        }
        None
    }

    fn parse_atom_or_ref(&mut self) -> Option<PdfVal> {
        let start = self.pos;
        while let Some(b) = self.peek() {
            if is_ws(b) || is_delim(b) {
                break;
            }
            self.pos += 1;
        }
        if self.pos == start {
            return None;
        }
        let token = std::str::from_utf8(&self.data[start..self.pos]).ok()?;
        match token {
            "true" | "false" => return Some(PdfVal::Other),
            "null" => return Some(PdfVal::Null),
            _ => {}
        }

        if let Ok(int_val) = token.parse::<i64>() {
            // Look ahead for indirect object reference `N G R`.
            if let Ok(obj_num) = u32::try_from(int_val) {
                let after_first = self.pos;
                if let Some(gen) = self.read_u16() {
                    self.skip_ws_and_comments();
                    if self.peek() == Some(b'R')
                        && self
                            .peek_at(1)
                            .is_none_or(|b| is_ws(b) || is_delim(b))
                    {
                        self.pos += 1;
                        return Some(PdfVal::Ref(obj_num, gen));
                    }
                }
                self.pos = after_first;
            }
            return Some(PdfVal::Int(int_val));
        }

        if token.parse::<f64>().is_ok() {
            return Some(PdfVal::Other);
        }

        None
    }
}

fn hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// Unit Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::ZlibEncoder;
    use flate2::Compression;
    use std::io::Write;

    /// Builds a valid classic-xref 2-page PDF in memory.
    /// Optionally includes an inline `/Annots` on page 1 and an indirect `/Annots` on page 2.
    fn build_two_page_classic_pdf(with_existing_annots: bool) -> (Vec<u8>, usize) {
        let mut pdf = Vec::new();
        pdf.extend_from_slice(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

        let mut offsets: BTreeMap<u32, usize> = BTreeMap::new();

        // 1: Catalog
        offsets.insert(1, pdf.len());
        pdf.extend_from_slice(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

        // 2: Pages
        offsets.insert(2, pdf.len());
        pdf.extend_from_slice(b"2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n");

        // 3: Page 1
        offsets.insert(3, pdf.len());
        if with_existing_annots {
            pdf.extend_from_slice(
                b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Annots [7 0 R] >>\nendobj\n",
            );
        } else {
            pdf.extend_from_slice(
                b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R >>\nendobj\n",
            );
        }

        // 4: Page 2
        offsets.insert(4, pdf.len());
        if with_existing_annots {
            pdf.extend_from_slice(
                b"4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Annots 8 0 R >>\nendobj\n",
            );
        } else {
            pdf.extend_from_slice(
                b"4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R >>\nendobj\n",
            );
        }

        // 5 & 6: Minimal content streams
        offsets.insert(5, pdf.len());
        pdf.extend_from_slice(b"5 0 obj\n<< /Length 0 >>\nstream\n\nendstream\nendobj\n");
        offsets.insert(6, pdf.len());
        pdf.extend_from_slice(b"6 0 obj\n<< /Length 0 >>\nstream\n\nendstream\nendobj\n");

        if with_existing_annots {
            // 7: Existing link annot on page 1
            offsets.insert(7, pdf.len());
            pdf.extend_from_slice(
                b"7 0 obj\n<< /Type /Annot /Subtype /Link /Rect [10 10 50 20] >>\nendobj\n",
            );
            // 8: Indirect /Annots array for page 2
            offsets.insert(8, pdf.len());
            pdf.extend_from_slice(b"8 0 obj\n[9 0 R]\nendobj\n");
            // 9: Existing link annot on page 2
            offsets.insert(9, pdf.len());
            pdf.extend_from_slice(
                b"9 0 obj\n<< /Type /Annot /Subtype /Link /Rect [20 20 60 30] >>\nendobj\n",
            );
        }

        let size = offsets.keys().copied().max().unwrap_or(0) + 1;
        let xref_offset = pdf.len();
        let _ = writeln!(out_str_sink(&mut pdf), "xref\n0 {size}");
        pdf.extend_from_slice(b"0000000000 65535 f \n");
        for obj in 1..size {
            let off = offsets[&obj];
            let _ = writeln!(out_str_sink(&mut pdf), "{off:010} 00000 n ");
        }
        let _ = write!(
            out_str_sink(&mut pdf),
            "trailer\n<< /Size {size} /Root 1 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n"
        );

        (pdf, xref_offset)
    }

    /// Builds a PDF 1.5 document where `/Pages` and `/Page` objects live inside a
    /// FlateDecode `/Type /ObjStm` stream and the cross-reference table is a
    /// PNG-Up-predicted (`/Predictor 12`) `/Type /XRef` stream.
    fn build_pdf15_objstm_xref_stream() -> (Vec<u8>, usize) {
        let mut pdf = Vec::new();
        pdf.extend_from_slice(b"%PDF-1.5\n%\xE2\xE3\xCF\xD3\n");

        // Object 1: Catalog (direct)
        let off_1 = pdf.len();
        pdf.extend_from_slice(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

        // Objects 2 (/Pages), 3 (Page 1), 4 (Page 2) packed inside Object 5 (/ObjStm)
        let obj2 = b"<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>";
        let obj3 = b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>";
        let obj4 = b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>";

        let rel2 = 0usize;
        let rel3 = obj2.len() + 1;
        let rel4 = rel3 + obj3.len() + 1;
        let header = format!("2 {rel2} 3 {rel3} 4 {rel4}\n");
        let first = header.len();

        let mut objstm_plain = Vec::new();
        objstm_plain.extend_from_slice(header.as_bytes());
        objstm_plain.extend_from_slice(obj2);
        objstm_plain.push(b'\n');
        objstm_plain.extend_from_slice(obj3);
        objstm_plain.push(b'\n');
        objstm_plain.extend_from_slice(obj4);

        let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&objstm_plain).expect("zlib write");
        let objstm_compressed = enc.finish().expect("zlib finish");

        let off_5 = pdf.len();
        let _ = write!(
            out_str_sink(&mut pdf),
            "5 0 obj\n<< /Type /ObjStm /N 3 /First {first} /Length {} /Filter /FlateDecode >>\nstream\n",
            objstm_compressed.len()
        );
        pdf.extend_from_slice(&objstm_compressed);
        pdf.extend_from_slice(b"\nendstream\nendobj\n");

        // Object 6: /Type /XRef stream with /W [1 2 2] and PNG Up predictor (/Predictor 12)
        let off_6 = pdf.len();
        // Entries for objects 0..=6:
        // 0: type=0, f2=0, f3=65535
        // 1: type=1, f2=off_1, f3=0
        // 2: type=2, f2=5, f3=0
        // 3: type=2, f2=5, f3=1
        // 4: type=2, f2=5, f3=2
        // 5: type=1, f2=off_5, f3=0
        // 6: type=1, f2=off_6, f3=0
        let raw_rows: [[u8; 5]; 7] = [
            [0, 0, 0, 0xFF, 0xFF],
            [1, (off_1 >> 8) as u8, off_1 as u8, 0, 0],
            [2, 0, 5, 0, 0],
            [2, 0, 5, 0, 1],
            [2, 0, 5, 0, 2],
            [1, (off_5 >> 8) as u8, off_5 as u8, 0, 0],
            [1, (off_6 >> 8) as u8, off_6 as u8, 0, 0],
        ];

        // Encode with PNG Up filter (filter byte = 2 per row)
        let mut predicted = Vec::with_capacity(7 * 6);
        let mut prev = [0u8; 5];
        for row in &raw_rows {
            predicted.push(2u8); // Up filter
            for i in 0..5 {
                predicted.push(row[i].wrapping_sub(prev[i]));
            }
            prev = *row;
        }

        let mut xref_enc = ZlibEncoder::new(Vec::new(), Compression::default());
        xref_enc.write_all(&predicted).expect("xref zlib write");
        let xref_compressed = xref_enc.finish().expect("xref zlib finish");

        let _ = write!(
            out_str_sink(&mut pdf),
            "6 0 obj\n<< /Type /XRef /Size 7 /Root 1 0 R /W [1 2 2] /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 5 >> /Length {} >>\nstream\n",
            xref_compressed.len()
        );
        pdf.extend_from_slice(&xref_compressed);
        pdf.extend_from_slice(b"\nendstream\nendobj\n");
        let _ = write!(out_str_sink(&mut pdf), "startxref\n{off_6}\n%%EOF\n");

        (pdf, off_6)
    }

    fn sample_annot(
        id: i64,
        page: i64,
        kind: &str,
        color: &str,
        rects: Vec<Rect>,
        quote: &str,
        comment: &str,
    ) -> Annotation {
        Annotation {
            id,
            item_id: 1,
            page,
            kind: kind.to_string(),
            color: color.to_string(),
            rects,
            quote: quote.to_string(),
            comment: comment.to_string(),
            created_at: "2026-01-01T00:00:00Z".to_string(),
        }
    }

    #[test]
    fn embed_empty_annotations_returns_exact_copy() {
        let (src, _) = build_two_page_classic_pdf(false);
        let (out, written, pages) =
            embed_annotations_in_pdf(&src, &[]).expect("empty embed should succeed");
        assert_eq!(written, 0);
        assert_eq!(pages, 0);
        assert_eq!(out, src);
    }

    #[test]
    fn embed_highlight_note_area_and_unicode_on_two_page_pdf() {
        let (src, orig_xref) = build_two_page_classic_pdf(false);

        let annots = vec![
            sample_annot(
                1,
                1,
                "highlight",
                "yellow",
                vec![
                    Rect { x1: 72.0, y1: 700.0, x2: 250.5, y2: 714.0 },
                    Rect { x1: 72.0, y1: 684.0, x2: 180.0, y2: 698.0 },
                ],
                "Attention is all you need",
                "Key claim (see §2) \\ line1\nline2",
            ),
            sample_annot(
                2,
                1,
                "note",
                "blue",
                vec![Rect { x1: 300.0, y1: 600.0, x2: 300.0, y2: 600.0 }],
                "",
                "Verify α ≤ β — résumé 🚀",
            ),
            sample_annot(
                3,
                2,
                "area",
                "pink",
                vec![Rect { x1: 50.0, y1: 400.0, x2: 320.0, y2: 550.0 }],
                "Figure 3 ablation",
                "",
            ),
            // Out-of-bounds page should be skipped cleanly.
            sample_annot(
                4,
                99,
                "highlight",
                "green",
                vec![Rect { x1: 10.0, y1: 10.0, x2: 20.0, y2: 20.0 }],
                "ignored",
                "",
            ),
        ];

        let (out, written, pages) =
            embed_annotations_in_pdf(&src, &annots).expect("embed should succeed");

        assert_eq!(written, 3);
        assert_eq!(pages, 2);

        // 1. Original bytes prefix is 100% untouched.
        assert!(out.starts_with(&src));

        let appended = String::from_utf8_lossy(&out[src.len()..]);

        // 2. Verify all three annotation subtypes and attributes.
        assert!(appended.contains("/Subtype /Highlight"), "missing Highlight");
        assert!(
            appended.contains("/QuadPoints [72 714 250.5 714 72 700 250.5 700 72 698 180 698 72 684 180 684]"),
            "QuadPoints mismatch:\n{appended}"
        );
        assert!(appended.contains("/CA 0.45"));
        assert!(appended.contains("/Subtype /Text /Name /Comment"));
        assert!(appended.contains("/Subtype /Square"));
        assert!(appended.contains("/BS << /W 1.5 >>"));
        assert!(appended.contains("/T (PreReviseResearch)"));

        // 3. ASCII escaping for (, ), \, newline.
        assert!(
            appended.contains("/Contents (Key claim \\(see §2\\)")
                || appended.contains("/Contents <FEFF"),
            "Contents encoding unexpected"
        );
        // Note: `§` is non-ASCII (U+00A7), so check explicit ASCII escaping separately too!
        assert_eq!(
            encode_pdf_string("a (b) \\ c\nd"),
            "(a \\(b\\) \\\\ c\\nd)"
        );

        // 4. UTF-16BE BOM hex encoding for Unicode (α = 03B1, 🚀 = D83D DE80).
        let expected_unicode = encode_pdf_string("Verify α ≤ β — résumé 🚀");
        assert!(expected_unicode.starts_with("<FEFF"));
        assert!(expected_unicode.contains("03B1")); // α
        assert!(expected_unicode.contains("D83DDE80")); // 🚀
        assert!(appended.contains(&format!("/Contents {expected_unicode}")));

        // 5. Area fell back to quote when comment is empty.
        assert!(appended.contains("/Contents (Figure 3 ablation)"));

        // 6. Verify /Prev points to original startxref.
        assert!(appended.contains(&format!("/Prev {orig_xref}")));

        // 7. Verify the new startxref and every byte offset in the appended xref table!
        let new_xref_offset = find_last_startxref(&out).expect("new startxref");
        assert!(new_xref_offset > src.len());
        assert!(out[new_xref_offset..].starts_with(b"xref\n"));

        verify_appended_xref_offsets(&out, new_xref_offset);

        // 8. Verify our own parser can re-parse the updated PDF cleanly.
        let mut reparsed = PdfIndex::parse(&out).expect("reparse updated PDF");
        let reparsed_pages = reparsed.collect_pages().expect("reparse pages");
        assert_eq!(reparsed_pages.len(), 2);
        assert!(String::from_utf8_lossy(&reparsed_pages[0].dict_bytes).contains("/Annots ["));
        assert!(String::from_utf8_lossy(&reparsed_pages[1].dict_bytes).contains("/Annots ["));
    }

    #[test]
    fn embed_preserves_existing_inline_and_indirect_annots() {
        let (src, _) = build_two_page_classic_pdf(true);
        let annots = vec![
            sample_annot(
                1,
                1,
                "highlight",
                "green",
                vec![Rect { x1: 10.0, y1: 100.0, x2: 110.0, y2: 112.0 }],
                "p1 quote",
                "",
            ),
            sample_annot(
                2,
                2,
                "note",
                "purple",
                vec![Rect { x1: 20.0, y1: 200.0, x2: 40.0, y2: 220.0 }],
                "",
                "p2 note",
            ),
        ];

        let (out, written, pages) =
            embed_annotations_in_pdf(&src, &annots).expect("embed with existing annots");
        assert_eq!(written, 2);
        assert_eq!(pages, 2);
        assert!(out.starts_with(&src));

        let mut reparsed = PdfIndex::parse(&out).expect("reparse");
        let reparsed_pages = reparsed.collect_pages().expect("pages");
        let p1_dict = String::from_utf8_lossy(&reparsed_pages[0].dict_bytes);
        let p2_dict = String::from_utf8_lossy(&reparsed_pages[1].dict_bytes);

        // Existing inline `7 0 R` on page 1 AND resolved indirect `9 0 R` on page 2 must survive.
        assert!(p1_dict.contains("7 0 R"), "lost inline annot on p1: {p1_dict}");
        assert!(p1_dict.contains("10 0 R"), "missing new annot on p1: {p1_dict}");
        assert!(p2_dict.contains("9 0 R"), "lost indirect annot on p2: {p2_dict}");
        assert!(p2_dict.contains("11 0 R"), "missing new annot on p2: {p2_dict}");
    }

    #[test]
    fn embed_with_xref_stream_and_objstm_decompression() {
        let (src, orig_xref_stm_offset) = build_pdf15_objstm_xref_stream();
        let annots = vec![
            sample_annot(
                1,
                1,
                "highlight",
                "yellow",
                vec![Rect { x1: 80.0, y1: 500.0, x2: 220.0, y2: 515.0 }],
                "Compressed ObjStm page 1",
                "Works on arXiv PDFs",
            ),
            sample_annot(
                2,
                2,
                "area",
                "blue",
                vec![Rect { x1: 40.0, y1: 300.0, x2: 240.0, y2: 450.0 }],
                "",
                "Diagram region",
            ),
        ];

        let (out, written, pages) =
            embed_annotations_in_pdf(&src, &annots).expect("ObjStm PDF embed should succeed");

        assert_eq!(written, 2);
        assert_eq!(pages, 2);
        assert!(out.starts_with(&src));

        let appended = String::from_utf8_lossy(&out[src.len()..]);
        assert!(appended.contains(&format!("/Prev {orig_xref_stm_offset}")));
        assert!(appended.contains("/Subtype /Highlight"));
        assert!(appended.contains("/Subtype /Square"));

        let new_xref_offset = find_last_startxref(&out).expect("new startxref");
        verify_appended_xref_offsets(&out, new_xref_offset);

        // Re-parsing must see both updated pages cleanly.
        let mut reparsed = PdfIndex::parse(&out).expect("reparse ObjStm-derived PDF");
        let reparsed_pages = reparsed.collect_pages().expect("reparse pages");
        assert_eq!(reparsed_pages.len(), 2);
        assert!(String::from_utf8_lossy(&reparsed_pages[0].dict_bytes).contains("/Annots ["));
        assert!(String::from_utf8_lossy(&reparsed_pages[1].dict_bytes).contains("/Annots ["));
    }

    #[test]
    fn multi_round_incremental_embed_preserves_previous_annotations() {
        let (src, _) = build_two_page_classic_pdf(false);
        let round1_annots = vec![sample_annot(
            1,
            1,
            "highlight",
            "yellow",
            vec![Rect { x1: 50.0, y1: 700.0, x2: 200.0, y2: 712.0 }],
            "First pass",
            "",
        )];
        let (round1_pdf, w1, p1) =
            embed_annotations_in_pdf(&src, &round1_annots).expect("round 1");
        assert_eq!((w1, p1), (1, 1));

        let round2_annots = vec![sample_annot(
            2,
            1,
            "note",
            "pink",
            vec![Rect { x1: 210.0, y1: 700.0, x2: 230.0, y2: 720.0 }],
            "",
            "Second pass",
        )];
        let (round2_pdf, w2, p2) =
            embed_annotations_in_pdf(&round1_pdf, &round2_annots).expect("round 2");
        assert_eq!((w2, p2), (1, 1));
        assert!(round2_pdf.starts_with(&round1_pdf));

        let mut reparsed = PdfIndex::parse(&round2_pdf).expect("reparse round 2");
        let pages = reparsed.collect_pages().expect("pages");
        let p1_dict = String::from_utf8_lossy(&pages[0].dict_bytes);
        assert!(p1_dict.contains("7 0 R"), "missing round 1 annot: {p1_dict}");
        assert!(p1_dict.contains("8 0 R"), "missing round 2 annot: {p1_dict}");
    }

    #[test]
    fn export_annotated_pdf_writes_file_and_metadata() {
        let dir = tempfile::tempdir().expect("tempdir");
        let src_path = dir.path().join("paper.pdf");
        let dest_path = dir.path().join("exports").join("paper-annotated.pdf");

        let (src, _) = build_two_page_classic_pdf(false);
        std::fs::write(&src_path, &src).expect("write src");

        let annots = vec![sample_annot(
            1,
            1,
            "highlight",
            "yellow",
            vec![Rect { x1: 72.0, y1: 700.0, x2: 200.0, y2: 714.0 }],
            "Quoted sentence",
            "",
        )];

        let res = export_annotated_pdf(&src_path, &dest_path, &annots)
            .expect("export_annotated_pdf should succeed");

        assert_eq!(res.annotations_written, 1);
        assert_eq!(res.pages_updated, 1);
        assert_eq!(res.out_path, dest_path.to_string_lossy());

        let written = std::fs::read(&dest_path).expect("read dest");
        assert_eq!(res.bytes_written, written.len() as u64);
        assert!(written.starts_with(&src));
    }

    #[test]
    fn embed_rejects_encrypted_pdf_cleanly() {
        let (src, _) = build_two_page_classic_pdf(false);
        let needle = b"/Root 1 0 R";
        let pos = find_subslice(&src, needle).expect("/Root in trailer");
        let mut encrypted = Vec::with_capacity(src.len() + 20);
        encrypted.extend_from_slice(&src[..pos + needle.len()]);
        encrypted.extend_from_slice(b" /Encrypt 99 0 R");
        encrypted.extend_from_slice(&src[pos + needle.len()..]);
        let annots = vec![sample_annot(
            1,
            1,
            "highlight",
            "yellow",
            vec![Rect { x1: 72.0, y1: 700.0, x2: 200.0, y2: 714.0 }],
            "Encrypted test",
            "",
        )];
        let err = embed_annotations_in_pdf(&encrypted, &annots).unwrap_err();
        assert!(err.to_string().to_lowercase().contains("encrypted"), "{err}");
    }

    /// Parses every subsection in the appended `xref` table or `/Type /XRef` stream at
    /// `xref_offset` and verifies that every entry points to the exact `N G obj` header.
    fn verify_appended_xref_offsets(pdf: &[u8], xref_offset: usize) {
        let mut p = PdfParser::new_at(pdf, xref_offset);
        if p.starts_with(b"xref") {
            p.pos += 4;
            p.skip_ws_and_comments();

            let mut verified = 0usize;
            while !p.starts_with(b"trailer") {
                let first = p.read_u32().expect("subsection first");
                let count = p.read_u32().expect("subsection count");
                p.skip_ws_and_comments();
                for i in 0..count {
                    let entry_start = p.pos;
                    let expected_obj = first + i;
                    let off = p.read_usize().expect("entry offset");
                    let gen = p.read_u16().expect("entry gen");
                    p.skip_ws_and_comments();
                    assert_eq!(p.peek(), Some(b'n'));
                    p.pos += 1;
                    // Verify exact 20-byte ISO 32000-1 xref entry (`nnnnnnnnnn ggggg n \n`).
                    assert_eq!(
                        &pdf[entry_start + 18..entry_start + 20],
                        b" \n",
                        "xref entry must be 20 bytes ending in SP+LF"
                    );
                    p.pos = entry_start + 20;

                    let expected_hdr = format!("{expected_obj} {gen} obj");
                    assert!(
                        pdf[off..].starts_with(expected_hdr.as_bytes()),
                        "xref offset {off} did not point to `{expected_hdr}` (found `{}`)",
                        String::from_utf8_lossy(&pdf[off..(off + 24).min(pdf.len())])
                    );
                    verified += 1;
                }
                p.skip_ws_and_comments();
            }
            assert!(verified > 0, "expected at least one xref entry");
        } else {
            let (xref_obj, _) = p.parse_indirect_obj_header().expect("xref stream obj header");
            let dict = p.parse_value().expect("xref stream dict");
            assert_eq!(dict.dict_get("Type").and_then(PdfVal::as_name), Some("XRef"));
            let idx = dict
                .dict_get("Index")
                .and_then(PdfVal::as_array)
                .expect("xref stream /Index");
            let len = dict
                .dict_get("Length")
                .and_then(PdfVal::as_usize)
                .expect("xref stream /Length");
            p.skip_ws_and_comments();
            assert!(p.starts_with(b"stream\n"));
            let stream = &pdf[p.pos + 7..p.pos + 7 + len];
            let mut cursor = 0usize;
            let mut verified = 0usize;
            let mut saw_self = false;
            let mut k = 0usize;
            while k + 1 < idx.len() {
                let first = idx[k].as_u32().expect("index first");
                let count = idx[k + 1].as_u32().expect("index count");
                k += 2;
                for i in 0..count {
                    let entry = &stream[cursor..cursor + 11];
                    cursor += 11;
                    assert_eq!(entry[0], 1, "expected type-1 uncompressed xref entry");
                    let off = read_be_uint(&entry[1..9]) as usize;
                    let gen = read_be_uint(&entry[9..11]) as u16;
                    let expected_obj = first + i;
                    if expected_obj == xref_obj {
                        assert_eq!(off, xref_offset);
                        saw_self = true;
                    }
                    let expected_hdr = format!("{expected_obj} {gen} obj");
                    assert!(
                        pdf[off..].starts_with(expected_hdr.as_bytes()),
                        "xref stream offset {off} did not point to `{expected_hdr}`"
                    );
                    verified += 1;
                }
            }
            assert_eq!(cursor, stream.len());
            assert!(saw_self, "XRef stream must index itself");
            assert!(verified > 0, "expected at least one xref stream entry");
        }
    }
}
