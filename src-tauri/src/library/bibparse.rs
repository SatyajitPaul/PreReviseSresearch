//! A forgiving BibTeX/BibLaTeX parser that maps entries to `ItemInput`.
//!
//! Handles `@string` macros, `#` concatenation, braced/quoted/bare values,
//! `@comment`/`@preamble`, and decodes common LaTeX accents to Unicode.

use crate::library::items::{Author, ItemInput};
use crate::library::metadata::split_name;
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq)]
pub struct BibEntry {
    pub entry_type: String,
    pub key: String,
    pub fields: Vec<(String, String)>, // lower-cased names, raw (undecoded) values
}

#[derive(Debug, Default)]
pub struct ParseOutput {
    pub entries: Vec<BibEntry>,
    pub errors: Vec<String>,
}

struct Parser<'a> {
    s: &'a [u8],
    src: &'a str,
    i: usize,
    strings: HashMap<String, String>,
}

impl<'a> Parser<'a> {
    fn peek(&self) -> Option<u8> {
        self.s.get(self.i).copied()
    }
    fn skip_ws(&mut self) {
        while let Some(c) = self.peek() {
            if c.is_ascii_whitespace() {
                self.i += 1;
            } else {
                break;
            }
        }
    }
    fn ident(&mut self) -> String {
        let start = self.i;
        while let Some(c) = self.peek() {
            if c.is_ascii_alphanumeric() || b"_-:./+'!?*&$^@;<>|`~".contains(&c) {
                self.i += 1;
            } else {
                break;
            }
        }
        self.src[start..self.i].to_string()
    }
    /// Value inside matching braces; cursor on the opening brace.
    fn braced(&mut self) -> Result<String, String> {
        let start = self.i + 1;
        let mut depth = 0i32;
        while let Some(c) = self.peek() {
            match c {
                b'\\' => {
                    self.i += 2;
                    continue;
                }
                b'{' => depth += 1,
                b'}' => {
                    depth -= 1;
                    if depth == 0 {
                        let v = self.src[start..self.i].to_string();
                        self.i += 1;
                        return Ok(v);
                    }
                }
                _ => {}
            }
            self.i += 1;
        }
        Err("unclosed brace".into())
    }
    fn quoted(&mut self) -> Result<String, String> {
        let start = self.i + 1;
        self.i += 1;
        let mut depth = 0i32;
        while let Some(c) = self.peek() {
            match c {
                b'\\' => {
                    self.i += 2;
                    continue;
                }
                b'{' => depth += 1,
                b'}' => depth -= 1,
                b'"' if depth == 0 => {
                    let v = self.src[start..self.i].to_string();
                    self.i += 1;
                    return Ok(v);
                }
                _ => {}
            }
            self.i += 1;
        }
        Err("unclosed quote".into())
    }
    /// value ( # value )*
    fn value(&mut self) -> Result<String, String> {
        let mut out = String::new();
        loop {
            self.skip_ws();
            match self.peek() {
                Some(b'{') => out.push_str(&self.braced()?),
                Some(b'"') => out.push_str(&self.quoted()?),
                Some(c) if c.is_ascii_digit() => {
                    let start = self.i;
                    while self.peek().map(|c| c.is_ascii_digit()).unwrap_or(false) {
                        self.i += 1;
                    }
                    out.push_str(&self.src[start..self.i]);
                }
                Some(_) => {
                    let name = self.ident();
                    if name.is_empty() {
                        return Err("expected a value".into());
                    }
                    let lower = name.to_lowercase();
                    out.push_str(
                        self.strings
                            .get(&lower)
                            .cloned()
                            .or_else(|| month_macro(&lower).map(String::from))
                            .as_deref()
                            .unwrap_or(&name),
                    );
                }
                None => return Err("unexpected end of file".into()),
            }
            self.skip_ws();
            if self.peek() == Some(b'#') {
                self.i += 1;
            } else {
                return Ok(out);
            }
        }
    }
    /// Skip to the next '@' at line start-ish (error recovery).
    fn recover(&mut self) {
        while let Some(c) = self.peek() {
            if c == b'@' {
                return;
            }
            self.i += 1;
        }
    }
}

