//! Submission and revision tracker (M7): stages, review rounds and comments,
//! deadlines, response letters and project snapshots.
//! See docs/contracts/m7-tracker.md.

pub mod git_remote;
pub mod hub;
pub mod latexdiff;
pub mod letter;
pub mod snapshots;
pub mod split;

#[cfg(test)]
mod tests;

use crate::db::Library;
use crate::error::{AppError, AppResult};
use crate::projects::{safe_join, Project, STAGES};
use chrono::NaiveDate;
use rusqlite::{params, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::PathBuf;

pub const COMMENT_STATUSES: [&str; 3] = ["open", "addressed", "rebutted"];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StageEvent {
    pub id: i64,
    pub project_id: i64,
    pub stage: String,
    pub at: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackerCard {
    pub project: Project,
    /// status = 'open' in the project's latest round (0 if no rounds).
    pub open_comments: i64,
    /// All comments in the latest round.
    pub total_comments: i64,
    pub latest_round_no: Option<i64>,
    pub latest_round_due_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReviewRound {
    pub id: i64,
    pub project_id: i64,
    pub round_no: i64,
    pub received_at: Option<String>,
    pub due_at: Option<String>,
    pub decision: String,
    pub total: i64,
    /// Comments whose status is not 'open'.
    pub addressed: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReviewComment {
    pub id: i64,
    pub round_id: i64,
    pub position: i64,
    pub reviewer: String,
    pub text: String,
    /// "open" | "addressed" | "rebutted"
    pub status: String,
    pub response: String,
    pub linked_file: Option<String>,
    pub linked_line: Option<i64>,
}

/// Full replacement of a comment's editable fields.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewCommentUpdate {
    pub id: i64,
    pub reviewer: String,
    pub text: String,
    pub status: String,
    pub response: String,
    pub linked_file: Option<String>,
    pub linked_line: Option<i64>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CommentDraft {
    pub reviewer: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DeadlineAlert {
    pub project_id: i64,
    pub project_title: String,
    /// "deadline" | "review_due"
    pub kind: String,
    /// Set for review_due.
    pub round_no: Option<i64>,
    /// YYYY-MM-DD
    pub due: String,
    /// due - today, in whole days.
    pub days_left: i64,
}

/// Human label of a stage id ("internal_review" -> "Internal review").
pub fn stage_label(stage: &str) -> &'static str {
    match stage {
        "idea" => "Idea",
        "drafting" => "Drafting",
        "internal_review" => "Internal review",
        "submitted" => "Submitted",
        "under_review" => "Under review",
        "revise" => "Revise",
        "resubmitted" => "Resubmitted",
        "accepted" => "Accepted",
        "rejected" => "Rejected",
        _ => "Unknown",
    }
}

/// Commit message of the automatic snapshot taken on a stage change.
pub fn stage_snapshot_message(stage: &str, note: &str) -> String {
    let note = note.trim();
    if note.is_empty() {
        format!("Stage: {}", stage_label(stage))
    } else {
        format!("Stage: {}\n\n{note}", stage_label(stage))
    }
}

const ROUND_SELECT: &str = "SELECT r.id, r.project_id, r.round_no, r.received_at, r.due_at, r.decision,
        (SELECT COUNT(*) FROM review_comments c WHERE c.round_id = r.id),
        (SELECT COUNT(*) FROM review_comments c WHERE c.round_id = r.id AND c.status <> 'open')
     FROM review_rounds r";

fn row_to_round(r: &Row) -> rusqlite::Result<ReviewRound> {
    Ok(ReviewRound {
        id: r.get(0)?,
        project_id: r.get(1)?,
        round_no: r.get(2)?,
        received_at: r.get(3)?,
        due_at: r.get(4)?,
        decision: r.get(5)?,
        total: r.get(6)?,
        addressed: r.get(7)?,
    })
}

const COMMENT_COLS: &str =
    "id, round_id, position, reviewer, text, status, response, linked_file, linked_line";

fn row_to_comment(r: &Row) -> rusqlite::Result<ReviewComment> {
    Ok(ReviewComment {
        id: r.get(0)?,
        round_id: r.get(1)?,
        position: r.get(2)?,
        reviewer: r.get(3)?,
        text: r.get(4)?,
        status: r.get(5)?,
        response: r.get(6)?,
        linked_file: r.get(7)?,
        linked_line: r.get(8)?,
    })
}

/// Empty or whitespace-only optional dates are stored as NULL.
fn clean_date(d: Option<String>) -> Option<String> {
    d.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn parse_date(s: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(s.trim(), "%Y-%m-%d").ok()
}

impl Library {
    pub fn list_tracker_cards(&self) -> AppResult<Vec<TrackerCard>> {
        let mut latest = self.conn.prepare(
            "SELECT r.round_no, r.due_at,
                    (SELECT COUNT(*) FROM review_comments c WHERE c.round_id = r.id AND c.status = 'open'),
                    (SELECT COUNT(*) FROM review_comments c WHERE c.round_id = r.id)
             FROM review_rounds r WHERE r.project_id = ?1
             ORDER BY r.round_no DESC, r.id DESC LIMIT 1",
        )?;
        self.list_projects()?
            .into_iter()
            .map(|project| {
                let round = latest
                    .query_row([project.id], |r| {
                        Ok((
                            r.get::<_, i64>(0)?,
                            r.get::<_, Option<String>>(1)?,
                            r.get::<_, i64>(2)?,
                            r.get::<_, i64>(3)?,
                        ))
                    })
                    .optional()?;
                Ok(match round {
                    Some((no, due, open, total)) => TrackerCard {
                        project,
                        open_comments: open,
                        total_comments: total,
                        latest_round_no: Some(no),
                        latest_round_due_at: due,
                    },
                    None => TrackerCard {
                        project,
                        open_comments: 0,
                        total_comments: 0,
                        latest_round_no: None,
                        latest_round_due_at: None,
                    },
                })
            })
            .collect()
    }

    /// The database half of a stage change. Returns the project and, when the stage
    /// actually changed, the project dir and message for the automatic snapshot.
    /// Split out so the IPC command can snapshot without holding the library lock.
    pub fn apply_stage_change(
        &self,
        id: i64,
        stage: &str,
        note: &str,
    ) -> AppResult<(Project, Option<(PathBuf, String)>)> {
        if !STAGES.contains(&stage) {
            return Err(AppError::msg(format!("Unknown stage “{stage}”")));
        }
        let project = self.get_project(id)?;
        if project.stage == stage {
            return Ok((project, None));
        }
        let note = note.trim();
        let tx = self.conn.unchecked_transaction()?;
        tx.execute("UPDATE projects SET stage = ?2 WHERE id = ?1", params![id, stage])?;
        tx.execute(
            "INSERT INTO stage_history (project_id, stage, note) VALUES (?1, ?2, ?3)",
            params![id, stage, note],
        )?;
        tx.commit()?;
        let project = self.get_project(id)?;
        let dir = self.project_dir(&project);
        Ok((project, Some((dir, stage_snapshot_message(stage, note)))))
    }

    /// Change a project's stage, record it in the history and snapshot the project.
    /// A snapshot failure is logged and does not fail the stage change.
    #[allow(dead_code)] // the IPC command snapshots without holding the library lock
    pub fn set_project_stage(&self, id: i64, stage: &str, note: &str) -> AppResult<Project> {
        let (project, snap) = self.apply_stage_change(id, stage, note)?;
        if let Some((dir, message)) = snap {
            if let Err(e) = snapshots::snapshot(&dir, &message) {
                eprintln!("automatic snapshot of project {id} failed: {e}");
            }
        }
        Ok(project)
    }

    pub fn list_stage_history(&self, project_id: i64) -> AppResult<Vec<StageEvent>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, project_id, stage, at, note FROM stage_history
             WHERE project_id = ?1 ORDER BY at ASC, id ASC",
        )?;
        let rows = stmt.query_map([project_id], |r| {
            Ok(StageEvent {
                id: r.get(0)?,
                project_id: r.get(1)?,
                stage: r.get(2)?,
                at: r.get(3)?,
                note: r.get(4)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    // ---------- review rounds ----------

    pub fn get_review_round(&self, id: i64) -> AppResult<ReviewRound> {
        self.conn
            .query_row(&format!("{ROUND_SELECT} WHERE r.id = ?1"), [id], row_to_round)
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("review round {id}")))
    }

    pub fn list_review_rounds(&self, project_id: i64) -> AppResult<Vec<ReviewRound>> {
        let mut stmt = self.conn.prepare(&format!(
            "{ROUND_SELECT} WHERE r.project_id = ?1 ORDER BY r.round_no ASC, r.id ASC"
        ))?;
        let rows = stmt.query_map([project_id], row_to_round)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn create_review_round(
        &self,
        project_id: i64,
        received_at: Option<String>,
        due_at: Option<String>,
    ) -> AppResult<ReviewRound> {
        self.get_project(project_id)?;
        self.conn.execute(
            "INSERT INTO review_rounds (project_id, round_no, received_at, due_at, decision)
             VALUES (?1, (SELECT COALESCE(MAX(round_no), 0) + 1 FROM review_rounds WHERE project_id = ?1),
                     ?2, ?3, '')",
            params![project_id, clean_date(received_at), clean_date(due_at)],
        )?;
        self.get_review_round(self.conn.last_insert_rowid())
    }

    pub fn update_review_round(
        &self,
        id: i64,
        received_at: Option<String>,
        due_at: Option<String>,
        decision: String,
    ) -> AppResult<ReviewRound> {
        let n = self.conn.execute(
            "UPDATE review_rounds SET received_at = ?2, due_at = ?3, decision = ?4 WHERE id = ?1",
            params![id, clean_date(received_at), clean_date(due_at), decision.trim()],
        )?;
        if n == 0 {
            return Err(AppError::NotFound(format!("review round {id}")));
        }
        self.get_review_round(id)
    }

    pub fn delete_review_round(&self, id: i64) -> AppResult<()> {
        self.conn.execute("DELETE FROM review_rounds WHERE id = ?1", [id])?;
        Ok(())
    }

    // ---------- review comments ----------

    pub fn get_review_comment(&self, id: i64) -> AppResult<ReviewComment> {
        self.conn
            .query_row(
                &format!("SELECT {COMMENT_COLS} FROM review_comments WHERE id = ?1"),
                [id],
                row_to_comment,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("review comment {id}")))
    }

    pub fn list_review_comments(&self, round_id: i64) -> AppResult<Vec<ReviewComment>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COMMENT_COLS} FROM review_comments WHERE round_id = ?1 ORDER BY position ASC, id ASC"
        ))?;
        let rows = stmt.query_map([round_id], row_to_comment)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn add_review_comments(
        &self,
        round_id: i64,
        drafts: Vec<CommentDraft>,
    ) -> AppResult<Vec<ReviewComment>> {
        self.get_review_round(round_id)?;
        let tx = self.conn.unchecked_transaction()?;
        let start: i64 = tx.query_row(
            "SELECT COALESCE(MAX(position), -1) + 1 FROM review_comments WHERE round_id = ?1",
            [round_id],
            |r| r.get(0),
        )?;
        let mut ids = Vec::with_capacity(drafts.len());
        {
            let mut ins = tx.prepare(
                "INSERT INTO review_comments (round_id, position, reviewer, text, status)
                 VALUES (?1, ?2, ?3, ?4, 'open')",
            )?;
            for (i, d) in drafts.iter().enumerate() {
                ins.execute(params![round_id, start + i as i64, d.reviewer.trim(), d.text.trim()])?;
                ids.push(tx.last_insert_rowid());
            }
        }
        tx.commit()?;
        ids.into_iter().map(|id| self.get_review_comment(id)).collect()
    }

    pub fn update_review_comment(&self, u: ReviewCommentUpdate) -> AppResult<ReviewComment> {
        if !COMMENT_STATUSES.contains(&u.status.as_str()) {
            return Err(AppError::msg(format!(
                "Unknown comment status “{}” (use open, addressed or rebutted)",
                u.status
            )));
        }
        let existing = self.get_review_comment(u.id)?;
        let linked_file = u
            .linked_file
            .map(|f| f.trim().replace('\\', "/"))
            .filter(|f| !f.is_empty());
        if let Some(f) = &linked_file {
            let round = self.get_review_round(existing.round_id)?;
            let project = self.get_project(round.project_id)?;
            safe_join(&self.project_dir(&project), f)?;
        }
        let linked_line = if linked_file.is_some() { u.linked_line } else { None };
        self.conn.execute(
            "UPDATE review_comments SET reviewer = ?2, text = ?3, status = ?4, response = ?5,
                    linked_file = ?6, linked_line = ?7 WHERE id = ?1",
            params![u.id, u.reviewer.trim(), u.text, u.status, u.response, linked_file, linked_line],
        )?;
        self.get_review_comment(u.id)
    }

    pub fn delete_review_comment(&self, id: i64) -> AppResult<()> {
        self.conn.execute("DELETE FROM review_comments WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Sets `position = index` for each id. Every id must belong to the round.
    pub fn reorder_review_comments(&self, round_id: i64, ids: Vec<i64>) -> AppResult<()> {
        let in_round: HashSet<i64> = {
            let mut stmt = self.conn.prepare("SELECT id FROM review_comments WHERE round_id = ?1")?;
            let rows = stmt.query_map([round_id], |r| r.get(0))?;
            rows.collect::<Result<_, _>>()?
        };
        if let Some(bad) = ids.iter().find(|id| !in_round.contains(id)) {
            return Err(AppError::msg(format!(
                "Comment {bad} doesn't belong to this review round"
            )));
        }
        let tx = self.conn.unchecked_transaction()?;
        {
            let mut up = tx.prepare("UPDATE review_comments SET position = ?2 WHERE id = ?1")?;
            for (i, id) in ids.iter().enumerate() {
                up.execute(params![id, i as i64])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    // ---------- deadlines ----------

    /// Project deadlines and review due dates from yesterday (-1, overdue) up to
    /// `within_days` from `today`, for projects that are still in play.
    pub fn upcoming_deadlines(&self, within_days: i64, today: NaiveDate) -> AppResult<Vec<DeadlineAlert>> {
        let mut stmt = self.conn.prepare(
            "SELECT p.id, p.title, p.deadline,
                    (SELECT r.round_no FROM review_rounds r WHERE r.project_id = p.id
                       ORDER BY r.round_no DESC, r.id DESC LIMIT 1),
                    (SELECT r.due_at FROM review_rounds r WHERE r.project_id = p.id
                       ORDER BY r.round_no DESC, r.id DESC LIMIT 1),
                    (SELECT r.decision FROM review_rounds r WHERE r.project_id = p.id
                       ORDER BY r.round_no DESC, r.id DESC LIMIT 1)
             FROM projects p WHERE p.stage NOT IN ('accepted', 'rejected')",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<i64>>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, Option<String>>(5)?,
            ))
        })?;
        let in_window = |due: &str| {
            parse_date(due)
                .map(|d| (d - today).num_days())
                .filter(|n| (-1..=within_days).contains(n))
        };
        let mut out = vec![];
        for row in rows {
            let (id, title, deadline, round_no, due_at, decision) = row?;
            if let Some(d) = deadline.as_deref() {
                if let Some(days_left) = in_window(d) {
                    out.push(DeadlineAlert {
                        project_id: id,
                        project_title: title.clone(),
                        kind: "deadline".into(),
                        round_no: None,
                        due: d.trim().to_string(),
                        days_left,
                    });
                }
            }
            if let (Some(no), Some(d)) = (round_no, due_at.as_deref()) {
                if decision.as_deref().unwrap_or("").trim().is_empty() {
                    if let Some(days_left) = in_window(d) {
                        out.push(DeadlineAlert {
                            project_id: id,
                            project_title: title,
                            kind: "review_due".into(),
                            round_no: Some(no),
                            due: d.trim().to_string(),
                            days_left,
                        });
                    }
                }
            }
        }
        out.sort_by_key(|a| (a.days_left, a.project_id));
        Ok(out)
    }

    // ---------- response letter ----------

    /// Write `reviews/round-<n>/response.tex` in the project and return that
    /// project-relative path. Overwrites a previous letter.
    pub fn generate_response_letter(&self, round_id: i64) -> AppResult<String> {
        let round = self.get_review_round(round_id)?;
        let project = self.get_project(round.project_id)?;
        let comments = self.list_review_comments(round_id)?;
        let tex = letter::render_response_letter(&project.title, &project.venue, round.round_no, &comments);
        let rel = format!("reviews/round-{}/response.tex", round.round_no);
        let path = safe_join(&self.project_dir(&project), &rel)?;
        letter::write_atomic(&path, &tex)?;
        Ok(rel)
    }

    // ---------- snapshots ----------

    /// Project directory for snapshot work (lets callers drop the library lock first).
    pub fn project_dir_by_id(&self, project_id: i64) -> AppResult<PathBuf> {
        let p = self.get_project(project_id)?;
        Ok(self.project_dir(&p))
    }

    #[allow(dead_code)] // the IPC command snapshots without holding the library lock
    pub fn snapshot_project(&self, project_id: i64, message: &str) -> AppResult<snapshots::Snapshot> {
        snapshots::snapshot(&self.project_dir_by_id(project_id)?, message)
    }

    #[allow(dead_code)] // the IPC command lists without holding the library lock
    pub fn list_snapshots(&self, project_id: i64) -> AppResult<Vec<snapshots::Snapshot>> {
        snapshots::list_snapshots(&self.project_dir_by_id(project_id)?)
    }

    #[allow(dead_code)] // the IPC command diffs without holding the library lock
    pub fn diff_snapshots(
        &self,
        project_id: i64,
        from: &str,
        to: Option<&str>,
    ) -> AppResult<Vec<snapshots::FileDiff>> {
        snapshots::diff_snapshots(&self.project_dir_by_id(project_id)?, from, to)
    }

    #[allow(dead_code)] // the IPC command restores without holding the library lock
    pub fn restore_snapshot(&self, project_id: i64, id: &str) -> AppResult<snapshots::Snapshot> {
        snapshots::restore_snapshot(&self.project_dir_by_id(project_id)?, id)
    }
}

#[cfg(test)]
mod unit_tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, Library, Project) {
        let dir = tempfile::tempdir().unwrap();
        let lib = Library::open(dir.path()).unwrap();
        let p = lib.create_project("Tracker Test", "article", "NeurIPS").unwrap();
        (dir, lib, p)
    }

    fn draft(r: &str, t: &str) -> CommentDraft {
        CommentDraft { reviewer: r.into(), text: t.into() }
    }

    #[test]
    fn stage_change_history_and_snapshot() {
        let (_d, lib, p) = setup();
        assert!(lib.set_project_stage(p.id, "nope", "").is_err());
        let same = lib.set_project_stage(p.id, "drafting", "x").unwrap();
        assert_eq!(same.stage, "drafting");
        assert_eq!(lib.list_stage_history(p.id).unwrap().len(), 1);
        assert!(lib.list_snapshots(p.id).unwrap().is_empty());

        let up = lib.set_project_stage(p.id, "submitted", " sent to NeurIPS ").unwrap();
        assert_eq!(up.stage, "submitted");
        let h = lib.list_stage_history(p.id).unwrap();
        assert_eq!(h.len(), 2);
        assert_eq!((h[1].stage.as_str(), h[1].note.as_str()), ("submitted", "sent to NeurIPS"));
        let snaps = lib.list_snapshots(p.id).unwrap();
        assert_eq!(snaps.len(), 1);
        assert_eq!(snaps[0].message, "Stage: Submitted\n\nsent to NeurIPS");
    }

    #[test]
    fn rounds_comments_cards_and_letter() {
        let (_d, lib, p) = setup();
        let r1 = lib.create_review_round(p.id, Some("2026-11-01".into()), Some("".into())).unwrap();
        assert_eq!((r1.round_no, r1.due_at.clone(), r1.decision.as_str()), (1, None, ""));
        lib.add_review_comments(r1.id, vec![draft("Reviewer 1", "old")]).unwrap();
        let r2 = lib.create_review_round(p.id, None, Some("2026-12-10".into())).unwrap();
        assert_eq!(r2.round_no, 2);
        let added = lib
            .add_review_comments(r2.id, vec![draft("Reviewer 1", "A & B"), draft("", "Gen"), draft("Reviewer 2", "C")])
            .unwrap();
        assert_eq!(added.iter().map(|c| c.position).collect::<Vec<_>>(), [0, 1, 2]);
        let more = lib.add_review_comments(r2.id, vec![draft("Reviewer 2", "D")]).unwrap();
        assert_eq!(more[0].position, 3);

        let mut u = ReviewCommentUpdate {
            id: added[0].id,
            reviewer: "Reviewer 1".into(),
            text: "A & B".into(),
            status: "bogus".into(),
            response: "Fixed in \\S2.".into(),
            linked_file: Some("main.tex".into()),
            linked_line: Some(7),
        };
        assert!(lib.update_review_comment(u.clone()).is_err());
        u.status = "addressed".into();
        u.linked_file = Some("../escape.tex".into());
        assert!(lib.update_review_comment(u.clone()).is_err());
        u.linked_file = Some("main.tex".into());
        let c = lib.update_review_comment(u).unwrap();
        assert_eq!((c.status.as_str(), c.linked_line), ("addressed", Some(7)));

        let card = lib.list_tracker_cards().unwrap().remove(0);
        assert_eq!((card.open_comments, card.total_comments, card.latest_round_no), (3, 4, Some(2)));
        let rounds = lib.list_review_rounds(p.id).unwrap();
        assert_eq!((rounds[1].total, rounds[1].addressed), (4, 1));

        let ids: Vec<i64> = lib.list_review_comments(r2.id).unwrap().iter().rev().map(|c| c.id).collect();
        lib.reorder_review_comments(r2.id, ids.clone()).unwrap();
        assert_eq!(lib.list_review_comments(r2.id).unwrap()[0].id, ids[0]);
        assert!(lib.reorder_review_comments(r1.id, ids).is_err());

        let rel = lib.generate_response_letter(r2.id).unwrap();
        assert_eq!(rel, "reviews/round-2/response.tex");
        let tex = lib.read_project_file(p.id, &rel).unwrap();
        assert!(tex.contains("\\textbf{Venue:} NeurIPS\\\\"));
        assert!(tex.contains("\\textbf{Response.} Fixed in \\S2. (See \\texttt{main.tex}, line 7.)"));

        lib.delete_review_round(r2.id).unwrap();
        assert!(lib.list_review_comments(r2.id).unwrap().is_empty());
        assert_eq!(lib.create_review_round(p.id, None, None).unwrap().round_no, 2);
    }

    #[test]
    fn deadlines_window() {
        let (_d, lib, p) = setup();
        let today = NaiveDate::from_ymd_opt(2026, 12, 6).unwrap();
        lib.update_project(p.id, &p.title, &p.venue, Some("2026-12-05"), "main.tex").unwrap();
        let r = lib.create_review_round(p.id, None, Some("2026-12-13".into())).unwrap();
        let q = lib.create_project("Other", "article", "").unwrap();
        lib.update_project(q.id, &q.title, "", Some("2026-12-04"), "main.tex").unwrap();
        let a = lib.upcoming_deadlines(7, today).unwrap();
        assert_eq!(a.len(), 2);
        assert_eq!((a[0].kind.as_str(), a[0].days_left), ("deadline", -1));
        assert_eq!((a[1].kind.as_str(), a[1].days_left, a[1].round_no), ("review_due", 7, Some(1)));
        assert_eq!(lib.upcoming_deadlines(6, today).unwrap().len(), 1);
        lib.update_review_round(r.id, None, Some("2026-12-13".into()), "major revision".into()).unwrap();
        assert_eq!(lib.upcoming_deadlines(7, today).unwrap().len(), 1);
        lib.set_project_stage(p.id, "accepted", "").unwrap();
        assert!(lib.upcoming_deadlines(7, today).unwrap().is_empty());
    }

    /// The generated letter compiles in place from its subdirectory with Tectonic.
    /// Skipped when Tectonic isn't available; needs the network on a cold Tectonic cache.
    #[test]
    fn letter_compiles_from_subdir() {
        if crate::projects::compile::tectonic_path().is_none() {
            eprintln!("tectonic not found; skipping");
            return;
        }
        let (_d, lib, p) = setup();
        let r = lib.create_review_round(p.id, None, None).unwrap();
        lib.add_review_comments(r.id, vec![draft("Reviewer 1", "Explain $x$ & 50% of {it}.")]).unwrap();
        let rel = lib.generate_response_letter(r.id).unwrap();
        let root = lib.project_dir(&p);
        let res = crate::projects::compile::compile(&root, &rel, false, |_| {}).unwrap();
        assert!(res.success, "{}", res.output);
        let pdf = res.pdf_path.unwrap();
        assert_eq!(std::path::Path::new(&pdf), root.join("build/response.pdf"));
    }
}
