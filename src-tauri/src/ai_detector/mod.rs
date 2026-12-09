//! Offline, low-spec Hybrid AI Detector (Pure Rust).
//!
//! Combines:
//! - Branch A: Sparse sublinear TF-IDF over word 1–2-grams and character 3–5-grams
//! - Branch B: Standardized 8-family stylometric vector (sentence-length distribution,
//!   vocabulary diversity, function-word distribution, repeated phrase patterns,
//!   paragraph consistency, punctuation distribution, char/word n-gram entropy,
//!   and intra-document writing-style drift)
//! - Fusion: Calibrated L2-regularized Logistic Regression with exact per-feature
//!   linear attributions (`w_i * x_i`) for explainable passage highlighting.

use once_cell::sync::Lazy;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

const MODEL_JSON: &str = include_str!("model.json");
const MIN_WORDS: usize = 80;
const DISCLAIMER: &str =
    "Offline TF-IDF + stylometry estimate — highlights AI-like writing patterns, not definitive proof.";

#[derive(Debug, Deserialize)]
struct NgramWeight {
    idf: f64,
    weight: f64,
}

#[derive(Debug, Deserialize)]
struct StyleStat {
    mean: f64,
    std: f64,
    weight: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HybridModel {
    version: String,
    bias: f64,
    tfidf_scale: f64,
    drift_weight: f64,
    word_ngrams: HashMap<String, NgramWeight>,
    char_ngrams: HashMap<String, NgramWeight>,
    stylometry: HashMap<String, StyleStat>,
}

static MODEL: Lazy<HybridModel> =
    Lazy::new(|| serde_json::from_str(MODEL_JSON).expect("valid embedded ai_detector/model.json"));

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSignalBreakdown {
    pub key: String,
    pub label: String,
    pub score: i64,
    pub weight: f64,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiNgramHit {
    pub term: String,
    pub weight: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiFlaggedSpan {
    pub file: Option<String>,
    pub start_line: Option<u32>,
    pub end_line: Option<u32>,
    pub start_offset: usize,
    pub end_offset: usize,
    pub excerpt: String,
    pub score: i64,
    pub confidence: String, // moderate | high
    pub reasons: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiReport {
    pub overall_score: Option<i64>,
    pub band: String, // insufficient | low | moderate | high
    pub word_count: usize,
    pub scanned_at: String,
    pub model_version: String,
    pub disclaimer: String,
    pub signals: Vec<AiSignalBreakdown>,
    pub top_ngrams: Vec<AiNgramHit>,
    pub spans: Vec<AiFlaggedSpan>,
}

/// A prose paragraph/block mapped back to its source file and line/byte coordinates.
#[derive(Debug, Clone)]
pub struct TextBlock {
    pub file: Option<String>,
    pub start_line: Option<u32>,
    pub end_line: Option<u32>,
    pub start_offset: usize,
    pub end_offset: usize,
    pub text: String,
}

// ---------- LaTeX & PDF prose extraction ----------

static SKIP_ENV_START: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\\begin\{(equation\*?|align\*?|gather\*?|multline\*?|tabular\*?|tabularx|longtable|tikzpicture|lstlisting|verbatim|minted|thebibliography|array|matrix|bmatrix|pmatrix)\}")
        .unwrap()
});
static SKIP_ENV_END: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\\end\{(equation\*?|align\*?|gather\*?|multline\*?|tabular\*?|tabularx|longtable|tikzpicture|lstlisting|verbatim|minted|thebibliography|array|matrix|bmatrix|pmatrix)\}")
        .unwrap()
});
static LATEX_CMD_ARG_DROP: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\\(?:[a-zA-Z]*cite[a-zA-Z]*|nocite|ref|eqref|autoref|cref|Cref|label|includegraphics|bibliography|bibliographystyle|addbibresource|input|include|usepackage|documentclass|pagestyle|thispagestyle|vspace|hspace|setlength|newcommand|renewcommand)\*?(?:\[[^\]]*\])?\{[^}]*\}")
        .unwrap()
});
static LATEX_WRAP_CMD: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\\(?:textbf|textit|emph|underline|texttt|textsc|textrm|textsf|section|subsection|subsubsection|paragraph|caption|title|footnote)\*?\{([^}]*)\}")
        .unwrap()
});
static INLINE_MATH_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\$[^$\n]+\$").unwrap());
static DISPLAY_MATH_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\\\[[^\]]*\\\]|\$\$[^$]*\$\$").unwrap());
static BARE_CMD_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?").unwrap());
static LINE_COMMENT_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(^|[^\\])%.*$").unwrap());