fn month_macro(m: &str) -> Option<&'static str> {
    Some(match m {
        "jan" => "January",
        "feb" => "February",
        "mar" => "March",
        "apr" => "April",
        "may" => "May",
        "jun" => "June",
        "jul" => "July",
        "aug" => "August",
        "sep" => "September",
        "oct" => "October",
        "nov" => "November",
        "dec" => "December",
        _ => return None,
    })
}

pub fn parse(src: &str) -> ParseOutput {
    let mut p = Parser {
        s: src.as_bytes(),
        src,
        i: 0,
        strings: HashMap::new(),
    };
    let mut out = ParseOutput::default();
    loop {
        p.recover();
        if p.peek().is_none() {
            break;
        }
        p.i += 1; // '@'
        let kind = p.ident().to_lowercase();
        p.skip_ws();
        let close = match p.peek() {
            Some(b'{') => b'}',
            Some(b'(') => b')',
            _ => continue,
        };
        if kind == "comment" {
            if close == b'}' {
                let _ = p.braced();
            }
            continue;
        }
        if kind == "preamble" {
            p.i += 1;
            let _ = p.value();
            continue;
        }
        p.i += 1;
        if kind == "string" {
            p.skip_ws();
            let name = p.ident().to_lowercase();
            p.skip_ws();
            if p.peek() == Some(b'=') {
                p.i += 1;
                if let Ok(v) = p.value() {
                    p.strings.insert(name, v);
                }
            }
            continue;
        }
        p.skip_ws();
        let key_start = p.i;
        while let Some(c) = p.peek() {
            if c == b',' || c == close || c.is_ascii_whitespace() {
                break;
            }
            p.i += 1;
        }
        let key = src[key_start..p.i].trim().to_string();
        let mut fields = vec![];
        let mut ok = true;
        loop {
            p.skip_ws();
            match p.peek() {
                Some(b',') => {
                    p.i += 1;
                    continue;
                }
                Some(c) if c == close => {
                    p.i += 1;
                    break;
                }
                None => {
                    out.errors.push(format!("{key}: unexpected end of file"));
                    ok = false;
                    break;
                }
                _ => {}
            }
            let name = p.ident().to_lowercase();
            p.skip_ws();
            if name.is_empty() || p.peek() != Some(b'=') {
                out.errors.push(format!("{key}: malformed field near byte {}", p.i));
                ok = false;
                break;
            }
            p.i += 1;
            match p.value() {
                Ok(v) => fields.push((name, v)),
                Err(e) => {
                    out.errors.push(format!("{key}: {e}"));
                    ok = false;
                    break;
                }
            }
        }
        if ok || !fields.is_empty() {
            out.entries.push(BibEntry {
                entry_type: kind,
                key,
                fields,
            });
        }
    }
    out
}

// ---------- LaTeX → Unicode ----------

fn accent(cmd: char, base: &str) -> Option<String> {
    let b = base.chars().next()?;
    let combining = match cmd {
        '\'' => '\u{301}',
        '`' => '\u{300}',
        '^' => '\u{302}',
        '"' => '\u{308}',
        '~' => '\u{303}',
        '=' => '\u{304}',
        '.' => '\u{307}',
        'u' => '\u{306}',
        'v' => '\u{30C}',
        'H' => '\u{30B}',
        'c' => '\u{327}',
        'k' => '\u{328}',
        'r' => '\u{30A}',
        _ => return None,
    };
    use unicode_normalization::UnicodeNormalization;
    let base = if b == 'i' && base.starts_with("\\i") { 'ı' } else { b };
    Some(format!("{base}{combining}").nfc().collect())
}

