//! M10 Paper Intelligence — deterministic anti-hallucination verifier & citation resolver.
//!
//! Runs locally in Rust after EVERY generator response (contract §6):
//! 1. Strips any stray Qwen3 `<think>...</think>` blocks or markdown fences.
//! 2. Parses strict JSON `{ answerable, claims: [{ text, evidenceIds }] }`.
//! 3. Rejects fabricated/unknown `evidenceIds`.
//! 4. Checks every significant number/percentage in a claim against its cited evidence texts
//!    (catching numeric hallucinations immediately).
//! 5. Checks content-word grounding against cited evidence (catching unrelated fabrications).
//! 6. Abstains (`abstained: true`) if zero verified claims remain.
//! 7. Resolves citations strictly by DB `Evidence` lookup ("cite by ID, render by lookup").
use super::*;
use once_cell::sync::Lazy;
use regex::Regex;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};

static THINK_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?is)<think>.*?</think>").unwrap());
static NUMBER_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?:^|[^\w])(-?\d+(?:[,\.]\d+)*%?)").unwrap());

#[derive(Debug, Deserialize)]
struct RawReply {
    #[serde(default)]
    answerable: bool,
    #[serde(default)]
    claims: Vec<RawClaim>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawClaim {
    #[serde(default)]
    text: String,
    #[serde(default, alias = "evidence_ids", alias = "evidenceId", alias = "citations")]
    evidence_ids: EvidenceIdsField,
}

#[derive(Debug, Deserialize, Default)]
#[serde(untagged)]
enum EvidenceIdsField {
    #[default]
    Empty,
    List(Vec<String>),
    Single(String),
}

impl EvidenceIdsField {
    fn into_vec(self) -> Vec<String> {
        match self {
            EvidenceIdsField::Empty => vec![],
            EvidenceIdsField::List(v) => v,
            EvidenceIdsField::Single(s) => vec![s],
        }
    }
}

/// Strip `<think>...</think>` tags, markdown fences, and extract the outermost JSON object.
pub fn extract_json_object(raw: &str) -> Option<String> {
    let no_think = THINK_RE.replace_all(raw, "");
    let trimmed = no_think.trim();
    let start = trimmed.find('{')?;
    let end = trimmed.rfind('}')?;
    if end < start {
        return None;
    }
    Some(trimmed[start..=end].to_string())
}

fn normalize_number_token(raw: &str) -> String {
    raw.trim()
        .replace(',', "")
        .trim_end_matches('%')
        .to_string()
}

/// Extract numeric tokens worth verifying (decimals, percentages, or numbers >= 10 / 4-digit years).
fn significant_numbers(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    for cap in NUMBER_RE.captures_iter(text) {
        let raw = cap[1].trim();
        let has_decimal = raw.contains('.');
        let has_percent = raw.ends_with('%');
        let norm = normalize_number_token(raw);
        let numeric_val = norm.parse::<f64>().ok();
        let is_significant = has_decimal
            || has_percent
            || numeric_val.is_some_and(|v| v.abs() >= 10.0);
        if is_significant && !norm.is_empty() {
            out.push(norm);
        }
    }
    out
}

fn all_numbers_set(text: &str) -> HashSet<String> {
    NUMBER_RE
        .captures_iter(text)
        .map(|cap| normalize_number_token(&cap[1]))
        .filter(|s| !s.is_empty())
        .collect()
}

fn claim_numbers_grounded(claim_text: &str, cited_corpus: &str) -> bool {
    let claim_nums = significant_numbers(claim_text);
    if claim_nums.is_empty() {
        return true;
    }
    let corpus_nums = all_numbers_set(cited_corpus);
    let corpus_compact = cited_corpus.replace(',', "");
    claim_nums.iter().all(|n| {
        corpus_nums.contains(n)
            || corpus_compact.contains(n)
            || n.trim_end_matches('0')
                .trim_end_matches('.')
                .pipe_non_empty(|trimmed| corpus_nums.contains(trimmed))
    })
}

trait PipeStr {
    fn pipe_non_empty(&self, f: impl FnOnce(&str) -> bool) -> bool;
}
impl PipeStr for str {
    fn pipe_non_empty(&self, f: impl FnOnce(&str) -> bool) -> bool {
        !self.is_empty() && f(self)
    }
}

fn claim_lexical_overlap(claim_text: &str, cited_corpus: &str) -> f64 {
    let claim_terms: Vec<String> = retrieve::content_tokens(claim_text)
        .into_iter()
        .filter(|t| t.len() >= 3)
        .collect();
    if claim_terms.is_empty() {
        return 0.0;
    }
    let corpus_lower = cited_corpus.to_lowercase();
    let corpus_terms: HashSet<String> = retrieve::tokenize(&corpus_lower).into_iter().collect();

    let mut matched = 0usize;
    for t in &claim_terms {
        let hit = corpus_terms.contains(t)
            || corpus_lower.contains(t.as_str())
            || (t.len() >= 5
                && corpus_terms
                    .iter()
                    .any(|c| c.starts_with(&t[..t.len() - 1]) || t.starts_with(c.as_str())));
        if hit {
            matched += 1;
        }
    }
    matched as f64 / claim_terms.len() as f64
}

fn abstain(
    reason: AbstainReason,
    index_version: u32,
    provider: ProviderKind,
    confidence: f64,
) -> AnswerResult {
    AnswerResult {
        answerable: false,
        claims: vec![],
        confidence: confidence.clamp(0.0, 1.0),
        abstained: true,
        abstain_reason: Some(reason),
        index_version,
        provider,
    }
}

/// Verify a raw LLM JSON reply against the exact retrieved `AnswerRequest.evidence`.
pub fn verify_raw_reply(
    raw: &str,
    request: &AnswerRequest,
    alias_to_id: &HashMap<String, String>,
    index_version: u32,
    top_retrieval_score: f64,
    provider: ProviderKind,
) -> AnswerResult {
    let Some(json_str) = extract_json_object(raw) else {
        return abstain(AbstainReason::LowConfidence, index_version, provider, 0.0);
    };
    let Ok(parsed) = serde_json::from_str::<RawReply>(&json_str) else {
        return abstain(AbstainReason::LowConfidence, index_version, provider, 0.0);
    };

    if !parsed.answerable || parsed.claims.is_empty() {
        return abstain(
            AbstainReason::NotInDocument,
            index_version,
            provider,
            top_retrieval_score * 0.4,
        );
    }

    let evidence_by_id: HashMap<&str, &Evidence> =
        request.evidence.iter().map(|e| (e.id.as_str(), e)).collect();

    let mut verified_claims = Vec::new();
    let mut seen_text = HashSet::new();
    let mut overlap_sum = 0.0f64;

    for raw_claim in parsed.claims.into_iter().take(8) {
        let text = raw_claim.text.trim().to_string();
        if text.len() < 4 {
            continue;
        }
        let mut valid_ids: Vec<String> = Vec::new();
        for raw_id in raw_claim.evidence_ids.into_vec() {
            let trimmed = raw_id.trim().trim_matches(|c| c == '[' || c == ']');
            let resolved_id = alias_to_id
                .get(trimmed)
                .map(|s| s.as_str())
                .or_else(|| alias_to_id.get(&trimmed.to_uppercase()).map(|s| s.as_str()))
                .unwrap_or(trimmed);
            if evidence_by_id.contains_key(resolved_id) && !valid_ids.iter().any(|x| x == resolved_id)
            {
                valid_ids.push(resolved_id.to_string());
            }
        }
        if valid_ids.is_empty() {
            continue;
        }

        let cited_corpus: String = valid_ids
            .iter()
            .filter_map(|id| evidence_by_id.get(id.as_str()))
            .map(|ev| {
                let sec = ev.section_path.as_deref().unwrap_or("");
                format!("{sec} {}", ev.text)
            })
            .collect::<Vec<_>>()
            .join("\n");

        // Anti-hallucination gate 1: numbers/percentages in claim must exist in cited evidence.
        if !claim_numbers_grounded(&text, &cited_corpus) {
            continue;
        }

        // Anti-hallucination gate 2: claim must share real content terminology with cited evidence.
        let overlap = claim_lexical_overlap(&text, &cited_corpus);
        if overlap < 0.22 {
            continue;
        }

        let dedup_key = text.to_lowercase();
        if seen_text.insert(dedup_key) {
            overlap_sum += overlap;
            verified_claims.push(Claim {
                text,
                evidence_ids: valid_ids,
            });
        }
    }

    if verified_claims.is_empty() {
        return abstain(
            AbstainReason::LowConfidence,
            index_version,
            provider,
            top_retrieval_score * 0.35,
        );
    }

    let avg_overlap = overlap_sum / verified_claims.len() as f64;
    let confidence = (0.45 * top_retrieval_score.clamp(0.0, 1.0) + 0.55 * avg_overlap.clamp(0.0, 1.0))
        .clamp(0.0, 0.99);

    AnswerResult {
        answerable: true,
        claims: verified_claims,
        confidence: (confidence * 100.0).round() / 100.0,
        abstained: false,
        abstain_reason: None,
        index_version,
        provider,
    }
}

fn to_resolved_citation(index: u32, ev: &Evidence) -> ResolvedCitation {
    ResolvedCitation {
        index,
        evidence_id: ev.id.clone(),
        text: ev.text.clone(),
        page: ev.page,
        file: ev.file.clone(),
        start_line: ev.start_line,
        end_line: ev.end_line,
        rects: ev.rects.clone(),
        section_path: ev.section_path.clone(),
    }
}

/// Build the final `ChatAnswer` strictly by looking up each cited `evidence_id` from stored
/// `Evidence` (cite by ID, render by lookup — quotes are never LLM-generated).
pub fn build_chat_answer(
    result: AnswerResult,
    evidence: &[Evidence],
    retrieval_only: bool,
) -> ChatAnswer {
    let by_id: HashMap<&str, &Evidence> = evidence.iter().map(|e| (e.id.as_str(), e)).collect();
    let mut citations = Vec::new();
    let mut seen = HashSet::new();

    for claim in &result.claims {
        for eid in &claim.evidence_ids {
            if seen.insert(eid.as_str()) {
                if let Some(ev) = by_id.get(eid.as_str()) {
                    let idx = (citations.len() + 1) as u32;
                    citations.push(to_resolved_citation(idx, ev));
                }
            }
        }
    }

    let related = if result.abstained || retrieval_only {
        evidence
            .iter()
            .take(4)
            .enumerate()
            .map(|(i, ev)| to_resolved_citation((i + 1) as u32, ev))
            .collect()
    } else {
        vec![]
    };

    ChatAnswer {
        result,
        citations,
        related,
        retrieval_only,
    }
}
