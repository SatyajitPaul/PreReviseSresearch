//! Tests for the M7 submission and revision tracker.
//! Written from `docs/contracts/m7-tracker.md` before the implementation existed.
//!
//! Ambiguities resolved by the most literal reading of the contract are marked
//! with "Ambiguity:" comments.

use super::letter::{latex_escape, render_response_letter};
use super::snapshots::{diff_snapshots, list_snapshots, restore_snapshot, snapshot, FileDiff};
use super::split::split_review_text;
use super::*;
use crate::db::Library;
use crate::projects::Project;
use chrono::NaiveDate;
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;

// ======================================================================
// helpers
// ======================================================================

fn setup() -> (TempDir, Library) {
    let dir = tempfile::tempdir().unwrap();
    let lib = Library::open(dir.path()).unwrap();
    (dir, lib)
}

fn project(lib: &Library, title: &str) -> Project {
    lib.create_project(title, "article", "Test Venue").unwrap()
}

fn pdir(lib: &Library, p: &Project) -> PathBuf {
    lib.project_dir(p)
}

fn set_deadline(lib: &Library, p: &Project, date: &str) {
    lib.update_project(p.id, &p.title, &p.venue, Some(date), &p.main_file).unwrap();
}

fn force_stage(lib: &Library, id: i64, stage: &str) {
    lib.conn
        .execute("UPDATE projects SET stage = ?2 WHERE id = ?1", rusqlite::params![id, stage])
        .unwrap();
}

fn count(lib: &Library, sql: &str, id: i64) -> i64 {
    lib.conn.query_row(sql, [id], |r| r.get(0)).unwrap()
}

fn d(reviewer: &str, text: &str) -> CommentDraft {
    CommentDraft { reviewer: reviewer.into(), text: text.into() }
}

fn drafts(n: usize, reviewer: &str) -> Vec<CommentDraft> {
    (1..=n).map(|i| d(reviewer, &format!("Comment text {i}"))).collect()
}

fn update_of(c: &ReviewComment) -> ReviewCommentUpdate {
    ReviewCommentUpdate {
        id: c.id,
        reviewer: c.reviewer.clone(),
        text: c.text.clone(),
        status: c.status.clone(),
        response: c.response.clone(),
        linked_file: c.linked_file.clone(),
        linked_line: c.linked_line,
    }
}

fn set_status(lib: &Library, c: &ReviewComment, status: &str) -> ReviewComment {
    let mut u = update_of(c);
    u.status = status.into();
    lib.update_review_comment(u).unwrap()
}

fn date(s: &str) -> NaiveDate {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
}

fn write(dir: &Path, rel: &str, content: &[u8]) {
    let p = dir.join(rel);
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(p, content).unwrap();
}

fn read(dir: &Path, rel: &str) -> String {
    fs::read_to_string(dir.join(rel)).unwrap()
}

fn messages(dir: &Path) -> Vec<String> {
    list_snapshots(dir).unwrap().into_iter().map(|s| s.message.trim_end().to_string()).collect()
}

fn ten_lines() -> String {
    (1..=10).map(|i| format!("line{i}\n")).collect()
}

fn find<'a>(diffs: &'a [FileDiff], path: &str) -> &'a FileDiff {
    diffs.iter().find(|f| f.path == path).unwrap_or_else(|| panic!("no diff for {path}"))
}

fn rc(reviewer: &str, text: &str, response: &str) -> ReviewComment {
    ReviewComment {
        id: 0,
        round_id: 0,
        position: 0,
        reviewer: reviewer.into(),
        text: text.into(),
        status: "open".into(),
        response: response.into(),
        linked_file: None,
        linked_line: None,
    }
}

fn line_index(out: &str, line: &str) -> usize {
    out.lines().position(|l| l == line).unwrap_or_else(|| panic!("line not found: {line}\n---\n{out}"))
}

// ======================================================================
// stage changes and history
// ======================================================================

#[test]
fn stage_change_updates_project_and_writes_history() {
    let (_t, lib) = setup();
    let p = project(&lib, "Graph Sampling");
    assert_eq!(p.stage, "drafting");
    assert_eq!(lib.list_stage_history(p.id).unwrap().len(), 1, "create_project writes one row");

    let updated = lib.set_project_stage(p.id, "submitted", "Sent to TPAMI").unwrap();
    assert_eq!(updated.id, p.id);
    assert_eq!(updated.stage, "submitted");
    assert_eq!(lib.get_project(p.id).unwrap().stage, "submitted");

    let hist = lib.list_stage_history(p.id).unwrap();
    assert_eq!(hist.len(), 2);
    let last = hist.last().unwrap();
    assert_eq!(last.project_id, p.id);
    assert_eq!(last.stage, "submitted");
    assert_eq!(last.note, "Sent to TPAMI");
    assert!(chrono::DateTime::parse_from_rfc3339(&last.at).is_ok(), "at must be RFC 3339: {}", last.at);
}

#[test]
fn stage_history_is_ascending_by_time_then_id() {
    let (_t, lib) = setup();
    let p = project(&lib, "Ordered History");
    lib.set_project_stage(p.id, "internal_review", "").unwrap();
    lib.set_project_stage(p.id, "submitted", "").unwrap();
    lib.set_project_stage(p.id, "under_review", "").unwrap();
    let hist = lib.list_stage_history(p.id).unwrap();
    let stages: Vec<_> = hist.iter().map(|h| h.stage.as_str()).collect();
    assert_eq!(stages, ["drafting", "internal_review", "submitted", "under_review"]);
    assert!(hist.windows(2).all(|w| w[0].id < w[1].id));
}

#[test]
fn same_stage_is_a_noop_without_history_or_snapshot() {
    let (_t, lib) = setup();
    let p = project(&lib, "Noop Stage");
    let dir = pdir(&lib, &p);
    let same = lib.set_project_stage(p.id, "drafting", "nothing changed").unwrap();
    assert_eq!(same.stage, "drafting");
    assert_eq!(lib.list_stage_history(p.id).unwrap().len(), 1);
    assert!(list_snapshots(&dir).unwrap().is_empty(), "no snapshot on a no-op");

    lib.set_project_stage(p.id, "submitted", "").unwrap();
    lib.set_project_stage(p.id, "submitted", "again").unwrap();
    assert_eq!(lib.list_stage_history(p.id).unwrap().len(), 2);
    assert_eq!(list_snapshots(&dir).unwrap().len(), 1);
}

#[test]
fn unknown_stage_is_rejected_and_changes_nothing() {
    let (_t, lib) = setup();
    let p = project(&lib, "Bad Stage");
    for bad in ["published", "", "Submitted", "submitted "] {
        let err = lib.set_project_stage(p.id, bad, "").unwrap_err();
        assert!(err.to_string().contains("Unknown stage"), "{bad:?}: {err}");
    }
    assert_eq!(lib.get_project(p.id).unwrap().stage, "drafting");
    assert_eq!(lib.list_stage_history(p.id).unwrap().len(), 1);
    assert!(list_snapshots(&pdir(&lib, &p)).unwrap().is_empty());
}

#[test]
fn stage_change_on_missing_project_errors() {
    let (_t, lib) = setup();
    assert!(lib.set_project_stage(4242, "submitted", "").is_err());
}

#[test]
fn stage_change_makes_an_automatic_snapshot() {
    let (_t, lib) = setup();
    let p = project(&lib, "Auto Snapshot");
    let dir = pdir(&lib, &p);
    assert!(list_snapshots(&dir).unwrap().is_empty());

    lib.set_project_stage(p.id, "submitted", "").unwrap();
    let snaps = list_snapshots(&dir).unwrap();
    assert_eq!(snaps.len(), 1);
    assert_eq!(snaps[0].message.trim_end(), "Stage: Submitted");

    lib.set_project_stage(p.id, "under_review", "Editor assigned").unwrap();
    let snaps = list_snapshots(&dir).unwrap();
    assert_eq!(snaps.len(), 2);
    assert_eq!(snaps[0].message.trim_end(), "Stage: Under review\n\nEditor assigned");

    // The snapshot holds the project files.
    let repo = super::snapshots::open_repo(&dir).unwrap().expect("snapshot repo");
    let tree = repo.head().unwrap().peel_to_commit().unwrap().tree().unwrap();
    assert!(tree.get_path(Path::new("main.tex")).is_ok());
}

#[test]
fn every_stage_has_its_contract_label() {
    let (_t, lib) = setup();
    let p = project(&lib, "Labels");
    let dir = pdir(&lib, &p);
    let labels = [
        ("idea", "Idea"),
        ("drafting", "Drafting"),
        ("internal_review", "Internal review"),
        ("submitted", "Submitted"),
        ("under_review", "Under review"),
        ("revise", "Revise"),
        ("resubmitted", "Resubmitted"),
        ("accepted", "Accepted"),
        ("rejected", "Rejected"),
    ];
    assert_eq!(labels.len(), crate::projects::STAGES.len());
    for (stage, label) in labels {
        lib.set_project_stage(p.id, stage, "").unwrap();
        assert_eq!(messages(&dir)[0], format!("Stage: {label}"), "stage {stage}");
    }
}