/// Decode LaTeX markup commonly found in .bib files into plain Unicode text.
pub fn decode_latex(s: &str) -> String {
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        match c {
            '\\' if i + 1 < chars.len() => {
                let n = chars[i + 1];
                if "'`^\"~=.".contains(n) {
                    // \'e, \'{e}, \"{\i}
                    let (base, adv) = accent_arg(&chars, i + 2);
                    if let Some(a) = accent(n, &base) {
                        out.push_str(&a);
                        i = adv;
                        continue;
                    }
                }
                if n.is_ascii_alphabetic() {
                    let mut j = i + 1;
                    while j < chars.len() && chars[j].is_ascii_alphabetic() {
                        j += 1;
                    }
                    let name: String = chars[i + 1..j].iter().collect();
                    if name.len() == 1 && "uvHckr".contains(name.as_str()) {
                        let mut k = j;
                        while k < chars.len() && chars[k] == ' ' {
                            k += 1;
                        }
                        let (base, adv) = accent_arg(&chars, k);
                        if let Some(a) = accent(name.chars().next().unwrap(), &base) {
                            out.push_str(&a);
                            i = adv;
                            continue;
                        }
                    }
                    let rep = match name.as_str() {
                        "ss" => Some("ß"),
                        "o" => Some("ø"),
                        "O" => Some("Ø"),
                        "ae" => Some("æ"),
                        "AE" => Some("Æ"),
                        "oe" => Some("œ"),
                        "OE" => Some("Œ"),
                        "aa" => Some("å"),
                        "AA" => Some("Å"),
                        "l" => Some("ł"),
                        "L" => Some("Ł"),
                        "i" => Some("ı"),
                        "j" => Some("ȷ"),
                        "textendash" => Some("–"),
                        "textemdash" => Some("—"),
                        "textquoteright" => Some("’"),
                        "textquoteleft" => Some("‘"),
                        "ldots" | "dots" | "textellipsis" => Some("…"),
                        "LaTeX" => Some("LaTeX"),
                        "TeX" => Some("TeX"),
                        "textregistered" => Some("®"),
                        "texttrademark" => Some("™"),
                        "textcopyright" => Some("©"),
                        // Formatting commands: drop the command, keep the argument.
                        "emph" | "textit" | "textbf" | "textsc" | "texttt" | "textrm"
                        | "textsf" | "mathrm" | "mbox" | "text" | "url" | "nocase" => Some(""),
                        _ => None,
                    };
                    if let Some(r) = rep {
                        out.push_str(r);
                        i = j;
                        // Swallow one space after a control word (e.g. "\ss  ").
                        if i < chars.len() && chars[i] == ' ' && !r.is_empty() && name.len() > 1 {
                            i += 1;
                        }
                        continue;
                    }
                    // Unknown command: keep as-is.
                    out.push_str(&chars[i..j].iter().collect::<String>());
                    i = j;
                    continue;
                }
                // Escaped specials: \& \% \$ \# \_ \{ \}
                out.push(n);
                i += 2;
            }
            '{' | '}' => i += 1,
            '~' => {
                out.push('\u{a0}');
                i += 1;
            }
            '-' if chars.get(i + 1) == Some(&'-') => {
                if chars.get(i + 2) == Some(&'-') {
                    out.push('—');
                    i += 3;
                } else {
                    out.push('–');
                    i += 2;
                }
            }
            '`' if chars.get(i + 1) == Some(&'`') => {
                out.push('“');
                i += 2;
            }
            '\'' if chars.get(i + 1) == Some(&'\'') => {
                out.push('”');
                i += 2;
            }
            _ => {
                out.push(c);
                i += 1;
            }
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ").replace('\u{a0}', " ")
}

/// Accent argument: `{e}`, `{\i}`, `e`. Returns (base, index after arg).
fn accent_arg(chars: &[char], i: usize) -> (String, usize) {
    match chars.get(i) {
        Some('{') => {
            let mut j = i + 1;
            while j < chars.len() && chars[j] != '}' {
                j += 1;
            }
            (chars[i + 1..j].iter().collect(), (j + 1).min(chars.len()))
        }
        Some('\\') if chars.get(i + 1) == Some(&'i') => ("\\i".into(), i + 2),
        Some(c) => (c.to_string(), i + 1),
        None => (String::new(), i),
    }
}

// ---------- names ----------

/// Split a BibTeX author list on top-level " and ".
pub fn split_authors(raw: &str) -> Vec<Author> {
    let chars: Vec<char> = raw.chars().collect();
    let mut parts = vec![];
    let mut depth = 0;
    let mut start = 0;
    let mut i = 0;
    while i < chars.len() {
        match chars[i] {
            '{' => depth += 1,
            '}' => depth -= 1,
            c if depth == 0 && c.is_whitespace() => {
                let rest: String = chars[i..].iter().take(5).collect();
                if rest.len() == 5 && rest[1..4].eq_ignore_ascii_case("and") && rest.ends_with(char::is_whitespace) {
                    parts.push(chars[start..i].iter().collect::<String>());
                    i += 5;
                    start = i;
                    continue;
                }
            }
            _ => {}
        }
        i += 1;
    }
    parts.push(chars[start..].iter().collect());
    parts
        .into_iter()
        .map(|p| p.trim().to_string())
        .filter(|p| !p.is_empty() && p != "others")
        .map(|p| {
            // {World Health Organization} stays a single family name.
            if p.starts_with('{') && p.ends_with('}') && !p[1..p.len() - 1].contains('{') {
                return Author {
                    given: String::new(),
                    family: decode_latex(&p),
                };
            }
            let a = split_name(&p);
            Author {
                given: decode_latex(&a.given),
                family: decode_latex(&a.family),
            }
        })
        .collect()
}

// ---------- mapping ----------

pub struct Mapped {
    pub input: ItemInput,
    pub tags: Vec<String>,
    /// Raw `file` field (JabRef/Zotero/BibDesk style) if present.
    pub file: Option<String>,
}

const KNOWN: &[&str] = &[
    "title", "author", "year", "date", "journal", "journaltitle", "booktitle", "school",
    "institution", "howpublished", "volume", "number", "issue", "pages", "publisher", "doi",
    "url", "abstract", "eprint", "archiveprefix", "eprinttype", "primaryclass", "keywords",
    "file", "month", "urldate", "organization",
];

pub fn map_entry(e: &BibEntry) -> Mapped {
    let get = |k: &str| {
        e.fields
            .iter()
            .find(|(n, _)| n == k)
            .map(|(_, v)| v.as_str())
    };
    let dec = |k: &str| get(k).map(decode_latex).unwrap_or_default();

    let item_type = match e.entry_type.as_str() {
        "article" => "article",
        "inproceedings" | "conference" => "inproceedings",
        "book" | "mvbook" => "book",
        "incollection" | "inbook" => "incollection",
        "phdthesis" => "phdthesis",
        "mastersthesis" => "mastersthesis",
        "thesis" => "phdthesis",
        "techreport" | "report" => "techreport",
        _ => "misc",
    };
    let year = get("year")
        .or(get("date"))
        .and_then(|y| {
            let digits: String = y.chars().filter(|c| c.is_ascii_digit()).take(4).collect();
            digits.parse().ok()
        });
    let venue = ["journal", "journaltitle", "booktitle", "school", "institution", "organization", "howpublished"]
        .iter()
        .find_map(|k| get(k).map(decode_latex).filter(|v| !v.is_empty()))
        .unwrap_or_default();
    let is_arxiv = get("archiveprefix")
        .or(get("eprinttype"))
        .map(|v| v.eq_ignore_ascii_case("arxiv"))
        .unwrap_or(false);
    let arxiv_id = if is_arxiv { get("eprint").map(|s| s.trim().to_string()) } else { None };
    let doi = get("doi").map(|d| {
        d.trim()
            .trim_start_matches("https://doi.org/")
            .trim_start_matches("http://dx.doi.org/")
            .to_string()
    });

    let mut extra = serde_json::Map::new();
    for (k, v) in &e.fields {
        if !KNOWN.contains(&k.as_str()) {
            extra.insert(k.clone(), serde_json::Value::String(v.clone()));
        }
    }
    let tags = get("keywords")
        .map(|k| {
            k.split([',', ';'])
                .map(|t| decode_latex(t.trim()))
                .filter(|t| !t.is_empty())
                .collect()
        })
        .unwrap_or_default();

    Mapped {
        input: ItemInput {
            citekey: Some(e.key.clone()).filter(|k| !k.is_empty()),
            item_type: item_type.into(),
            title: dec("title"),
            authors: get("author").or(get("editor")).map(split_authors).unwrap_or_default(),
            year,
            venue,
            volume: dec("volume"),
            issue: if get("number").is_some() { dec("number") } else { dec("issue") },
            pages: get("pages").map(|p| p.trim().replace("--", "–").replace('–', "--")).unwrap_or_default(),
            publisher: dec("publisher"),
            doi: doi.filter(|d| !d.is_empty()),
            arxiv_id,
            url: get("url").map(|u| u.trim().to_string()).unwrap_or_default(),
            abstract_: dec("abstract"),
            extra,
        },
        tags,
        file: get("file").map(String::from),
    }
}

/// Extract the first PDF path from a `file` field:
/// JabRef `:path/to.pdf:PDF`, Zotero `Full Text PDF:files/1/x.pdf:application/pdf`, or a plain path.
pub fn pdf_from_file_field(f: &str) -> Option<String> {
    for part in f.split(';') {
        let pieces: Vec<&str> = part.split(':').collect();
        let candidate = if pieces.len() >= 3 {
            // description:path:type — path may itself contain ':' (Windows drive letter)
            pieces[1..pieces.len() - 1].join(":")
        } else {
            part.to_string()
        };
        let candidate = candidate.replace("\\:", ":").replace("\\\\", "\\");
        if candidate.to_lowercase().ends_with(".pdf") {
            return Some(candidate.trim().to_string());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    const BIB: &str = r#"
% A comment line
@string{nat = "Nature"}
@comment{ ignore me {nested} }
@article{lecun2015deep,
  title   = {Deep {Learning}},
  author  = {LeCun, Yann and Bengio, Yoshua and Geoffrey Hinton},
  journal = nat,
  year    = 2015,
  month   = may,
  volume  = {521},
  number  = {7553},
  pages   = {436--444},
  doi     = {10.1038/nature14539},
  keywords = {deep learning, survey},
  note    = {Review article},
}
@inproceedings{vaswani2017,
  title = "Attention Is All You Need",
  author = {Vaswani, Ashish and others},
  booktitle = {Advances in Neural Information Processing Systems} # { 30},
  year = {2017},
  eprint = {1706.03762}, archivePrefix = {arXiv},
  file = {:papers/vaswani.pdf:PDF}
}
@misc{who2020,
  author = {{World Health Organization}},
  title = {G{\"o}del, Escher, Bach and Erd\H{o}s \& {\c{C}}a\u{g}lar -- a test},
  year = {2020}
}
@article{broken,
  title = {Missing close brace
"#;

    #[test]
    fn parses_entries_strings_and_concat() {
        let out = parse(BIB);
        assert_eq!(out.entries.len(), 3, "errors: {:?}", out.errors);
        assert!(!out.errors.is_empty(), "broken entry should report an error");
        let a = map_entry(&out.entries[0]);
        assert_eq!(a.input.citekey.as_deref(), Some("lecun2015deep"));
        assert_eq!(a.input.title, "Deep Learning");
        assert_eq!(a.input.venue, "Nature");
        assert_eq!(a.input.year, Some(2015));
        assert_eq!(a.input.pages, "436--444");
        assert_eq!(a.input.authors.len(), 3);
        assert_eq!(a.input.authors[2].family, "Hinton");
        assert_eq!(a.tags, vec!["deep learning", "survey"]);
        assert_eq!(a.input.extra["note"], "Review article");

        let b = map_entry(&out.entries[1]);
        assert_eq!(b.input.item_type, "inproceedings");
        assert_eq!(b.input.venue, "Advances in Neural Information Processing Systems 30");
        assert_eq!(b.input.arxiv_id.as_deref(), Some("1706.03762"));
        assert_eq!(b.input.authors.len(), 1, "'others' is dropped");
        assert_eq!(pdf_from_file_field(b.file.as_deref().unwrap()).as_deref(), Some("papers/vaswani.pdf"));

        let c = map_entry(&out.entries[2]);
        assert_eq!(c.input.authors[0].family, "World Health Organization");
        assert_eq!(c.input.authors[0].given, "");
        assert_eq!(c.input.title, "Gödel, Escher, Bach and Erdős & Çağlar – a test");
    }

    #[test]
    fn zotero_file_field() {
        assert_eq!(
            pdf_from_file_field("Full Text PDF:files/12/Smith - 2020.pdf:application/pdf;Snapshot:files/12/x.html:text/html").as_deref(),
            Some("files/12/Smith - 2020.pdf")
        );
        assert_eq!(
            pdf_from_file_field("C\\:\\\\Users\\\\me\\\\a.pdf").as_deref(),
            Some("C:\\Users\\me\\a.pdf")
        );
    }
}
