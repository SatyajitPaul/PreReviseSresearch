//! Importing from BibTeX, CSL-JSON and Zotero; exporting BibTeX.

use crate::db::Library;
use crate::error::{AppError, AppResult};
use crate::library::bibparse::{self, pdf_from_file_field};
use crate::library::items::{Author, ItemInput};
use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    pub total: usize,
    pub added: usize,
    pub duplicates: usize,
    pub pdfs_attached: usize,
    pub collections_created: usize,
    pub errors: Vec<String>,
}

pub struct Incoming {
    pub input: ItemInput,
    pub tags: Vec<String>,
    pub pdf: Option<PathBuf>,
    pub fulltext: String,
    /// Source-side ids of the collections this item belongs to (Zotero).
    pub source_collections: Vec<i64>,
}

impl Library {
    /// Insert (or find the duplicate of) one incoming item. Returns (item_id, was_new).
    fn ingest(&self, inc: Incoming, summary: &mut ImportSummary) -> AppResult<i64> {
        let (id, new) = match self.find_duplicate(&inc.input)? {
            Some(id) => (id, false),
            None => (self.create_item(inc.input)?.id, true),
        };
        if new {
            summary.added += 1;
        } else {
            summary.duplicates += 1;
        }
        if !inc.tags.is_empty() {
            let mut tags = self.get_item(id)?.tags;
            for t in inc.tags {
                if !tags.iter().any(|x| x.eq_ignore_ascii_case(&t)) {
                    tags.push(t);
                }
            }
            self.set_item_tags(id, &tags)?;
        }
        if let Some(pdf) = inc.pdf.filter(|p| p.is_file()) {
            if self.get_item(id)?.pdf_path.is_none() {
                match self.attach_pdf(id, &pdf, &inc.fulltext) {
                    Ok(_) => summary.pdfs_attached += 1,
                    Err(e) => summary.errors.push(format!("{}: {e}", pdf.display())),
                }
            }
        }
        Ok(id)
    }

    #[allow(clippy::type_complexity)]
    fn ingest_all(
        &self,
        incoming: Vec<Incoming>,
        into_collection: Option<&str>,
        mut summary: ImportSummary,
        progress: &mut dyn FnMut(usize, usize),
    ) -> AppResult<(ImportSummary, Vec<(i64, Vec<i64>)>)> {
        summary.total = incoming.len();
        let collection = match into_collection.map(str::trim).filter(|s| !s.is_empty()) {
            Some(name) => {
                summary.collections_created += 1;
                Some(self.create_collection(name, None)?)
            }
            None => None,
        };
        let total = incoming.len();
        let mut memberships = vec![];
        self.conn.execute_batch("BEGIN")?;
        for (n, inc) in incoming.into_iter().enumerate() {
            let source_cols = inc.source_collections.clone();
            match self.ingest(inc, &mut summary) {
                Ok(id) => {
                    if let Some(c) = collection {
                        self.add_to_collection(c, &[id])?;
                    }
                    memberships.push((id, source_cols));
                }
                Err(e) => summary.errors.push(e.to_string()),
            }
            if n % 10 == 0 || n + 1 == total {
                progress(n + 1, total);
            }
        }
        self.conn.execute_batch("COMMIT")?;
        Ok((summary, memberships))
    }

    pub fn import_bibtex(
        &self,
        path: &Path,
        into_collection: Option<&str>,
        progress: &mut dyn FnMut(usize, usize),
    ) -> AppResult<ImportSummary> {
        let bytes = fs::read(path)?;
        let src = String::from_utf8_lossy(&bytes);
        let parsed = bibparse::parse(&src);
        let base = path.parent().unwrap_or(Path::new("."));
        let incoming = parsed
            .entries
            .iter()
            .map(|e| {
                let m = bibparse::map_entry(e);
                let pdf = m.file.as_deref().and_then(pdf_from_file_field).map(|p| {
                    let p = PathBuf::from(p);
                    if p.is_absolute() { p } else { base.join(p) }
                });
                Incoming {
                    input: m.input,
                    tags: m.tags,
                    pdf,
                    fulltext: String::new(),
                    source_collections: vec![],
                }
            })
            .collect();
        let summary = ImportSummary {
            errors: parsed.errors,
            ..Default::default()
        };
        Ok(self.ingest_all(incoming, into_collection, summary, progress)?.0)
    }

