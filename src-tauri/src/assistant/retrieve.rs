//! M10 Paper Intelligence — strictly per-document hybrid retrieval & retrieval gate.
//!
//! Queries ONLY the single `pi_documents` row matching `AskScope` (Paper or Project).
//! Evidence NEVER crosses between different PDFs or writing projects.
use super::*;
use crate::db::Library;
use rusqlite::{params, OptionalExtension};
use std::collections::{HashMap, HashSet};

/// Minimum normalized relevance score required before invoking the local generator.
/// Questions below this threshold abstain immediately with `AbstainReason::NotInDocument`.
pub const RETRIEVAL_GATE_MIN: f64 = 0.16;

/// Default maximum passages passed to the generator.
pub const DEFAULT_TOP_K: usize = 6;

#[derive(Debug, Clone)]
pub struct RetrievedUnit {
    pub evidence: Evidence,
    pub score: f64,
}

#[derive(Debug, Clone)]
pub struct RetrievalOutput {
    pub units: Vec<RetrievedUnit>,
    pub top_score: f64,
    pub gate_passed: bool,
    pub index_version: u32,
}

const STOPWORDS: &[&str] = &[
    "a", "an", "and", "are", "as", "at", "be", "been", "being", "by", "can", "could", "did",
    "do", "does", "done", "explain", "for", "from", "give", "had", "has", "have", "here", "how",
    "i", "if", "in", "into", "is", "it", "its", "me", "my", "of", "on", "or", "our", "paper",
    "please", "say", "says", "show", "shows", "tell", "that", "the", "their", "them", "there",
    "these", "they", "this", "those", "to", "us", "was", "we", "were", "what", "when", "where",
    "which", "who", "why", "will", "with", "would", "you", "your", "document", "draft", "manuscript",
    "article", "study", "work", "author", "authors",
];

fn is_stopword(w: &str) -> bool {
    STOPWORDS.binary_search(&w).is_ok()
}

/// Tokenize text into normalized lowercase alphanumeric/hyphen terms.
pub fn tokenize(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_alphanumeric() && c != '.' && c != '-' && c != '_')
        .map(|t| t.trim_matches(|c: char| c == '.' || c == '-' || c == '_').to_lowercase())
        .filter(|t| t.len() >= 2)
        .collect()
}

pub fn content_tokens(text: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for t in tokenize(text) {
        if !is_stopword(&t) && seen.insert(t.clone()) {
            out.push(t);
        }
    }
    out
}

/// Detect broad overview / summarization questions where abstract/intro/conclusion units
/// should be boosted alongside lexical hits.
pub fn is_overview_question(question: &str) -> bool {
    let q = question.to_lowercase();
    let patterns = [
        "summarize",
        "summarise",
        "summary",
        "overview",
        "what is this paper about",
        "what is this draft about",
        "what is this manuscript about",
        "main contribution",
        "key contribution",
        "key finding",
        "main finding",
        "main result",
        "main idea",
        "takeaway",
        "tldr",
        "tl;dr",
        "research question",
        "objective of this",
        "purpose of this",
    ];
    patterns.iter().any(|p| q.contains(p))
}

fn sanitize_fts_token(t: &str) -> Option<String> {
    let cleaned: String = t
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect();
    if cleaned.len() >= 2 {
        Some(cleaned)
    } else {
        None
    }
}

fn build_fts_query(tokens: &[String]) -> Option<String> {
    let parts: Vec<String> = tokens
        .iter()
        .filter_map(|t| sanitize_fts_token(t))
        .take(16)
        .map(|t| format!("\"{t}\""))
        .collect();
    if parts.is_empty() {
        None
    } else {
        Some(parts.join(" OR "))
    }
}