fn clean_latex_line(raw: &str) -> String {
    let no_comment = LINE_COMMENT_RE.replace(raw, "$1");
    let no_display = DISPLAY_MATH_RE.replace_all(&no_comment, " ");
    let no_inline = INLINE_MATH_RE.replace_all(&no_display, " ");
    let no_drop = LATEX_CMD_ARG_DROP.replace_all(&no_inline, " ");
    let unwrapped = LATEX_WRAP_CMD.replace_all(&no_drop, " $1 ");
    let no_cmds = BARE_CMD_RE.replace_all(&unwrapped, " ");
    no_cmds
        .replace(['{', '}', '~'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Extract prose paragraphs from a LaTeX source file with exact 1-based line numbers
/// and character offsets so the editor can highlight suspected passages directly.
pub fn extract_latex_paragraphs(file: &str, raw: &str) -> Vec<TextBlock> {
    let has_doc = raw.contains("\\begin{document}");
    let mut in_doc = !has_doc;
    let mut skip_depth: usize = 0;

    let mut blocks = Vec::new();
    let mut cur_lines: Vec<String> = Vec::new();
    let mut cur_start_line: u32 = 1;
    let mut cur_end_line: u32 = 1;
    let mut cur_start_off: usize = 0;
    let mut cur_end_off: usize = 0;

    let mut offset: usize = 0;
    for (idx, line) in raw.split_inclusive('\n').enumerate() {
        let line_no = (idx + 1) as u32;
        let line_len = line.len();
        let trimmed = line.trim();

        if !in_doc {
            if trimmed.contains("\\begin{document}") {
                in_doc = true;
            }
            offset += line_len;
            continue;
        }
        if trimmed.contains("\\end{document}") {
            break;
        }
        if SKIP_ENV_START.is_match(trimmed) {
            flush_block(
                file,
                &mut blocks,
                &mut cur_lines,
                cur_start_line,
                cur_end_line,
                cur_start_off,
                cur_end_off,
            );
            skip_depth += 1;
            offset += line_len;
            continue;
        }
        if SKIP_ENV_END.is_match(trimmed) {
            skip_depth = skip_depth.saturating_sub(1);
            offset += line_len;
            continue;
        }
        if skip_depth > 0 {
            offset += line_len;
            continue;
        }
        if trimmed.is_empty()
            || trimmed.starts_with("\\section")
            || trimmed.starts_with("\\subsection")
            || trimmed.starts_with("\\subsubsection")
        {
            flush_block(
                file,
                &mut blocks,
                &mut cur_lines,
                cur_start_line,
                cur_end_line,
                cur_start_off,
                cur_end_off,
            );
            offset += line_len;
            continue;
        }

        let cleaned = clean_latex_line(trimmed);
        if cleaned.is_empty() {
            offset += line_len;
            continue;
        }
        if cur_lines.is_empty() {
            cur_start_line = line_no;
            cur_start_off = offset;
        }
        cur_end_line = line_no;
        cur_end_off = offset + line_len;
        cur_lines.push(cleaned);
        offset += line_len;
    }

    flush_block(
        file,
        &mut blocks,
        &mut cur_lines,
        cur_start_line,
        cur_end_line,
        cur_start_off,
        cur_end_off,
    );
    blocks
}

fn flush_block(
    file: &str,
    out: &mut Vec<TextBlock>,
    cur_lines: &mut Vec<String>,
    start_line: u32,
    end_line: u32,
    start_offset: usize,
    end_offset: usize,
) {
    if cur_lines.is_empty() {
        return;
    }
    let text = cur_lines.join(" ");
    cur_lines.clear();
    if tokenize_words(&text).len() >= 18 {
        out.push(TextBlock {
            file: Some(file.to_string()),
            start_line: Some(start_line),
            end_line: Some(end_line),
            start_offset,
            end_offset,
            text,
        });
    }
}

/// Segment extracted PDF plain text into prose chunks (stripping trailing References section).
pub fn extract_pdf_paragraphs(raw: &str) -> Vec<TextBlock> {
    let body = strip_references_tail(raw);
    let mut blocks = Vec::new();
    let mut acc = String::new();
    let mut start_off = 0usize;
    let mut cur_off = 0usize;

    for para in body.split("\n\n") {
        let norm = para.split_whitespace().collect::<Vec<_>>().join(" ");
        let words = tokenize_words(&norm).len();
        if words >= 25 {
            if !acc.is_empty() {
                blocks.push(TextBlock {
                    file: None,
                    start_line: None,
                    end_line: None,
                    start_offset: start_off,
                    end_offset: cur_off,
                    text: std::mem::take(&mut acc),
                });
            }
            blocks.push(TextBlock {
                file: None,
                start_line: None,
                end_line: None,
                start_offset: cur_off,
                end_offset: cur_off + para.len(),
                text: norm,
            });
            start_off = cur_off + para.len() + 2;
        } else if words >= 6 {
            if acc.is_empty() {
                start_off = cur_off;
            } else {
                acc.push(' ');
            }
            acc.push_str(&norm);
            if count_words(&acc) >= 65 {
                blocks.push(TextBlock {
                    file: None,
                    start_line: None,
                    end_line: None,
                    start_offset: start_off,
                    end_offset: cur_off + para.len(),
                    text: std::mem::take(&mut acc),
                });
            }
        }
        cur_off += para.len() + 2;
    }
    if count_words(&acc) >= 25 {
        blocks.push(TextBlock {
            file: None,
            start_line: None,
            end_line: None,
            start_offset: start_off,
            end_offset: cur_off,
            text: acc,
        });
    }

    // Fallback when pdf.js fulltext has single newlines instead of blank-line breaks.
    if blocks.is_empty() {
        let sents = split_sentences(&body);
        let mut chunk = String::new();
        let mut chunk_words = 0usize;
        let mut chunk_start = 0usize;
        for s in sents {
            if !chunk.is_empty() {
                chunk.push(' ');
            }
            chunk_words += count_words(&s);
            chunk.push_str(&s);
            if chunk_words >= 75 {
                let len = chunk.len();
                blocks.push(TextBlock {
                    file: None,
                    start_line: None,
                    end_line: None,
                    start_offset: chunk_start,
                    end_offset: chunk_start + len,
                    text: std::mem::take(&mut chunk),
                });
                chunk_words = 0;
                chunk_start += len + 1;
            }
        }
        if chunk_words >= 25 {
            let len = chunk.len();
            blocks.push(TextBlock {
                file: None,
                start_line: None,
                end_line: None,
                start_offset: chunk_start,
                end_offset: chunk_start + len,
                text: chunk,
            });
        }
    }
    blocks
}

static REF_HEADING_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?im)^\s*(?:references|bibliography)\s*$").unwrap());

fn strip_references_tail(text: &str) -> String {
    let min_pos = text.len() / 2;
    for m in REF_HEADING_RE.find_iter(text) {
        if m.start() >= min_pos {
            return text[..m.start()].to_string();
        }
    }
    text.to_string()
}

/// Scan all `.tex` files in a project folder and run the offline hybrid AI detector.
pub fn analyze_project_dir(root: &Path, main_file: &str) -> AiReport {
    let mut blocks = Vec::new();
    let main_norm = main_file.replace('\\', "/");
    let main_abs = root.join(&main_norm);
    if let Ok(raw) = fs::read_to_string(&main_abs) {
        blocks.extend(extract_latex_paragraphs(&main_norm, &raw));
    }
    fn walk(root: &Path, dir: &Path, skip_main: &str, out: &mut Vec<TextBlock>) {
        let Ok(rd) = fs::read_dir(dir) else { return };
        let mut entries: Vec<_> = rd.flatten().collect();
        entries.sort_by_key(fs::DirEntry::file_name);
        for entry in entries {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || (dir == root && (name == "build" || name == "reviews")) {
                continue;
            }
            let p = entry.path();
            if p.is_dir() {
                walk(root, &p, skip_main, out);
            } else if p.extension().is_some_and(|e| e == "tex") {
                let rel = crate::projects::rel_path(root, &p);
                if rel == skip_main {
                    continue;
                }
                if let Ok(raw) = fs::read_to_string(&p) {
                    out.extend(extract_latex_paragraphs(&rel, &raw));
                }
            }
        }
    }
    walk(root, root, &main_norm, &mut blocks);
    analyze_blocks(&blocks)
}

/// Analyze extracted plain text from a Library PDF item.
pub fn analyze_plain_text(text: &str) -> AiReport {
    let blocks = extract_pdf_paragraphs(text);
    analyze_blocks(&blocks)
}

// ---------- Tokenization & 8-family stylometric extraction ----------

const FUNCTION_WORDS: &[&str] = &[
    "the", "of", "and", "to", "in", "a", "is", "that", "for", "it", "as", "was", "with", "on",
    "by", "be", "are", "this", "from", "or", "an", "at", "which", "but", "not", "we", "can",
    "has", "have", "were", "their", "also", "these", "more", "such", "may", "however", "thus",
    "therefore", "moreover", "furthermore", "additionally", "consequently", "nonetheless",
    "notably", "while", "although", "whereas", "between", "through", "into", "over", "under",
    "within", "across", "both", "each", "other", "than", "only",
];

const AI_DISCOURSE: &[&str] = &[
    "furthermore",
    "moreover",
    "additionally",
    "consequently",
    "nonetheless",
    "notably",
    "overall",
    "ultimately",
    "crucially",
    "importantly",
    "significantly",
    "essentially",
];

fn count_words(text: &str) -> usize {
    text.split(|c: char| !c.is_alphanumeric() && c != '\'' && c != '-')
        .map(|w| w.trim_matches(['\'', '-']))
        .filter(|w| w.chars().any(char::is_alphabetic))
        .count()
}

fn ends_with_ascii_ci(s: &str, suffix: &str) -> bool {
    let sb = s.as_bytes();
    let su = suffix.as_bytes();
    sb.len() >= su.len() && sb[sb.len() - su.len()..].eq_ignore_ascii_case(su)
}

fn tokenize_words(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_alphanumeric() && c != '\'' && c != '-')
        .map(|w| w.trim_matches(['\'', '-']).to_lowercase())
        .filter(|w| w.chars().any(char::is_alphabetic))
        .collect()
}

fn split_sentences(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut iter = text.chars().peekable();
    while let Some(ch) = iter.next() {
        cur.push(ch);
        if matches!(ch, '.' | '!' | '?') {
            let next_ok = iter.peek().is_none_or(|c| c.is_whitespace());
            let trimmed = cur.trim();
            // Avoid splitting on common academic abbreviations (e.g., i.e., Fig., Eq., al.).
            let is_abbrev = ["e.g.", "i.e.", "al.", "fig.", "eq.", "sec.", "vs.", "dr.", "prof."]
                .iter()
                .any(|a| ends_with_ascii_ci(trimmed, a));
            if next_ok && !is_abbrev && count_words(trimmed) >= 3 {
                out.push(trimmed.to_string());
                cur.clear();
            }
        }
    }
    let rem = cur.trim();
    if count_words(rem) >= 3 {
        out.push(rem.to_string());
    }
    out
}

#[derive(Debug, Default, Clone)]
struct StyleFeatures {
    sent_cv: f64,
    sent_tail_ratio: f64,
    sent_sweet_spot: f64,
    mattr_50: f64,
    hapax_ratio: f64,
    guiraud_r: f64,
    ai_discourse_rate: f64,
    func_word_entropy: f64,
    trigram_repeat_rate: f64,
    opener_repeat_rate: f64,
    triad_density: f64,
    para_len_cv: f64,
    para_sent_consistency: f64,
    punct_ai_ratio: f64,
    word_bigram_entropy: f64,
    char_trigram_entropy: f64,
}

impl StyleFeatures {
    fn as_named(&self) -> [(&'static str, f64); 16] {
        [
            ("sent_cv", self.sent_cv),
            ("sent_tail_ratio", self.sent_tail_ratio),
            ("sent_sweet_spot", self.sent_sweet_spot),
            ("mattr_50", self.mattr_50),
            ("hapax_ratio", self.hapax_ratio),
            ("guiraud_r", self.guiraud_r),
            ("ai_discourse_rate", self.ai_discourse_rate),
            ("func_word_entropy", self.func_word_entropy),
            ("trigram_repeat_rate", self.trigram_repeat_rate),
            ("opener_repeat_rate", self.opener_repeat_rate),
            ("triad_density", self.triad_density),
            ("para_len_cv", self.para_len_cv),
            ("para_sent_consistency", self.para_sent_consistency),
            ("punct_ai_ratio", self.punct_ai_ratio),
            ("word_bigram_entropy", self.word_bigram_entropy),
            ("char_trigram_entropy", self.char_trigram_entropy),
        ]
    }

    /// Compact 8-dim vector for intra-document cosine style-drift comparison.
    fn drift_vec(&self) -> [f64; 8] {
        [
            self.sent_cv,
            self.sent_sweet_spot,
            self.mattr_50,
            self.ai_discourse_rate * 40.0,
            self.triad_density * 2.0,
            self.punct_ai_ratio * 25.0,
            self.word_bigram_entropy,
            self.char_trigram_entropy,
        ]
    }
}

fn mean_std(xs: &[f64]) -> (f64, f64) {
    if xs.is_empty() {
        return (0.0, 0.0);
    }
    let m = xs.iter().sum::<f64>() / xs.len() as f64;
    let var = xs.iter().map(|x| (x - m).powi(2)).sum::<f64>() / xs.len() as f64;
    (m, var.sqrt())
}

fn shannon_entropy_norm(counts: &HashMap<String, usize>, total: usize) -> f64 {
    if total <= 1 || counts.len() <= 1 {
        return 1.0;
    }
    let t = total as f64;
    let h: f64 = counts
        .values()
        .filter(|&&c| c > 0)
        .map(|&c| {
            let p = c as f64 / t;
            -p * p.ln()
        })
        .sum();
    let max_h = (counts.len() as f64).ln();
    if max_h > 0.0 { (h / max_h).clamp(0.0, 1.0) } else { 1.0 }
}

static TRIAD_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?i)\b[a-z]{3,},\s+[a-z]{3,},?\s+and\s+[a-z]{3,}\b").unwrap());

fn extract_style(text: &str, para_word_counts: &[f64], para_sent_means: &[f64]) -> StyleFeatures {
    let words = tokenize_words(text);
    let n = words.len().max(1);
    let sents = split_sentences(text);

    // 1. Sentence-length distribution
    let sent_lens: Vec<f64> = sents.iter().map(|s| tokenize_words(s).len() as f64).collect();
    let (s_mean, s_std) = mean_std(&sent_lens);
    let sent_cv = if s_mean > 0.0 && sent_lens.len() >= 2 {
        (s_std / s_mean).clamp(0.0, 1.5)
    } else {
        0.44
    };
    let sent_tail_ratio = if !sent_lens.is_empty() {
        sent_lens.iter().filter(|&&l| l <= 9.0 || l >= 32.0).count() as f64 / sent_lens.len() as f64
    } else {
        0.24
    };
    let sent_sweet_spot = if !sent_lens.is_empty() {
        sent_lens.iter().filter(|&&l| (16.0..=26.0).contains(&l)).count() as f64
            / sent_lens.len() as f64
    } else {
        0.45
    };

    // 2. Vocabulary diversity (MATTR-50, Hapax, Guiraud)
    let mut freq: HashMap<&str, usize> = HashMap::new();
    for w in &words {
        *freq.entry(w.as_str()).or_default() += 1;
    }
    let vocab = freq.len().max(1);
    let hapax_ratio = freq.values().filter(|&&c| c == 1).count() as f64 / vocab as f64;
    let guiraud_r = vocab as f64 / (n as f64).sqrt();
    let win = 50usize.min(n);
    let mattr_50 = if n <= win {
        vocab as f64 / n as f64
    } else {
        let mut sum = 0.0;
        let steps = (n - win + 1).min(400);
        let stride = ((n - win) / steps.max(1)).max(1);
        let mut count = 0usize;
        let mut start = 0usize;
        while start + win <= n {
            let uniq: HashSet<&str> = words[start..start + win].iter().map(String::as_str).collect();
            sum += uniq.len() as f64 / win as f64;
            count += 1;
            start += stride;
        }
        if count > 0 { sum / count as f64 } else { 0.74 }
    };

    // 3. Function-word distribution
    let func_set: HashSet<&str> = FUNCTION_WORDS.iter().copied().collect();
    let ai_disc_set: HashSet<&str> = AI_DISCOURSE.iter().copied().collect();
    let mut func_counts: HashMap<String, usize> = HashMap::new();
    let mut func_total = 0usize;
    let mut ai_disc_count = 0usize;
    for w in &words {
        if func_set.contains(w.as_str()) {
            *func_counts.entry(w.clone()).or_default() += 1;
            func_total += 1;
        }
        if ai_disc_set.contains(w.as_str()) {
            ai_disc_count += 1;
        }
    }
    let ai_discourse_rate = ai_disc_count as f64 / n as f64;
    let func_word_entropy = if func_total > 1 {
        let t = func_total as f64;
        func_counts
            .values()
            .map(|&c| {
                let p = c as f64 / t;
                -p * p.ln()
            })
            .sum()
    } else {
        3.65
    };

    // 4. Repeated phrase patterns
    let mut trigrams: HashMap<String, usize> = HashMap::new();
    if words.len() >= 3 {
        for w in words.windows(3) {
            *trigrams.entry(format!("{} {} {}", w[0], w[1], w[2])).or_default() += 1;
        }
    }
    let repeated_tri = trigrams.values().filter(|&&c| c >= 2).map(|&c| c - 1).sum::<usize>();
    let trigram_repeat_rate = if words.len() >= 3 {
        repeated_tri as f64 / (words.len() - 2) as f64
    } else {
        0.0
    };

    let mut openers: HashMap<String, usize> = HashMap::new();
    for s in &sents {
        let sw = tokenize_words(s);
        if let Some(first) = sw.first() {
            *openers.entry(first.clone()).or_default() += 1;
        }
    }
    let dup_openers = openers.values().filter(|&&c| c >= 2).map(|&c| c - 1).sum::<usize>();
    let opener_repeat_rate = if sents.len() >= 2 {
        dup_openers as f64 / sents.len() as f64
    } else {
        0.14
    };
    let triad_hits = TRIAD_RE.find_iter(text).count();
    let triad_density = if !sents.is_empty() {
        triad_hits as f64 / sents.len() as f64
    } else {
        0.0
    };

    // 5. Paragraph consistency
    let para_len_cv = if para_word_counts.len() >= 3 {
        let (pm, ps) = mean_std(para_word_counts);
        if pm > 0.0 { (ps / pm).clamp(0.0, 1.5) } else { 0.42 }
    } else {
        0.42
    };
    let para_sent_consistency = if para_sent_means.len() >= 3 {
        let (pm, ps) = mean_std(para_sent_means);
        if pm > 0.0 { (ps / pm).clamp(0.0, 1.5) } else { 0.22 }
    } else {
        0.22
    };

    // 6. Punctuation distribution (AI-leaning colons/em-dashes vs human parentheticals/semicolons)
    let colons = text.matches(':').count();
    let em_dashes = text.matches('—').count() + text.matches("--").count();
    let parens = text.matches('(').count();
    let semis = text.matches(';').count();
    let punct_ai_ratio =
        ((colons + em_dashes) as f64 - (parens + semis) as f64) / n as f64;

    // 7. Character & word n-gram entropy
    let mut bigrams: HashMap<String, usize> = HashMap::new();
    if words.len() >= 2 {
        for w in words.windows(2) {
            *bigrams.entry(format!("{} {}", w[0], w[1])).or_default() += 1;
        }
    }
    let word_bigram_entropy = shannon_entropy_norm(&bigrams, words.len().saturating_sub(1));

    let lower_chars: Vec<char> = text.to_lowercase().chars().take(6000).collect();
    let mut c3: HashMap<String, usize> = HashMap::new();
    if lower_chars.len() >= 3 {
        for w in lower_chars.windows(3) {
            let s: String = w.iter().collect();
            *c3.entry(s).or_default() += 1;
        }
    }
    let char_trigram_entropy = shannon_entropy_norm(&c3, lower_chars.len().saturating_sub(2));

    StyleFeatures {
        sent_cv,
        sent_tail_ratio,
        sent_sweet_spot,
        mattr_50,
        hapax_ratio,
        guiraud_r,
        ai_discourse_rate,
        func_word_entropy,
        trigram_repeat_rate,
        opener_repeat_rate,
        triad_density,
        para_len_cv,
        para_sent_consistency,
        punct_ai_ratio,
        word_bigram_entropy,
        char_trigram_entropy,
    }
}

/// Branch A: Sparse sublinear TF-IDF dot product over word 1–2-grams and char 3–5-grams.
fn score_tfidf(text: &str, model: &HybridModel) -> (f64, Vec<(String, f64)>) {
    let words = tokenize_words(text);
    let mut tf_word: HashMap<String, usize> = HashMap::new();
    for w in &words {
        if model.word_ngrams.contains_key(w) {
            *tf_word.entry(w.clone()).or_default() += 1;
        }
    }
    let mut ngram_buf = String::with_capacity(48);
    for win in words.windows(2) {
        ngram_buf.clear();
        ngram_buf.push_str(&win[0]);
        ngram_buf.push(' ');
        ngram_buf.push_str(&win[1]);
        if model.word_ngrams.contains_key(&ngram_buf) {
            *tf_word.entry(ngram_buf.clone()).or_default() += 1;
        }
    }
    for win in words.windows(3) {
        ngram_buf.clear();
        ngram_buf.push_str(&win[0]);
        ngram_buf.push(' ');
        ngram_buf.push_str(&win[1]);
        ngram_buf.push(' ');
        ngram_buf.push_str(&win[2]);
        if model.word_ngrams.contains_key(&ngram_buf) {
            *tf_word.entry(ngram_buf.clone()).or_default() += 1;
        }
    }

    let lower = text.to_lowercase();
    let mut tf_char: HashMap<&str, usize> = HashMap::new();
    for key in model.char_ngrams.keys() {
        let count = lower.matches(key.as_str()).count();
        if count > 0 {
            tf_char.insert(key.as_str(), count);
        }
    }

    // L2 norm over matched weighted features (smoothed so short blocks don't explode).
    let mut norm_sq = 16.0_f64;
    let mut raw_terms: Vec<(String, f64, f64)> = Vec::new();
    for (term, count) in tf_word {
        if let Some(nw) = model.word_ngrams.get(&term) {
            let tfidf = (1.0 + (count as f64).ln()) * nw.idf;
            norm_sq += tfidf * tfidf;
            raw_terms.push((term, tfidf, nw.weight));
        }
    }
    for (term, count) in tf_char {
        if let Some(nw) = model.char_ngrams.get(term) {
            let tfidf = (1.0 + (count as f64).ln()) * nw.idf;
            norm_sq += tfidf * tfidf;
            raw_terms.push((term.to_string(), tfidf, nw.weight));
        }
    }
    let norm = norm_sq.sqrt();
    let mut dot = 0.0;
    let mut contribs: Vec<(String, f64)> = Vec::new();
    for (term, tfidf, weight) in raw_terms {
        let c = (tfidf / norm) * weight;
        dot += c;
        contribs.push((term, c));
    }
    contribs.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    (dot * model.tfidf_scale, contribs)
}

fn score_stylometry(sf: &StyleFeatures, model: &HybridModel) -> (f64, HashMap<&'static str, f64>) {
    let mut total = 0.0;
    let mut per_feat = HashMap::new();
    for (name, val) in sf.as_named() {
        if let Some(st) = model.stylometry.get(name) {
            let z = ((val - st.mean) / st.std.max(1e-6)).clamp(-3.0, 3.0);
            let c = z * st.weight;
            total += c;
            per_feat.insert(name, c);
        }
    }
    (total, per_feat)
}

fn cosine_distance(a: &[f64; 8], b: &[f64; 8]) -> f64 {
    let mut dot = 0.0;
    let mut na = 0.0;
    let mut nb = 0.0;
    for (&x, &y) in a.iter().zip(b.iter()) {
        dot += x * y;
        na += x * x;
        nb += y * y;
    }
    if na <= 1e-9 || nb <= 1e-9 {
        return 0.0;
    }
    (1.0 - (dot / (na.sqrt() * nb.sqrt())).clamp(-1.0, 1.0)).clamp(0.0, 1.0)
}

fn sigmoid(z: f64) -> f64 {
    1.0 / (1.0 + (-z).exp())
}

fn family_score(contrib: f64) -> i64 {
    (sigmoid(contrib * 1.35) * 100.0).round().clamp(0.0, 100.0) as i64
}

fn band_for(score: i64) -> &'static str {
    if score >= 56 {
        "high"
    } else if score >= 26 {
        "moderate"
    } else {
        "low"
    }
}