#[test]
fn snapshot_failure_does_not_fail_the_stage_change() {
    let (_t, lib) = setup();
    let p = project(&lib, "Broken Repo");
    // A *file* where the private snapshot gitdir should be makes both open and init fail.
    fs::write(pdir(&lib, &p).join(".prr-snapshots"), "this is not a gitdir").unwrap();
    let updated = lib.set_project_stage(p.id, "submitted", "").unwrap();
    assert_eq!(updated.stage, "submitted");
    assert_eq!(lib.list_stage_history(p.id).unwrap().len(), 2);
}

// ======================================================================
// tracker cards
// ======================================================================

#[test]
fn cards_count_open_comments_of_latest_round_only() {
    let (_t, lib) = setup();
    let a = project(&lib, "Alpha");
    let b = project(&lib, "Beta");

    let r1 = lib.create_review_round(a.id, None, Some("2026-10-01".into())).unwrap();
    let c1 = lib.add_review_comments(r1.id, drafts(4, "Reviewer 1")).unwrap();
    set_status(&lib, &c1[0], "addressed");

    let r2 = lib.create_review_round(a.id, Some("2026-11-20".into()), Some("2026-12-20".into())).unwrap();
    let c2 = lib.add_review_comments(r2.id, drafts(3, "Reviewer 2")).unwrap();
    set_status(&lib, &c2[1], "rebutted");

    let cards = lib.list_tracker_cards().unwrap();
    let card_ids: Vec<i64> = cards.iter().map(|c| c.project.id).collect();
    let project_ids: Vec<i64> = lib.list_projects().unwrap().iter().map(|p| p.id).collect();
    assert_eq!(card_ids, project_ids, "ordered like list_projects");

    let ca = cards.iter().find(|c| c.project.id == a.id).unwrap();
    assert_eq!(ca.open_comments, 2, "rebutted is not open; round 1 is ignored");
    assert_eq!(ca.total_comments, 3);
    assert_eq!(ca.latest_round_no, Some(2));
    assert_eq!(ca.latest_round_due_at.as_deref(), Some("2026-12-20"));

    let cb = cards.iter().find(|c| c.project.id == b.id).unwrap();
    assert_eq!(cb.open_comments, 0);
    assert_eq!(cb.total_comments, 0);
    assert_eq!(cb.latest_round_no, None);
    assert_eq!(cb.latest_round_due_at, None);
}

#[test]
fn cards_follow_latest_round_after_deleting_it() {
    let (_t, lib) = setup();
    let a = project(&lib, "Gamma");
    let r1 = lib.create_review_round(a.id, None, None).unwrap();
    lib.add_review_comments(r1.id, drafts(2, "")).unwrap();
    let r2 = lib.create_review_round(a.id, None, None).unwrap();
    lib.add_review_comments(r2.id, drafts(5, "")).unwrap();
    lib.delete_review_round(r2.id).unwrap();
    let card = lib.list_tracker_cards().unwrap().into_iter().find(|c| c.project.id == a.id).unwrap();
    assert_eq!(card.latest_round_no, Some(1));
    assert_eq!(card.open_comments, 2);
    assert_eq!(card.total_comments, 2);
}

#[test]
fn cards_empty_library() {
    let (_t, lib) = setup();
    assert!(lib.list_tracker_cards().unwrap().is_empty());
}

// ======================================================================
// review rounds
// ======================================================================

#[test]
fn round_numbers_are_max_plus_one_per_project() {
    let (_t, lib) = setup();
    let a = project(&lib, "Rounds A");
    let b = project(&lib, "Rounds B");

    let r1 = lib.create_review_round(a.id, Some("2026-01-10".into()), Some("2026-02-10".into())).unwrap();
    assert_eq!(r1.round_no, 1);
    assert_eq!(r1.project_id, a.id);
    assert_eq!(r1.received_at.as_deref(), Some("2026-01-10"));
    assert_eq!(r1.due_at.as_deref(), Some("2026-02-10"));
    assert_eq!(r1.decision, "");
    assert_eq!((r1.total, r1.addressed), (0, 0));

    let r2 = lib.create_review_round(a.id, None, None).unwrap();
    let r3 = lib.create_review_round(a.id, None, None).unwrap();
    assert_eq!((r2.round_no, r3.round_no), (2, 3));
    assert_eq!(r2.received_at, None);

    // Independent numbering per project.
    assert_eq!(lib.create_review_round(b.id, None, None).unwrap().round_no, 1);

    // Deleting a middle round doesn't renumber; the next is max + 1.
    lib.delete_review_round(r2.id).unwrap();
    let nos: Vec<i64> = lib.list_review_rounds(a.id).unwrap().iter().map(|r| r.round_no).collect();
    assert_eq!(nos, [1, 3]);
    assert_eq!(lib.create_review_round(a.id, None, None).unwrap().round_no, 4);
}

#[test]
fn rounds_are_listed_by_round_no_with_counts() {
    let (_t, lib) = setup();
    let a = project(&lib, "Counts");
    let r1 = lib.create_review_round(a.id, None, None).unwrap();
    let r2 = lib.create_review_round(a.id, None, None).unwrap();
    let cs = lib.add_review_comments(r2.id, drafts(4, "Reviewer 1")).unwrap();
    set_status(&lib, &cs[0], "addressed");
    set_status(&lib, &cs[2], "rebutted");

    let rounds = lib.list_review_rounds(a.id).unwrap();
    assert_eq!(rounds.iter().map(|r| r.id).collect::<Vec<_>>(), [r1.id, r2.id]);
    assert_eq!((rounds[0].total, rounds[0].addressed), (0, 0));
    assert_eq!((rounds[1].total, rounds[1].addressed), (4, 2), "addressed = status != open");
    assert!(lib.list_review_rounds(9999).unwrap().is_empty());
}

#[test]
fn update_round_replaces_all_three_fields() {
    let (_t, lib) = setup();
    let a = project(&lib, "Update Round");
    let r = lib.create_review_round(a.id, Some("2026-03-01".into()), Some("2026-04-01".into())).unwrap();
    let u = lib
        .update_review_round(r.id, Some("2026-03-02".into()), Some("2026-04-15".into()), "Major revision".into())
        .unwrap();
    assert_eq!(u.id, r.id);
    assert_eq!(u.round_no, 1);
    assert_eq!(u.received_at.as_deref(), Some("2026-03-02"));
    assert_eq!(u.due_at.as_deref(), Some("2026-04-15"));
    assert_eq!(u.decision, "Major revision");

    let cleared = lib.update_review_round(r.id, None, None, String::new()).unwrap();
    assert_eq!(cleared.received_at, None);
    assert_eq!(cleared.due_at, None);
    assert_eq!(cleared.decision, "");
    let listed = &lib.list_review_rounds(a.id).unwrap()[0];
    assert_eq!((listed.received_at.clone(), listed.due_at.clone()), (None, None));
}

#[test]
fn deleting_a_round_cascades_its_comments_only() {
    let (_t, lib) = setup();
    let a = project(&lib, "Cascade");
    let r1 = lib.create_review_round(a.id, None, None).unwrap();
    let r2 = lib.create_review_round(a.id, None, None).unwrap();
    lib.add_review_comments(r1.id, drafts(3, "Reviewer 1")).unwrap();
    lib.add_review_comments(r2.id, drafts(2, "Reviewer 1")).unwrap();

    lib.delete_review_round(r1.id).unwrap();
    let sql = "SELECT COUNT(*) FROM review_comments WHERE round_id = ?1";
    assert_eq!(count(&lib, sql, r1.id), 0);
    assert_eq!(count(&lib, sql, r2.id), 2);
    assert_eq!(lib.list_review_comments(r2.id).unwrap().len(), 2);
}

#[test]
fn deleting_a_project_cascades_rounds_and_comments() {
    let (_t, lib) = setup();
    let a = project(&lib, "Project Cascade");
    let r = lib.create_review_round(a.id, None, None).unwrap();
    lib.add_review_comments(r.id, drafts(2, "")).unwrap();
    lib.delete_project(a.id).unwrap();
    assert_eq!(count(&lib, "SELECT COUNT(*) FROM review_rounds WHERE project_id = ?1", a.id), 0);
    assert_eq!(count(&lib, "SELECT COUNT(*) FROM review_comments WHERE round_id = ?1", r.id), 0);
}

// ======================================================================
// review comments
// ======================================================================

#[test]
fn add_comments_appends_in_order_with_defaults() {
    let (_t, lib) = setup();
    let a = project(&lib, "Comments");
    let r = lib.create_review_round(a.id, None, None).unwrap();

    let first = lib
        .add_review_comments(r.id, vec![d("Reviewer 1", "First"), d("Reviewer 2", "Second — ünïcødé ✓")])
        .unwrap();
    assert_eq!(first.len(), 2);
    assert_eq!(first[0].text, "First");
    assert_eq!(first[1].text, "Second — ünïcødé ✓");
    assert_eq!(first[1].reviewer, "Reviewer 2");
    assert!(first[0].position < first[1].position);
    for c in &first {
        assert_eq!(c.round_id, r.id);
        assert_eq!(c.status, "open");
        assert_eq!(c.response, "");
        assert_eq!(c.linked_file, None);
        assert_eq!(c.linked_line, None);
    }

    let more = lib.add_review_comments(r.id, vec![d("", "Third"), d("", "Fourth")]).unwrap();
    assert_eq!(more.len(), 2, "returns only the new rows");
    assert_eq!(more[0].text, "Third");
    assert!(more[0].position > first[1].position, "appended after current max position");
    assert!(more[0].position < more[1].position);

    let texts: Vec<String> = lib.list_review_comments(r.id).unwrap().into_iter().map(|c| c.text).collect();
    assert_eq!(texts, ["First", "Second — ünïcødé ✓", "Third", "Fourth"]);

    assert!(lib.add_review_comments(r.id, vec![]).unwrap().is_empty());
    assert_eq!(lib.list_review_comments(r.id).unwrap().len(), 4);
}

