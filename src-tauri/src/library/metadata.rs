//! Metadata lookup from Crossref (DOI) and arXiv.

use crate::error::{AppError, AppResult};
use crate::library::ids::Identifier;
use crate::library::items::{Author, ItemInput};
use serde_json::Value;
use std::time::Duration;

fn client(contact_email: Option<&str>) -> AppResult<reqwest::Client> {
    // Reuse a shared HTTP client when no custom polite-pool email is set.
    let email = contact_email.map(str::trim).filter(|e| !e.is_empty());
    if email.is_none() {
        static DEFAULT_CLIENT: once_cell::sync::Lazy<Result<reqwest::Client, String>> =
            once_cell::sync::Lazy::new(|| {
                reqwest::Client::builder()
                    .user_agent("PreReviseResearch/0.1")
                    .timeout(Duration::from_secs(20))
                    .build()
                    .map_err(|e| e.to_string())
            });
        return DEFAULT_CLIENT.clone().map_err(AppError::msg);
    }
    let ua = format!("PreReviseResearch/0.1 (mailto:{})", email.unwrap());
    Ok(reqwest::Client::builder()
        .user_agent(ua)
        .timeout(Duration::from_secs(20))
        .build()?)
}

pub async fn fetch(id: &Identifier, contact_email: Option<&str>) -> AppResult<ItemInput> {
    match id {
        Identifier::Doi(doi) => fetch_crossref(doi, contact_email).await,
        Identifier::Arxiv(ax) => fetch_arxiv(ax, contact_email).await,
    }
}

pub async fn fetch_crossref(doi: &str, contact_email: Option<&str>) -> AppResult<ItemInput> {
    let url = format!(
        "https://api.crossref.org/works/{}",
        urlencode_path(doi)
    );
    let resp = client(contact_email)?.get(url).send().await?;
    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(AppError::NotFound(format!("DOI {doi} on Crossref")));
    }
    let v: Value = resp.error_for_status()?.json().await?;
    Ok(parse_crossref(&v["message"], doi))
}

fn urlencode_path(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            'A'..='Z' | 'a'..='z' | '0'..='9' | '-' | '.' | '_' | '~' | '/' | '(' | ')' => {
                c.to_string()
            }
            _ => {
                let mut buf = [0u8; 4];
                c.encode_utf8(&mut buf)
                    .bytes()
                    .map(|b| format!("%{b:02X}"))
                    .collect()
            }
        })
        .collect()
}

fn first_str(v: &Value) -> String {
    match v {
        Value::Array(a) => a.first().and_then(|x| x.as_str()).unwrap_or("").to_string(),
        Value::String(s) => s.clone(),
        _ => String::new(),
    }
}