fn make_excerpt(text: &str) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= 220 {
        trimmed.to_string()
    } else {
        let s: String = trimmed.chars().take(217).collect();
        format!("{s}…")
    }
}

/// Core hybrid detector over extracted prose blocks.
pub fn analyze_blocks(blocks: &[TextBlock]) -> AiReport {
    let model = &*MODEL;
    let now = chrono::Utc::now().to_rfc3339();
    let full_text = blocks.iter().map(|b| b.text.as_str()).collect::<Vec<_>>().join("\n\n");
    let total_words = tokenize_words(&full_text).len();

    if total_words < MIN_WORDS {
        return AiReport {
            overall_score: None,
            band: "insufficient".into(),
            word_count: total_words,
            scanned_at: now,
            model_version: model.version.clone(),
            disclaimer: DISCLAIMER.into(),
            signals: vec![],
            top_ngrams: vec![],
            spans: vec![],
        };
    }

    // Per-block stylometry for paragraph consistency + intra-document style drift.
    let mut para_word_counts = Vec::with_capacity(blocks.len());
    let mut para_sent_means = Vec::with_capacity(blocks.len());
    let mut block_styles = Vec::with_capacity(blocks.len());
    for b in blocks {
        let w = tokenize_words(&b.text).len() as f64;
        para_word_counts.push(w);
        let sl: Vec<f64> = split_sentences(&b.text)
            .iter()
            .map(|s| tokenize_words(s).len() as f64)
            .collect();
        let (m, _) = mean_std(&sl);
        if m > 0.0 {
            para_sent_means.push(m);
        }
        block_styles.push(extract_style(&b.text, &[], &[]));
    }

    // Document-wide baseline vector for writing-style consistency (drift).
    let mut doc_vec = [0.0_f64; 8];
    for bs in &block_styles {
        let v = bs.drift_vec();
        for (slot, &val) in doc_vec.iter_mut().zip(v.iter()) {
            *slot += val;
        }
    }
    if !block_styles.is_empty() {
        for x in &mut doc_vec {
            *x /= block_styles.len() as f64;
        }
    }

    let doc_style = extract_style(&full_text, &para_word_counts, &para_sent_means);
    let (doc_tfidf, doc_ngrams) = score_tfidf(&full_text, model);
    let (doc_style_logit, doc_feat_contribs) = score_stylometry(&doc_style, model);

    // Score each paragraph/block individually so we can highlight specific AI-like passages.
    let mut spans: Vec<AiFlaggedSpan> = Vec::new();
    let mut weighted_block_prob = 0.0;
    let mut weight_sum = 0.0;
    let mut max_drift = 0.0_f64;

    for (idx, block) in blocks.iter().enumerate() {
        let b_words = para_word_counts[idx];
        if b_words < 20.0 {
            continue;
        }
        let (b_tfidf, b_ngrams) = score_tfidf(&block.text, model);
        let (b_style_logit, b_contribs) = score_stylometry(&block_styles[idx], model);
        let drift = if blocks.len() >= 3 {
            cosine_distance(&block_styles[idx].drift_vec(), &doc_vec)
        } else {
            0.0
        };
        if drift > max_drift {
            max_drift = drift;
        }
        // Only count style drift as AI-positive when the block already leans AI on TF-IDF/stylometry.
        let drift_boost = if (b_tfidf + b_style_logit) > 0.25 && drift > 0.12 {
            (drift - 0.12) * model.drift_weight * 3.0
        } else {
            0.0
        };

        let logit = model.bias + b_tfidf + b_style_logit + drift_boost;
        let prob = sigmoid(logit);
        weighted_block_prob += prob * b_words;
        weight_sum += b_words;

        let score_pct = (prob * 100.0).round().clamp(0.0, 100.0) as i64;
        if score_pct >= 48 {
            let mut reasons = Vec::new();
            let top_pos_terms: Vec<String> = b_ngrams
                .iter()
                .filter(|(_, c)| *c > 0.12)
                .take(3)
                .map(|(t, _)| format!("“{t}”"))
                .collect();
            if !top_pos_terms.is_empty() {
                reasons.push(format!("AI-leaning phrasing: {}", top_pos_terms.join(", ")));
            }
            if *b_contribs.get("sent_cv").unwrap_or(&0.0) > 0.20 {
                reasons.push("Uniform sentence-length rhythm (low burstiness)".into());
            }
            if *b_contribs.get("ai_discourse_rate").unwrap_or(&0.0) > 0.20 {
                reasons.push("High density of formal transition markers".into());
            }
            if *b_contribs.get("triad_density").unwrap_or(&0.0) > 0.18
                || *b_contribs.get("opener_repeat_rate").unwrap_or(&0.0) > 0.18
            {
                reasons.push("Repetitive structural / list cadence".into());
            }
            if *b_contribs.get("punct_ai_ratio").unwrap_or(&0.0) > 0.18 {
                reasons.push("Colon / em-dash punctuation pattern".into());
            }
            if drift_boost > 0.15 {
                reasons.push("Notable style shift vs. surrounding sections".into());
            }
            if reasons.is_empty() {
                reasons.push("Combined TF-IDF n-gram and stylometric regularity".into());
            }

            spans.push(AiFlaggedSpan {
                file: block.file.clone(),
                start_line: block.start_line,
                end_line: block.end_line,
                start_offset: block.start_offset,
                end_offset: block.end_offset,
                excerpt: make_excerpt(&block.text),
                score: score_pct,
                confidence: if score_pct >= 68 {
                    "high".into()
                } else {
                    "moderate".into()
                },
                reasons,
            });
        }
    }

    let doc_prob = sigmoid(model.bias + doc_tfidf + doc_style_logit);
    let block_avg_prob = if weight_sum > 0.0 {
        weighted_block_prob / weight_sum
    } else {
        doc_prob
    };
    let fused_prob = 0.55 * doc_prob + 0.45 * block_avg_prob;
    let overall = (fused_prob * 100.0).round().clamp(0.0, 100.0) as i64;

    let g = |k: &str| *doc_feat_contribs.get(k).unwrap_or(&0.0);
    let signals = vec![
        AiSignalBreakdown {
            key: "sentence_length".into(),
            label: "Sentence-length distribution".into(),
            score: family_score(g("sent_cv") + g("sent_tail_ratio") + g("sent_sweet_spot")),
            weight: 0.16,
            detail: format!("Burstiness CV {:.2}", doc_style.sent_cv),
        },
        AiSignalBreakdown {
            key: "vocabulary".into(),
            label: "Vocabulary diversity".into(),
            score: family_score(g("mattr_50") + g("hapax_ratio") + g("guiraud_r")),
            weight: 0.12,
            detail: format!("MATTR-50 {:.2}, hapax {:.0}%", doc_style.mattr_50, doc_style.hapax_ratio * 100.0),
        },
        AiSignalBreakdown {
            key: "function_words".into(),
            label: "Function-word distribution".into(),
            score: family_score(g("ai_discourse_rate") + g("func_word_entropy")),
            weight: 0.14,
            detail: format!("Discourse markers {:.1}/1k words", doc_style.ai_discourse_rate * 1000.0),
        },
        AiSignalBreakdown {
            key: "phrase_patterns".into(),
            label: "Repeated phrase patterns".into(),
            score: family_score(g("trigram_repeat_rate") + g("opener_repeat_rate") + g("triad_density")),
            weight: 0.13,
            detail: format!("Opener reuse {:.0}%, triads {:.2}/sent", doc_style.opener_repeat_rate * 100.0, doc_style.triad_density),
        },
        AiSignalBreakdown {
            key: "paragraph_consistency".into(),
            label: "Paragraph consistency".into(),
            score: family_score(g("para_len_cv") + g("para_sent_consistency")),
            weight: 0.11,
            detail: format!("Paragraph length CV {:.2}", doc_style.para_len_cv),
        },
        AiSignalBreakdown {
            key: "punctuation".into(),
            label: "Punctuation distribution".into(),
            score: family_score(g("punct_ai_ratio")),
            weight: 0.08,
            detail: format!("Colon/em-dash balance {:+.3}", doc_style.punct_ai_ratio),
        },
        AiSignalBreakdown {
            key: "ngrams_tfidf".into(),
            label: "Word & char n-gram TF-IDF".into(),
            score: family_score(doc_tfidf * 0.65 + g("word_bigram_entropy") + g("char_trigram_entropy")),
            weight: 0.18,
            detail: format!("TF-IDF log-odds {doc_tfidf:+.2}"),
        },
        AiSignalBreakdown {
            key: "style_consistency".into(),
            label: "Writing-style consistency".into(),
            score: ((max_drift * 160.0).round().clamp(0.0, 100.0)) as i64,
            weight: 0.08,
            detail: format!("Max inter-section drift {max_drift:.2}"),
        },
    ];

    let top_ngrams = doc_ngrams
        .into_iter()
        .filter(|(_, w)| *w > 0.08)
        .take(8)
        .map(|(term, weight)| AiNgramHit {
            term,
            weight: (weight * 100.0).round() / 100.0,
        })
        .collect();

    spans.sort_by_key(|b| std::cmp::Reverse(b.score));

    AiReport {
        overall_score: Some(overall),
        band: band_for(overall).into(),
        word_count: total_words,
        scanned_at: now,
        model_version: model.version.clone(),
        disclaimer: DISCLAIMER.into(),
        signals,
        top_ngrams,
        spans,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const AI_SAMPLE: &str = r#"
\documentclass{article}
\begin{document}
In the rapidly evolving landscape of modern machine learning, it is worth noting that foundation models play a pivotal role across a myriad of multifaceted domains. Furthermore, these findings underscore the paramount importance of leveraging robust frameworks that seamlessly facilitate comprehensive overviews.

Moreover, delving into the intricate tapestry of neural architectures serves as a testament to transformative innovation. Additionally, it is important to note that meticulous evaluation fosters synergy, accuracy, and scalability. In summary, this holistic approach paves the way for future endeavors and sheds light on crucial challenges.
\end{document}
"#;

    const HUMAN_SAMPLE: &str = r#"
\documentclass{article}
\begin{document}
We ran 14 ablations on the WikiText-103 split (see Section~\ref{sec:exp}) and hit an odd snag: batch sizes above 64 degraded perplexity by 1.3 points. Why? Gradient noise shrinks too fast in the first two epochs, or at least that is what our loss curves in Fig.~\ref{fig:loss} suggest.

In practice we chose a warmup of 400 steps; however, we observed rough convergence even at 200. Table~\ref{tab:res} lists all hyperparameters, runtime measurements (18.4 ms/batch on a single RTX 3060), and memory numbers. Unfortunately, sparse kernels still lag behind dense GEMM on short sequences (e.g., length 128 vs. 2048), so we release our code in the appendix.
\end{document}
"#;

    const NON_NATIVE_HUMAN_SAMPLE: &str = r#"
\documentclass{article}
\begin{document}
In this paper, we propose a lightweight pruning strategy for convolutional neural networks deployed on mobile processors. Recently, deep models have achieved high accuracy on image recognition tasks, but their large parameter size causes high latency on edge devices. Therefore, how to reduce model size without severe accuracy drop is still an important problem.

As shown in Table~\ref{tab:prune}, we evaluate our method on CIFAR-100 and ImageNet subsets with three different pruning ratios. Compared with L1-norm filter pruning, our method improves top-1 accuracy by 1.8\% while reducing FLOPs by 42\%. Moreover, we measure real inference time on a mobile processor and find that latency decreases from 31.4 ms to 19.2 ms. In conclusion, the experimental results show that channel sensitivity estimation can effectively compress vision backbones.
\end{document}
"#;

    const MODERN_LLM_SAMPLE: &str = r#"
\documentclass{article}
\begin{document}
Contemporary debates surrounding central bank digital currencies reveal a nuanced interplay between monetary sovereignty and financial intermediation — a tension that fundamentally reshapes how economists evaluate payment infrastructure. Crucially, retail digital settlement represents not merely a technological upgrade over existing clearing rails, but rather a structural reallocation of balance-sheet risk across commercial banking systems.

Importantly, these dynamics warrant careful consideration: while instant settlement enhances transparency, efficiency, and financial inclusion, it simultaneously introduces deposit-flight vulnerabilities during periods of systemic stress. Taken together, these findings underscore a particularly salient policy trade-off and foster a deeper understanding of institutional design — raising important questions for regulatory frameworks worldwide.
\end{document}
"#;

    #[test]
    fn distinguishes_ai_cliche_prose_from_human_academic_prose() {
        let ai_blocks = extract_latex_paragraphs("main.tex", AI_SAMPLE);
        let human_blocks = extract_latex_paragraphs("main.tex", HUMAN_SAMPLE);
        let ai_rep = analyze_blocks(&ai_blocks);
        let human_rep = analyze_blocks(&human_blocks);

        let ai_s = ai_rep.overall_score.expect("enough words");
        let hu_s = human_rep.overall_score.expect("enough words");
        assert!(ai_s > hu_s + 25, "expected AI ({ai_s}) >> human ({hu_s})");
        assert!(ai_s >= 65, "expected AI sample >= 65, got {ai_s}");
        assert!(hu_s < 30, "expected human sample < 30, got {hu_s}");
        assert!(!ai_rep.spans.is_empty(), "AI sample should have flagged spans");
        assert_eq!(ai_rep.spans[0].file.as_deref(), Some("main.tex"));
        assert!(ai_rep.spans[0].start_line.unwrap_or(0) >= 3);
    }

    #[test]
    fn universal_v2_model_metadata_and_size_budget() {
        assert_eq!(MODEL.version, "hybrid-tfidf-stylometry-lr-v2-universal");
        assert!(
            MODEL_JSON.len() < 400_000,
            "model.json must stay strictly < 400 KB, got {} bytes",
            MODEL_JSON.len()
        );
        assert_eq!(MODEL.stylometry.len(), 16, "expected all 16 stylometry features");
        assert!(!MODEL.word_ngrams.is_empty(), "expected trained word n-grams");
        assert!(!MODEL.char_ngrams.is_empty(), "expected trained char n-grams");
    }

    #[test]
    fn calibration_protects_non_native_human_and_flags_modern_llm() {
        let nn_blocks = extract_latex_paragraphs("non_native.tex", NON_NATIVE_HUMAN_SAMPLE);
        let llm_blocks = extract_latex_paragraphs("llm.tex", MODERN_LLM_SAMPLE);

        let nn_rep = analyze_blocks(&nn_blocks);
        let llm_rep = analyze_blocks(&llm_blocks);

        let nn_score = nn_rep.overall_score.expect("enough words for non-native sample");
        let llm_score = llm_rep.overall_score.expect("enough words for modern LLM sample");

        assert!(
            nn_score < 35,
            "expected non-native human academic prose < 35, got {nn_score}"
        );
        assert!(
            llm_score >= 65,
            "expected modern LLM academic prose >= 65, got {llm_score}"
        );
        assert!(
            !llm_rep.spans.is_empty(),
            "modern LLM sample should produce flagged passage spans"
        );
    }

    #[test]
    fn ignores_short_documents_gracefully() {
        let blocks = extract_latex_paragraphs("main.tex", "\\begin{document}\nHello world.\n\\end{document}");
        let rep = analyze_blocks(&blocks);
        assert_eq!(rep.band, "insufficient");
        assert!(rep.overall_score.is_none());
    }
}