#[test]
fn add_comments_appends_after_max_even_after_reorder_and_delete() {
    let (_t, lib) = setup();
    let a = project(&lib, "Positions");
    let r = lib.create_review_round(a.id, None, None).unwrap();
    let cs = lib.add_review_comments(r.id, drafts(3, "")).unwrap();
    lib.delete_review_comment(cs[0].id).unwrap();
    let new = lib.add_review_comments(r.id, vec![d("", "Last")]).unwrap();
    let list = lib.list_review_comments(r.id).unwrap();
    assert_eq!(list.last().unwrap().id, new[0].id);
}

#[test]
fn update_comment_round_trips_every_field() {
    let (_t, lib) = setup();
    let a = project(&lib, "Update Comment");
    let dir = pdir(&lib, &a);
    write(&dir, "sections/intro.tex", b"\\section{Intro}\n");
    let r = lib.create_review_round(a.id, None, None).unwrap();
    let c = &lib.add_review_comments(r.id, vec![d("Reviewer 1", "Old text")]).unwrap()[0];

    let u = lib
        .update_review_comment(ReviewCommentUpdate {
            id: c.id,
            reviewer: "Reviewer 3".into(),
            text: "New text".into(),
            status: "addressed".into(),
            response: r"We added $\alpha$ in \S2.".into(),
            linked_file: Some("sections/intro.tex".into()),
            linked_line: Some(12),
        })
        .unwrap();
    assert_eq!(u.id, c.id);
    assert_eq!(u.round_id, r.id);
    assert_eq!(u.position, c.position, "position isn't editable here");
    assert_eq!(u.reviewer, "Reviewer 3");
    assert_eq!(u.text, "New text");
    assert_eq!(u.status, "addressed");
    assert_eq!(u.response, r"We added $\alpha$ in \S2.");
    assert_eq!(u.linked_file.as_deref(), Some("sections/intro.tex"));
    assert_eq!(u.linked_line, Some(12));

    let listed = &lib.list_review_comments(r.id).unwrap()[0];
    assert_eq!(listed.response, u.response);
    assert_eq!(listed.linked_line, Some(12));

    // Full replacement: clearing the link clears both fields.
    let mut clear = update_of(&u);
    clear.linked_file = None;
    clear.linked_line = None;
    clear.status = "rebutted".into();
    let cleared = lib.update_review_comment(clear).unwrap();
    assert_eq!(cleared.linked_file, None);
    assert_eq!(cleared.linked_line, None);
    assert_eq!(cleared.status, "rebutted");
}

#[test]
fn update_comment_rejects_unknown_status() {
    let (_t, lib) = setup();
    let a = project(&lib, "Status");
    let r = lib.create_review_round(a.id, None, None).unwrap();
    let c = &lib.add_review_comments(r.id, vec![d("", "x")]).unwrap()[0];
    for bad in ["done", "", "Open", "ADDRESSED"] {
        let mut u = update_of(c);
        u.status = bad.into();
        assert!(lib.update_review_comment(u).is_err(), "status {bad:?} accepted");
    }
    assert_eq!(lib.list_review_comments(r.id).unwrap()[0].status, "open");
    for ok in ["open", "addressed", "rebutted"] {
        assert_eq!(set_status(&lib, c, ok).status, ok);
    }
}

#[test]
fn update_comment_rejects_paths_escaping_the_project() {
    let (_t, lib) = setup();
    let a = project(&lib, "Paths");
    let r = lib.create_review_round(a.id, None, None).unwrap();
    let c = &lib.add_review_comments(r.id, vec![d("", "x")]).unwrap()[0];
    for bad in ["../other/main.tex", "/etc/passwd", "sections/../../escape.tex"] {
        let mut u = update_of(c);
        u.linked_file = Some(bad.into());
        u.linked_line = Some(1);
        assert!(lib.update_review_comment(u).is_err(), "path {bad:?} accepted");
    }
    assert_eq!(lib.list_review_comments(r.id).unwrap()[0].linked_file, None);
}

#[test]
fn update_missing_comment_errors() {
    let (_t, lib) = setup();
    let res = lib.update_review_comment(ReviewCommentUpdate {
        id: 777,
        reviewer: String::new(),
        text: "x".into(),
        status: "open".into(),
        response: String::new(),
        linked_file: None,
        linked_line: None,
    });
    assert!(res.is_err());
}

#[test]
fn delete_comment_removes_only_that_comment() {
    let (_t, lib) = setup();
    let a = project(&lib, "Delete Comment");
    let r = lib.create_review_round(a.id, None, None).unwrap();
    let cs = lib.add_review_comments(r.id, drafts(3, "")).unwrap();
    lib.delete_review_comment(cs[1].id).unwrap();
    let ids: Vec<i64> = lib.list_review_comments(r.id).unwrap().iter().map(|c| c.id).collect();
    assert_eq!(ids, [cs[0].id, cs[2].id]);
}

#[test]
fn reorder_sets_positions_to_index() {
    let (_t, lib) = setup();
    let a = project(&lib, "Reorder");
    let r = lib.create_review_round(a.id, None, None).unwrap();
    let cs = lib.add_review_comments(r.id, drafts(4, "")).unwrap();
    let order = vec![cs[3].id, cs[1].id, cs[0].id, cs[2].id];
    lib.reorder_review_comments(r.id, order.clone()).unwrap();
    let list = lib.list_review_comments(r.id).unwrap();
    assert_eq!(list.iter().map(|c| c.id).collect::<Vec<_>>(), order);
    assert_eq!(list.iter().map(|c| c.position).collect::<Vec<_>>(), [0, 1, 2, 3]);

    // A later add still goes to the end.
    let new = lib.add_review_comments(r.id, vec![d("", "tail")]).unwrap();
    assert_eq!(lib.list_review_comments(r.id).unwrap().last().unwrap().id, new[0].id);
}

#[test]
fn reorder_rejects_ids_from_another_round_or_unknown() {
    let (_t, lib) = setup();
    let a = project(&lib, "Reorder Errors");
    let r1 = lib.create_review_round(a.id, None, None).unwrap();
    let r2 = lib.create_review_round(a.id, None, None).unwrap();
    let c1 = lib.add_review_comments(r1.id, drafts(2, "")).unwrap();
    let c2 = lib.add_review_comments(r2.id, drafts(1, "")).unwrap();
    assert!(lib.reorder_review_comments(r1.id, vec![c1[1].id, c2[0].id, c1[0].id]).is_err());
    assert!(lib.reorder_review_comments(r1.id, vec![c1[1].id, 99_999]).is_err());
    // The foreign comment wasn't moved into round 1.
    assert_eq!(lib.list_review_comments(r2.id).unwrap().len(), 1);
}

// ======================================================================
// upcoming deadlines
// ======================================================================

#[test]
fn upcoming_deadlines_windows_and_sorting() {
    let (_t, lib) = setup();
    // A fixed `today` that is not the real date and sits on a month boundary.
    let today = date("2027-02-27");

    let p1 = project(&lib, "Yesterday");
    set_deadline(&lib, &p1, "2027-02-26"); // -1: overdue, included
    let p2 = project(&lib, "Today");
    set_deadline(&lib, &p2, "2027-02-27"); // 0
    let p3 = project(&lib, "Tomorrow");
    set_deadline(&lib, &p3, "2027-02-28"); // 1
    let p4 = project(&lib, "Week");
    set_deadline(&lib, &p4, "2027-03-06"); // 7: inclusive edge
    let p5 = project(&lib, "Eight");
    set_deadline(&lib, &p5, "2027-03-07"); // 8: out of range for 7
    let p6 = project(&lib, "Two Ago");
    set_deadline(&lib, &p6, "2027-02-25"); // -2: never included
    let p7 = project(&lib, "Accepted");
    set_deadline(&lib, &p7, "2027-02-28");
    force_stage(&lib, p7.id, "accepted");
    let p7b = project(&lib, "Rejected");
    set_deadline(&lib, &p7b, "2027-02-28");
    force_stage(&lib, p7b.id, "rejected");

    // Deadline tomorrow + latest round due in 2 days; an older round due today is ignored.
    let p8 = project(&lib, "Reviews");
    set_deadline(&lib, &p8, "2027-02-28");
    force_stage(&lib, p8.id, "revise");
    lib.create_review_round(p8.id, None, Some("2027-02-27".into())).unwrap();
    lib.create_review_round(p8.id, Some("2027-02-01".into()), Some("2027-03-01".into())).unwrap();

    // Latest round decided → no review_due alert.
    let p9 = project(&lib, "Decided");
    let r9 = lib.create_review_round(p9.id, None, None).unwrap();
    lib.update_review_round(r9.id, None, Some("2027-02-28".into()), "Minor revision".into()).unwrap();

    // Unparseable date → skipped.
    let p10 = project(&lib, "Garbage");
    set_deadline(&lib, &p10, "soon-ish");

    // Latest round has no due date; the older round's due date is not used.
    let p11 = project(&lib, "Latest Undated");
    lib.create_review_round(p11.id, None, Some("2027-02-28".into())).unwrap();
    lib.create_review_round(p11.id, None, None).unwrap();

    let alerts = lib.upcoming_deadlines(7, today).unwrap();
    let got: Vec<(i64, &str, i64, Option<i64>)> =
        alerts.iter().map(|a| (a.project_id, a.kind.as_str(), a.days_left, a.round_no)).collect();
    assert_eq!(
        got,
        vec![
            (p1.id, "deadline", -1, None),
            (p2.id, "deadline", 0, None),
            (p3.id, "deadline", 1, None),
            (p8.id, "deadline", 1, None),
            (p8.id, "review_due", 2, Some(2)),
            (p4.id, "deadline", 7, None),
        ]
    );
    let review = alerts.iter().find(|a| a.kind == "review_due").unwrap();
    assert_eq!(review.due, "2027-03-01");
    assert_eq!(review.project_title, "Reviews");
    assert_eq!(alerts[0].due, "2027-02-26");
    assert_eq!(alerts[0].project_title, "Yesterday");

    // within 0: only overdue-by-one and today.
    let ids0: Vec<i64> = lib.upcoming_deadlines(0, today).unwrap().iter().map(|a| a.project_id).collect();
    assert_eq!(ids0, [p1.id, p2.id]);

    // A wider window picks up the 8-day one, still not -2 or accepted/rejected.
    let wide = lib.upcoming_deadlines(30, today).unwrap();
    assert!(wide.iter().any(|a| a.project_id == p5.id && a.days_left == 8));
    for excluded in [p6.id, p7.id, p7b.id, p9.id, p10.id, p11.id] {
        assert!(wide.iter().all(|a| a.project_id != excluded), "project {excluded} must be excluded");
    }
}

