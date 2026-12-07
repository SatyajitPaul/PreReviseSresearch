//! PDF annotations (highlights, notes, areas), per-item notes and reading position.
//! See docs/contracts/m4-reader.md.

pub mod pdf_embed;

use crate::db::Library;
use crate::error::{AppError, AppResult};
use rusqlite::{params, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

pub const KINDS: [&str; 3] = ["highlight", "note", "area"];
pub const COLORS: [&str; 5] = ["yellow", "green", "blue", "pink", "purple"];

/// PDF user-space points, origin bottom-left (pdf.js convention); stored normalised x1<=x2, y1<=y2.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct Rect {
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
}

impl Rect {
    pub fn normalized(self) -> Rect {
        Rect {
            x1: self.x1.min(self.x2),
            y1: self.y1.min(self.y2),
            x2: self.x1.max(self.x2),
            y2: self.y1.max(self.y2),
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Annotation {
    pub id: i64,
    pub item_id: i64,
    /// 1-based.
    pub page: i64,
    /// "highlight" | "note" | "area"
    pub kind: String,
    /// "yellow" | "green" | "blue" | "pink" | "purple"
    pub color: String,
    pub rects: Vec<Rect>,
    pub quote: String,
    pub comment: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnnotationInput {
    pub item_id: i64,
    pub page: i64,
    pub kind: String,
    pub color: String,
    pub rects: Vec<Rect>,
    #[serde(default)]
    pub quote: String,
    #[serde(default)]
    pub comment: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ItemNote {
    pub id: i64,
    pub item_id: i64,
    pub body: String,
    pub modified_at: String,
}

const ANN_COLS: &str = "id, item_id, page, kind, color, rects, quote, comment, created_at";

fn row_to_annotation(r: &Row) -> rusqlite::Result<Annotation> {
    let rects: String = r.get(5)?;
    Ok(Annotation {
        id: r.get(0)?,
        item_id: r.get(1)?,
        page: r.get(2)?,
        kind: r.get(3)?,
        color: r.get(4)?,
        rects: serde_json::from_str(&rects).unwrap_or_default(),
        quote: r.get(6)?,
        comment: r.get(7)?,
        created_at: r.get(8)?,
    })
}

fn check_color(color: &str) -> AppResult<()> {
    if COLORS.contains(&color) {
        Ok(())
    } else {
        Err(AppError::msg(format!(
            "Unknown highlight colour \"{color}\" (use one of: {})",
            COLORS.join(", ")
        )))
    }
}

/// Top edge of the first rect; annotations without rects sort last on their page.
fn top_of(a: &Annotation) -> f64 {
    a.rects.first().map_or(f64::NEG_INFINITY, |r| r.y2)
}

impl Library {
    fn ensure_item(&self, item_id: i64) -> AppResult<()> {
        self.conn
            .query_row("SELECT 1 FROM items WHERE id = ?1", [item_id], |_| Ok(()))
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("item {item_id}")))
    }

    fn get_annotation(&self, id: i64) -> AppResult<Annotation> {
        self.conn
            .query_row(
                &format!("SELECT {ANN_COLS} FROM annotations WHERE id = ?1"),
                [id],
                row_to_annotation,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("annotation {id}")))
    }

    /// Ordered by page ASC, then top of first rect DESC (higher y = higher on the page), then id.
    pub fn list_annotations(&self, item_id: i64) -> AppResult<Vec<Annotation>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {ANN_COLS} FROM annotations WHERE item_id = ?1 ORDER BY page, id"
        ))?;
        let mut out: Vec<Annotation> = stmt
            .query_map([item_id], row_to_annotation)?
            .collect::<Result<_, _>>()?;
        out.sort_by(|a, b| {
            a.page
                .cmp(&b.page)
                .then_with(|| top_of(b).total_cmp(&top_of(a)))
                .then_with(|| a.id.cmp(&b.id))
        });
        Ok(out)
    }

    pub fn create_annotation(&self, input: AnnotationInput) -> AppResult<Annotation> {
        self.ensure_item(input.item_id)?;
        if input.page < 1 {
            return Err(AppError::msg("Page numbers start at 1"));
        }
        if !KINDS.contains(&input.kind.as_str()) {
            return Err(AppError::msg(format!(
                "Unknown annotation type \"{}\" (use highlight, note or area)",
                input.kind
            )));
        }
        check_color(&input.color)?;
        if input.kind == "note" && input.rects.len() != 1 {
            return Err(AppError::msg(
                "A note needs exactly one anchor position on the page",
            ));
        }
        let rects: Vec<Rect> = input.rects.into_iter().map(Rect::normalized).collect();
        self.conn.execute(
            "INSERT INTO annotations (item_id, page, kind, color, rects, quote, comment)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                input.item_id,
                input.page,
                input.kind,
                input.color,
                serde_json::to_string(&rects)?,
                input.quote,
                input.comment,
            ],
        )?;
        self.get_annotation(self.conn.last_insert_rowid())
    }

    /// Only the provided fields change.
    pub fn update_annotation(
        &self,
        id: i64,
        color: Option<String>,
        comment: Option<String>,
    ) -> AppResult<Annotation> {
        let current = self.get_annotation(id)?;
        if let Some(c) = &color {
            check_color(c)?;
        }
        if color.is_none() && comment.is_none() {
            return Ok(current);
        }
        self.conn.execute(
            "UPDATE annotations SET color = ?2, comment = ?3 WHERE id = ?1",
            params![
                id,
                color.unwrap_or(current.color),
                comment.unwrap_or(current.comment)
            ],
        )?;
        self.get_annotation(id)
    }

    pub fn delete_annotation(&self, id: i64) -> AppResult<()> {
        let n = self
            .conn
            .execute("DELETE FROM annotations WHERE id = ?1", [id])?;
        if n == 0 {
            return Err(AppError::NotFound(format!("annotation {id}")));
        }
        Ok(())
    }

    /// The single note attached to an item (notes.item_id = item_id, project_id NULL), if any.
    pub fn get_item_note(&self, item_id: i64) -> AppResult<Option<ItemNote>> {
        Ok(self
            .conn
            .query_row(
                "SELECT id, item_id, body, modified_at FROM notes
                 WHERE item_id = ?1 AND project_id IS NULL ORDER BY id LIMIT 1",
                [item_id],
                |r| {
                    Ok(ItemNote {
                        id: r.get(0)?,
                        item_id: r.get(1)?,
                        body: r.get(2)?,
                        modified_at: r.get(3)?,
                    })
                },
            )
            .optional()?)
    }

    /// Upsert: creates the note or replaces its body, and bumps modified_at.
    pub fn save_item_note(&self, item_id: i64, body: &str) -> AppResult<ItemNote> {
        self.ensure_item(item_id)?;
        match self.get_item_note(item_id)? {
            Some(existing) => {
                self.conn.execute(
                    "UPDATE notes SET body = ?2,
                        modified_at = strftime('%Y-%m-%dT%H:%M:%SZ','now')
                     WHERE id = ?1",
                    params![existing.id, body],
                )?;
                // Keep exactly one item note even if older data has duplicates.
                self.conn.execute(
                    "DELETE FROM notes WHERE item_id = ?1 AND project_id IS NULL AND id <> ?2",
                    params![item_id, existing.id],
                )?;
            }
            None => {
                self.conn.execute(
                    "INSERT INTO notes (item_id, project_id, body) VALUES (?1, NULL, ?2)",
                    params![item_id, body],
                )?;
            }
        }
        self.get_item_note(item_id)?
            .ok_or_else(|| AppError::NotFound(format!("note for item {item_id}")))
    }

    /// Clamps page to >= 1.
    pub fn set_last_page(&self, item_id: i64, page: i64) -> AppResult<()> {
        let n = self.conn.execute(
            "UPDATE items SET last_page = ?2 WHERE id = ?1",
            params![item_id, page.max(1)],
        )?;
        if n == 0 {
            return Err(AppError::NotFound(format!("item {item_id}")));
        }
        Ok(())
    }

    /// Markdown export of the item's note and annotations (format in the M4 contract).
    pub fn export_annotations_markdown(&self, item_id: i64) -> AppResult<String> {
        let item = self.get_item(item_id)?;
        let authors = item
            .authors
            .iter()
            .map(|a| {
                format!("{} {}", a.given.trim(), a.family.trim())
                    .trim()
                    .to_string()
            })
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(", ");
        let byline = [
            authors,
            item.year.map(|y| y.to_string()).unwrap_or_default(),
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(", ");
        let cite = format!("\\cite{{{}}}", item.citekey);
        let header = if byline.is_empty() {
            cite
        } else {
            format!("{byline} · {cite}")
        };

        let mut sections = vec![format!("# {}\n{header}", item.title)];

        if let Some(note) = self.get_item_note(item_id)? {
            let body = note.body.trim_end();
            if !body.trim().is_empty() {
                sections.push(format!("## Notes\n{body}"));
            }
        }

        let anns = self.list_annotations(item_id)?;
        if !anns.is_empty() {
            let mut s = String::from("## Highlights");
            for a in &anns {
                s.push_str(&format!("\n- **p. {}**", a.page));
                if a.kind == "note" {
                    s.push_str(" 📝");
                    if !a.comment.is_empty() {
                        s.push(' ');
                        s.push_str(&a.comment);
                    }
                } else {
                    if !(a.kind == "area" && a.quote.is_empty()) {
                        s.push_str(&format!(" “{}”", a.quote));
                    }
                    if !a.comment.is_empty() {
                        s.push_str(&format!("\n  - {}", a.comment));
                    }
                }
            }
            sections.push(s);
        }

        Ok(sections.join("\n\n") + "\n")
    }
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod impl_tests {
    use super::*;
    use crate::library::items::{Author, ItemFilter, ItemInput};

    fn lib_with_item() -> (Library, i64) {
        let lib = Library::open_in_memory().unwrap();
        let item = lib
            .create_item(ItemInput {
                title: "Attention Is All You Need".into(),
                authors: vec![
                    Author {
                        given: "Ashish".into(),
                        family: "Vaswani".into(),
                    },
                    Author {
                        given: "Noam".into(),
                        family: "Shazeer".into(),
                    },
                ],
                year: Some(2017),
                ..Default::default()
            })
            .unwrap();
        (lib, item.id)
    }

    fn rect(x1: f64, y1: f64, x2: f64, y2: f64) -> Rect {
        Rect { x1, y1, x2, y2 }
    }

    fn input(item_id: i64, page: i64, kind: &str, rects: Vec<Rect>) -> AnnotationInput {
        AnnotationInput {
            item_id,
            page,
            kind: kind.into(),
            color: "yellow".into(),
            rects,
            quote: String::new(),
            comment: String::new(),
        }
    }

    fn search(lib: &Library, q: &str) -> usize {
        lib.list_items(&ItemFilter {
            query: Some(q.into()),
            ..Default::default()
        })
        .unwrap()
        .len()
    }

    #[test]
    fn last_page_defaults_and_clamps() {
        let (lib, id) = lib_with_item();
        assert_eq!(lib.get_item(id).unwrap().last_page, 1);
        lib.set_last_page(id, 12).unwrap();
        assert_eq!(lib.get_item(id).unwrap().last_page, 12);
        lib.set_last_page(id, -3).unwrap();
        assert_eq!(lib.get_item(id).unwrap().last_page, 1);
        assert!(matches!(
            lib.set_last_page(999, 2),
            Err(AppError::NotFound(_))
        ));
    }

    #[test]
    fn create_normalises_and_orders() {
        let (lib, id) = lib_with_item();
        let low = lib
            .create_annotation(input(
                id,
                1,
                "highlight",
                vec![rect(50.0, 120.0, 10.0, 100.0)],
            ))
            .unwrap();
        assert_eq!(low.rects, vec![rect(10.0, 100.0, 50.0, 120.0)]);
        let high = lib
            .create_annotation(input(
                id,
                1,
                "highlight",
                vec![rect(0.0, 700.0, 10.0, 710.0)],
            ))
            .unwrap();
        let p2 = lib
            .create_annotation(input(id, 2, "area", vec![rect(0.0, 0.0, 1.0, 1.0)]))
            .unwrap();
        let ids: Vec<i64> = lib
            .list_annotations(id)
            .unwrap()
            .iter()
            .map(|a| a.id)
            .collect();
        assert_eq!(ids, vec![high.id, low.id, p2.id]);
    }

    #[test]
    fn validation_errors() {
        let (lib, id) = lib_with_item();
        let ok = vec![rect(0.0, 0.0, 1.0, 1.0)];
        assert!(matches!(
            lib.create_annotation(input(999, 1, "highlight", ok.clone())),
            Err(AppError::NotFound(_))
        ));
        assert!(matches!(
            lib.create_annotation(input(id, 0, "highlight", ok.clone())),
            Err(AppError::Msg(_))
        ));
        assert!(matches!(
            lib.create_annotation(input(id, 1, "squiggle", ok.clone())),
            Err(AppError::Msg(_))
        ));
        let mut bad_color = input(id, 1, "highlight", ok.clone());
        bad_color.color = "orange".into();
        assert!(matches!(
            lib.create_annotation(bad_color),
            Err(AppError::Msg(_))
        ));
        assert!(matches!(
            lib.create_annotation(input(id, 1, "note", vec![ok[0], ok[0]])),
            Err(AppError::Msg(_))
        ));
        let a = lib.create_annotation(input(id, 1, "note", ok)).unwrap();
        assert!(matches!(
            lib.update_annotation(a.id, Some("orange".into()), None),
            Err(AppError::Msg(_))
        ));
        assert!(matches!(
            lib.update_annotation(999, None, None),
            Err(AppError::NotFound(_))
        ));
        assert!(matches!(
            lib.delete_annotation(999),
            Err(AppError::NotFound(_))
        ));
    }

    #[test]
    fn update_changes_only_given_fields_and_delete() {
        let (lib, id) = lib_with_item();
        let a = lib
            .create_annotation(input(id, 1, "highlight", vec![rect(0.0, 0.0, 1.0, 1.0)]))
            .unwrap();
        let a2 = lib
            .update_annotation(a.id, None, Some("key point".into()))
            .unwrap();
        assert_eq!(
            (a2.color.as_str(), a2.comment.as_str()),
            ("yellow", "key point")
        );
        let a3 = lib
            .update_annotation(a.id, Some("blue".into()), None)
            .unwrap();
        assert_eq!(
            (a3.color.as_str(), a3.comment.as_str()),
            ("blue", "key point")
        );
        lib.delete_annotation(a.id).unwrap();
        assert!(lib.list_annotations(id).unwrap().is_empty());
    }

    #[test]
    fn item_note_upsert_keeps_one_row() {
        let (lib, id) = lib_with_item();
        assert!(lib.get_item_note(id).unwrap().is_none());
        let n1 = lib.save_item_note(id, "first").unwrap();
        let n2 = lib.save_item_note(id, "second").unwrap();
        assert_eq!(n1.id, n2.id);
        assert_eq!(lib.get_item_note(id).unwrap().unwrap().body, "second");
        let count: i64 = lib
            .conn
            .query_row("SELECT count(*) FROM notes WHERE item_id = ?1", [id], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(count, 1);
        assert!(matches!(
            lib.save_item_note(999, "x"),
            Err(AppError::NotFound(_))
        ));
    }

    #[test]
    fn highlights_and_notes_are_searchable() {
        let (lib, id) = lib_with_item();
        assert_eq!(search(&lib, "zebrafish"), 0);
        let mut h = input(id, 1, "highlight", vec![rect(0.0, 0.0, 1.0, 1.0)]);
        h.quote = "zebrafish larvae".into();
        let a = lib.create_annotation(h).unwrap();
        assert_eq!(search(&lib, "zebrafish"), 1);

        lib.update_annotation(a.id, None, Some("quokka".into()))
            .unwrap();
        assert_eq!(search(&lib, "quokka"), 1);
        lib.delete_annotation(a.id).unwrap();
        assert_eq!(search(&lib, "zebrafish"), 0);

        lib.save_item_note(id, "pangolin thoughts").unwrap();
        assert_eq!(search(&lib, "pangolin"), 1);
        lib.save_item_note(id, "armadillo").unwrap();
        assert_eq!(search(&lib, "pangolin"), 0);
        assert_eq!(search(&lib, "armadillo"), 1);

        // Moving the reading position must not drop the item from search.
        lib.set_last_page(id, 4).unwrap();
        assert_eq!(search(&lib, "armadillo"), 1);
        assert_eq!(search(&lib, "attention"), 1);
    }

    #[test]
    fn markdown_export_format() {
        let (lib, id) = lib_with_item();
        let key = lib.get_item(id).unwrap().citekey;
        assert_eq!(
            lib.export_annotations_markdown(id).unwrap(),
            format!(
                "# Attention Is All You Need\nAshish Vaswani, Noam Shazeer, 2017 · \\cite{{{key}}}\n"
            )
        );

        lib.save_item_note(id, "Great paper.\n").unwrap();
        let mut h = input(id, 3, "highlight", vec![rect(0.0, 500.0, 1.0, 510.0)]);
        h.quote = "Attention is all".into();
        h.comment = "core claim".into();
        lib.create_annotation(h).unwrap();
        let mut n = input(id, 3, "note", vec![rect(0.0, 100.0, 1.0, 110.0)]);
        n.comment = "check eq. 2".into();
        lib.create_annotation(n).unwrap();
        lib.create_annotation(input(id, 5, "area", vec![rect(0.0, 0.0, 1.0, 1.0)]))
            .unwrap();
        let mut plain = input(id, 1, "highlight", vec![rect(0.0, 0.0, 1.0, 1.0)]);
        plain.quote = "Abstract".into();
        lib.create_annotation(plain).unwrap();

        assert_eq!(
            lib.export_annotations_markdown(id).unwrap(),
            format!(
                "# Attention Is All You Need\n\
                 Ashish Vaswani, Noam Shazeer, 2017 · \\cite{{{key}}}\n\
                 \n\
                 ## Notes\n\
                 Great paper.\n\
                 \n\
                 ## Highlights\n\
                 - **p. 1** “Abstract”\n\
                 - **p. 3** “Attention is all”\n  - core claim\n\
                 - **p. 3** 📝 check eq. 2\n\
                 - **p. 5**\n"
            )
        );
        assert!(matches!(
            lib.export_annotations_markdown(999),
            Err(AppError::NotFound(_))
        ));
    }

    #[test]
    fn annotations_cascade_with_item() {
        let (lib, id) = lib_with_item();
        lib.create_annotation(input(id, 1, "highlight", vec![rect(0.0, 0.0, 1.0, 1.0)]))
            .unwrap();
        lib.save_item_note(id, "n").unwrap();
        lib.delete_items(&[id]).unwrap();
        assert!(lib.list_annotations(id).unwrap().is_empty());
        assert!(lib.get_item_note(id).unwrap().is_none());
    }

    fn fts_count(lib: &Library, kind: &str, item_id: i64) -> i64 {
        lib.conn
            .query_row(
                "SELECT count(*) FROM search_fts WHERE kind = ?1 AND item_id = ?2",
                params![kind, item_id],
                |r| r.get(0),
            )
            .unwrap()
    }

    fn item_fts_rowid(lib: &Library, item_id: i64) -> i64 {
        lib.conn
            .query_row(
                "SELECT rowid FROM search_fts WHERE kind = 'item' AND item_id = ?1",
                [item_id],
                |r| r.get(0),
            )
            .unwrap()
    }

    #[test]
    fn item_reindexes_on_title_and_fulltext_change() {
        let (lib, id) = lib_with_item();
        let input = ItemInput {
            citekey: Some(lib.get_item(id).unwrap().citekey),
            title: "Gradient Descent Revisited".into(),
            ..Default::default()
        };
        lib.update_item(id, input).unwrap();
        assert_eq!(search(&lib, "revisited"), 1);
        assert_eq!(search(&lib, "attention"), 0);

        lib.set_item_pdf(id, Some("pdfs/x.pdf"), "ocelot habitats")
            .unwrap();
        assert_eq!(search(&lib, "ocelot"), 1);
        lib.set_item_pdf(id, Some("pdfs/x.pdf"), "lynx").unwrap();
        assert_eq!(search(&lib, "ocelot"), 0);
        assert_eq!(search(&lib, "lynx"), 1);
        assert_eq!(fts_count(&lib, "item", id), 1);
    }

    #[test]
    fn non_search_updates_do_not_touch_fts() {
        let (lib, id) = lib_with_item();
        let mut h = input(id, 1, "highlight", vec![rect(0.0, 0.0, 1.0, 1.0)]);
        h.quote = "capybara".into();
        lib.create_annotation(h).unwrap();
        let rowid_before = item_fts_rowid(&lib, id);
        for p in 1..=50 {
            lib.set_last_page(id, p).unwrap();
        }
        lib.set_item_status(id, "read", 4).unwrap();
        assert_eq!(fts_count(&lib, "item", id), 1);
        assert_eq!(fts_count(&lib, "annotation", id), 1);
        // Same rowid: the row was never deleted and re-inserted.
        assert_eq!(item_fts_rowid(&lib, id), rowid_before);
        assert_eq!(search(&lib, "capybara"), 1);
        assert_eq!(search(&lib, "attention"), 1);
    }
}