fn load_unit_evidence(
    lib: &Library,
    document_id: i64,
    unit_ids: &[i64],
) -> AppResult<HashMap<i64, (i64, Evidence)>> {
    let mut out = HashMap::new();
    if unit_ids.is_empty() {
        return Ok(out);
    }
    let mut stmt = lib.conn.prepare(
        "SELECT id, ord, section, file, page, start_line, end_line, text, rects_json
         FROM pi_units
         WHERE document_id = ?1 AND id = ?2",
    )?;
    for &uid in unit_ids {
        if let Some((ord, ev)) = stmt
            .query_row(params![document_id, uid], |r| {
                let id: i64 = r.get(0)?;
                let ord: i64 = r.get(1)?;
                let section: String = r.get(2)?;
                let file: Option<String> = r.get(3)?;
                let page: Option<i64> = r.get(4)?;
                let start_line: Option<i64> = r.get(5)?;
                let end_line: Option<i64> = r.get(6)?;
                let text: String = r.get(7)?;
                let rects_json: String = r.get(8)?;
                let rects: Vec<Rect> = serde_json::from_str(&rects_json).unwrap_or_default();
                Ok((
                    ord,
                    Evidence {
                        id: format!("u:{id}"),
                        kind: EvidenceKind::Sentence,
                        text,
                        page: page.map(|v| v.max(1) as u32),
                        file,
                        start_line: start_line.map(|v| v.max(1) as u32),
                        end_line: end_line.map(|v| v.max(1) as u32),
                        rects,
                        section_path: (!section.is_empty()).then_some(section),
                    },
                ))
            })
            .optional()?
        {
            out.insert(uid, (ord, ev));
        }
    }
    Ok(out)
}

fn lexical_overlap_score(query_tokens: &[String], text: &str, section: &str) -> f64 {
    if query_tokens.is_empty() {
        return 0.0;
    }
    let text_lower = text.to_lowercase();
    let sec_lower = section.to_lowercase();
    let unit_set: HashSet<String> = tokenize(&text_lower).into_iter().collect();
    let sec_set: HashSet<String> = tokenize(&sec_lower).into_iter().collect();

    let mut matched_weight = 0.0f64;
    let mut total_weight = 0.0f64;
    for tok in query_tokens {
        // Rare / longer terms and numbers carry higher signal.
        let is_num = tok.chars().any(|c| c.is_ascii_digit());
        let w = if is_num {
            1.6
        } else if tok.len() >= 6 {
            1.3
        } else {
            1.0
        };
        total_weight += w;

        let exact_text = unit_set.contains(tok);
        let prefix_text = !exact_text
            && tok.len() >= 5
            && unit_set
                .iter()
                .any(|u| u.starts_with(&tok[..tok.len() - 1]) || tok.starts_with(u.as_str()));
        let in_sec = sec_set.contains(tok) || sec_lower.contains(tok);

        if exact_text {
            matched_weight += w;
        } else if prefix_text {
            matched_weight += w * 0.72;
        }
        if in_sec {
            matched_weight += w * 0.35;
        }
    }
    if total_weight <= 0.0 {
        0.0
    } else {
        (matched_weight / total_weight).clamp(0.0, 1.0)
    }
}

