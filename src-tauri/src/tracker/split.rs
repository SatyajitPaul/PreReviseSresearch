//! Split pasted reviewer reports into individual comments. Pure, no DB.
//! Rules: docs/contracts/m7-tracker.md ("tracker/split.rs").

use super::CommentDraft;
use once_cell::sync::Lazy;
use regex::Regex;

/// Header detection only applies to lines up to this many characters.
const MAX_HEADER_LEN: usize = 80;

static REVIEWER_RE: Lazy<Regex> = Lazy::new(|| {
    // `[#:]?` also accepts ScholarOne's "Reviewer: 1".
    Regex::new(r"(?i)^\s*(?:reviewer|referee)\s*[#:]?\s*([0-9]+|[A-Za-z])\b\s*([:.\-–—]?)\s*(.*)$")
        .unwrap()
});
static COMMENTS_LABEL_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)^(?:'s\s+)?comments?(?:\s+(?:to|for)\s+(?:the\s+)?authors?)?\s*[:.]?$").unwrap()
});
static EDITOR_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?i)^\s*(associate editor|editor)\s*[:.]?\s*$").unwrap());
/// Item markers. Groups: 1 = R-marker reviewer number, 2 = text after the marker.
static MARKER_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"(?i)^\s*(?:\d{1,3}[.):]|\(\d{1,3}\)|\[\d{1,3}\]|R(\d{1,3})\.\d{1,3}:?|(?:comment\s*|Q)\d{1,3}[:.])(?:\s+(.*)|$)",
    )
    .unwrap()
});

enum Header {
    Reviewer(String, String),
    Editor(String),
}

fn header(line: &str) -> Option<Header> {
    if line.trim_end().chars().count() > MAX_HEADER_LEN {
        return None;
    }
    if let Some(c) = EDITOR_RE.captures(line) {
        let name = if c[1].to_lowercase().starts_with("associate") { "Associate Editor" } else { "Editor" };
        return Some(Header::Editor(name.into()));
    }
    let c = REVIEWER_RE.captures(line)?;
    let id = &c[1];
    let sep = &c[2];
    let mut rest = c[3].trim().to_string();
    // "Reviewer #1 Comments to the Author" carries no comment text.
    if COMMENTS_LABEL_RE.is_match(&rest) {
        rest.clear();
    }
    let after_id = &line[c.get(1).unwrap().end()..];
    if id.chars().all(|ch| ch.is_ascii_alphabetic()) {
        // "Reviewers' comments", "Reviewer's ...": not an ID.
        if after_id.starts_with('\'') || after_id.starts_with('’') {
            return None;
        }
        // "Reviewer a few ..." reads as prose, not "Reviewer A".
        if id.chars().all(|ch| ch.is_ascii_lowercase()) && sep.is_empty() && !rest.is_empty() {
            return None;
        }
    }
    Some(Header::Reviewer(format!("Reviewer {}", id.to_uppercase()), rest))
}

/// `Some((r_reviewer, text))` when the line starts with an item marker.
fn marker(line: &str) -> Option<(Option<String>, String)> {
    let c = MARKER_RE.captures(line)?;
    let reviewer = c
        .get(1)
        .and_then(|m| m.as_str().parse::<u32>().ok())
        .map(|n| format!("Reviewer {n}"));
    let text = c.get(2).map(|m| m.as_str().trim().to_string()).unwrap_or_default();
    Some((reviewer, text))
}

/// A section: the lines between two headers, with the reviewer the header set.
struct Section {
    reviewer: String,
    lines: Vec<String>,
}

/// Join lines, collapse blank-line runs into a single paragraph break, trim.
fn finish(lines: &[String]) -> String {
    let mut out = String::new();
    let mut pending_blank = false;
    for l in lines {
        let l = l.trim();
        if l.is_empty() {
            pending_blank = true;
            continue;
        }
        if !out.is_empty() {
            out.push_str(if pending_blank { "\n\n" } else { "\n" });
        }
        pending_blank = false;
        out.push_str(l);
    }
    out
}

fn push(out: &mut Vec<CommentDraft>, reviewer: &str, lines: &[String]) {
    let text = finish(lines);
    if !text.is_empty() {
        out.push(CommentDraft { reviewer: reviewer.to_string(), text });
    }
}

