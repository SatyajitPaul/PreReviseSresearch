//! Identifier detection (DOI / arXiv) and citekey generation.

use once_cell::sync::Lazy;
use regex::Regex;
use unicode_normalization::UnicodeNormalization;

static DOI_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r#"(?i)\b(10\.\d{4,9}/[^\s"<>]+)"#).unwrap());
// New style 2101.01234(v2) and old style hep-th/9901001
static ARXIV_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(?:arxiv[:\s/]*|arxiv\.org/(?:abs|pdf)/)?\b(\d{4}\.\d{4,5}(?:v\d+)?|[a-z\-]+(?:\.[a-z]{2})?/\d{7}(?:v\d+)?)\b").unwrap()
});
static ARXIV_STRICT_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)(?:arxiv[:\s]*|arxiv\.org/(?:abs|pdf)/)(\d{4}\.\d{4,5}(?:v\d+)?|[a-z\-]+(?:\.[a-z]{2})?/\d{7}(?:v\d+)?)").unwrap()
});

#[derive(Debug, PartialEq, Eq, Clone)]
pub enum Identifier {
    Doi(String),
    Arxiv(String),
}

fn clean_doi(raw: &str) -> String {
    raw.trim_end_matches(|c: char| ".,;:)]}'".contains(c))
        .to_string()
}

/// Strip version suffix: 1706.03762v5 -> 1706.03762
pub fn arxiv_base(id: &str) -> String {
    match id.rfind('v') {
        Some(pos) if id[pos + 1..].chars().all(|c| c.is_ascii_digit()) && pos + 1 < id.len() => {
            id[..pos].to_string()
        }
        _ => id.to_string(),
    }
}

/// Parse user input (DOI, doi.org URL, arXiv id or URL).
pub fn parse_identifier(input: &str) -> Option<Identifier> {
    let s = input.trim();
    if let Some(m) = DOI_RE.captures(s) {
        let doi = clean_doi(&m[1]);
        // arXiv DOIs (10.48550/arXiv.XXXX) are better served by the arXiv API.
        if let Some(rest) = doi.to_lowercase().strip_prefix("10.48550/arxiv.") {
            return Some(Identifier::Arxiv(arxiv_base(rest)));
        }
        return Some(Identifier::Doi(doi));
    }
    if let Some(m) = ARXIV_RE.captures(s) {
        return Some(Identifier::Arxiv(arxiv_base(&m[1])));
    }
    None
}

/// Find an identifier inside free text extracted from a PDF. DOIs win; arXiv
/// ids must be explicitly marked (to avoid matching random numbers).
pub fn find_identifier_in_text(text: &str) -> Option<Identifier> {
    if let Some(m) = DOI_RE.captures(text) {
        let doi = clean_doi(&m[1]);
        if let Some(rest) = doi.to_lowercase().strip_prefix("10.48550/arxiv.") {
            return Some(Identifier::Arxiv(arxiv_base(rest)));
        }
        return Some(Identifier::Doi(doi));
    }
    ARXIV_STRICT_RE
        .captures(text)
        .map(|m| Identifier::Arxiv(arxiv_base(&m[1])))
}

fn ascii_fold(s: &str) -> String {
    s.nfd()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_lowercase()
}

const STOPWORDS: &[&str] = &[
    "a", "an", "the", "on", "of", "in", "for", "and", "to", "with", "is", "are", "at", "by",
    "from", "towards", "toward", "via",
];

/// `vaswani2017attention` style citekey (not yet de-duplicated).
pub fn base_citekey(first_family: Option<&str>, year: Option<i64>, title: &str) -> String {
    let author = first_family.map(ascii_fold).filter(|s| !s.is_empty());
    let word = title
        .split(|c: char| !c.is_alphanumeric())
        .map(ascii_fold)
        .find(|w| !w.is_empty() && !STOPWORDS.contains(&w.as_str()))
        .unwrap_or_default();
    let mut key = author.unwrap_or_else(|| "anon".into());
    if let Some(y) = year {
        key.push_str(&y.to_string());
    }
    key.push_str(&word);
    key
}

/// Append a, b, c... until `exists` says the key is free.
pub fn unique_citekey(base: &str, exists: impl Fn(&str) -> bool) -> String {
    if !exists(base) {
        return base.to_string();
    }
    for suffix in b'a'..=b'z' {
        let k = format!("{base}{}", suffix as char);
        if !exists(&k) {
            return k;
        }
    }
    let mut n = 2;
    loop {
        let k = format!("{base}{n}");
        if !exists(&k) {
            return k;
        }
        n += 1;
    }
}

/// Lowercase alphanumerics only, for duplicate-title detection.
pub fn normalize_title(t: &str) -> String {
    ascii_fold(t)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_dois() {
        assert_eq!(
            parse_identifier("https://doi.org/10.1038/nature14539"),
            Some(Identifier::Doi("10.1038/nature14539".into()))
        );
        assert_eq!(
            parse_identifier("doi: 10.1145/3292500.3330701."),
            Some(Identifier::Doi("10.1145/3292500.3330701".into()))
        );
    }

    #[test]
    fn parses_arxiv() {
        assert_eq!(
            parse_identifier("arXiv:1706.03762v5"),
            Some(Identifier::Arxiv("1706.03762".into()))
        );
        assert_eq!(
            parse_identifier("https://arxiv.org/abs/2101.00027"),
            Some(Identifier::Arxiv("2101.00027".into()))
        );
        assert_eq!(
            parse_identifier("hep-th/9901001"),
            Some(Identifier::Arxiv("hep-th/9901001".into()))
        );
        assert_eq!(
            parse_identifier("10.48550/arXiv.1706.03762"),
            Some(Identifier::Arxiv("1706.03762".into()))
        );
    }

    #[test]
    fn text_search_requires_arxiv_marker() {
        assert_eq!(find_identifier_in_text("Table 1234.5678 shows"), None);
        assert_eq!(
            find_identifier_in_text("Preprint. arXiv:2005.14165v4 [cs.CL] 22 Jul 2020"),
            Some(Identifier::Arxiv("2005.14165".into()))
        );
    }

    #[test]
    fn citekeys() {
        assert_eq!(
            base_citekey(Some("Vaswani"), Some(2017), "Attention Is All You Need"),
            "vaswani2017attention"
        );
        assert_eq!(
            base_citekey(Some("Gödel"), Some(1931), "On the formally undecidable"),
            "godel1931formally"
        );
        let taken = ["lecun2015deep", "lecun2015deepa"];
        assert_eq!(
            unique_citekey("lecun2015deep", |k| taken.contains(&k)),
            "lecun2015deepb"
        );
    }
}
