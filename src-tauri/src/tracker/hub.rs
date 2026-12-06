//! Project Tracker Research Hub (M9 / v0.1.6):
//! Quick notes, structured brainstorming canvas, advisor/co-author discussion log,
//! paper TODOs & submission readiness checklist, and automated pre-submission checks.

use crate::db::Library;
use crate::error::{AppError, AppResult};
use crate::projects::{rel_path, COMMENT_RE};
use once_cell::sync::Lazy;
use regex::Regex;
use rusqlite::{params, OptionalExtension, Row};
use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::Path;

pub const BRAINSTORM_SECTIONS: &[&str] = &[
    "rq",
    "hypothesis",
    "contribution",
    "gap",
    "experiment",
    "risk",
];
pub const BRAINSTORM_STATUSES: &[&str] = &["idea", "active", "validated", "dropped"];
pub const DISCUSSION_KINDS: &[&str] = &["meeting", "advisor", "decision", "question", "note"];
pub const TASK_KINDS: &[&str] = &["todo", "checklist"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectNote {
    pub id: i64,
    pub project_id: i64,
    pub body: String,
    pub modified_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrainstormItem {
    pub id: i64,
    pub project_id: i64,
    pub section: String,
    pub title: String,
    pub body: String,
    pub status: String,
    pub position: i64,
    pub created_at: String,
    pub modified_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscussionEntry {
    pub id: i64,
    pub project_id: i64,
    pub author: String,
    pub kind: String,
    pub body: String,
    pub resolved: bool,
    pub linked_file: Option<String>,
    pub linked_line: Option<i64>,
    pub created_at: String,
    pub modified_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTask {
    pub id: i64,
    pub project_id: i64,
    pub kind: String,
    pub category: String,
    pub title: String,
    pub done: bool,
    pub position: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoCheck {
    pub key: String,
    pub label: String,
    pub status: String, // pass | warn | fail
    pub detail: String,
    pub action_tab: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectReadiness {
    pub word_count: usize,
    pub cited_paper_count: usize,
    pub linked_paper_count: usize,
    pub undefined_cite_count: usize,
    pub undefined_ref_count: usize,
    pub missing_figure_count: usize,
    pub snapshot_count: usize,
    pub open_comments: i64,
    pub ai_score: Option<i64>,
    pub checks: Vec<AutoCheck>,
}

fn row_brainstorm(r: &Row) -> rusqlite::Result<BrainstormItem> {
    Ok(BrainstormItem {
        id: r.get(0)?,
        project_id: r.get(1)?,
        section: r.get(2)?,
        title: r.get(3)?,
        body: r.get(4)?,
        status: r.get(5)?,
        position: r.get(6)?,
        created_at: r.get(7)?,
        modified_at: r.get(8)?,
    })
}

fn row_discussion(r: &Row) -> rusqlite::Result<DiscussionEntry> {
    Ok(DiscussionEntry {
        id: r.get(0)?,
        project_id: r.get(1)?,
        author: r.get(2)?,
        kind: r.get(3)?,
        body: r.get(4)?,
        resolved: r.get::<_, i64>(5)? != 0,
        linked_file: r.get(6)?,
        linked_line: r.get(7)?,
        created_at: r.get(8)?,
        modified_at: r.get(9)?,
    })
}

fn row_task(r: &Row) -> rusqlite::Result<ProjectTask> {
    Ok(ProjectTask {
        id: r.get(0)?,
        project_id: r.get(1)?,
        kind: r.get(2)?,
        category: r.get(3)?,
        title: r.get(4)?,
        done: r.get::<_, i64>(5)? != 0,
        position: r.get(6)?,
        created_at: r.get(7)?,
    })
}

static LABEL_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\\label\{([^}]+)\}").unwrap());
static REF_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\\(?:ref|eqref|autoref|cref|Cref|pageref)\{([^}]+)\}").unwrap());
static INC_GFX_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}").unwrap());

/// Fast scan of project `.tex` files for word count, undefined `\ref`, and missing figures.
pub fn scan_tex_readiness(root: &Path) -> (usize, usize, usize) {
    let mut all_tex = Vec::new();
    fn walk(root: &Path, dir: &Path, out: &mut Vec<(String, String)>) {
        let Ok(rd) = fs::read_dir(dir) else { return };
        for entry in rd.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || (dir == root && (name == "build" || name == "reviews")) {
                continue;
            }
            let p = entry.path();
            if p.is_dir() {
                walk(root, &p, out);
            } else if p.extension().is_some_and(|e| e == "tex") {
                let Ok(body) = fs::read_to_string(&p) else {
                    continue;
                };
                out.push((rel_path(root, &p), body));
            }
        }
    }
    if root.is_dir() {
        walk(root, root, &mut all_tex);
    }

    let mut word_count = 0usize;
    let mut labels = HashSet::new();
    let mut refs = HashSet::new();
    let mut missing_figs = HashSet::new();

    for (rel, body) in &all_tex {
        let clean = COMMENT_RE.replace_all(body, "$1");
        for cap in LABEL_RE.captures_iter(&clean) {
            labels.insert(cap[1].trim().to_string());
        }
        for cap in REF_RE.captures_iter(&clean) {
            for k in cap[1].split(',').map(|s| s.trim()).filter(|s| !s.is_empty()) {
                refs.insert(k.to_string());
            }
        }
        for cap in INC_GFX_RE.captures_iter(&clean) {
            let name = cap[1].trim();
            if name.is_empty() || name.contains('\\') {
                continue;
            }
            let exts = ["", ".pdf", ".png", ".jpg", ".jpeg", ".eps", ".svg"];
            let exists = exts.iter().any(|ext| {
                let candidate = format!("{name}{ext}");
                root.join(&candidate).is_file() || root.join("figures").join(&candidate).is_file()
            });
            if !exists {
                missing_figs.insert(name.to_string());
            }
        }
        let blocks = crate::ai_detector::extract_latex_paragraphs(rel, body);
        for b in blocks {
            word_count += b.text.split_whitespace().count();
        }
    }

    let undefined_refs = refs.iter().filter(|r| !labels.contains(*r)).count();
    (word_count, undefined_refs, missing_figs.len())
}

impl Library {
    // ---------- cached AI scores & fulltext ----------

    pub fn set_project_ai_score(
        &self,
        project_id: i64,
        score: Option<i64>,
        scanned_at: &str,
    ) -> AppResult<()> {
        self.conn.execute(
            "UPDATE projects SET ai_score = ?1, ai_scanned_at = ?2 WHERE id = ?3",
            params![score, scanned_at, project_id],
        )?;
        Ok(())
    }

    pub fn set_item_ai_score(
        &self,
        item_id: i64,
        score: Option<i64>,
        scanned_at: &str,
    ) -> AppResult<()> {
        self.conn.execute(
            "UPDATE items SET ai_score = ?1, ai_scanned_at = ?2 WHERE id = ?3",
            params![score, scanned_at, item_id],
        )?;
        Ok(())
    }

    pub fn get_item_fulltext(&self, item_id: i64) -> AppResult<String> {
        self.conn
            .query_row("SELECT fulltext FROM items WHERE id = ?1", [item_id], |r| {
                r.get::<_, String>(0)
            })
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("item {item_id}")))
    }

    // ---------- Quick Notes (uses existing V1 `notes` table) ----------

    pub fn get_project_note(&self, project_id: i64) -> AppResult<Option<ProjectNote>> {
        let _ = self.get_project(project_id)?;
        let note = self
            .conn
            .query_row(
                "SELECT id, project_id, body, modified_at FROM notes \
                 WHERE project_id = ?1 AND item_id IS NULL ORDER BY id ASC LIMIT 1",
                [project_id],
                |r| {
                    Ok(ProjectNote {
                        id: r.get(0)?,
                        project_id: r.get(1)?,
                        body: r.get(2)?,
                        modified_at: r.get(3)?,
                    })
                },
            )
            .optional()?;
        Ok(note)
    }

    pub fn save_project_note(&self, project_id: i64, body: &str) -> AppResult<ProjectNote> {
        let _ = self.get_project(project_id)?;
        let now = chrono::Utc::now().to_rfc3339();
        if let Some(existing) = self.get_project_note(project_id)? {
            self.conn.execute(
                "UPDATE notes SET body = ?1, modified_at = ?2 WHERE id = ?3",
                params![body, now, existing.id],
            )?;
            Ok(ProjectNote {
                id: existing.id,
                project_id,
                body: body.to_string(),
                modified_at: now,
            })
        } else {
            self.conn.execute(
                "INSERT INTO notes (project_id, body, created_at, modified_at) VALUES (?1, ?2, ?3, ?3)",
                params![project_id, body, now],
            )?;
            let id = self.conn.last_insert_rowid();
            Ok(ProjectNote {
                id,
                project_id,
                body: body.to_string(),
                modified_at: now,
            })
        }
    }

    // ---------- Brainstorm Canvas ----------

    pub fn list_brainstorm_items(&self, project_id: i64) -> AppResult<Vec<BrainstormItem>> {
        let _ = self.get_project(project_id)?;
        let mut stmt = self.conn.prepare(
            "SELECT id, project_id, section, title, body, status, position, created_at, modified_at \
             FROM project_brainstorm WHERE project_id = ?1 ORDER BY section, position, id",
        )?;
        let rows = stmt.query_map([project_id], row_brainstorm)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn create_brainstorm_item(
        &self,
        project_id: i64,
        section: &str,
        title: &str,
        body: &str,
        status: &str,
    ) -> AppResult<BrainstormItem> {
        let _ = self.get_project(project_id)?;
        let section = if BRAINSTORM_SECTIONS.contains(&section) {
            section
        } else {
            "rq"
        };
        let status = if BRAINSTORM_STATUSES.contains(&status) {
            status
        } else {
            "idea"
        };
        let title = title.trim();
        if title.is_empty() {
            return Err(AppError::msg("Title cannot be empty"));
        }
        let pos: i64 = self.conn.query_row(
            "SELECT COALESCE(MAX(position) + 1, 0) FROM project_brainstorm WHERE project_id = ?1 AND section = ?2",
            params![project_id, section],
            |r| r.get(0),
        )?;
        let now = chrono::Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO project_brainstorm (project_id, section, title, body, status, position, created_at, modified_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
            params![project_id, section, title, body.trim(), status, pos, now],
        )?;
        let id = self.conn.last_insert_rowid();
        self.conn
            .query_row(
                "SELECT id, project_id, section, title, body, status, position, created_at, modified_at \
                 FROM project_brainstorm WHERE id = ?1",
                [id],
                row_brainstorm,
            )
            .map_err(Into::into)
    }

    pub fn update_brainstorm_item(
        &self,
        id: i64,
        section: &str,
        title: &str,
        body: &str,
        status: &str,
    ) -> AppResult<BrainstormItem> {
        let section = if BRAINSTORM_SECTIONS.contains(&section) {
            section
        } else {
            "rq"
        };
        let status = if BRAINSTORM_STATUSES.contains(&status) {
            status
        } else {
            "idea"
        };
        let title = title.trim();
        if title.is_empty() {
            return Err(AppError::msg("Title cannot be empty"));
        }
        let now = chrono::Utc::now().to_rfc3339();
        let changed = self.conn.execute(
            "UPDATE project_brainstorm SET section = ?1, title = ?2, body = ?3, status = ?4, modified_at = ?5 WHERE id = ?6",
            params![section, title, body.trim(), status, now, id],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound(format!("brainstorm item {id}")));
        }
        self.conn
            .query_row(
                "SELECT id, project_id, section, title, body, status, position, created_at, modified_at \
                 FROM project_brainstorm WHERE id = ?1",
                [id],
                row_brainstorm,
            )
            .map_err(Into::into)
    }

    pub fn delete_brainstorm_item(&self, id: i64) -> AppResult<()> {
        self.conn
            .execute("DELETE FROM project_brainstorm WHERE id = ?1", [id])?;
        Ok(())
    }

    // ---------- Advisor / Co-author Discussion Log ----------

    pub fn list_discussions(&self, project_id: i64) -> AppResult<Vec<DiscussionEntry>> {
        let _ = self.get_project(project_id)?;
        let mut stmt = self.conn.prepare(
            "SELECT id, project_id, author, kind, body, resolved, linked_file, linked_line, created_at, modified_at \
             FROM project_discussions WHERE project_id = ?1 ORDER BY created_at DESC, id DESC",
        )?;
        let rows = stmt.query_map([project_id], row_discussion)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn create_discussion(
        &self,
        project_id: i64,
        author: &str,
        kind: &str,
        body: &str,
        linked_file: Option<String>,
        linked_line: Option<i64>,
    ) -> AppResult<DiscussionEntry> {
        let _ = self.get_project(project_id)?;
        let kind = if DISCUSSION_KINDS.contains(&kind) {
            kind
        } else {
            "note"
        };
        let body = body.trim();
        if body.is_empty() {
            return Err(AppError::msg("Discussion entry cannot be empty"));
        }
        let author = {
            let t = author.trim();
            if t.is_empty() { "Me" } else { t }
        };
        let lf = linked_file
            .map(|f| f.trim().replace('\\', "/"))
            .filter(|f| !f.is_empty());
        let ll = linked_line.filter(|&l| l > 0);
        let now = chrono::Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO project_discussions (project_id, author, kind, body, resolved, linked_file, linked_line, created_at, modified_at) \
             VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6, ?7, ?7)",
            params![project_id, author, kind, body, lf, ll, now],
        )?;
        let id = self.conn.last_insert_rowid();
        self.conn
            .query_row(
                "SELECT id, project_id, author, kind, body, resolved, linked_file, linked_line, created_at, modified_at \
                 FROM project_discussions WHERE id = ?1",
                [id],
                row_discussion,
            )
            .map_err(Into::into)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_discussion(
        &self,
        id: i64,
        author: &str,
        kind: &str,
        body: &str,
        resolved: bool,
        linked_file: Option<String>,
        linked_line: Option<i64>,
    ) -> AppResult<DiscussionEntry> {
        let kind = if DISCUSSION_KINDS.contains(&kind) {
            kind
        } else {
            "note"
        };
        let body = body.trim();
        if body.is_empty() {
            return Err(AppError::msg("Discussion entry cannot be empty"));
        }
        let author = {
            let t = author.trim();
            if t.is_empty() { "Me" } else { t }
        };
        let lf = linked_file
            .map(|f| f.trim().replace('\\', "/"))
            .filter(|f| !f.is_empty());
        let ll = linked_line.filter(|&l| l > 0);
        let now = chrono::Utc::now().to_rfc3339();
        let changed = self.conn.execute(
            "UPDATE project_discussions SET author = ?1, kind = ?2, body = ?3, resolved = ?4, linked_file = ?5, linked_line = ?6, modified_at = ?7 WHERE id = ?8",
            params![author, kind, body, i64::from(resolved), lf, ll, now, id],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound(format!("discussion {id}")));
        }
        self.conn
            .query_row(
                "SELECT id, project_id, author, kind, body, resolved, linked_file, linked_line, created_at, modified_at \
                 FROM project_discussions WHERE id = ?1",
                [id],
                row_discussion,
            )
            .map_err(Into::into)
    }

    pub fn delete_discussion(&self, id: i64) -> AppResult<()> {
        self.conn
            .execute("DELETE FROM project_discussions WHERE id = ?1", [id])?;
        Ok(())
    }

    // ---------- Tasks & Submission Checklist ----------

    pub fn list_project_tasks(
        &self,
        project_id: i64,
        kind: Option<&str>,
    ) -> AppResult<Vec<ProjectTask>> {
        let _ = self.get_project(project_id)?;
        let mut out = Vec::new();
        if let Some(k) = kind {
            let mut stmt = self.conn.prepare(
                "SELECT id, project_id, kind, category, title, done, position, created_at \
                 FROM project_tasks WHERE project_id = ?1 AND kind = ?2 ORDER BY done, position, id",
            )?;
            let rows = stmt.query_map(params![project_id, k], row_task)?;
            for r in rows {
                out.push(r?);
            }
        } else {
            let mut stmt = self.conn.prepare(
                "SELECT id, project_id, kind, category, title, done, position, created_at \
                 FROM project_tasks WHERE project_id = ?1 ORDER BY kind, done, position, id",
            )?;
            let rows = stmt.query_map([project_id], row_task)?;
            for r in rows {
                out.push(r?);
            }
        }
        Ok(out)
    }

    pub fn create_project_task(
        &self,
        project_id: i64,
        kind: &str,
        category: &str,
        title: &str,
    ) -> AppResult<ProjectTask> {
        let _ = self.get_project(project_id)?;
        let kind = if TASK_KINDS.contains(&kind) { kind } else { "todo" };
        let title = title.trim();
        if title.is_empty() {
            return Err(AppError::msg("Task title cannot be empty"));
        }
        let pos: i64 = self.conn.query_row(
            "SELECT COALESCE(MAX(position) + 1, 0) FROM project_tasks WHERE project_id = ?1 AND kind = ?2",
            params![project_id, kind],
            |r| r.get(0),
        )?;
        let now = chrono::Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO project_tasks (project_id, kind, category, title, done, position, created_at) \
             VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6)",
            params![project_id, kind, category.trim(), title, pos, now],
        )?;
        let id = self.conn.last_insert_rowid();
        self.conn
            .query_row(
                "SELECT id, project_id, kind, category, title, done, position, created_at \
                 FROM project_tasks WHERE id = ?1",
                [id],
                row_task,
            )
            .map_err(Into::into)
    }

    pub fn update_project_task(
        &self,
        id: i64,
        title: &str,
        category: &str,
        done: bool,
    ) -> AppResult<ProjectTask> {
        let title = title.trim();
        if title.is_empty() {
            return Err(AppError::msg("Task title cannot be empty"));
        }
        let changed = self.conn.execute(
            "UPDATE project_tasks SET title = ?1, category = ?2, done = ?3 WHERE id = ?4",
            params![title, category.trim(), i64::from(done), id],
        )?;
        if changed == 0 {
            return Err(AppError::NotFound(format!("task {id}")));
        }
        self.conn
            .query_row(
                "SELECT id, project_id, kind, category, title, done, position, created_at \
                 FROM project_tasks WHERE id = ?1",
                [id],
                row_task,
            )
            .map_err(Into::into)
    }

    pub fn delete_project_task(&self, id: i64) -> AppResult<()> {
        self.conn
            .execute("DELETE FROM project_tasks WHERE id = ?1", [id])?;
        Ok(())
    }

    // ---------- Automated Pre-Submission Readiness ----------

    pub fn project_readiness_db_part(&self, project_id: i64) -> AppResult<(crate::projects::Project, crate::projects::relations::ProjectPapersReport, i64)> {
        let project = self.get_project(project_id)?;
        let papers = self.list_project_papers(project_id)?;
        let open_comments: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM review_comments rc \
             JOIN review_rounds rr ON rr.id = rc.round_id \
             WHERE rr.project_id = ?1 AND rc.status = 'open'",
            [project_id],
            |r| r.get(0),
        )?;
        Ok((project, papers, open_comments))
    }
}