#[test]
fn upcoming_deadlines_empty() {
    let (_t, lib) = setup();
    assert!(lib.upcoming_deadlines(7, date("2026-12-06")).unwrap().is_empty());
    project(&lib, "No Dates");
    assert!(lib.upcoming_deadlines(7, date("2026-12-06")).unwrap().is_empty());
}

#[test]
fn upcoming_deadlines_cross_year_boundary() {
    let (_t, lib) = setup();
    let p = project(&lib, "New Year");
    set_deadline(&lib, &p, "2027-01-02");
    let alerts = lib.upcoming_deadlines(7, date("2026-12-31")).unwrap();
    assert_eq!(alerts.len(), 1);
    assert_eq!(alerts[0].days_left, 2);
    assert_eq!(alerts[0].kind, "deadline");
}

// ======================================================================
// splitter: realistic reviewer formats
// ======================================================================

#[test]
fn split_elsevier_numbered_points() {
    let src = [
        "Reviewer #1: The paper proposes a new graph sampler.",
        "1. The introduction is too long and repeats the abstract.",
        "2. Please compare against GraphSAINT.",
        "3. Equation (4) is missing a normalisation term.",
        "",
        "Reviewer #2:",
        "1. Typo on page 3: \"teh\".",
        "2. Table 2 lacks standard deviations.",
        "",
    ]
    .join("\n");
    assert_eq!(
        split_review_text(&src),
        vec![
            d("Reviewer 1", "The paper proposes a new graph sampler."),
            d("Reviewer 1", "The introduction is too long and repeats the abstract."),
            d("Reviewer 1", "Please compare against GraphSAINT."),
            d("Reviewer 1", "Equation (4) is missing a normalisation term."),
            d("Reviewer 2", "Typo on page 3: \"teh\"."),
            d("Reviewer 2", "Table 2 lacks standard deviations."),
        ]
    );
}

#[test]
fn split_ieee_scholarone() {
    // Ambiguity: the contract's header regex is `reviewer\s*#?\s*<ID>`, which does
    // NOT match ScholarOne's "Reviewer: 1" (colon before the ID). Read literally, that
    // line is plain text. This test accepts either reading for "Reviewer: 1" and pins
    // only what both readings agree on. "Reviewer 2" (no colon) is a header either way.
    let src = [
        "Reviewer: 1",
        "",
        "Comments to the Author",
        "The manuscript addresses an important problem.",
        "",
        "1) The related work misses recent transformer-based methods.",
        "2) The convergence proof in Section IV assumes bounded gradients",
        "without justification.",
        "",
        "Reviewer 2",
        "",
        "Comments to the Author",
        "Well written. Minor issues only.",
    ]
    .join("\n");
    let out = split_review_text(&src);
    assert_eq!(out.len(), 4, "{out:#?}");
    let r1 = out[0].reviewer.as_str();
    assert!(r1.is_empty() || r1 == "Reviewer 1", "{r1:?}");
    assert!(out[..3].iter().all(|c| c.reviewer == r1));
    assert!(out[0].text.ends_with("Comments to the Author\nThe manuscript addresses an important problem."));
    assert_eq!(out[1].text, "The related work misses recent transformer-based methods.");
    assert_eq!(
        out[2].text,
        "The convergence proof in Section IV assumes bounded gradients\nwithout justification."
    );
    assert_eq!(out[3], d("Reviewer 2", "Comments to the Author\nWell written. Minor issues only."));
}

#[test]
fn split_springer_major_minor() {
    let src = [
        "Comments for author:",
        "",
        "Reviewer #1: The authors present a field study on soil carbon.",
        "",
        "Major comments",
        "1. The sample size (n = 12) is small.",
        "2. The mixed model is not described.",
        "",
        "Minor comments",
        "3. Fig. 2 axis labels are unreadable.",
        "",
        "Reviewer #2: Interesting and well written.",
    ]
    .join("\n");
    // Literal rule 4: text between markers belongs to the preceding item, so
    // "Minor comments" ends up at the tail of item 2.
    assert_eq!(
        split_review_text(&src),
        vec![
            d("", "Comments for author:"),
            d("Reviewer 1", "The authors present a field study on soil carbon.\n\nMajor comments"),
            d("Reviewer 1", "The sample size (n = 12) is small."),
            d("Reviewer 1", "The mixed model is not described.\n\nMinor comments"),
            d("Reviewer 1", "Fig. 2 axis labels are unreadable."),
            d("Reviewer 2", "Interesting and well written."),
        ]
    );
}

#[test]
fn split_acl_unnumbered_paragraphs() {
    let src = [
        "Reviewer 1",
        "",
        "What is this paper about?",
        "This paper proposes a multilingual retrieval benchmark.",
        "",
        "Strengths:",
        "Clear writing and a useful resource.",
        "",
        "Weaknesses:",
        "The evaluation is limited",
        "to English and German.",
        "",
        "Reviewer 2",
        "Solid work.",
        "",
        "Please release the code.",
    ]
    .join("\n");
    assert_eq!(
        split_review_text(&src),
        vec![
            d("Reviewer 1", "What is this paper about?\nThis paper proposes a multilingual retrieval benchmark."),
            d("Reviewer 1", "Strengths:\nClear writing and a useful resource."),
            d("Reviewer 1", "Weaknesses:\nThe evaluation is limited\nto English and German."),
            d("Reviewer 2", "Solid work."),
            d("Reviewer 2", "Please release the code."),
        ]
    );
}

#[test]
fn split_referee_headers_and_letter_ids() {
    let src = [
        "Referee #2",
        "(1) The ablation in Table 3 is incomplete.",
        "(2) Please define the loss in Eq. 5.",
        "",
        "referee b: Fine paper.",
        "",
        "Reviewer C",
        "1. Minor typos throughout.",
    ]
    .join("\n");
    assert_eq!(
        split_review_text(&src),
        vec![
            d("Reviewer 2", "The ablation in Table 3 is incomplete."),
            d("Reviewer 2", "Please define the loss in Eq. 5."),
            d("Reviewer B", "Fine paper."),
            d("Reviewer C", "Minor typos throughout."),
        ]
    );
}

#[test]
fn split_r_dot_markers_set_reviewer_when_none() {
    let src = [
        "Responses requested:",
        "R1.1: The novelty over prior work is unclear.",
        "R1.2 Please cite Smith et al. (2021).",
        "R1.3: Section 5 could be shortened.",
    ]
    .join("\n");
    assert_eq!(
        split_review_text(&src),
        vec![
            d("", "Responses requested:"),
            d("Reviewer 1", "The novelty over prior work is unclear."),
            d("Reviewer 1", "Please cite Smith et al. (2021)."),
            d("Reviewer 1", "Section 5 could be shortened."),
        ]
    );
}

#[test]
fn split_r_dot_markers_keep_an_explicit_reviewer() {
    let src = ["Reviewer 3:", "R3.1 Clarify Fig. 1.", "R3.2: Expand the conclusion."].join("\n");
    assert_eq!(
        split_review_text(&src),
        vec![d("Reviewer 3", "Clarify Fig. 1."), d("Reviewer 3", "Expand the conclusion.")]
    );
}