pub fn split_review_text(text: &str) -> Vec<CommentDraft> {
    let text = text.replace("\r\n", "\n").replace('\r', "\n");

    // 1. Cut into sections at reviewer/editor headers.
    let mut sections = vec![Section { reviewer: String::new(), lines: vec![] }];
    for line in text.split('\n') {
        match header(line) {
            Some(Header::Reviewer(name, rest)) => {
                let mut lines = vec![];
                if !rest.is_empty() {
                    lines.push(rest);
                }
                sections.push(Section { reviewer: name, lines });
            }
            Some(Header::Editor(name)) => sections.push(Section { reviewer: name, lines: vec![] }),
            None => sections.last_mut().unwrap().lines.push(line.to_string()),
        }
    }

    // 2. Split each section into comments.
    let mut out = vec![];
    for s in sections {
        let has_markers = s.lines.iter().any(|l| marker(l).is_some());
        if has_markers {
            let mut reviewer = s.reviewer.clone();
            // An R-marker reviewer may be replaced by a later R-marker; a header's may not.
            let from_marker = s.reviewer.is_empty();
            let mut current: Vec<String> = vec![];
            for l in &s.lines {
                if let Some((r, rest)) = marker(l) {
                    push(&mut out, &reviewer, &current);
                    current.clear();
                    if let Some(r) = r {
                        if from_marker {
                            reviewer = r;
                        }
                    }
                    current.push(rest);
                } else {
                    current.push(l.clone());
                }
            }
            push(&mut out, &reviewer, &current);
        } else {
            let mut para: Vec<String> = vec![];
            for l in &s.lines {
                if l.trim().is_empty() {
                    push(&mut out, &s.reviewer, &para);
                    para.clear();
                } else {
                    para.push(l.clone());
                }
            }
            push(&mut out, &s.reviewer, &para);
        }
    }
    out
}

#[cfg(test)]
mod unit_tests {
    use super::*;

    fn d(reviewer: &str, text: &str) -> CommentDraft {
        CommentDraft { reviewer: reviewer.into(), text: text.into() }
    }

    #[test]
    fn numbered_with_headers() {
        let t = "Reviewer #1:\n1. The method is unclear.\nPlease explain.\n\n2) Typos.\n\nReviewer 2\n(1) Add baselines.";
        assert_eq!(
            split_review_text(t),
            vec![
                d("Reviewer 1", "The method is unclear.\nPlease explain."),
                d("Reviewer 1", "Typos."),
                d("Reviewer 2", "Add baselines."),
            ]
        );
    }

    #[test]
    fn preamble_and_paragraphs() {
        let t = "Referee B: Overall a nice paper.\n\n[1] Fix fig 2.\n\nReviewer 3\nFirst para.\n\n\nSecond para\ncontinued.";
        assert_eq!(
            split_review_text(t),
            vec![
                d("Reviewer B", "Overall a nice paper."),
                d("Reviewer B", "Fix fig 2."),
                d("Reviewer 3", "First para."),
                d("Reviewer 3", "Second para\ncontinued."),
            ]
        );
    }

    #[test]
    fn scholarone_and_elsevier() {
        let ieee = "Reviewer: 1\r\n\r\nComments to the Author\r\nThe paper is good.\r\n1) Fix eq. 3.\r\n2) Add refs.\r\n\r\nReviewer: 2\r\n\r\nComments to the Author\r\nNo comments.";
        let got = split_review_text(ieee);
        assert_eq!(got.len(), 4);
        assert_eq!(got[0], d("Reviewer 1", "Comments to the Author\nThe paper is good."));
        assert_eq!(got[1], d("Reviewer 1", "Fix eq. 3."));
        assert_eq!(got[3],d("Reviewer 2", "Comments to the Author\nNo comments."));

        let els = "Reviewer #1 Comments to the Author: \n\nComment 1: Unclear.\n\nMore detail here.\nComment 2. Typos.\n\nAssociate Editor:\nMinor revision.";
        assert_eq!(
            split_review_text(els),
            vec![
                d("Reviewer 1", "Unclear.\n\nMore detail here."),
                d("Reviewer 1", "Typos."),
                d("Associate Editor", "Minor revision."),
            ]
        );
    }

    #[test]
    fn r_markers_editor_and_prose() {
        let t = "Editor:\nPlease address all points.\n\nR1.1 Clarify.\nR1.2: More data.\nR2.1 Cite X.";
        // The editor section has markers after its preamble; R-markers don't override a header.
        let got = split_review_text(t);
        assert_eq!(got[0], d("Editor", "Please address all points."));
        assert_eq!(got[1], d("Editor", "Clarify."));
        assert_eq!(got.len(), 4);

        let t2 = "R1.1 Clarify.\nR1.2: More data.\n\nR2.1 Cite X.\nComment 3: Q.\nQ4. Why?";
        assert_eq!(
            split_review_text(t2),
            vec![
                d("Reviewer 1", "Clarify."),
                d("Reviewer 1", "More data."),
                d("Reviewer 2", "Cite X."),
                d("Reviewer 2", "Q."),
                d("Reviewer 2", "Why?"),
            ]
        );
        let long = format!("Reviewer 2 suggests that {} which we disagree with.", "x ".repeat(40));
        assert_eq!(split_review_text(&long), vec![d("", long.trim())]);
        assert_eq!(split_review_text("Reviewers' comments:\nGood.")[0].reviewer, "");
        assert_eq!(split_review_text("1.5 is a number\r\n\r\nnext").len(), 2);
    }
}