pub fn build_readiness(
    ai_score: Option<i64>,
    papers: &crate::projects::relations::ProjectPapersReport,
    open_comments: i64,
    word_count: usize,
    undefined_ref_count: usize,
    missing_figure_count: usize,
    snapshot_count: usize,
) -> ProjectReadiness {
    let cited_paper_count = papers.papers.iter().filter(|p| p.cited_count > 0).count();
    let linked_paper_count = papers.papers.len();
    let undefined_cite_count = papers.undefined_citekeys.len();

    let checks = vec![
        AutoCheck {
            key: "citations".into(),
            label: "All citations resolved in Library".into(),
            status: if undefined_cite_count == 0 { "pass" } else { "fail" }.into(),
            detail: if undefined_cite_count == 0 {
                format!("{cited_paper_count} library paper(s) cited cleanly")
            } else {
                format!(
                    "{undefined_cite_count} undefined citekey(s): {}",
                    papers.undefined_citekeys.iter().take(4).cloned().collect::<Vec<_>>().join(", ")
                )
            },
            action_tab: Some("papers".into()),
        },
        AutoCheck {
            key: "refs".into(),
            label: "Cross-references (\\ref / \\label)".into(),
            status: if undefined_ref_count == 0 { "pass" } else { "warn" }.into(),
            detail: if undefined_ref_count == 0 {
                "Every \\ref matches a \\label".into()
            } else {
                format!("{undefined_ref_count} reference(s) have no matching \\label")
            },
            action_tab: None,
        },
        AutoCheck {
            key: "figures".into(),
            label: "All figures present in project".into(),
            status: if missing_figure_count == 0 { "pass" } else { "fail" }.into(),
            detail: if missing_figure_count == 0 {
                "No missing \\includegraphics files detected".into()
            } else {
                format!("{missing_figure_count} referenced figure file(s) missing")
            },
            action_tab: None,
        },
        AutoCheck {
            key: "snapshots".into(),
            label: "Version snapshot saved".into(),
            status: if snapshot_count > 0 { "pass" } else { "warn" }.into(),
            detail: if snapshot_count > 0 {
                format!("{snapshot_count} snapshot(s) saved")
            } else {
                "No snapshot created yet — save a baseline before submitting".into()
            },
            action_tab: Some("snapshots".into()),
        },
        AutoCheck {
            key: "reviews".into(),
            label: "Reviewer comments addressed".into(),
            status: if open_comments == 0 { "pass" } else { "warn" }.into(),
            detail: if open_comments == 0 {
                "No open reviewer comments".into()
            } else {
                format!("{open_comments} open reviewer comment(s) remaining")
            },
            action_tab: Some("reviews".into()),
        },
        AutoCheck {
            key: "ai_check".into(),
            label: "Offline AI writing check".into(),
            status: match ai_score {
                None => "warn",
                Some(s) if s <= 25 => "pass",
                Some(s) if s <= 55 => "warn",
                Some(_) => "fail",
            }
            .into(),
            detail: match ai_score {
                None => "Not scanned yet — run offline AI check in the editor".into(),
                Some(s) => format!("Latest offline estimate: {s}% AI-like patterns"),
            },
            action_tab: None,
        },
    ];

    ProjectReadiness {
        word_count,
        cited_paper_count,
        linked_paper_count,
        undefined_cite_count,
        undefined_ref_count,
        missing_figure_count,
        snapshot_count,
        open_comments,
        ai_score,
        checks,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crud_roundtrip_for_notes_brainstorm_discussions_and_tasks() {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::open(dir.path()).unwrap();
        let p = lib.create_project("Hub Paper", "article", "ICML").unwrap();

        assert!(lib.get_project_note(p.id).unwrap().is_none());
        let n1 = lib.save_project_note(p.id, "# Meeting\nRun ablation").unwrap();
        assert_eq!(n1.body, "# Meeting\nRun ablation");
        let n2 = lib.save_project_note(p.id, "# Meeting\nDone").unwrap();
        assert_eq!(n1.id, n2.id);

        let b = lib
            .create_brainstorm_item(p.id, "rq", "Can sparse attention scale?", "Details", "active")
            .unwrap();
        assert_eq!(b.section, "rq");
        let b2 = lib
            .update_brainstorm_item(b.id, "hypothesis", "Sparse scales linearly", "Updated", "validated")
            .unwrap();
        assert_eq!(b2.status, "validated");
        assert_eq!(lib.list_brainstorm_items(p.id).unwrap().len(), 1);
        lib.delete_brainstorm_item(b.id).unwrap();
        assert!(lib.list_brainstorm_items(p.id).unwrap().is_empty());

        let d = lib
            .create_discussion(p.id, "Advisor", "advisor", "Check Table 2", Some("main.tex".into()), Some(42))
            .unwrap();
        assert!(!d.resolved);
        let d2 = lib
            .update_discussion(d.id, "Advisor", "advisor", "Checked Table 2", true, Some("main.tex".into()), Some(42))
            .unwrap();
        assert!(d2.resolved);

        let t = lib.create_project_task(p.id, "checklist", "Submission", "Verify anonymization").unwrap();
        assert!(!t.done);
        let t2 = lib.update_project_task(t.id, "Verify anonymization", "Submission", true).unwrap();
        assert!(t2.done);
        assert_eq!(lib.list_project_tasks(p.id, Some("checklist")).unwrap().len(), 1);
    }
}
