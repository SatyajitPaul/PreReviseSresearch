//! Tags and collections.

use crate::db::Library;
use crate::error::AppResult;
use rusqlite::params;
use serde::Serialize;

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: i64,
    pub name: String,
    pub color: String,
    pub count: i64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub parent_id: Option<i64>,
    pub count: i64,
}

impl Library {
    pub fn list_tags(&self) -> AppResult<Vec<Tag>> {
        let mut stmt = self.conn.prepare(
            "SELECT t.id, t.name, t.color, count(it.item_id) FROM tags t
             LEFT JOIN item_tags it ON it.tag_id = t.id
             GROUP BY t.id ORDER BY t.name COLLATE NOCASE",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(Tag {
                id: r.get(0)?,
                name: r.get(1)?,
                color: r.get(2)?,
                count: r.get(3)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    fn tag_id(&self, name: &str) -> AppResult<i64> {
        self.conn
            .execute("INSERT OR IGNORE INTO tags(name) VALUES (?1)", [name])?;
        Ok(self
            .conn
            .query_row("SELECT id FROM tags WHERE name = ?1", [name], |r| r.get(0))?)
    }

    /// Replace an item's tags with `tags`; unused tags are dropped.
    pub fn set_item_tags(&self, item_id: i64, tags: &[String]) -> AppResult<()> {
        self.conn
            .execute("DELETE FROM item_tags WHERE item_id = ?1", [item_id])?;
        for t in tags.iter().map(|t| t.trim()).filter(|t| !t.is_empty()) {
            let tid = self.tag_id(t)?;
            self.conn.execute(
                "INSERT OR IGNORE INTO item_tags(item_id, tag_id) VALUES (?1, ?2)",
                params![item_id, tid],
            )?;
        }
        self.conn.execute(
            "DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM item_tags)",
            [],
        )?;
        Ok(())
    }

    pub fn add_tag_to_items(&self, item_ids: &[i64], tag: &str) -> AppResult<()> {
        let tid = self.tag_id(tag.trim())?;
        for id in item_ids {
            self.conn.execute(
                "INSERT OR IGNORE INTO item_tags(item_id, tag_id) VALUES (?1, ?2)",
                params![id, tid],
            )?;
        }
        Ok(())
    }

    pub fn list_collections(&self) -> AppResult<Vec<Collection>> {
        let mut stmt = self.conn.prepare(
            "SELECT c.id, c.name, c.parent_id, count(ci.item_id) FROM collections c
             LEFT JOIN collection_items ci ON ci.collection_id = c.id
             GROUP BY c.id ORDER BY c.name COLLATE NOCASE",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(Collection {
                id: r.get(0)?,
                name: r.get(1)?,
                parent_id: r.get(2)?,
                count: r.get(3)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn create_collection(&self, name: &str, parent_id: Option<i64>) -> AppResult<i64> {
        self.conn.execute(
            "INSERT INTO collections(name, parent_id) VALUES (?1, ?2)",
            params![name.trim(), parent_id],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn rename_collection(&self, id: i64, name: &str) -> AppResult<()> {
        self.conn.execute(
            "UPDATE collections SET name = ?2 WHERE id = ?1",
            params![id, name.trim()],
        )?;
        Ok(())
    }

    pub fn delete_collection(&self, id: i64) -> AppResult<()> {
        self.conn
            .execute("DELETE FROM collections WHERE id = ?1", [id])?;
        Ok(())
    }

    pub fn add_to_collection(&self, collection_id: i64, item_ids: &[i64]) -> AppResult<()> {
        for id in item_ids {
            self.conn.execute(
                "INSERT OR IGNORE INTO collection_items(collection_id, item_id) VALUES (?1, ?2)",
                params![collection_id, id],
            )?;
        }
        Ok(())
    }

    pub fn remove_from_collection(&self, collection_id: i64, item_ids: &[i64]) -> AppResult<()> {
        for id in item_ids {
            self.conn.execute(
                "DELETE FROM collection_items WHERE collection_id = ?1 AND item_id = ?2",
                params![collection_id, id],
            )?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use crate::db::Library;
    use crate::library::items::{ItemFilter, ItemInput};

    #[test]
    fn tags_and_collections() {
        let lib = Library::open_in_memory().unwrap();
        let a = lib
            .create_item(ItemInput {
                title: "Deep learning".into(),
                ..Default::default()
            })
            .unwrap();
        lib.set_item_tags(a.id, &["ML".into(), "survey".into()]).unwrap();
        assert_eq!(lib.get_item(a.id).unwrap().tags, vec!["ML", "survey"]);
        lib.set_item_tags(a.id, &["ML".into()]).unwrap();
        assert_eq!(lib.list_tags().unwrap().len(), 1);

        let c = lib.create_collection("Thesis", None).unwrap();
        lib.add_to_collection(c, &[a.id]).unwrap();
        let in_c = lib
            .list_items(&ItemFilter {
                collection_id: Some(c),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(in_c.len(), 1);
        let unfiled = lib
            .list_items(&ItemFilter {
                unfiled: true,
                ..Default::default()
            })
            .unwrap();
        assert!(unfiled.is_empty());
    }
}
