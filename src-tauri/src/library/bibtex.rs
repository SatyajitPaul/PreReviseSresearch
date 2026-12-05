//! BibTeX serialization (export and auto-generated refs.bib).

use crate::library::items::{Author, Item};
use std::fmt::Write;

/// Escape LaTeX specials in ordinary text fields. URLs/DOIs are written raw.
fn escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut prev = '\0';
    for c in s.chars() {
        match c {
            '&' | '%' | '$' | '#' | '_' if prev != '\\' => {
                out.push('\\');
                out.push(c);
            }
            _ => out.push(c),
        }
        prev = c;
    }
    out
}

/// Keep acronyms / proper capitalisation: wrap words with an uppercase letter
/// after the first character (e.g. "BERT", "iPhone", "GPUs") in braces.
fn protect_title(title: &str) -> String {
    title
        .split(' ')
        .map(|w| {
            let needs = w.chars().skip(1).any(|c| c.is_uppercase()) && !w.contains('{');
            if needs {
                format!("{{{w}}}")
            } else {
                w.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn authors_field(authors: &[Author]) -> String {
    authors
        .iter()
        .map(|a| {
            if a.given.is_empty() {
                // Institutional authors stay together.
                format!("{{{}}}", escape(&a.family))
            } else {
                format!("{}, {}", escape(&a.family), escape(&a.given))
            }
        })
        .collect::<Vec<_>>()
        .join(" and ")
}

pub struct BibOptions {
    pub include_abstract: bool,
}

pub fn item_to_bibtex(item: &Item, opts: &BibOptions) -> String {
    let entry_type = match item.item_type.as_str() {
        "article" | "inproceedings" | "book" | "incollection" | "phdthesis" | "mastersthesis"
        | "techreport" | "misc" => item.item_type.as_str(),
        _ => "misc",
    };
    let mut fields: Vec<(String, String)> = vec![];
    fn add(fields: &mut Vec<(String, String)>, k: &str, v: String) {
        fields.push((k.to_string(), v));
    }
    if !item.authors.is_empty() {
        add(&mut fields, "author", authors_field(&item.authors));
    }
    add(&mut fields, "title", protect_title(&escape(&item.title)));
    if !item.venue.is_empty() {
        let key = match entry_type {
            "article" => "journal",
            "inproceedings" | "incollection" => "booktitle",
            "phdthesis" | "mastersthesis" => "school",
            "techreport" => "institution",
            _ => "howpublished",
        };
        add(&mut fields, key, escape(&item.venue));
    }
    if let Some(y) = item.year {
        add(&mut fields, "year", y.to_string());
    }
    for (k, v) in [
        ("volume", &item.volume),
        ("number", &item.issue),
        ("pages", &item.pages),
        ("publisher", &item.publisher),
    ] {
        if !v.is_empty() {
            add(&mut fields, k, escape(v));
        }
    }
    if let Some(doi) = item.doi.as_ref().filter(|d| !d.is_empty()) {
        add(&mut fields, "doi", doi.clone());
    }
    if let Some(ax) = item.arxiv_id.as_ref().filter(|d| !d.is_empty()) {
        add(&mut fields, "eprint", ax.clone());
        add(&mut fields, "archivePrefix", "arXiv".into());
    }
    if !item.url.is_empty() {
        add(&mut fields, "url", item.url.clone());
    }
    // Unmapped fields preserved from imports (e.g. editor, address, note).
    if let Some(extra) = item.extra.as_object() {
        for (k, v) in extra {
            if let Some(s) = v.as_str() {
                if !fields.iter().any(|(f, _)| f.eq_ignore_ascii_case(k)) {
                    add(&mut fields, k, s.to_string());
                }
            }
        }
    }
    if opts.include_abstract && !item.abstract_.is_empty() {
        add(&mut fields, "abstract", escape(&item.abstract_));
    }

    let mut out = String::new();
    let _ = writeln!(out, "@{entry_type}{{{},", item.citekey);
    let width = fields.iter().map(|(k, _)| k.len()).max().unwrap_or(0);
    for (k, v) in &fields {
        let _ = writeln!(out, "  {k:width$} = {{{v}}},");
    }
    out.push_str("}\n");
    out
}

pub fn items_to_bibtex(items: &[Item], opts: &BibOptions) -> String {
    items
        .iter()
        .map(|i| item_to_bibtex(i, opts))
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Library;
    use crate::library::items::ItemInput;

    #[test]
    fn serializes_article() {
        let lib = Library::open_in_memory().unwrap();
        let item = lib
            .create_item(ItemInput {
                item_type: "article".into(),
                title: "BERT: Pre-training & fine-tuning".into(),
                authors: vec![
                    Author { given: "Jacob".into(), family: "Devlin".into() },
                    Author { given: "".into(), family: "OpenAI Team".into() },
                ],
                year: Some(2019),
                venue: "NAACL".into(),
                doi: Some("10.18653/v1/N19-1423".into()),
                ..Default::default()
            })
            .unwrap();
        let bib = item_to_bibtex(&item, &BibOptions { include_abstract: false });
        assert!(bib.starts_with("@article{devlin2019bert,"));
        assert!(bib.contains("author  = {Devlin, Jacob and {OpenAI Team}}"));
        assert!(bib.contains("title   = {{BERT:} Pre-training \\& fine-tuning}"));
        assert!(bib.contains("journal = {NAACL}"));
        assert!(bib.contains("doi     = {10.18653/v1/N19-1423}"));
    }
}