#[test]
fn split_each_marker_style() {
    for (a, b) in [
        ("1.", "2."),
        ("1)", "2)"),
        ("(1)", "(2)"),
        ("1:", "2:"),
        ("[1]", "[2]"),
        ("Comment 1:", "Comment 2:"),
        ("Comment 1.", "Comment 2."),
        ("Q1:", "Q2:"),
        ("Q1.", "Q2."),
        ("R2.1", "R2.2:"),
    ] {
        let src = format!("Reviewer 2\n{a} Alpha point.\n{b} Beta point.\n");
        assert_eq!(
            split_review_text(&src),
            vec![d("Reviewer 2", "Alpha point."), d("Reviewer 2", "Beta point.")],
            "marker style {a:?}"
        );
    }
}

#[test]
fn split_mixed_numbering_in_one_section() {
    let src = [
        "Reviewer 1:",
        "1. First.",
        "2) Second.",
        "(3) Third.",
        "[4] Fourth.",
        "Comment 5: Fifth.",
        "Q6. Sixth.",
        "7: Seventh.",
        "R1.8 Eighth.",
        "100. Hundredth.",
    ]
    .join("\n");
    let texts: Vec<String> = split_review_text(&src).into_iter().map(|c| c.text).collect();
    assert_eq!(
        texts,
        ["First.", "Second.", "Third.", "Fourth.", "Fifth.", "Sixth.", "Seventh.", "Eighth.", "Hundredth."]
    );
}

#[test]
fn split_ignores_things_that_only_look_like_markers() {
    let src = [
        "1. The claimed",
        "1.5x speedup is not supported.",
        "2. Results from",
        "2023. are outdated and 3.14 is not pi enough.",
        "1234. is not a marker either.",
        "3.Fig is missing a space so it is not a marker.",
    ]
    .join("\n");
    assert_eq!(
        split_review_text(&src),
        vec![
            d("", "The claimed\n1.5x speedup is not supported."),
            d(
                "",
                "Results from\n2023. are outdated and 3.14 is not pi enough.\n1234. is not a marker either.\n3.Fig is missing a space so it is not a marker."
            ),
        ]
    );
}

#[test]
fn split_marker_followed_by_end_of_line() {
    let src = "1.\nText on the next line.\n2.\nSecond item.";
    assert_eq!(split_review_text(src), vec![d("", "Text on the next line."), d("", "Second item.")]);
}

#[test]
fn split_crlf_input() {
    let src = "Reviewer #1:\r\n1. First point\r\ncontinues here.\r\n\r\n2. Second.\r\n\r\nReviewer #2:\r\nNo numbers here.\r\n\r\nAnother paragraph.\r\n";
    let out = split_review_text(src);
    assert_eq!(
        out,
        vec![
            d("Reviewer 1", "First point\ncontinues here."),
            d("Reviewer 1", "Second."),
            d("Reviewer 2", "No numbers here."),
            d("Reviewer 2", "Another paragraph."),
        ]
    );
    assert!(out.iter().all(|c| !c.text.contains('\r')));
}

#[test]
fn split_editor_and_associate_editor_sections() {
    let src = [
        "Associate Editor:",
        "Please address all comments carefully.",
        "",
        "Reviewer 1",
        "1. Fix the typo in the abstract.",
        "",
        "EDITOR",
        "Accept after minor revision.",
        "",
        "associate editor.",
        "1. Shorten the paper.",
        "2. Update the references.",
    ]
    .join("\n");
    assert_eq!(
        split_review_text(&src),
        vec![
            d("Associate Editor", "Please address all comments carefully."),
            d("Reviewer 1", "Fix the typo in the abstract."),
            d("Editor", "Accept after minor revision."),
            d("Associate Editor", "Shorten the paper."),
            d("Associate Editor", "Update the references."),
        ]
    );
}

#[test]
fn split_preamble_before_first_numbered_item() {
    let src = [
        "Dear authors, thank you for the submission.",
        "Overall the paper is promising.",
        "",
        "1. Clarify the threat model.",
        "2. Add a limitations section.",
    ]
    .join("\n");
    assert_eq!(
        split_review_text(&src),
        vec![
            d("", "Dear authors, thank you for the submission.\nOverall the paper is promising."),
            d("", "Clarify the threat model."),
            d("", "Add a limitations section."),
        ]
    );
}

#[test]
fn split_prose_mentioning_a_reviewer_is_not_a_header() {
    let long = "Reviewer 2 suggests adding an ablation of the attention heads, which we agree would strengthen the paper a lot.";
    assert!(long.len() > 80);
    let src = [
        "Reviewer 1",
        "The authors should note that, as Reviewer 2 suggests, the baseline is weak.",
        long,
        "",
        "Reviewer comments:",
        "Also the figures are small.",
    ]
    .join("\n");
    assert_eq!(
        split_review_text(&src),
        vec![
            d(
                "Reviewer 1",
                &format!("The authors should note that, as Reviewer 2 suggests, the baseline is weak.\n{long}")
            ),
            // "Reviewer comments:" starts with "reviewer" but the next word isn't an ID.
            d("Reviewer 1", "Reviewer comments:\nAlso the figures are small."),
        ]
    );
}

#[test]
fn split_collapses_blank_line_runs_inside_items() {
    let src = "Reviewer 1\n1. First line.\n\n\n   \n\nStill the first item.\n2. Second.\n\n\n\n";
    assert_eq!(
        split_review_text(src),
        vec![d("Reviewer 1", "First line.\n\nStill the first item."), d("Reviewer 1", "Second.")]
    );
    // Unnumbered: several blank lines separate paragraphs without creating empty comments.
    let src2 = "Para one.\n\n\n\nPara two.\n";
    assert_eq!(split_review_text(src2), vec![d("", "Para one."), d("", "Para two.")]);
}

#[test]
fn split_header_with_unicode_dash_and_text() {
    let src = "Reviewer 2 — Überblick über die Arbeit.\n\nZweiter Absatz mit ß und é.";
    assert_eq!(
        split_review_text(src),
        vec![d("Reviewer 2", "Überblick über die Arbeit."), d("Reviewer 2", "Zweiter Absatz mit ß und é.")]
    );
    let src = "Reviewer 4 – Short note.";
    assert_eq!(split_review_text(src), vec![d("Reviewer 4", "Short note.")]);
}

#[test]
fn split_empty_and_header_only_inputs() {
    assert!(split_review_text("").is_empty());
    assert!(split_review_text("   \n\n\t\n").is_empty());
    assert!(split_review_text("\r\n\r\n").is_empty());
    assert!(split_review_text("Reviewer 1\n\nReviewer 2:\n").is_empty());
    assert!(split_review_text("1.\n2.\n").is_empty(), "empty items are dropped");
}

#[test]
fn split_huge_input() {
    let mut src = String::from("Reviewer 1\n");
    for i in 1..=500 {
        src.push_str(&format!("{i}. Point number {i} with some words.\ncontinuation {i}\n\n"));
    }
    let out = split_review_text(&src);
    assert_eq!(out.len(), 500);
    assert_eq!(out[499], d("Reviewer 1", "Point number 500 with some words.\ncontinuation 500"));
}

// ======================================================================
// latex_escape and the response letter
// ======================================================================

#[test]
fn latex_escape_all_specials_single_pass() {
    assert_eq!(
        latex_escape(r"\{}$&#_%~^"),
        r"\textbackslash{}\{\}\$\&\#\_\%\textasciitilde{}\textasciicircum{}"
    );
    // The braces emitted for \textbackslash{} must not themselves be escaped.
    assert_eq!(latex_escape(r"a\b"), r"a\textbackslash{}b");
    assert_eq!(latex_escape("50% of $x_1$ & {y}"), r"50\% of \$x\_1\$ \& \{y\}");
    assert_eq!(latex_escape("~^"), r"\textasciitilde{}\textasciicircum{}");
}

#[test]
fn latex_escape_leaves_plain_and_unicode_text() {
    assert_eq!(latex_escape(""), "");
    assert_eq!(latex_escape("Plain text, with (parens) and [brackets]."), "Plain text, with (parens) and [brackets].");
    assert_eq!(latex_escape("Café – naïve “quotes” ✓"), "Café – naïve “quotes” ✓");
    assert_eq!(latex_escape("line1\n\nline2"), "line1\n\nline2");
}

const LETTER_HEAD: &str = r"\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage[T1]{fontenc}
\usepackage{xcolor}
\usepackage{framed}
\definecolor{reviewbar}{gray}{0.6}
\renewcommand{\FrameCommand}{{\color{reviewbar}\vrule width 2pt}\hspace{8pt}}
\newenvironment{reviewercomment}{\begin{leftbar}\itshape}{\end{leftbar}}
\setlength{\parindent}{0pt}
\setlength{\parskip}{6pt}
\begin{document}
\section*{Response to Reviewers}
";

const THANKS: &str = "We thank the editor and reviewers for their careful reading and helpful comments. Our responses to each comment follow.";

#[test]
fn letter_header_with_venue() {
    let out = render_response_letter("Graphs & Trees: 100% Better", "NeurIPS_2026", 2, &[]);
    let expected = format!(
        "{LETTER_HEAD}\\textbf{{Paper:}} Graphs \\& Trees: 100\\% Better\\\\\n\\textbf{{Venue:}} NeurIPS\\_2026\\\\\n\\textbf{{Round:}} 2\n\n{THANKS}\n"
    );
    assert!(out.starts_with(&expected), "got:\n{out}");
    assert!(out.ends_with("\\end{document}\n"));
    assert!(!out.contains("\\subsection*"));
}

