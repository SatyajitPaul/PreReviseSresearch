//! Bidirectional relations between Library papers (`items`) and written LaTeX manuscripts (`projects`).
//!
//! Combines live `\cite{...}` occurrences scanned from project `.tex` files with explicit manual
//! links stored in `project_items` (`role`, `note`).

use crate::db::Library;
use crate::error::{AppError, AppResult};
use crate::library::items::Item;
use crate::projects::{rel_path, Project, CITE_RE, COMMENT_RE, VERB_RE};
use rusqlite::params;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs;
use std::path::Path;

pub const VALID_ROLES: &[&str] = &[
    "related",
    "background",
    "baseline",
    "methodology",
    "dataset",
    "compare",
];

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CiteOccurrence {
    pub file: String,
    pub line: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemUsageSummary {
    pub item_id: i64,
    pub project_ids: Vec<i64>,
    pub project_count: usize,
    pub cited_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemProjectLink {
    pub project_id: i64,
    pub project_title: String,
    pub stage: String,
    pub venue: String,
    pub cited_count: usize,
    pub occurrences: Vec<CiteOccurrence>,
    pub manual_role: Option<String>,
    pub note: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPaperLink {
    pub item: Item,
    pub cited_count: usize,
    pub occurrences: Vec<CiteOccurrence>,
    pub manual_role: Option<String>,
    pub note: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPapersReport {
    pub papers: Vec<ProjectPaperLink>,
    pub undefined_citekeys: Vec<String>,
}

/// Scan every `.tex` file in `root` (skipping `.`-dirs and `build/`) and return exact
/// `(file, 1-based line)` occurrences per cited key (ignoring `%` comments and `\verb`).
pub fn scan_project_citations(root: &Path) -> BTreeMap<String, Vec<CiteOccurrence>> {
    let mut map: BTreeMap<String, Vec<CiteOccurrence>> = BTreeMap::new();
    fn walk(root: &Path, dir: &Path, map: &mut BTreeMap<String, Vec<CiteOccurrence>>) {
        let Ok(rd) = fs::read_dir(dir) else { return };
        let mut entries: Vec<_> = rd.flatten().collect();
        entries.sort_by_key(fs::DirEntry::file_name);
        for entry in entries {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || (dir == root && name == "build") {
                continue;
            }
            let p = entry.path();
            if p.is_dir() {
                walk(root, &p, map);
            } else if p.extension().is_some_and(|e| e == "tex") {
                let Ok(body) = fs::read_to_string(&p) else { continue };
                let rel = rel_path(root, &p);
                for (idx, line_raw) in body.lines().enumerate() {
                    let no_verb = VERB_RE.replace_all(line_raw, "");
                    let clean = COMMENT_RE.replace_all(&no_verb, "$1");
                    for cap in CITE_RE.captures_iter(&clean) {
                        for key in cap[1].split(',').map(str::trim).filter(|k| !k.is_empty() && *k != "*") {
                            map.entry(key.to_string()).or_default().push(CiteOccurrence {
                                file: rel.clone(),
                                line: (idx + 1) as u32,
                            });
                        }
                    }
                }
            }
        }
    }
    if root.is_dir() {
        walk(root, root, &mut map);
    }
    map
}

fn manual_links_for_project(lib: &Library, project_id: i64) -> AppResult<HashMap<i64, (String, String)>> {
    let mut stmt = lib
        .conn
        .prepare("SELECT item_id, role, note FROM project_items WHERE project_id = ?1")?;
    let rows = stmt.query_map([project_id], |r| {
        Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
    })?;
    let mut out = HashMap::new();
    for row in rows {
        let (item_id, role, note) = row?;
        out.insert(item_id, (role, note));
    }
    Ok(out)
}

fn manual_links_for_item(lib: &Library, item_id: i64) -> AppResult<HashMap<i64, (String, String)>> {
    let mut stmt = lib
        .conn
        .prepare("SELECT project_id, role, note FROM project_items WHERE item_id = ?1")?;
    let rows = stmt.query_map([item_id], |r| {
        Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
    })?;
    let mut out = HashMap::new();
    for row in rows {
        let (project_id, role, note) = row?;
        out.insert(project_id, (role, note));
    }
    Ok(out)
}

impl Library {
    /// Batched usage summary across all library items (single pass, no N+1 queries).
    pub fn list_items_usage_summary(&self) -> AppResult<Vec<ItemUsageSummary>> {
        let projects = self.list_projects()?;
        let mut citekey_to_item: HashMap<String, i64> = HashMap::new();
        {
            let mut stmt = self.conn.prepare("SELECT id, citekey FROM items")?;
            let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
            for r in rows {
                let (id, ck) = r?;
                citekey_to_item.insert(ck, id);
            }
        }

        let mut per_item_projects: HashMap<i64, BTreeSet<i64>> = HashMap::new();
        let mut per_item_cites: HashMap<i64, usize> = HashMap::new();

        // 1. Explicit manual links from project_items.
        {
            let mut stmt = self.conn.prepare("SELECT project_id, item_id FROM project_items")?;
            let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))?;
            for r in rows {
                let (pid, iid) = r?;
                per_item_projects.entry(iid).or_default().insert(pid);
            }
        }

        // 2. Live citations scanned from each project's .tex files.
        for p in &projects {
            let cites = scan_project_citations(&self.project_dir(p));
            for (ck, occs) in cites {
                if let Some(&iid) = citekey_to_item.get(&ck) {
                    per_item_projects.entry(iid).or_default().insert(p.id);
                    *per_item_cites.entry(iid).or_default() += occs.len();
                }
            }
        }

        let mut out: Vec<ItemUsageSummary> = per_item_projects
            .into_iter()
            .map(|(item_id, pids)| {
                let project_ids: Vec<i64> = pids.into_iter().collect();
                let project_count = project_ids.len();
                let cited_count = per_item_cites.get(&item_id).copied().unwrap_or(0);
                ItemUsageSummary {
                    item_id,
                    project_ids,
                    project_count,
                    cited_count,
                }
            })
            .collect();
        out.sort_by_key(|s| s.item_id);
        Ok(out)
    }

    /// Every written manuscript citing or manually linked to `item_id`.
    pub fn list_item_projects(&self, item_id: i64) -> AppResult<Vec<ItemProjectLink>> {
        let item = self.get_item(item_id)?;
        let projects = self.list_projects()?;
        let manual = manual_links_for_item(self, item_id)?;

        let mut out = Vec::new();
        for p in projects {
            let cites = scan_project_citations(&self.project_dir(&p));
            let occs = cites.get(&item.citekey).cloned().unwrap_or_default();
            let link = manual.get(&p.id);
            if occs.is_empty() && link.is_none() {
                continue;
            }
            out.push(ItemProjectLink {
                project_id: p.id,
                project_title: p.title,
                stage: p.stage,
                venue: p.venue,
                cited_count: occs.len(),
                occurrences: occs,
                manual_role: link.map(|(r, _)| r.clone()),
                note: link.map(|(_, n)| n.clone()).unwrap_or_default(),
            });
        }
        out.sort_by(|a, b| b.cited_count.cmp(&a.cited_count).then(a.project_title.cmp(&b.project_title)));
        Ok(out)
    }

    /// All library papers cited in or manually linked to `project_id`, plus any undefined citekeys.
    pub fn list_project_papers(&self, project_id: i64) -> AppResult<ProjectPapersReport> {
        let project: Project = self.get_project(project_id)?;
        let cites = scan_project_citations(&self.project_dir(&project));
        let manual = manual_links_for_project(self, project_id)?;

        // Map citekey -> item_id for all library items.
        let mut ck_to_id: HashMap<String, i64> = HashMap::new();
        {
            let mut stmt = self.conn.prepare("SELECT id, citekey FROM items")?;
            let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
            for r in rows {
                let (id, ck) = r?;
                ck_to_id.insert(ck, id);
            }
        }

        let mut item_occs: HashMap<i64, Vec<CiteOccurrence>> = HashMap::new();
        let mut undefined_citekeys = Vec::new();
        for (ck, occs) in cites {
            if let Some(&iid) = ck_to_id.get(&ck) {
                item_occs.insert(iid, occs);
            } else {
                undefined_citekeys.push(ck);
            }
        }

        let mut all_ids: BTreeSet<i64> = item_occs.keys().copied().collect();
        all_ids.extend(manual.keys().copied());

        let mut papers = Vec::new();
        for iid in all_ids {
            let Ok(item) = self.get_item(iid) else { continue };
            let occs = item_occs.remove(&iid).unwrap_or_default();
            let link = manual.get(&iid);
            papers.push(ProjectPaperLink {
                item,
                cited_count: occs.len(),
                occurrences: occs,
                manual_role: link.map(|(r, _)| r.clone()),
                note: link.map(|(_, n)| n.clone()).unwrap_or_default(),
            });
        }
        papers.sort_by(|a, b| {
            b.cited_count
                .cmp(&a.cited_count)
                .then(a.item.title.to_lowercase().cmp(&b.item.title.to_lowercase()))
        });
        Ok(ProjectPapersReport {
            papers,
            undefined_citekeys,
        })
    }

    /// Manually link (or update link metadata for) a library paper on a written project.
    pub fn link_project_item(
        &self,
        project_id: i64,
        item_id: i64,
        role: &str,
        note: &str,
    ) -> AppResult<()> {
        let role = if VALID_ROLES.contains(&role) { role } else { "related" };
        // Verify both rows exist.
        let _ = self.get_project(project_id)?;
        let _ = self.get_item(item_id)?;
        let now = chrono::Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO project_items (project_id, item_id, role, note, added_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(project_id, item_id) DO UPDATE SET role = excluded.role, note = excluded.note",
            params![project_id, item_id, role, note.trim(), now],
        )?;
        Ok(())
    }

    /// Remove a manual link between a project and a library item (does not remove `\cite` from `.tex`).
    pub fn unlink_project_item(&self, project_id: i64, item_id: i64) -> AppResult<()> {
        let _ = self.get_project(project_id).map_err(|_| AppError::NotFound(format!("project {project_id}")))?;
        self.conn.execute(
            "DELETE FROM project_items WHERE project_id = ?1 AND item_id = ?2",
            params![project_id, item_id],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::items::{Author, ItemInput};

    #[test]
    fn tracks_cited_and_manual_links_bidirectionally() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::open(dir.path()).unwrap();

        let p1 = lib
            .create_item(ItemInput {
                title: "Attention Is All You Need".into(),
                authors: vec![Author { given: "Ashish".into(), family: "Vaswani".into() }],
                year: Some(2017),
                ..Default::default()
            })
            .unwrap();
        let p2 = lib
            .create_item(ItemInput {
                title: "BERT Pretraining".into(),
                authors: vec![Author { given: "Jacob".into(), family: "Devlin".into() }],
                year: Some(2019),
                ..Default::default()
            })
            .unwrap();

        let proj = lib.create_project("My Survey", "article", "ACL").unwrap();
        lib.write_project_file(
            proj.id,
            "main.tex",
            &format!(
                "\\documentclass{{article}}\n\\begin{{document}}\nLine3 \\cite{{{}}}.\n% \\cite{{{}}}\nAgain \\citep{{{}}}, \\cite{{missingKey}}.\n\\end{{document}}\n",
                p1.citekey, p2.citekey, p1.citekey
            ),
        )
        .unwrap();

        // Manually link p2 as baseline.
        lib.link_project_item(proj.id, p2.id, "baseline", "Primary comparison baseline")
            .unwrap();

        let report = lib.list_project_papers(proj.id).unwrap();
        assert_eq!(report.papers.len(), 2);
        assert_eq!(report.papers[0].item.id, p1.id);
        assert_eq!(report.papers[0].cited_count, 2);
        assert_eq!(report.papers[0].occurrences[0].line, 3);
        assert_eq!(report.papers[0].occurrences[1].line, 5);
        assert_eq!(report.papers[1].item.id, p2.id);
        assert_eq!(report.papers[1].cited_count, 0);
        assert_eq!(report.papers[1].manual_role.as_deref(), Some("baseline"));
        assert_eq!(report.undefined_citekeys, vec!["missingKey"]);

        let item_links = lib.list_item_projects(p1.id).unwrap();
        assert_eq!(item_links.len(), 1);
        assert_eq!(item_links[0].project_id, proj.id);
        assert_eq!(item_links[0].cited_count, 2);

        let summary = lib.list_items_usage_summary().unwrap();
        assert_eq!(summary.len(), 2);
    }
}