    pub fn import_csl_json(
        &self,
        path: &Path,
        into_collection: Option<&str>,
        progress: &mut dyn FnMut(usize, usize),
    ) -> AppResult<ImportSummary> {
        let v: Value = serde_json::from_str(&fs::read_to_string(path)?)?;
        let arr = match v {
            Value::Array(a) => a,
            Value::Object(o) if o.contains_key("items") => {
                o["items"].as_array().cloned().unwrap_or_default()
            }
            other => vec![other],
        };
        let incoming = arr.iter().map(csl_to_incoming).collect();
        Ok(self
            .ingest_all(incoming, into_collection, ImportSummary::default(), progress)?
            .0)
    }

    /// Import a Zotero library directly from its `zotero.sqlite` (read-only copy),
    /// keeping collections, tags, PDFs and Zotero's full-text cache.
    pub fn import_zotero(
        &self,
        sqlite: &Path,
        progress: &mut dyn FnMut(usize, usize),
    ) -> AppResult<ImportSummary> {
        let zotero_dir = sqlite.parent().unwrap_or(Path::new(".")).to_path_buf();
        // Zotero keeps an exclusive lock while running, so read a copy.
        let tmp = tempfile_path("zotero-import.sqlite");
        fs::copy(sqlite, &tmp).map_err(|e| AppError::msg(format!("Couldn't read Zotero database: {e}")))?;
        let z = Connection::open_with_flags(&tmp, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let result = (|| {
            let (incoming, collections) = read_zotero(&z, &zotero_dir)?;
            let (mut summary, memberships) =
                self.ingest_all(incoming, None, ImportSummary::default(), progress)?;
            // Recreate the collection tree.
            let mut map: HashMap<i64, i64> = HashMap::new();
            let mut pending = collections.clone();
            while !pending.is_empty() {
                let before = pending.len();
                pending.retain(|(zid, name, parent)| {
                    let parent_ok = parent.map(|p| map.contains_key(&p)).unwrap_or(true);
                    if !parent_ok {
                        return true;
                    }
                    if let Ok(id) = self.create_collection(name, parent.and_then(|p| map.get(&p).copied())) {
                        map.insert(*zid, id);
                        summary.collections_created += 1;
                    }
                    false
                });
                if pending.len() == before {
                    break; // orphaned parents; give up on the rest
                }
            }
            for (item_id, zcols) in memberships {
                for zc in zcols {
                    if let Some(c) = map.get(&zc) {
                        self.add_to_collection(*c, &[item_id])?;
                    }
                }
            }
            Ok(summary)
        })();
        drop(z);
        let _ = fs::remove_file(&tmp);
        result
    }

    pub fn export_bibtex(&self, item_ids: &[i64], path: &Path, include_abstract: bool) -> AppResult<usize> {
        let items = item_ids
            .iter()
            .map(|id| self.get_item(*id))
            .collect::<AppResult<Vec<_>>>()?;
        let bib = crate::library::bibtex::items_to_bibtex(
            &items,
            &crate::library::bibtex::BibOptions { include_abstract },
        );
        fs::write(path, bib)?;
        Ok(items.len())
    }
}

fn tempfile_path(name: &str) -> PathBuf {
    std::env::temp_dir().join(format!("prr-{}-{name}", std::process::id()))
}

fn csl_to_incoming(o: &Value) -> Incoming {
    let s = |k: &str| o[k].as_str().unwrap_or("").to_string();
    let item_type = match o["type"].as_str().unwrap_or("") {
        "article-journal" | "article-magazine" | "article-newspaper" => "article",
        "paper-conference" => "inproceedings",
        "book" => "book",
        "chapter" => "incollection",
        "thesis" => "phdthesis",
        "report" => "techreport",
        _ => "misc",
    };
    let names = |k: &str| -> Vec<Author> {
        o[k].as_array()
            .map(|a| {
                a.iter()
                    .map(|p| Author {
                        given: p["given"].as_str().unwrap_or("").to_string(),
                        family: p["family"]
                            .as_str()
                            .or(p["literal"].as_str())
                            .unwrap_or("")
                            .to_string(),
                    })
                    .collect()
            })
            .unwrap_or_default()
    };
    let mut authors = names("author");
    if authors.is_empty() {
        authors = names("editor");
    }
    let year = o["issued"]["date-parts"][0][0]
        .as_i64()
        .or_else(|| o["issued"]["date-parts"][0][0].as_str().and_then(|y| y.parse().ok()))
        .or_else(|| o["issued"]["raw"].as_str().and_then(|r| r.get(0..4)).and_then(|y| y.parse().ok()));
    let tags = o["keyword"]
        .as_str()
        .map(|k| k.split([',', ';']).map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).collect())
        .unwrap_or_default();
    let doi = s("DOI");
    Incoming {
        input: ItemInput {
            citekey: o["citation-key"].as_str().or(o["id"].as_str()).map(String::from),
            item_type: item_type.into(),
            title: s("title"),
            authors,
            year,
            venue: s("container-title"),
            volume: s("volume"),
            issue: s("issue"),
            pages: s("page").replace('-', "--").replace("----", "--"),
            publisher: s("publisher"),
            doi: Some(doi).filter(|d| !d.is_empty()),
            url: s("URL"),
            abstract_: s("abstract"),
            ..Default::default()
        },
        tags,
        pdf: None,
        fulltext: String::new(),
        source_collections: vec![],
    }
}