/// Retrieve top-K passages strictly from the single document identified by `scope`.
pub fn retrieve_for_scope(
    lib: &Library,
    scope: &AskScope,
    question: &str,
    top_k: usize,
) -> AppResult<RetrievalOutput> {
    let doc: Option<(i64, u32)> = lib
        .conn
        .query_row(
            "SELECT id, index_version FROM pi_documents WHERE kind = ?1 AND ref_id = ?2",
            params![scope.kind_str(), scope.ref_id()],
            |r| Ok((r.get(0)?, r.get::<_, i64>(1)?.max(1) as u32)),
        )
        .optional()?;

    let Some((doc_id, index_version)) = doc else {
        return Ok(RetrievalOutput {
            units: vec![],
            top_score: 0.0,
            gate_passed: false,
            index_version: index::INDEX_VERSION,
        });
    };

    let overview = is_overview_question(question);
    let q_tokens = content_tokens(question);
    let mut fts_scores: HashMap<i64, f64> = HashMap::new();

    // 1. Scoped SQLite FTS5 BM25 search (`document_id = ?1` enforces strict isolation).
    if let Some(fts_query) = build_fts_query(&q_tokens) {
        let mut stmt = lib.conn.prepare(
            "SELECT unit_id, bm25(pi_units_fts) AS rank
             FROM pi_units_fts
             WHERE pi_units_fts MATCH ?1 AND document_id = ?2
             ORDER BY rank ASC
             LIMIT 32",
        )?;
        if let Ok(rows) = stmt.query_map(params![fts_query, doc_id], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, f64>(1)?))
        }) {
            for r in rows.flatten() {
                // SQLite bm25() returns negative scores (more negative = better match).
                let norm = (-r.1 / (1.0 + (-r.1).abs())).clamp(0.0, 1.0);
                fts_scores.insert(r.0, norm);
            }
        };
    }

    // 2. Load candidate units (and on overview queries or sparse FTS hits, inspect document units
    //    within this single document_id so titles, abstracts, symbols, and partial stems are never missed).
    let mut candidate_ids: Vec<i64> = fts_scores.keys().copied().collect();
    if overview || candidate_ids.len() < top_k * 2 {
        let mut stmt = lib.conn.prepare(
            "SELECT id FROM pi_units WHERE document_id = ?1 ORDER BY ord ASC LIMIT 400",
        )?;
        let extra: Vec<i64> = stmt
            .query_map([doc_id], |r| r.get(0))?
            .flatten()
            .collect();
        let existing: HashSet<i64> = candidate_ids.iter().copied().collect();
        for uid in extra {
            if !existing.contains(&uid) {
                candidate_ids.push(uid);
            }
        }
    }

    let loaded = load_unit_evidence(lib, doc_id, &candidate_ids)?;
    if loaded.is_empty() {
        return Ok(RetrievalOutput {
            units: vec![],
            top_score: 0.0,
            gate_passed: false,
            index_version,
        });
    }

    let max_ord = loaded.values().map(|(ord, _)| *ord).max().unwrap_or(1).max(1) as f64;
    let mut scored: Vec<(i64, RetrievedUnit)> = loaded
        .into_iter()
        .map(|(uid, (ord, ev))| {
            let sec = ev.section_path.as_deref().unwrap_or("");
            let lex = lexical_overlap_score(&q_tokens, &ev.text, sec);
            let bm25 = fts_scores.get(&uid).copied().unwrap_or(0.0);

            let mut score = if q_tokens.is_empty() {
                0.0
            } else {
                0.65 * lex + 0.35 * bm25
            };

            if overview {
                let sec_l = sec.to_lowercase();
                let is_key_sec = sec_l.contains("abstract")
                    || sec_l.contains("title")
                    || sec_l.contains("introduction")
                    || sec_l.contains("conclusion")
                    || sec_l.contains("summary");
                let pos_frac = ord as f64 / max_ord;
                let overview_bonus = if is_key_sec {
                    0.42
                } else if pos_frac <= 0.12 || pos_frac >= 0.88 {
                    0.28
                } else {
                    0.05
                };
                score = (score + overview_bonus).min(1.0);
            }

            (uid, RetrievedUnit { evidence: ev, score })
        })
        .collect();

    scored.sort_by(|a, b| {
        b.1.score
            .partial_cmp(&a.1.score)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.0.cmp(&b.0))
    });

    let k = top_k.max(1);
    let units: Vec<RetrievedUnit> = scored.into_iter().take(k).map(|(_, u)| u).collect();
    let top_score = units.first().map(|u| u.score).unwrap_or(0.0);
    let gate_passed = !units.is_empty() && (overview || top_score >= RETRIEVAL_GATE_MIN);

    Ok(RetrievalOutput {
        units,
        top_score,
        gate_passed,
        index_version,
    })
}
