use crate::db::Library;
use crate::error::{AppError, AppResult};
use crate::library::ids;
use rusqlite::{params, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct Author {
    #[serde(default)]
    pub given: String,
    #[serde(default)]
    pub family: String,
}

/// Fields the user (or a metadata source) can supply for an item.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ItemInput {
    pub citekey: Option<String>,
    pub item_type: String,
    pub title: String,
    pub authors: Vec<Author>,
    pub year: Option<i64>,
    pub venue: String,
    pub volume: String,
    pub issue: String,
    pub pages: String,
    pub publisher: String,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub url: String,
    #[serde(rename = "abstract")]
    pub abstract_: String,
    pub extra: serde_json::Map<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: i64,
    pub citekey: String,
    pub item_type: String,
    pub title: String,
    pub authors: Vec<Author>,
    pub year: Option<i64>,
    pub venue: String,
    pub volume: String,
    pub issue: String,
    pub pages: String,
    pub publisher: String,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub url: String,
    #[serde(rename = "abstract")]
    pub abstract_: String,
    pub extra: serde_json::Value,
    pub pdf_path: Option<String>,
    pub read_status: String,
    pub rating: i64,
    pub added_at: String,
    pub modified_at: String,
    /// 1-based page the reader was last on.
    pub last_page: i64,
    pub tags: Vec<String>,
    pub collection_ids: Vec<i64>,
    pub ai_score: Option<i64>,
    pub ai_scanned_at: Option<String>,
}

const ITEM_COLS: &str = "id, citekey, item_type, title, authors, year, venue, volume, issue, pages, \
    publisher, doi, arxiv_id, url, abstract, extra, pdf_path, read_status, rating, added_at, modified_at, last_page, ai_score, ai_scanned_at";