fn strip_jats(s: &str) -> String {
    let re = regex::Regex::new(r"<[^>]+>").unwrap();
    re.replace_all(s, "").split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn parse_crossref(m: &Value, doi: &str) -> ItemInput {
    let item_type = match m["type"].as_str().unwrap_or("") {
        "journal-article" => "article",
        "proceedings-article" => "inproceedings",
        "book" | "monograph" | "edited-book" => "book",
        "book-chapter" => "incollection",
        "posted-content" => "misc",
        "dissertation" => "phdthesis",
        "report" => "techreport",
        _ => "article",
    };
    let authors = m["author"]
        .as_array()
        .map(|a| {
            a.iter()
                .map(|p| Author {
                    given: p["given"].as_str().unwrap_or("").to_string(),
                    family: p["family"]
                        .as_str()
                        .or(p["name"].as_str())
                        .unwrap_or("")
                        .to_string(),
                })
                .collect()
        })
        .unwrap_or_default();
    let year = ["issued", "published-print", "published-online", "created"]
        .iter()
        .find_map(|k| m[*k]["date-parts"][0][0].as_i64());
    ItemInput {
        item_type: item_type.into(),
        title: strip_jats(&first_str(&m["title"])),
        authors,
        year,
        venue: first_str(&m["container-title"]),
        volume: m["volume"].as_str().unwrap_or("").into(),
        issue: m["issue"].as_str().unwrap_or("").into(),
        pages: m["page"].as_str().unwrap_or("").replace('-', "--"),
        publisher: m["publisher"].as_str().unwrap_or("").into(),
        doi: Some(m["DOI"].as_str().unwrap_or(doi).to_string()),
        url: m["URL"].as_str().unwrap_or("").into(),
        abstract_: m["abstract"].as_str().map(strip_jats).unwrap_or_default(),
        ..Default::default()
    }
}

pub async fn fetch_arxiv(id: &str, contact_email: Option<&str>) -> AppResult<ItemInput> {
    let url = format!("https://export.arxiv.org/api/query?id_list={id}");
    let body = client(contact_email)?
        .get(url)
        .send()
        .await?
        .error_for_status()?
        .text()
        .await?;
    parse_arxiv(&body, id)
}

pub fn parse_arxiv(xml: &str, id: &str) -> AppResult<ItemInput> {
    let doc = roxmltree::Document::parse(xml).map_err(|e| AppError::msg(e.to_string()))?;
    let entry = doc
        .descendants()
        .find(|n| n.has_tag_name("entry"))
        .ok_or_else(|| AppError::NotFound(format!("arXiv {id}")))?;
    let text = |name: &str| {
        entry
            .children()
            .find(|n| n.has_tag_name(name))
            .and_then(|n| n.text())
            .map(|t| t.split_whitespace().collect::<Vec<_>>().join(" "))
            .unwrap_or_default()
    };
    let title = text("title");
    if title.is_empty() || title == "Error" {
        return Err(AppError::NotFound(format!("arXiv {id}")));
    }
    let authors = entry
        .children()
        .filter(|n| n.has_tag_name("author"))
        .filter_map(|a| a.children().find(|n| n.has_tag_name("name")))
        .filter_map(|n| n.text())
        .map(split_name)
        .collect();
    let year = text("published").get(0..4).and_then(|y| y.parse().ok());
    let doi = entry
        .children()
        .find(|n| n.has_tag_name("doi"))
        .and_then(|n| n.text())
        .map(|s| s.trim().to_string());
    let journal_ref = text("journal_ref");
    Ok(ItemInput {
        item_type: if journal_ref.is_empty() { "misc" } else { "article" }.into(),
        title,
        authors,
        year,
        venue: if journal_ref.is_empty() {
            format!("arXiv preprint arXiv:{id}")
        } else {
            journal_ref
        },
        publisher: String::new(),
        doi,
        arxiv_id: Some(id.to_string()),
        url: format!("https://arxiv.org/abs/{id}"),
        abstract_: text("summary"),
        ..Default::default()
    })
}

/// "Ashish Vaswani" -> given "Ashish", family "Vaswani"; "Vaswani, Ashish" handled too.
pub fn split_name(name: &str) -> Author {
    let name = name.trim();
    if let Some((family, given)) = name.split_once(',') {
        return Author {
            given: given.trim().into(),
            family: family.trim().into(),
        };
    }
    match name.rsplit_once(' ') {
        Some((given, family)) => Author {
            given: given.trim().into(),
            family: family.trim().into(),
        },
        None => Author {
            given: String::new(),
            family: name.into(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crossref_parsing() {
        let v: Value = serde_json::json!({
            "type": "journal-article",
            "title": ["Deep <i>learning</i>"],
            "author": [{"given": "Yann", "family": "LeCun"}, {"given": "Yoshua", "family": "Bengio"}],
            "issued": {"date-parts": [[2015, 5, 27]]},
            "container-title": ["Nature"],
            "volume": "521", "issue": "7553", "page": "436-444",
            "publisher": "Springer", "DOI": "10.1038/nature14539",
            "abstract": "<jats:p>Deep learning allows</jats:p>"
        });
        let it = parse_crossref(&v, "10.1038/nature14539");
        assert_eq!(it.title, "Deep learning");
        assert_eq!(it.year, Some(2015));
        assert_eq!(it.pages, "436--444");
        assert_eq!(it.authors[0].family, "LeCun");
        assert_eq!(it.abstract_, "Deep learning allows");
    }

    #[test]
    fn arxiv_parsing() {
        let xml = r#"<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
          <entry><id>http://arxiv.org/abs/1706.03762v7</id>
          <published>2017-06-12T17:57:34Z</published>
          <title>Attention Is All
            You Need</title>
          <summary>  The dominant sequence transduction models </summary>
          <author><name>Ashish Vaswani</name></author><author><name>Noam Shazeer</name></author>
          </entry></feed>"#;
        let it = parse_arxiv(xml, "1706.03762").unwrap();
        assert_eq!(it.title, "Attention Is All You Need");
        assert_eq!(it.year, Some(2017));
        assert_eq!(it.authors.len(), 2);
        assert_eq!(it.authors[0].family, "Vaswani");
        assert_eq!(it.arxiv_id.as_deref(), Some("1706.03762"));
    }
}