type ZoteroCollections = Vec<(i64, String, Option<i64>)>;

fn read_zotero(z: &Connection, dir: &Path) -> AppResult<(Vec<Incoming>, ZoteroCollections)> {
    let has_table = |name: &str| -> bool {
        z.query_row(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1",
            [name],
            |_| Ok(()),
        )
        .optional()
        .ok()
        .flatten()
        .is_some()
    };
    if !has_table("items") || !has_table("itemData") {
        return Err(AppError::msg("This doesn't look like a Zotero database"));
    }
    let fields_table = if has_table("fieldsCombined") { "fieldsCombined" } else { "fields" };
    let deleted = if has_table("deletedItems") {
        "AND i.itemID NOT IN (SELECT itemID FROM deletedItems)"
    } else {
        ""
    };

    let mut stmt = z.prepare(&format!(
        "SELECT i.itemID, it.typeName FROM items i JOIN itemTypes it ON it.itemTypeID = i.itemTypeID
         WHERE it.typeName NOT IN ('attachment', 'note', 'annotation') {deleted}"
    ))?;
    let items: Vec<(i64, String)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<_, _>>()?;

    let mut field_stmt = z.prepare(&format!(
        "SELECT f.fieldName, v.value FROM itemData d
         JOIN {fields_table} f ON f.fieldID = d.fieldID
         JOIN itemDataValues v ON v.valueID = d.valueID
         WHERE d.itemID = ?1"
    ))?;
    let mut creator_stmt = z.prepare(
        "SELECT c.firstName, c.lastName, ct.creatorType FROM itemCreators ic
         JOIN creators c ON c.creatorID = ic.creatorID
         JOIN creatorTypes ct ON ct.creatorTypeID = ic.creatorTypeID
         WHERE ic.itemID = ?1 ORDER BY ic.orderIndex",
    )?;
    let mut tag_stmt = z.prepare(
        "SELECT t.name FROM itemTags it JOIN tags t ON t.tagID = it.tagID WHERE it.itemID = ?1",
    )?;
    let mut col_stmt = z.prepare("SELECT collectionID FROM collectionItems WHERE itemID = ?1")?;
    let mut att_stmt = z.prepare(&format!(
        "SELECT i.key, ia.path, ia.linkMode FROM itemAttachments ia
         JOIN items i ON i.itemID = ia.itemID
         WHERE ia.parentItemID = ?1 AND ia.contentType = 'application/pdf' {deleted}
         ORDER BY i.itemID"
    ))?;

    let mut out = vec![];
    for (zid, ztype) in items {
        let fields: HashMap<String, String> = field_stmt
            .query_map([zid], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
            .collect::<Result<_, _>>()?;
        let f = |k: &str| fields.get(k).cloned().unwrap_or_default();

        let creators: Vec<(String, String, String)> = creator_stmt
            .query_map([zid], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<Result<_, _>>()?;
        let pick = |kind: &str| -> Vec<Author> {
            creators
                .iter()
                .filter(|(_, _, t)| t == kind)
                .map(|(g, fam, _)| Author { given: g.clone(), family: fam.clone() })
                .collect()
        };
        let mut authors = pick("author");
        if authors.is_empty() {
            authors = pick("editor");
        }
        if authors.is_empty() {
            authors = creators.iter().map(|(g, fam, _)| Author { given: g.clone(), family: fam.clone() }).collect();
        }

        let extra = f("extra");
        let citekey = fields
            .get("citationKey")
            .cloned()
            .or_else(|| line_value(&extra, "Citation Key"));
        let arxiv = f("archiveID")
            .strip_prefix("arXiv:")
            .map(String::from)
            .or_else(|| line_value(&extra, "arXiv"))
            .map(|a| crate::library::ids::arxiv_base(a.trim()));

        let item_type = match ztype.as_str() {
            "journalArticle" | "magazineArticle" | "newspaperArticle" => "article",
            "conferencePaper" => "inproceedings",
            "book" => "book",
            "bookSection" => "incollection",
            "thesis" => "phdthesis",
            "report" => "techreport",
            _ => "misc",
        };
        let venue = [
            "publicationTitle",
            "proceedingsTitle",
            "bookTitle",
            "conferenceName",
            "university",
            "institution",
            "repository",
            "websiteTitle",
        ]
        .iter()
        .find_map(|k| fields.get(*k).filter(|v| !v.is_empty()).cloned())
        .unwrap_or_default();
        let year = f("date")
            .chars()
            .filter(|c| c.is_ascii_digit())
            .take(4)
            .collect::<String>()
            .parse()
            .ok();

        // First PDF attachment: stored in storage/<key>/, or a linked absolute path.
        let mut pdf = None;
        let mut fulltext = String::new();
        let atts: Vec<(String, Option<String>, i64)> = att_stmt
            .query_map([zid], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<Result<_, _>>()?;
        for (key, path, link_mode) in atts {
            let Some(path) = path else { continue };
            let candidate = if let Some(name) = path.strip_prefix("storage:") {
                dir.join("storage").join(&key).join(name)
            } else if link_mode == 2 && Path::new(&path).is_absolute() {
                PathBuf::from(&path)
            } else {
                continue;
            };
            if candidate.is_file() {
                fulltext = fs::read_to_string(dir.join("storage").join(&key).join(".zotero-ft-cache"))
                    .unwrap_or_default();
                pdf = Some(candidate);
                break;
            }
        }

        out.push(Incoming {
            input: ItemInput {
                citekey,
                item_type: item_type.into(),
                title: f("title"),
                authors,
                year,
                venue,
                volume: f("volume"),
                issue: f("issue"),
                pages: f("pages").replace('-', "--").replace("----", "--"),
                publisher: f("publisher"),
                doi: Some(f("DOI")).filter(|d| !d.is_empty()),
                arxiv_id: arxiv,
                url: f("url"),
                abstract_: f("abstractNote"),
                ..Default::default()
            },
            tags: tag_stmt.query_map([zid], |r| r.get(0))?.collect::<Result<_, _>>()?,
            pdf,
            fulltext,
            source_collections: col_stmt.query_map([zid], |r| r.get(0))?.collect::<Result<_, _>>()?,
        });
    }

    let mut cstmt = z.prepare("SELECT collectionID, collectionName, parentCollectionID FROM collections")?;
    let collections = cstmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<Result<_, _>>()?;
    Ok((out, collections))
}

/// "Citation Key: foo" style line inside Zotero's Extra field.
fn line_value(extra: &str, key: &str) -> Option<String> {
    extra.lines().find_map(|l| {
        let (k, v) = l.split_once(':')?;
        (k.trim().eq_ignore_ascii_case(key)).then(|| v.trim().to_string())
    })
}

/// Default Zotero data directory location, if it exists.
pub fn default_zotero_sqlite() -> Option<PathBuf> {
    let p = dirs::home_dir()?.join("Zotero").join("zotero.sqlite");
    p.is_file().then_some(p)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::items::ItemFilter;

    fn noop(_: usize, _: usize) {}

    #[test]
    fn bibtex_import_with_pdf_and_dedupe() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::open(&dir.path().join("lib")).unwrap();
        let src = dir.path().join("src");
        fs::create_dir_all(src.join("papers")).unwrap();
        fs::write(src.join("papers/a.pdf"), b"%PDF-1.4 fake").unwrap();
        fs::write(
            src.join("refs.bib"),
            r#"@article{a2020, title={Alpha}, author={Doe, Jane}, year={2020}, doi={10.1/a}, keywords={x, y}, file={:papers/a.pdf:PDF}}
               @article{b2021, title={Beta}, author={Roe, Rick}, year={2021}}
               @article{a2020dup, title={Alpha again}, doi={10.1/A}}"#,
        )
        .unwrap();
        let s = lib.import_bibtex(&src.join("refs.bib"), Some("Imported"), &mut noop).unwrap();
        assert_eq!((s.total, s.added, s.duplicates, s.pdfs_attached), (3, 2, 1, 1));
        let all = lib.list_items(&ItemFilter::default()).unwrap();
        let a = all.iter().find(|i| i.citekey == "a2020").unwrap();
        assert_eq!(a.tags, vec!["x", "y"]);
        assert!(a.pdf_path.is_some());
        assert_eq!(a.collection_ids.len(), 1);

        // Export round-trip.
        let out = dir.path().join("out.bib");
        assert_eq!(lib.export_bibtex(&[a.id], &out, false).unwrap(), 1);
        let reparsed = bibparse::parse(&fs::read_to_string(&out).unwrap());
        let m = bibparse::map_entry(&reparsed.entries[0]);
        assert_eq!(m.input.title, "Alpha");
        assert_eq!(m.input.doi.as_deref(), Some("10.1/a"));
    }

    #[test]
    fn csl_json_import() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::open(&dir.path().join("lib")).unwrap();
        let p = dir.path().join("x.json");
        fs::write(
            &p,
            r#"[{"id":"smith2019","type":"paper-conference","title":"A Paper","author":[{"family":"Smith","given":"Ann"},{"literal":"ACME Lab"}],"issued":{"date-parts":[[2019,6]]},"container-title":"ICML","page":"1-10","DOI":"10.5/xyz","keyword":"ml, optimisation"}]"#,
        )
        .unwrap();
        let s = lib.import_csl_json(&p, None, &mut noop).unwrap();
        assert_eq!(s.added, 1);
        let it = &lib.list_items(&ItemFilter::default()).unwrap()[0];
        assert_eq!(it.citekey, "smith2019");
        assert_eq!(it.item_type, "inproceedings");
        assert_eq!(it.pages, "1--10");
        assert_eq!(it.authors[1].family, "ACME Lab");
        assert_eq!(it.tags, vec!["ml", "optimisation"]);
    }

    /// Builds a minimal database with Zotero's real table/column names.
    #[test]
    fn zotero_import() {
        let dir = tempfile::tempdir().unwrap();
        let zdir = dir.path().join("Zotero");
        fs::create_dir_all(zdir.join("storage/ABCD1234")).unwrap();
        fs::write(zdir.join("storage/ABCD1234/paper.pdf"), b"%PDF-1.4").unwrap();
        fs::write(zdir.join("storage/ABCD1234/.zotero-ft-cache"), "transformer attention text").unwrap();
        let zpath = zdir.join("zotero.sqlite");
        let z = Connection::open(&zpath).unwrap();
        z.execute_batch(
            r#"
            CREATE TABLE itemTypes (itemTypeID INTEGER PRIMARY KEY, typeName TEXT);
            CREATE TABLE items (itemID INTEGER PRIMARY KEY, itemTypeID INT, key TEXT);
            CREATE TABLE fieldsCombined (fieldID INTEGER PRIMARY KEY, fieldName TEXT);
            CREATE TABLE itemDataValues (valueID INTEGER PRIMARY KEY, value);
            CREATE TABLE itemData (itemID INT, fieldID INT, valueID INT);
            CREATE TABLE creators (creatorID INTEGER PRIMARY KEY, firstName TEXT, lastName TEXT, fieldMode INT);
            CREATE TABLE creatorTypes (creatorTypeID INTEGER PRIMARY KEY, creatorType TEXT);
            CREATE TABLE itemCreators (itemID INT, creatorID INT, creatorTypeID INT, orderIndex INT);
            CREATE TABLE tags (tagID INTEGER PRIMARY KEY, name TEXT);
            CREATE TABLE itemTags (itemID INT, tagID INT, type INT);
            CREATE TABLE collections (collectionID INTEGER PRIMARY KEY, collectionName TEXT, parentCollectionID INT, key TEXT);
            CREATE TABLE collectionItems (collectionID INT, itemID INT, orderIndex INT);
            CREATE TABLE itemAttachments (itemID INTEGER PRIMARY KEY, parentItemID INT, linkMode INT, contentType TEXT, path TEXT);
            CREATE TABLE deletedItems (itemID INTEGER PRIMARY KEY);
            INSERT INTO itemTypes VALUES (1,'conferencePaper'),(2,'attachment'),(3,'journalArticle');
            INSERT INTO items VALUES (1,1,'PARENT01'),(2,2,'ABCD1234'),(3,3,'GONE0001');
            INSERT INTO fieldsCombined VALUES (1,'title'),(2,'date'),(3,'proceedingsTitle'),(4,'extra'),(5,'DOI');
            INSERT INTO itemDataValues VALUES (1,'Attention Is All You Need'),(2,'2017-12-04 2017-12-04'),(3,'NeurIPS'),(4,'Citation Key: vaswani2017attention
arXiv: 1706.03762v5'),(5,'Deleted paper');
            INSERT INTO itemData VALUES (1,1,1),(1,2,2),(1,3,3),(1,4,4),(3,1,5);
            INSERT INTO creators VALUES (1,'Ashish','Vaswani',0);
            INSERT INTO creatorTypes VALUES (1,'author');
            INSERT INTO itemCreators VALUES (1,1,1,0);
            INSERT INTO tags VALUES (1,'transformers');
            INSERT INTO itemTags VALUES (1,1,0);
            INSERT INTO collections VALUES (10,'Thesis',NULL,'C1'),(11,'Chapter 2',10,'C2');
            INSERT INTO collectionItems VALUES (11,1,0);
            INSERT INTO itemAttachments VALUES (2,1,0,'application/pdf','storage:paper.pdf');
            INSERT INTO deletedItems VALUES (3);
            "#,
        )
        .unwrap();
        drop(z);

        let lib = Library::open(&dir.path().join("lib")).unwrap();
        let s = lib.import_zotero(&zpath, &mut noop).unwrap();
        assert_eq!((s.total, s.added, s.pdfs_attached, s.collections_created), (1, 1, 1, 2));
        let it = &lib.list_items(&ItemFilter::default()).unwrap()[0];
        assert_eq!(it.citekey, "vaswani2017attention");
        assert_eq!(it.item_type, "inproceedings");
        assert_eq!(it.year, Some(2017));
        assert_eq!(it.arxiv_id.as_deref(), Some("1706.03762"));
        assert_eq!(it.venue, "NeurIPS");
        assert_eq!(it.tags, vec!["transformers"]);
        let cols = lib.list_collections().unwrap();
        let ch2 = cols.iter().find(|c| c.name == "Chapter 2").unwrap();
        assert!(ch2.parent_id.is_some());
        assert_eq!(it.collection_ids, vec![ch2.id]);
        // Zotero's full-text cache is searchable.
        let hits = lib
            .list_items(&ItemFilter { query: Some("transformer".into()), ..Default::default() })
            .unwrap();
        assert_eq!(hits.len(), 1);
    }
}