fn row_to_item(r: &Row) -> rusqlite::Result<Item> {
    let authors: String = r.get(4)?;
    let extra: String = r.get(15)?;
    Ok(Item {
        id: r.get(0)?,
        citekey: r.get(1)?,
        item_type: r.get(2)?,
        title: r.get(3)?,
        authors: serde_json::from_str(&authors).unwrap_or_default(),
        year: r.get(5)?,
        venue: r.get(6)?,
        volume: r.get(7)?,
        issue: r.get(8)?,
        pages: r.get(9)?,
        publisher: r.get(10)?,
        doi: r.get(11)?,
        arxiv_id: r.get(12)?,
        url: r.get(13)?,
        abstract_: r.get(14)?,
        extra: serde_json::from_str(&extra).unwrap_or(serde_json::json!({})),
        pdf_path: r.get(16)?,
        read_status: r.get(17)?,
        rating: r.get(18)?,
        added_at: r.get(19)?,
        modified_at: r.get(20)?,
        last_page: r.get(21)?,
        tags: vec![],
        collection_ids: vec![],
        ai_score: r.get(22)?,
        ai_scanned_at: r.get(23)?,
    })
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ItemFilter {
    pub collection_id: Option<i64>,
    pub tag: Option<String>,
    pub read_status: Option<String>,
    pub query: Option<String>,
    pub unfiled: bool,
}

/// Turn free text into a safe FTS5 prefix query: `foo bar` -> `"foo"* "bar"*`.
pub fn fts_query(q: &str) -> Option<String> {
    let terms: Vec<String> = q
        .split_whitespace()
        .map(|t| t.replace('"', ""))
        .filter(|t| !t.is_empty())
        .map(|t| format!("\"{t}\"*"))
        .collect();
    (!terms.is_empty()).then(|| terms.join(" "))
}

impl Library {
    pub fn citekey_exists(&self, key: &str) -> bool {
        self.conn
            .query_row("SELECT 1 FROM items WHERE citekey = ?1", [key], |_| Ok(()))
            .optional()
            .ok()
            .flatten()
            .is_some()
    }

    pub fn make_citekey(&self, input: &ItemInput) -> String {
        let base = ids::base_citekey(
            input.authors.first().map(|a| a.family.as_str()),
            input.year,
            &input.title,
        );
        ids::unique_citekey(&base, |k| self.citekey_exists(k))
    }

    /// Find an existing item that is the same work (DOI, arXiv id or title).
    pub fn find_duplicate(&self, input: &ItemInput) -> AppResult<Option<i64>> {
        if let Some(doi) = &input.doi {
            if let Some(id) = self
                .conn
                .query_row(
                    "SELECT id FROM items WHERE lower(doi) = lower(?1)",
                    [doi],
                    |r| r.get(0),
                )
                .optional()?
            {
                return Ok(Some(id));
            }
        }
        if let Some(ax) = &input.arxiv_id {
            if let Some(id) = self
                .conn
                .query_row("SELECT id FROM items WHERE arxiv_id = ?1", [ax], |r| r.get(0))
                .optional()?
            {
                return Ok(Some(id));
            }
        }
        let norm = ids::normalize_title(&input.title);
        if norm.len() >= 12 {
            let mut stmt = self
                .conn
                .prepare("SELECT id, title FROM items WHERE year IS ?1 OR ?1 IS NULL")?;
            let rows = stmt.query_map([input.year], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
            })?;
            for row in rows {
                let (id, title) = row?;
                if ids::normalize_title(&title) == norm {
                    return Ok(Some(id));
                }
            }
        }
        Ok(None)
    }

    pub fn create_item(&self, mut input: ItemInput) -> AppResult<Item> {
        if input.item_type.is_empty() {
            input.item_type = "article".into();
        }
        let citekey = match input.citekey.take().filter(|k| !k.trim().is_empty()) {
            Some(k) => ids::unique_citekey(k.trim(), |c| self.citekey_exists(c)),
            None => self.make_citekey(&input),
        };
        self.conn.execute(
            "INSERT INTO items (citekey, item_type, title, authors, year, venue, volume, issue, pages,
                publisher, doi, arxiv_id, url, abstract, extra)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                citekey,
                input.item_type,
                input.title,
                serde_json::to_string(&input.authors)?,
                input.year,
                input.venue,
                input.volume,
                input.issue,
                input.pages,
                input.publisher,
                input.doi,
                input.arxiv_id,
                input.url,
                input.abstract_,
                serde_json::to_string(&input.extra)?,
            ],
        )?;
        self.get_item(self.conn.last_insert_rowid())
    }

    pub fn update_item(&self, id: i64, input: ItemInput) -> AppResult<Item> {
        let current = self.get_item(id)?;
        let citekey = match input.citekey.filter(|k| !k.trim().is_empty()) {
            Some(k) if k.trim() != current.citekey => {
                ids::unique_citekey(k.trim(), |c| self.citekey_exists(c))
            }
            _ => current.citekey,
        };
        self.conn.execute(
            "UPDATE items SET citekey=?2, item_type=?3, title=?4, authors=?5, year=?6, venue=?7,
                volume=?8, issue=?9, pages=?10, publisher=?11, doi=?12, arxiv_id=?13, url=?14,
                abstract=?15, extra=?16, modified_at=strftime('%Y-%m-%dT%H:%M:%SZ','now')
             WHERE id=?1",
            params![
                id,
                citekey,
                input.item_type,
                input.title,
                serde_json::to_string(&input.authors)?,
                input.year,
                input.venue,
                input.volume,
                input.issue,
                input.pages,
                input.publisher,
                input.doi.filter(|s| !s.trim().is_empty()),
                input.arxiv_id.filter(|s| !s.trim().is_empty()),
                input.url,
                input.abstract_,
                serde_json::to_string(&input.extra)?,
            ],
        )?;
        self.get_item(id)
    }

    pub fn set_item_status(&self, id: i64, read_status: &str, rating: i64) -> AppResult<()> {
        if !["unread", "reading", "read"].contains(&read_status) {
            return Err(AppError::msg("Invalid read status"));
        }
        self.conn.execute(
            "UPDATE items SET read_status=?2, rating=?3 WHERE id=?1",
            params![id, read_status, rating.clamp(0, 5)],
        )?;
        Ok(())
    }

    pub fn set_item_pdf(&self, id: i64, rel_path: Option<&str>, fulltext: &str) -> AppResult<()> {
        self.conn.execute(
            "UPDATE items SET pdf_path=?2, fulltext=?3 WHERE id=?1",
            params![id, rel_path, fulltext],
        )?;
        Ok(())
    }

    pub fn get_item(&self, id: i64) -> AppResult<Item> {
        let mut item = self
            .conn
            .query_row(
                &format!("SELECT {ITEM_COLS} FROM items WHERE id = ?1"),
                [id],
                row_to_item,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("item {id}")))?;
        self.attach_relations(std::slice::from_mut(&mut item))?;
        Ok(item)
    }

    pub fn get_item_by_citekey(&self, key: &str) -> AppResult<Option<Item>> {
        let id: Option<i64> = self
            .conn
            .query_row("SELECT id FROM items WHERE citekey = ?1", [key], |r| r.get(0))
            .optional()?;
        id.map(|id| self.get_item(id)).transpose()
    }

    fn attach_relations(&self, items: &mut [Item]) -> AppResult<()> {
        if items.is_empty() {
            return Ok(());
        }
        if items.len() == 1 {
            let item = &mut items[0];
            let mut tag_stmt = self.conn.prepare_cached(
                "SELECT t.name FROM tags t JOIN item_tags it ON it.tag_id = t.id
                 WHERE it.item_id = ?1 ORDER BY t.name",
            )?;
            let mut col_stmt = self
                .conn
                .prepare_cached("SELECT collection_id FROM collection_items WHERE item_id = ?1")?;
            item.tags = tag_stmt
                .query_map([item.id], |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            item.collection_ids = col_stmt
                .query_map([item.id], |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            return Ok(());
        }

        // Batched load avoids 2N+1 queries when listing large libraries.
        let mut by_id: std::collections::HashMap<i64, usize> =
            std::collections::HashMap::with_capacity(items.len());
        for (idx, it) in items.iter().enumerate() {
            by_id.insert(it.id, idx);
        }

        let mut tag_stmt = self.conn.prepare_cached(
            "SELECT it.item_id, t.name FROM item_tags it JOIN tags t ON t.id = it.tag_id
             ORDER BY it.item_id, t.name",
        )?;
        let tag_rows = tag_stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
        for row in tag_rows {
            let (item_id, name) = row?;
            if let Some(&idx) = by_id.get(&item_id) {
                items[idx].tags.push(name);
            }
        }

        let mut col_stmt = self
            .conn
            .prepare_cached("SELECT item_id, collection_id FROM collection_items")?;
        let col_rows = col_stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))?;
        for row in col_rows {
            let (item_id, col_id) = row?;
            if let Some(&idx) = by_id.get(&item_id) {
                items[idx].collection_ids.push(col_id);
            }
        }
        Ok(())
    }

    pub fn list_items(&self, f: &ItemFilter) -> AppResult<Vec<Item>> {
        let mut sql = format!("SELECT {ITEM_COLS} FROM items i WHERE 1=1");
        let mut args: Vec<rusqlite::types::Value> = vec![];
        if let Some(cid) = f.collection_id {
            sql.push_str(
                " AND id IN (SELECT item_id FROM collection_items WHERE collection_id = ?)",
            );
            args.push(cid.into());
        }
        if f.unfiled {
            sql.push_str(" AND id NOT IN (SELECT item_id FROM collection_items)");
        }
        if let Some(tag) = &f.tag {
            sql.push_str(
                " AND id IN (SELECT it.item_id FROM item_tags it JOIN tags t ON t.id = it.tag_id
                   WHERE t.name = ? COLLATE NOCASE)",
            );
            args.push(tag.clone().into());
        }
        if let Some(rs) = &f.read_status {
            sql.push_str(" AND read_status = ?");
            args.push(rs.clone().into());
        }
        if let Some(q) = f.query.as_deref().and_then(fts_query) {
            sql.push_str(" AND id IN (SELECT item_id FROM search_fts WHERE search_fts MATCH ?)");
            args.push(q.into());
        }
        sql.push_str(" ORDER BY added_at DESC, id DESC");
        let mut stmt = self.conn.prepare(&sql)?;
        let mut items: Vec<Item> = stmt
            .query_map(rusqlite::params_from_iter(args), row_to_item)?
            .collect::<Result<_, _>>()?;
        self.attach_relations(&mut items)?;
        Ok(items)
    }

    /// Delete items; returns the relative PDF paths that should be removed from disk.
    pub fn delete_items(&self, ids: &[i64]) -> AppResult<Vec<String>> {
        let mut pdfs = vec![];
        for id in ids {
            let pdf: Option<String> = self
                .conn
                .query_row("SELECT pdf_path FROM items WHERE id = ?1", [id], |r| r.get(0))
                .optional()?
                .flatten();
            pdfs.extend(pdf);
            self.conn.execute("DELETE FROM items WHERE id = ?1", [id])?;
        }
        Ok(pdfs)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> ItemInput {
        ItemInput {
            title: "Attention Is All You Need".into(),
            authors: vec![Author {
                given: "Ashish".into(),
                family: "Vaswani".into(),
            }],
            year: Some(2017),
            arxiv_id: Some("1706.03762".into()),
            ..Default::default()
        }
    }

    #[test]
    fn create_get_list_and_search() {
        let lib = Library::open_in_memory().unwrap();
        let item = lib.create_item(sample()).unwrap();
        assert_eq!(item.citekey, "vaswani2017attention");
        let second = lib
            .create_item(ItemInput {
                arxiv_id: None,
                ..sample()
            })
            .unwrap();
        assert_eq!(second.citekey, "vaswani2017attentiona");

        let found = lib
            .list_items(&ItemFilter {
                query: Some("attent".into()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(found.len(), 2);
        let none = lib
            .list_items(&ItemFilter {
                query: Some("diffusion".into()),
                ..Default::default()
            })
            .unwrap();
        assert!(none.is_empty());
    }

    #[test]
    fn duplicate_detection() {
        let lib = Library::open_in_memory().unwrap();
        let item = lib.create_item(sample()).unwrap();
        let dup = ItemInput {
            arxiv_id: None,
            ..sample()
        };
        assert_eq!(lib.find_duplicate(&dup).unwrap(), Some(item.id));
        let by_arxiv = ItemInput {
            title: "different".into(),
            ..sample()
        };
        assert_eq!(lib.find_duplicate(&by_arxiv).unwrap(), Some(item.id));
    }
}