#[test]
fn letter_header_omits_empty_venue() {
    let out = render_response_letter("Plain Title", "", 1, &[]);
    let expected = format!("{LETTER_HEAD}\\textbf{{Paper:}} Plain Title\\\\\n\\textbf{{Round:}} 1\n\n{THANKS}\n");
    assert!(out.starts_with(&expected), "got:\n{out}");
    assert!(!out.contains("Venue:"));
    assert!(out.ends_with("\\end{document}\n"));
}

#[test]
fn letter_comment_block_shape() {
    let comments = [rc("Reviewer 1", "Please fix $x$.\n\nAlso this & that.", r"Done in \S2 with $\alpha$.")];
    let out = render_response_letter("T", "V", 1, &comments);
    line_index(&out, r"\subsection*{Reviewer 1}");
    let block = "\\paragraph{Comment 1.}\n\\begin{reviewercomment}\nPlease fix \\$x\\$.\n\nAlso this \\& that.\n\\end{reviewercomment}\n\\textbf{Response.} Done in \\S2 with $\\alpha$.\n";
    assert!(out.contains(block), "got:\n{out}");
    assert!(line_index(&out, r"\subsection*{Reviewer 1}") < line_index(&out, r"\paragraph{Comment 1.}"));
    assert!(line_index(&out, r"\paragraph{Comment 1.}") < line_index(&out, r"\end{document}"));
}

#[test]
fn letter_groups_reviewers_in_first_appearance_order() {
    let comments = [
        rc("Reviewer 2", "R2 first", "a"),
        rc("Reviewer 1", "R1 only", "b"),
        rc("", "General one", "c"),
        rc("Reviewer 2", "R2 second", "d"),
        rc("", "General two", "e"),
    ];
    let out = render_response_letter("T", "", 3, &comments);
    let r2 = line_index(&out, r"\subsection*{Reviewer 2}");
    let r1 = line_index(&out, r"\subsection*{Reviewer 1}");
    let gen = line_index(&out, r"\subsection*{General comments}");
    assert!(r2 < r1 && r1 < gen, "group order");
    assert_eq!(out.matches(r"\subsection*{Reviewer 2}").count(), 1, "one heading per reviewer");

    // Comment numbering restarts per group and follows input order inside a group.
    let lines: Vec<&str> = out.lines().collect();
    let r2_first = line_index(&out, "R2 first");
    let r2_second = line_index(&out, "R2 second");
    assert!(r2 < r2_first && r2_second < r1, "both R2 comments are under the R2 heading");
    assert_eq!(lines[r2_first - 2], r"\paragraph{Comment 1.}");
    assert_eq!(lines[r2_second - 2], r"\paragraph{Comment 2.}");
    assert_eq!(lines[line_index(&out, "R1 only") - 2], r"\paragraph{Comment 1.}");
    assert_eq!(lines[line_index(&out, "General two") - 2], r"\paragraph{Comment 2.}");
    assert!(gen < line_index(&out, "General one"));
}

#[test]
fn letter_pending_response_and_linked_file_suffix() {
    let mut linked = rc("Reviewer 1", "Cite more.", "Fixed.");
    linked.linked_file = Some("sections/intro_a.tex".into());
    linked.linked_line = Some(12);
    linked.status = "addressed".into();

    let mut pending_linked = rc("Reviewer 1", "Shorten.", "");
    pending_linked.linked_file = Some("main.tex".into());

    let pending = rc("Reviewer 1", "Typo.", "");

    let mut rebutted = rc("Reviewer 1", "Wrong claim.", "We respectfully disagree.");
    rebutted.status = "rebutted".into();

    let out = render_response_letter("T", "", 1, &[linked, pending_linked, pending, rebutted]);
    line_index(&out, r"\textbf{Response.} Fixed. (See \texttt{sections/intro\_a.tex}, line 12.)");
    line_index(&out, r"\textbf{Response.} \textit{[Response pending]} (See \texttt{main.tex}.)");
    line_index(&out, r"\textbf{Response.} \textit{[Response pending]}");
    line_index(&out, r"\textbf{Response.} We respectfully disagree.");
    assert_eq!(out.matches(r"\paragraph{Comment").count(), 4);
}

#[test]
fn letter_escapes_reviewer_and_text_but_not_response() {
    let comments = [rc("R_1 & co", "Costs $5 ~ 10%", r"See Eq.~\eqref{eq:1} & Table~\ref{t}")];
    let out = render_response_letter("T", "", 1, &comments);
    line_index(&out, r"\subsection*{R\_1 \& co}");
    line_index(&out, r"Costs \$5 \textasciitilde{} 10\%");
    line_index(&out, r"\textbf{Response.} See Eq.~\eqref{eq:1} & Table~\ref{t}");
}

// ======================================================================
// generate_response_letter (writes the file)
// ======================================================================

#[test]
fn generate_response_letter_writes_round_file_and_returns_relative_path() {
    let (_t, lib) = setup();
    // A first project so round ids and round numbers differ.
    let other = project(&lib, "Other");
    lib.create_review_round(other.id, None, None).unwrap();

    let p = project(&lib, "Letter & Co");
    let dir = pdir(&lib, &p);
    let r = lib.create_review_round(p.id, None, None).unwrap();
    assert_ne!(r.id, r.round_no);
    let cs = lib.add_review_comments(r.id, vec![d("Reviewer 1", "Please add $n$."), d("", "General")]).unwrap();

    let rel = lib.generate_response_letter(r.id).unwrap();
    assert_eq!(rel, "reviews/round-1/response.tex");
    let content = read(&dir, &rel);
    let comments = lib.list_review_comments(r.id).unwrap();
    assert_eq!(content, render_response_letter(&p.title, &p.venue, 1, &comments));
    assert!(content.contains(r"\textbf{Paper:} Letter \& Co\\"));
    assert!(content.contains(r"\textit{[Response pending]}"));

    // Regenerating overwrites.
    let mut u = update_of(&cs[0]);
    u.response = "Added it.".into();
    lib.update_review_comment(u).unwrap();
    assert_eq!(lib.generate_response_letter(r.id).unwrap(), rel);
    assert!(read(&dir, &rel).contains(r"\textbf{Response.} Added it."));

    // Round 2 gets its own folder.
    let r2 = lib.create_review_round(p.id, None, None).unwrap();
    assert_eq!(lib.generate_response_letter(r2.id).unwrap(), "reviews/round-2/response.tex");
    assert!(dir.join("reviews/round-2/response.tex").is_file());
    assert!(dir.join("reviews/round-1/response.tex").is_file());
}

#[test]
fn generate_response_letter_unknown_round_errors() {
    let (_t, lib) = setup();
    assert!(lib.generate_response_letter(31337).is_err());
}

// ======================================================================
// snapshots (free functions on a temp dir)
// ======================================================================

#[test]
fn list_snapshots_without_repo_is_empty() {
    let t = tempfile::tempdir().unwrap();
    write(t.path(), "main.tex", b"x\n");
    assert!(list_snapshots(t.path()).unwrap().is_empty());
}

#[test]
fn snapshot_creates_repo_ignores_build_and_allows_empty_commits() {
    let t = tempfile::tempdir().unwrap();
    let dir = t.path();
    write(dir, "main.tex", ten_lines().as_bytes());
    write(dir, "build/main.pdf", b"%PDF-1.5 fake");

    let s1 = snapshot(dir, "first").unwrap();
    assert_eq!(s1.id.len(), 40);
    assert!(s1.id.chars().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(s1.short_id, s1.id[..7]);
    assert_eq!(s1.message.trim_end(), "first");
    let at = chrono::DateTime::parse_from_rfc3339(&s1.at).expect("RFC 3339");
    assert_eq!(at.offset().local_minus_utc(), 0, "UTC");

    // Private gitdir with build/ in info/exclude; no user .gitignore or .git is created.
    assert!(read(dir, ".prr-snapshots/info/exclude").lines().any(|l| l.trim() == "build/"));
    assert!(!dir.join(".gitignore").exists());
    assert!(!dir.join(".git").exists());
    let repo = super::snapshots::open_repo(dir).unwrap().expect("snapshot repo");
    let head = repo.head().unwrap();
    assert!(head.is_branch(), "HEAD on a branch");
    let commit = head.peel_to_commit().unwrap();
    let tree = commit.tree().unwrap();
    assert!(tree.get_path(Path::new("main.tex")).is_ok());
    assert!(tree.get_path(Path::new(".prr-snapshots")).is_err(), "private gitdir must be excluded");
    assert!(tree.get_path(Path::new("build/main.pdf")).is_err(), "build/ must be ignored");

    // Fixed identity, never the user's git config.
    assert_eq!(commit.author().name(), Some("PreReviseResearch"));
    assert_eq!(commit.author().email(), Some("snapshots@prerevise.local"));
    assert_eq!(commit.committer().email(), Some("snapshots@prerevise.local"));

    // Nothing changed: still commits.
    let s2 = snapshot(dir, "second").unwrap();
    assert_ne!(s2.id, s1.id);
    assert_eq!(messages(dir), ["second", "first"], "newest first");
    let ids: Vec<String> = list_snapshots(dir).unwrap().into_iter().map(|s| s.id).collect();
    assert_eq!(ids, [s2.id.clone(), s1.id.clone()]);

    // build/ changes alone don't show up as differences.
    write(dir, "build/main.pdf", b"%PDF-1.5 changed");
    assert!(diff_snapshots(dir, &s2.id, None).unwrap().is_empty());
}

#[test]
fn snapshot_leaves_user_gitignore_untouched_but_honours_it() {
    let t = tempfile::tempdir().unwrap();
    let dir = t.path();
    write(dir, ".gitignore", b"*.aux"); // no trailing newline
    write(dir, "main.tex", b"x\n");
    write(dir, "main.aux", b"aux\n");
    write(dir, "build/main.pdf", b"pdf");
    snapshot(dir, "one").unwrap();
    snapshot(dir, "two").unwrap();
    assert_eq!(read(dir, ".gitignore"), "*.aux", "user .gitignore must be byte-for-byte unchanged");

    let repo = super::snapshots::open_repo(dir).unwrap().expect("snapshot repo");
    let tree = repo.head().unwrap().peel_to_commit().unwrap().tree().unwrap();
    assert!(tree.get_path(Path::new(".gitignore")).is_ok());
    assert!(tree.get_path(Path::new("main.aux")).is_err(), "user's .gitignore rules apply");
    assert!(tree.get_path(Path::new("build/main.pdf")).is_err(), "our exclude rules apply");
}

#[test]
fn snapshot_records_deletions() {
    let t = tempfile::tempdir().unwrap();
    let dir = t.path();
    write(dir, "a.tex", b"a\n");
    write(dir, "b.tex", b"b\n");
    snapshot(dir, "both").unwrap();
    fs::remove_file(dir.join("b.tex")).unwrap();
    snapshot(dir, "only a").unwrap();
    let repo = super::snapshots::open_repo(dir).unwrap().expect("snapshot repo");
    let tree = repo.head().unwrap().peel_to_commit().unwrap().tree().unwrap();
    assert!(tree.get_path(Path::new("a.tex")).is_ok());
    assert!(tree.get_path(Path::new("b.tex")).is_err());
}

#[test]
fn list_snapshots_caps_at_200() {
    let t = tempfile::tempdir().unwrap();
    let dir = t.path();
    write(dir, "main.tex", b"x\n");
    for i in 0..205 {
        snapshot(dir, &format!("s{i}")).unwrap();
    }
    let snaps = list_snapshots(dir).unwrap();
    assert_eq!(snaps.len(), 200);
    assert_eq!(snaps[0].message.trim_end(), "s204");
    assert_eq!(snaps[199].message.trim_end(), "s5");
}

#[test]
fn diff_between_two_snapshots() {
    let t = tempfile::tempdir().unwrap();
    let dir = t.path();
    write(dir, "main.tex", ten_lines().as_bytes());
    write(dir, "old.tex", b"bye\n");
    let s1 = snapshot(dir, "s1").unwrap();

    write(dir, "main.tex", ten_lines().replace("line5\n", "LINE5\n").as_bytes());
    fs::remove_file(dir.join("old.tex")).unwrap();
    write(dir, "sec.tex", b"one\ntwo\n");
    write(dir, "fig.png", &[0x89, b'P', b'N', b'G', 0, 0, 0, 0x0d, 0, 1, 2, 3, 0, 0]);
    let s2 = snapshot(dir, "s2").unwrap();

    let diffs = diff_snapshots(dir, &s1.id, Some(&s2.id)).unwrap();
    let paths: Vec<&str> = diffs.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(paths, ["fig.png", "main.tex", "old.tex", "sec.tex"], "only changed files, sorted");

    let fig = find(&diffs, "fig.png");
    assert_eq!(fig.status, "added");
    assert!(fig.binary);
    assert!(fig.lines.is_empty());

    let main = find(&diffs, "main.tex");
    assert_eq!(main.status, "modified");
    assert!(!main.binary);
    let got: Vec<(&str, Option<u32>, Option<u32>, &str)> = main
        .lines
        .iter()
        .map(|l| (l.kind.as_str(), l.old_line, l.new_line, l.text.as_str()))
        .collect();
    // Ambiguity: the contract says hunk text is exactly "@@ -a,b +c,d @@" (no
    // libgit2 function-context suffix, no trailing newline). Tested literally.
    assert_eq!(got[0].0, "hunk");
    assert_eq!(got[0].3, "@@ -2,7 +2,7 @@");
    assert_eq!(
        &got[1..],
        &[
            ("context", Some(2), Some(2), "line2"),
            ("context", Some(3), Some(3), "line3"),
            ("context", Some(4), Some(4), "line4"),
            ("del", Some(5), None, "line5"),
            ("add", None, Some(5), "LINE5"),
            ("context", Some(6), Some(6), "line6"),
            ("context", Some(7), Some(7), "line7"),
            ("context", Some(8), Some(8), "line8"),
        ]
    );

    let old = find(&diffs, "old.tex");
    assert_eq!(old.status, "deleted");
    assert!(old.lines.iter().any(|l| l.kind == "del" && l.text == "bye" && l.old_line == Some(1)));
    assert!(old.lines.iter().all(|l| l.kind != "add"));

    let sec = find(&diffs, "sec.tex");
    assert_eq!(sec.status, "added");
    assert_eq!(sec.lines[0].kind, "hunk");
    assert_eq!(sec.lines[0].text, "@@ -0,0 +1,2 @@");
    let adds: Vec<(Option<u32>, Option<u32>, &str)> =
        sec.lines[1..].iter().map(|l| (l.old_line, l.new_line, l.text.as_str())).collect();
    assert_eq!(adds, [(None, Some(1), "one"), (None, Some(2), "two")]);
    assert!(sec.lines[1..].iter().all(|l| l.kind == "add"));

    // No line text keeps a trailing newline.
    assert!(diffs.iter().flat_map(|f| &f.lines).all(|l| !l.text.ends_with('\n')));

    // Same snapshot on both sides: nothing.
    assert!(diff_snapshots(dir, &s2.id, Some(&s2.id)).unwrap().is_empty());
    // Unknown ids error.
    assert!(diff_snapshots(dir, "deadbeef", None).is_err());
    assert!(diff_snapshots(dir, &s1.id, Some("not-a-sha")).is_err());
}

#[test]
fn diff_against_working_files_includes_untracked_and_skips_build() {
    let t = tempfile::tempdir().unwrap();
    let dir = t.path();
    write(dir, "main.tex", ten_lines().as_bytes());
    let s = snapshot(dir, "base").unwrap();

    write(dir, "main.tex", ten_lines().replace("line1\n", "LINE1\n").as_bytes());
    write(dir, "notes/todo.tex", b"n\n");
    write(dir, "build/main.pdf", b"pdf");

    let diffs = diff_snapshots(dir, &s.id, None).unwrap();
    let got: Vec<(&str, &str)> = diffs.iter().map(|f| (f.path.as_str(), f.status.as_str())).collect();
    assert_eq!(got, [("main.tex", "modified"), ("notes/todo.tex", "added")]);
    let main = find(&diffs, "main.tex");
    assert_eq!(main.lines[0].text, "@@ -1,4 +1,4 @@");
    assert_eq!(main.lines[1].kind, "del");
    assert_eq!(main.lines[1].text, "line1");
    assert_eq!(main.lines[2].kind, "add");
    assert_eq!(main.lines[2].text, "LINE1");

    // The diff is read-only: the working files are untouched.
    assert_eq!(read(dir, "main.tex"), ten_lines().replace("line1\n", "LINE1\n"));
}

#[test]
fn restore_removes_newer_files_after_backing_up_dirty_work() {
    let t = tempfile::tempdir().unwrap();
    let dir = t.path();
    let v1 = ten_lines();
    write(dir, "main.tex", v1.as_bytes());
    write(dir, "old.tex", b"bye\n");
    write(dir, "build/main.pdf", b"keep me");
    let s1 = snapshot(dir, "first").unwrap();

    write(dir, "extra.tex", b"added later\n");
    write(dir, "sections/intro.tex", b"intro\n");
    fs::remove_file(dir.join("old.tex")).unwrap();
    let s2 = snapshot(dir, "second").unwrap();

    // Dirty working tree: an edit plus an untracked file.
    write(dir, "main.tex", format!("{v1}dirty edit\n").as_bytes());
    write(dir, "scratch.tex", b"scratch\n");

    let restored = restore_snapshot(dir, &s1.id).unwrap();
    assert_eq!(restored.message.trim_end(), format!("Restored snapshot {}", s1.short_id));

    let snaps = list_snapshots(dir).unwrap();
    let msgs: Vec<&str> = snaps.iter().map(|s| s.message.trim_end()).collect();
    let backup_msg = format!("Before restoring {}", s1.short_id);
    let restored_msg = format!("Restored snapshot {}", s1.short_id);
    assert_eq!(msgs, [restored_msg.as_str(), backup_msg.as_str(), "second", "first"]);
    assert_eq!(snaps[0].id, restored.id);

    // Working files match s1.
    assert_eq!(read(dir, "main.tex"), v1);
    assert_eq!(read(dir, "old.tex"), "bye\n", "deleted file comes back");
    assert!(!dir.join("extra.tex").exists(), "file created after s1 removed");
    assert!(!dir.join("sections/intro.tex").exists());
    assert!(!dir.join("scratch.tex").exists());
    assert_eq!(read(dir, "build/main.pdf"), "keep me", "ignored files untouched");
    assert!(diff_snapshots(dir, &restored.id, None).unwrap().is_empty(), "clean after restore");
    assert!(diff_snapshots(dir, &s1.id, Some(&restored.id)).unwrap().is_empty(), "same tree as s1");

    // The backup holds the dirty work.
    let backup = &snaps[1];
    let bd = diff_snapshots(dir, &s2.id, Some(&backup.id)).unwrap();
    assert!(find(&bd, "main.tex").lines.iter().any(|l| l.kind == "add" && l.text == "dirty edit"));
    assert_eq!(find(&bd, "scratch.tex").status, "added");

    // Linear history on a branch.
    let repo = super::snapshots::open_repo(dir).unwrap().expect("snapshot repo");
    let head = repo.head().unwrap();
    assert!(head.is_branch(), "HEAD must stay on a branch");
    assert!(!repo.head_detached().unwrap());
    let commit = head.peel_to_commit().unwrap();
    assert_eq!(commit.id().to_string(), restored.id);
    assert_eq!(commit.parent_count(), 1);
    assert_eq!(commit.parent_id(0).unwrap().to_string(), backup.id);
}

#[test]
fn restore_on_clean_tree_makes_no_backup() {
    let t = tempfile::tempdir().unwrap();
    let dir = t.path();
    write(dir, "main.tex", b"v1\n");
    let s1 = snapshot(dir, "v1").unwrap();
    write(dir, "main.tex", b"v2\n");
    let s2 = snapshot(dir, "v2").unwrap();

    let restored = restore_snapshot(dir, &s1.id).unwrap();
    assert_eq!(read(dir, "main.tex"), "v1\n");
    assert_eq!(messages(dir), [format!("Restored snapshot {}", s1.short_id), "v2".into(), "v1".into()]);

    let repo = super::snapshots::open_repo(dir).unwrap().expect("snapshot repo");
    let commit = repo.head().unwrap().peel_to_commit().unwrap();
    assert_eq!(commit.parent_id(0).unwrap().to_string(), s2.id);
    assert_eq!(commit.id().to_string(), restored.id);

    // Restoring forward again works and stays linear.
    restore_snapshot(dir, &s2.id).unwrap();
    assert_eq!(read(dir, "main.tex"), "v2\n");
    assert_eq!(list_snapshots(dir).unwrap().len(), 4);
    assert!(super::snapshots::open_repo(dir).unwrap().expect("snapshot repo").head().unwrap().is_branch());
}

#[test]
fn restore_unknown_snapshot_errors_and_keeps_files() {
    let t = tempfile::tempdir().unwrap();
    let dir = t.path();
    write(dir, "main.tex", b"v1\n");
    snapshot(dir, "v1").unwrap();
    write(dir, "main.tex", b"edited\n");
    assert!(restore_snapshot(dir, "0000000000000000000000000000000000000000").is_err());
    assert!(restore_snapshot(dir, "zzz").is_err());
    assert_eq!(read(dir, "main.tex"), "edited\n");
}

#[test]
fn stage_snapshot_then_restore_in_a_library_project() {
    let (_t, lib) = setup();
    let p = project(&lib, "Round Trip");
    let dir = pdir(&lib, &p);
    lib.set_project_stage(p.id, "submitted", "").unwrap();
    let submitted = list_snapshots(&dir).unwrap().remove(0);
    write(&dir, "response-notes.tex", b"later\n");
    lib.set_project_stage(p.id, "revise", "").unwrap();
    assert_eq!(list_snapshots(&dir).unwrap().len(), 2);

    restore_snapshot(&dir, &submitted.id).unwrap();
    assert!(!dir.join("response-notes.tex").exists());
    assert!(dir.join("main.tex").is_file());
}

// ======================================================================
// phase 2: end-to-end smoke flow and frontend-driven edge cases
// ======================================================================

/// The frontend's "+ Comment" button sends a draft with empty text.
#[test]
fn add_comments_accepts_an_empty_draft_and_letter_still_renders() {
    let (_t, lib) = setup();
    let p = project(&lib, "Blank Comment");
    let r = lib.create_review_round(p.id, None, None).unwrap();
    let added = lib.add_review_comments(r.id, vec![d("Reviewer 1", "")]).unwrap();
    assert_eq!(added.len(), 1);
    assert_eq!(added[0].text, "");
    let rel = lib.generate_response_letter(r.id).unwrap();
    let tex = read(&pdir(&lib, &p), &rel);
    assert!(tex.contains("\\begin{reviewercomment}\n\n\\end{reviewercomment}"), "{tex}");
}

/// One full tracker flow through the Library API, the way the IPC commands drive it:
/// project -> stage change -> round -> split + add -> respond/link -> letter ->
/// compile with a main file override -> snapshot -> diff -> restore.
#[test]
fn smoke_full_tracker_flow() {
    let (_t, lib) = setup();
    let p = project(&lib, "Smoke Paper");
    let dir = pdir(&lib, &p);

    // Stage change (the IPC command uses apply_stage_change + snapshot outside the lock).
    let (moved, snap) = lib.apply_stage_change(p.id, "submitted", "ID 1234").unwrap();
    assert_eq!(moved.stage, "submitted");
    let (snap_dir, msg) = snap.expect("stage changed, so a snapshot is due");
    assert_eq!(snap_dir, dir);
    let submitted = snapshot(&snap_dir, &msg).unwrap();
    assert_eq!(submitted.message, "Stage: Submitted\n\nID 1234");
    assert!(lib.apply_stage_change(p.id, "submitted", "").unwrap().1.is_none());

    // Reviews arrive.
    lib.set_project_stage(p.id, "revise", "").unwrap();
    let r = lib.create_review_round(p.id, Some("2027-01-05".into()), Some("2027-02-05".into())).unwrap();
    let text = "Reviewer #1: Good paper.\n1. Explain $x_1$ & cite more.\n2. Fix Fig. 2.\n\nReviewer #2:\n(1) 50% of claims lack evidence.\n";
    let drafts = split_review_text(text);
    assert_eq!(drafts.len(), 4);
    let comments = lib.add_review_comments(r.id, drafts).unwrap();
    assert_eq!(comments.len(), 4);

    let mut u = update_of(&comments[1]);
    u.status = "addressed".into();
    u.response = r"Added a definition of $x_1$ and \cite{smith}.".into();
    u.linked_file = Some("main.tex".into());
    u.linked_line = Some(3);
    lib.update_review_comment(u).unwrap();
    let card = lib.list_tracker_cards().unwrap().into_iter().find(|c| c.project.id == p.id).unwrap();
    assert_eq!((card.open_comments, card.total_comments, card.latest_round_no), (3, 4, Some(1)));
    let alerts = lib.upcoming_deadlines(7, date("2027-02-01")).unwrap();
    assert_eq!(alerts.len(), 1);
    assert_eq!((alerts[0].kind.as_str(), alerts[0].days_left), ("review_due", 4));

    // Letter, compiled in place from its subdirectory (same path as compile_project's mainFile).
    let rel = lib.generate_response_letter(r.id).unwrap();
    assert_eq!(rel, "reviews/round-1/response.tex");
    let tex = read(&dir, &rel);
    assert!(tex.contains(
        r"\textbf{Response.} Added a definition of $x_1$ and \cite{smith}. (See \texttt{main.tex}, line 3.)"
    ));
    assert!(tex.contains(r"Explain \$x\_1\$ \& cite more."));
    assert!(tex.contains(r"\subsection*{Reviewer 2}"));
    assert!(crate::projects::safe_join(&dir, &rel).is_ok());
    assert!(crate::projects::safe_join(&dir, "../other/main.tex").is_err());
    if crate::projects::compile::tectonic_path().is_some() {
        let res = crate::projects::compile::compile(&dir, &rel, false, |_| {}).unwrap();
        assert!(res.success, "{}", res.output);
        assert_eq!(PathBuf::from(res.pdf_path.unwrap()), dir.join("build/response.pdf"));
    } else {
        eprintln!("tectonic not found; skipping the compile step");
    }

    // Snapshot, diff against the submitted version, restore.
    let revised = snapshot(&dir, "Revised").unwrap();
    let diffs = diff_snapshots(&dir, &submitted.id, Some(&revised.id)).unwrap();
    let paths: Vec<&str> = diffs.iter().map(|f| f.path.as_str()).collect();
    assert!(paths.contains(&"reviews/round-1/response.tex"), "{paths:?}");
    assert!(paths.iter().all(|p| !p.starts_with("build/")), "build output must not be snapshotted: {paths:?}");

    restore_snapshot(&dir, &submitted.id).unwrap();
    assert!(!dir.join(&rel).exists(), "letter created after the submitted snapshot is removed");
    assert!(dir.join("main.tex").is_file());
    assert!(dir.join("build/response.pdf").is_file() || crate::projects::compile::tectonic_path().is_none());
    // The DB side is untouched by a file restore: the comments and the round remain.
    assert_eq!(lib.list_review_comments(r.id).unwrap().len(), 4);
    // And the letter can simply be regenerated.
    assert_eq!(lib.generate_response_letter(r.id).unwrap(), rel);
    assert_eq!(messages(&dir)[0], format!("Restored snapshot {}", submitted.short_id));
}
