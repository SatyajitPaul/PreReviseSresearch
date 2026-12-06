//! Tests for the M4 annotations / item-notes / reading-position API.
//! Written from `docs/contracts/m4-reader.md` before the implementation existed.

use super::*;
use crate::db::Library;
use crate::error::AppError;
use crate::library::items::{Author, ItemFilter, ItemInput};

// ---------- helpers ----------

fn lib() -> Library {
    Library::open_in_memory().unwrap()
}

fn item_input() -> ItemInput {
    ItemInput {
        citekey: Some("lovelace2020quantum".into()),
        title: "Quantum Engines".into(),
        authors: vec![
            Author { given: "Ada".into(), family: "Lovelace".into() },
            Author { given: "Alan".into(), family: "Turing".into() },
        ],
        year: Some(2020),
        ..Default::default()
    }
}

fn new_item(lib: &Library) -> i64 {
    lib.create_item(item_input()).unwrap().id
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

fn highlight(item_id: i64, page: i64, top: f64) -> AnnotationInput {
    input(item_id, page, "highlight", vec![rect(72.0, top - 12.0, 300.0, top)])
}

fn search(lib: &Library, q: &str) -> Vec<i64> {
    lib.list_items(&ItemFilter { query: Some(q.into()), ..Default::default() })
        .unwrap()
        .into_iter()
        .map(|i| i.id)
        .collect()
}

fn count(lib: &Library, sql: &str, id: i64) -> i64 {
    lib.conn.query_row(sql, [id], |r| r.get(0)).unwrap()
}

// ---------- create / list ----------

#[test]
fn create_and_list_round_trip_all_fields() {
    let lib = lib();
    let item = new_item(&lib);
    let created = lib
        .create_annotation(AnnotationInput {
            item_id: item,
            page: 3,
            kind: "highlight".into(),
            color: "green".into(),
            rects: vec![rect(72.0, 600.0, 540.0, 612.0), rect(72.0, 586.0, 300.5, 598.25)],
            quote: "transformer attention".into(),
            comment: "key idea".into(),
        })
        .unwrap();
    assert!(created.id > 0);
    assert_eq!(created.item_id, item);
    assert_eq!(created.page, 3);
    assert_eq!(created.kind, "highlight");
    assert_eq!(created.color, "green");
    assert_eq!(
        created.rects,
        vec![rect(72.0, 600.0, 540.0, 612.0), rect(72.0, 586.0, 300.5, 598.25)]
    );
    assert_eq!(created.quote, "transformer attention");
    assert_eq!(created.comment, "key idea");
    assert!(!created.created_at.is_empty());

    let listed = lib.list_annotations(item).unwrap();
    assert_eq!(listed, vec![created]);
}

#[test]
fn every_allowed_kind_and_color_is_accepted() {
    let lib = lib();
    let item = new_item(&lib);
    for kind in ["highlight", "note", "area"] {
        lib.create_annotation(input(item, 1, kind, vec![rect(1.0, 1.0, 2.0, 2.0)])).unwrap();
    }
    for color in ["yellow", "green", "blue", "pink", "purple"] {
        let mut i = highlight(item, 1, 500.0);
        i.color = color.into();
        assert_eq!(lib.create_annotation(i).unwrap().color, color);
    }
    assert_eq!(lib.list_annotations(item).unwrap().len(), 8);
}

#[test]
fn list_is_scoped_to_item_and_empty_for_item_without_annotations() {
    let lib = lib();
    let a = new_item(&lib);
    let b = lib.create_item(ItemInput { citekey: Some("other".into()), ..item_input() }).unwrap().id;
    lib.create_annotation(highlight(a, 1, 700.0)).unwrap();
    assert!(lib.list_annotations(b).unwrap().is_empty());
    assert_eq!(lib.list_annotations(a).unwrap().len(), 1);
}

#[test]
fn rects_are_normalised_on_create() {
    let lib = lib();
    let item = new_item(&lib);
    let created = lib
        .create_annotation(input(
            item,
            1,
            "area",
            vec![
                rect(300.0, 700.0, 100.0, 650.0), // both swapped
                rect(400.0, 10.0, 50.0, 20.0),    // only x swapped
                rect(10.0, 90.0, 20.0, 80.0),     // only y swapped
            ],
        ))
        .unwrap();
    let expected = vec![
        rect(100.0, 650.0, 300.0, 700.0),
        rect(50.0, 10.0, 400.0, 20.0),
        rect(10.0, 80.0, 20.0, 90.0),
    ];
    assert_eq!(created.rects, expected);
    assert_eq!(lib.list_annotations(item).unwrap()[0].rects, expected);
}

#[test]
fn list_orders_by_page_then_top_desc_then_id() {
    let lib = lib();
    let item = new_item(&lib);
    let p2 = lib.create_annotation(highlight(item, 2, 750.0)).unwrap().id;
    let p1_low = lib.create_annotation(highlight(item, 1, 200.0)).unwrap().id;
    let p1_high = lib.create_annotation(highlight(item, 1, 700.0)).unwrap().id;
    let p1_high_later = lib.create_annotation(highlight(item, 1, 700.0)).unwrap().id;
    // Given with y1 > y2: its top after normalisation is 720, so it sorts first on page 1.
    let p1_top_swapped = lib
        .create_annotation(input(item, 1, "highlight", vec![rect(72.0, 720.0, 300.0, 708.0)]))
        .unwrap()
        .id;
    // Page 10 must sort after page 2 (numeric, not lexicographic).
    let p10 = lib.create_annotation(highlight(item, 10, 790.0)).unwrap().id;

    let ids: Vec<i64> = lib.list_annotations(item).unwrap().into_iter().map(|a| a.id).collect();
    assert_eq!(ids, vec![p1_top_swapped, p1_high, p1_high_later, p1_low, p2, p10]);
}

#[test]
fn ordering_uses_first_rect_top() {
    let lib = lib();
    let item = new_item(&lib);
    // First rect top 400, second rect top 780: sorts by 400.
    let multi = lib
        .create_annotation(input(
            item,
            1,
            "highlight",
            vec![rect(72.0, 388.0, 300.0, 400.0), rect(72.0, 768.0, 300.0, 780.0)],
        ))
        .unwrap()
        .id;
    let single = lib.create_annotation(highlight(item, 1, 500.0)).unwrap().id;
    let ids: Vec<i64> = lib.list_annotations(item).unwrap().into_iter().map(|a| a.id).collect();
    assert_eq!(ids, vec![single, multi]);
}

// ---------- validation ----------

#[test]
fn create_rejects_page_zero_and_negative() {
    let lib = lib();
    let item = new_item(&lib);
    for page in [0, -1] {
        let e = lib.create_annotation(highlight(item, page, 700.0)).unwrap_err();
        assert!(matches!(e, AppError::Msg(_)), "page {page}: {e:?}");
    }
    assert!(lib.list_annotations(item).unwrap().is_empty());
}

#[test]
fn create_rejects_unknown_kind() {
    let lib = lib();
    let item = new_item(&lib);
    for kind in ["underline", "", "Highlight"] {
        let e = lib.create_annotation(input(item, 1, kind, vec![rect(1.0, 1.0, 2.0, 2.0)])).unwrap_err();
        assert!(matches!(e, AppError::Msg(_)), "kind {kind:?}: {e:?}");
    }
    assert!(lib.list_annotations(item).unwrap().is_empty());
}

#[test]
fn create_rejects_unknown_color() {
    let lib = lib();
    let item = new_item(&lib);
    for color in ["orange", "", "#ff0"] {
        let mut i = highlight(item, 1, 700.0);
        i.color = color.into();
        let e = lib.create_annotation(i).unwrap_err();
        assert!(matches!(e, AppError::Msg(_)), "color {color:?}: {e:?}");
    }
    assert!(lib.list_annotations(item).unwrap().is_empty());
}

#[test]
fn create_for_unknown_item_is_not_found() {
    let lib = lib();
    let e = lib.create_annotation(highlight(9999, 1, 700.0)).unwrap_err();
    assert!(matches!(e, AppError::NotFound(_)), "{e:?}");
}

// ---------- update ----------

#[test]
fn update_only_color_keeps_comment() {
    let lib = lib();
    let item = new_item(&lib);
    let mut i = highlight(item, 1, 700.0);
    i.comment = "keep me".into();
    let a = lib.create_annotation(i).unwrap();
    let u = lib.update_annotation(a.id, Some("blue".into()), None).unwrap();
    assert_eq!(u.color, "blue");
    assert_eq!(u.comment, "keep me");
    assert_eq!(u, Annotation { color: "blue".into(), ..a });
    assert_eq!(lib.list_annotations(item).unwrap(), vec![u]);
}

#[test]
fn update_only_comment_keeps_color() {
    let lib = lib();
    let item = new_item(&lib);
    let a = lib.create_annotation(highlight(item, 1, 700.0)).unwrap();
    let u = lib.update_annotation(a.id, None, Some("new thought".into())).unwrap();
    assert_eq!(u, Annotation { comment: "new thought".into(), ..a.clone() });
    // Some("") clears the comment (it's a provided field).
    let cleared = lib.update_annotation(a.id, None, Some(String::new())).unwrap();
    assert_eq!(cleared.comment, "");
    assert_eq!(cleared.color, "yellow");
}

#[test]
fn update_with_neither_field_is_a_no_op() {
    let lib = lib();
    let item = new_item(&lib);
    let mut i = highlight(item, 1, 700.0);
    i.comment = "c".into();
    i.color = "pink".into();
    let a = lib.create_annotation(i).unwrap();
    let u = lib.update_annotation(a.id, None, None).unwrap();
    assert_eq!(u, a);
    assert_eq!(lib.list_annotations(item).unwrap(), vec![a]);
}

#[test]
fn update_unknown_id_is_not_found() {
    let lib = lib();
    let e = lib.update_annotation(4242, Some("blue".into()), None).unwrap_err();
    assert!(matches!(e, AppError::NotFound(_)), "{e:?}");
    let e = lib.update_annotation(4242, None, None).unwrap_err();
    assert!(matches!(e, AppError::NotFound(_)), "{e:?}");
}

#[test]
fn update_invalid_color_is_rejected_and_nothing_changes() {
    let lib = lib();
    let item = new_item(&lib);
    let a = lib.create_annotation(highlight(item, 1, 700.0)).unwrap();
    let e = lib
        .update_annotation(a.id, Some("orange".into()), Some("should not stick".into()))
        .unwrap_err();
    assert!(matches!(e, AppError::Msg(_)), "{e:?}");
    assert_eq!(lib.list_annotations(item).unwrap(), vec![a]);
}

// ---------- delete ----------

#[test]
fn delete_removes_annotation_and_unknown_id_is_not_found() {
    let lib = lib();
    let item = new_item(&lib);
    let a = lib.create_annotation(highlight(item, 1, 700.0)).unwrap();
    let b = lib.create_annotation(highlight(item, 1, 600.0)).unwrap();
    lib.delete_annotation(a.id).unwrap();
    assert_eq!(lib.list_annotations(item).unwrap(), vec![b]);

    let e = lib.delete_annotation(a.id).unwrap_err();
    assert!(matches!(e, AppError::NotFound(_)), "deleting twice: {e:?}");
    let e = lib.delete_annotation(987654).unwrap_err();
    assert!(matches!(e, AppError::NotFound(_)), "{e:?}");
}

#[test]
fn deleting_item_cascades_to_annotations_and_note() {
    let dir = tempfile::tempdir().unwrap();
    let lib = Library::open(dir.path()).unwrap();
    let doomed = new_item(&lib);
    let kept = lib.create_item(ItemInput { citekey: Some("kept".into()), ..item_input() }).unwrap().id;
    for id in [doomed, kept] {
        lib.create_annotation(highlight(id, 1, 700.0)).unwrap();
        lib.create_annotation(highlight(id, 2, 700.0)).unwrap();
        lib.save_item_note(id, "a note").unwrap();
    }

    lib.delete_items(&[doomed]).unwrap();

    let ann = "SELECT count(*) FROM annotations WHERE item_id = ?1";
    let notes = "SELECT count(*) FROM notes WHERE item_id = ?1";
    assert_eq!(count(&lib, ann, doomed), 0);
    assert_eq!(count(&lib, notes, doomed), 0);
    assert_eq!(count(&lib, ann, kept), 2);
    assert_eq!(count(&lib, notes, kept), 1);
    assert_eq!(lib.list_annotations(kept).unwrap().len(), 2);
    assert!(lib.get_item_note(kept).unwrap().is_some());
}

// ---------- full-text search ----------

#[test]
fn annotation_and_note_text_is_searchable() {
    let lib = lib();
    let item = new_item(&lib);
    let other = lib
        .create_item(ItemInput { citekey: Some("other".into()), title: "Unrelated".into(), ..item_input() })
        .unwrap()
        .id;
    let mut h = highlight(item, 1, 700.0);
    h.quote = "transformer attention".into();
    lib.create_annotation(h).unwrap();
    lib.save_item_note(item, "Remember the zebrafish experiment.").unwrap();

    assert_eq!(search(&lib, "zebrafish"), vec![item]);
    assert_eq!(search(&lib, "transformer"), vec![item]);
    assert_eq!(search(&lib, "attention"), vec![item]);
    assert!(!search(&lib, "zebrafish").contains(&other));
}

#[test]
fn deleted_annotation_text_stops_matching() {
    let lib = lib();
    let item = new_item(&lib);
    let mut h = highlight(item, 1, 700.0);
    h.quote = "transformer attention".into();
    lib.create_annotation(h).unwrap();
    let mut gone = highlight(item, 2, 700.0);
    gone.comment = "platypus".into();
    let gone = lib.create_annotation(gone).unwrap();

    assert_eq!(search(&lib, "platypus"), vec![item]);
    lib.delete_annotation(gone.id).unwrap();
    assert!(search(&lib, "platypus").is_empty());
    // The surviving annotation still matches.
    assert_eq!(search(&lib, "transformer"), vec![item]);
}

#[test]
fn updated_comment_replaces_search_text() {
    let lib = lib();
    let item = new_item(&lib);
    let mut h = highlight(item, 1, 700.0);
    h.comment = "okapi".into();
    let a = lib.create_annotation(h).unwrap();
    lib.update_annotation(a.id, None, Some("narwhal".into())).unwrap();
    assert!(search(&lib, "okapi").is_empty());
    assert_eq!(search(&lib, "narwhal"), vec![item]);
}

#[test]
fn replaced_note_body_replaces_search_text() {
    let lib = lib();
    let item = new_item(&lib);
    lib.save_item_note(item, "axolotl").unwrap();
    lib.save_item_note(item, "capybara").unwrap();
    assert!(search(&lib, "axolotl").is_empty());
    assert_eq!(search(&lib, "capybara"), vec![item]);
}

// ---------- item note ----------

#[test]
fn item_note_is_none_initially() {
    let lib = lib();
    let item = new_item(&lib);
    assert_eq!(lib.get_item_note(item).unwrap(), None);
}

#[test]
fn save_item_note_upserts_a_single_note() {
    let lib = lib();
    let item = new_item(&lib);
    let first = lib.save_item_note(item, "first draft").unwrap();
    assert_eq!(first.item_id, item);
    assert_eq!(first.body, "first draft");
    assert!(!first.modified_at.is_empty());
    assert_eq!(lib.get_item_note(item).unwrap(), Some(first.clone()));

    let second = lib.save_item_note(item, "second draft").unwrap();
    assert_eq!(second.id, first.id, "upsert must reuse the same note row");
    assert_eq!(second.body, "second draft");
    assert!(
        second.modified_at >= first.modified_at,
        "modified_at went backwards: {} -> {}",
        first.modified_at,
        second.modified_at
    );
    assert_eq!(lib.get_item_note(item).unwrap(), Some(second));
    assert_eq!(count(&lib, "SELECT count(*) FROM notes WHERE item_id = ?1", item), 1);
}

#[test]
fn item_notes_are_per_item() {
    let lib = lib();
    let a = new_item(&lib);
    let b = lib.create_item(ItemInput { citekey: Some("b".into()), ..item_input() }).unwrap().id;
    lib.save_item_note(a, "for a").unwrap();
    assert_eq!(lib.get_item_note(b).unwrap(), None);
    lib.save_item_note(b, "for b").unwrap();
    assert_eq!(lib.get_item_note(a).unwrap().unwrap().body, "for a");
    assert_eq!(lib.get_item_note(b).unwrap().unwrap().body, "for b");
}

#[test]
fn save_item_note_for_unknown_item_is_not_found() {
    let lib = lib();
    let e = lib.save_item_note(31337, "orphan").unwrap_err();
    assert!(matches!(e, AppError::NotFound(_)), "{e:?}");
}

// ---------- reading position ----------

#[test]
fn last_page_defaults_to_one() {
    let lib = lib();
    let item = new_item(&lib);
    assert_eq!(lib.get_item(item).unwrap().last_page, 1);
}

#[test]
fn set_last_page_round_trips_and_clamps() {
    let lib = lib();
    let item = new_item(&lib);
    lib.set_last_page(item, 42).unwrap();
    assert_eq!(lib.get_item(item).unwrap().last_page, 42);
    lib.set_last_page(item, 0).unwrap();
    assert_eq!(lib.get_item(item).unwrap().last_page, 1);
    lib.set_last_page(item, 7).unwrap();
    lib.set_last_page(item, -5).unwrap();
    assert_eq!(lib.get_item(item).unwrap().last_page, 1);
}

#[test]
fn set_last_page_for_unknown_item_is_not_found() {
    let lib = lib();
    let e = lib.set_last_page(777, 3).unwrap_err();
    assert!(matches!(e, AppError::NotFound(_)), "{e:?}");
}

#[test]
fn last_page_is_serialized_as_camel_case() {
    let lib = lib();
    let item = new_item(&lib);
    lib.set_last_page(item, 5).unwrap();
    let json = serde_json::to_value(lib.get_item(item).unwrap()).unwrap();
    assert_eq!(json["lastPage"], 5);
}

#[test]
fn annotation_serializes_camel_case() {
    let lib = lib();
    let item = new_item(&lib);
    let a = lib.create_annotation(highlight(item, 1, 700.0)).unwrap();
    let json = serde_json::to_value(&a).unwrap();
    assert_eq!(json["itemId"], item);
    assert!(json["createdAt"].is_string());
    assert_eq!(json["rects"][0]["x1"], 72.0);
}

#[test]
fn annotation_input_deserializes_with_default_quote_and_comment() {
    let i: AnnotationInput = serde_json::from_str(
        r#"{"itemId":1,"page":2,"kind":"area","color":"blue","rects":[{"x1":1,"y1":2,"x2":3,"y2":4}]}"#,
    )
    .unwrap();
    assert_eq!(i.item_id, 1);
    assert_eq!(i.page, 2);
    assert_eq!(i.quote, "");
    assert_eq!(i.comment, "");
    assert_eq!(i.rects, vec![rect(1.0, 2.0, 3.0, 4.0)]);
}

// ---------- unicode ----------

#[test]
fn unicode_quote_and_comment_survive_round_trip() {
    let lib = lib();
    let item = new_item(&lib);
    let mut h = highlight(item, 1, 700.0);
    h.quote = "naïve — 量子 “quoted” 🧪".into();
    h.comment = "naïve — 量子\nsecond line".into();
    let a = lib.create_annotation(h).unwrap();
    assert_eq!(a.quote, "naïve — 量子 “quoted” 🧪");
    assert_eq!(a.comment, "naïve — 量子\nsecond line");
    let listed = &lib.list_annotations(item).unwrap()[0];
    assert_eq!(listed.quote, a.quote);
    assert_eq!(listed.comment, a.comment);

    let note = lib.save_item_note(item, "ノート — naïve").unwrap();
    assert_eq!(lib.get_item_note(item).unwrap().unwrap().body, note.body);
    assert_eq!(note.body, "ノート — naïve");
}

// ---------- markdown export ----------

#[test]
fn markdown_export_full() {
    let lib = lib();
    let item = new_item(&lib);
    lib.save_item_note(item, "Overall a strong paper.").unwrap();

    // Created out of order on purpose: export must follow list_annotations order.
    let mut sticky = input(item, 4, "note", vec![rect(500.0, 700.0, 520.0, 720.0)]);
    sticky.comment = "check the appendix".into();
    lib.create_annotation(sticky).unwrap();

    let mut area = input(item, 3, "area", vec![rect(72.0, 300.0, 540.0, 500.0)]);
    area.color = "blue".into();
    lib.create_annotation(area).unwrap();

    let mut plain = highlight(item, 2, 700.0);
    plain.quote = "no comment here".into();
    lib.create_annotation(plain).unwrap();

    let mut commented = highlight(item, 1, 700.0);
    commented.quote = "transformer attention".into();
    commented.comment = "core mechanism".into();
    lib.create_annotation(commented).unwrap();

    let md = lib.export_annotations_markdown(item).unwrap();
    let expected = "# Quantum Engines\n\
Ada Lovelace, Alan Turing, 2020 · \\cite{lovelace2020quantum}\n\
\n\
## Notes\n\
Overall a strong paper.\n\
\n\
## Highlights\n\
- **p. 1** “transformer attention”\n\
\x20\x20- core mechanism\n\
- **p. 2** “no comment here”\n\
- **p. 3**\n\
- **p. 4** 📝 check the appendix\n";
    assert_eq!(md, expected);
    assert!(md.ends_with('\n') && !md.ends_with("\n\n"));
}

#[test]
fn markdown_export_area_with_quote_shows_quote() {
    let lib = lib();
    let item = new_item(&lib);
    let mut area = input(item, 5, "area", vec![rect(72.0, 300.0, 540.0, 500.0)]);
    area.quote = "Figure 2".into();
    area.comment = "nice plot".into();
    lib.create_annotation(area).unwrap();
    let md = lib.export_annotations_markdown(item).unwrap();
    assert_eq!(
        md,
        "# Quantum Engines\n\
Ada Lovelace, Alan Turing, 2020 · \\cite{lovelace2020quantum}\n\
\n\
## Highlights\n\
- **p. 5** “Figure 2”\n\
\x20\x20- nice plot\n"
    );
}

#[test]
fn markdown_export_omits_empty_sections() {
    let lib = lib();
    let item = lib
        .create_item(ItemInput {
            citekey: Some("curie2021solo".into()),
            title: "Solo Work".into(),
            authors: vec![Author { given: "Marie".into(), family: "Curie".into() }],
            year: Some(2021),
            ..Default::default()
        })
        .unwrap()
        .id;
    let expected = "# Solo Work\nMarie Curie, 2021 · \\cite{curie2021solo}\n";
    assert_eq!(lib.export_annotations_markdown(item).unwrap(), expected);

    // An empty note body also omits the Notes section.
    lib.save_item_note(item, "").unwrap();
    assert_eq!(lib.export_annotations_markdown(item).unwrap(), expected);
}

#[test]
fn markdown_export_note_only() {
    let lib = lib();
    let item = new_item(&lib);
    lib.save_item_note(item, "Just a note.").unwrap();
    assert_eq!(
        lib.export_annotations_markdown(item).unwrap(),
        "# Quantum Engines\n\
Ada Lovelace, Alan Turing, 2020 · \\cite{lovelace2020quantum}\n\
\n\
## Notes\n\
Just a note.\n"
    );
}

#[test]
fn markdown_export_unknown_item_is_not_found() {
    let lib = lib();
    let e = lib.export_annotations_markdown(5555).unwrap_err();
    assert!(matches!(e, AppError::NotFound(_)), "{e:?}");
}

// ---------- V3 trigger: reading position doesn't touch the FTS row ----------

#[test]
fn set_last_page_keeps_item_searchable_without_duplicate_fts_rows() {
    let lib = lib();
    let item = new_item(&lib);
    let fts_rows = "SELECT count(*) FROM search_fts WHERE kind = 'item' AND ref_id = ?1";
    assert_eq!(count(&lib, fts_rows, item), 1);
    for p in [3, 9, 0] {
        lib.set_last_page(item, p).unwrap();
    }
    assert_eq!(count(&lib, fts_rows, item), 1);
    assert_eq!(search(&lib, "quantum"), vec![item]);

    // A searchable column still re-indexes.
    let mut edit = item_input();
    edit.title = "Thermal Engines".into();
    lib.update_item(item, edit).unwrap();
    assert_eq!(count(&lib, fts_rows, item), 1);
    assert!(search(&lib, "quantum").is_empty());
    assert_eq!(search(&lib, "thermal"), vec![item]);
    // update_item must not reset the reading position.
    assert_eq!(lib.get_item(item).unwrap().last_page, 1);
    lib.set_last_page(item, 5).unwrap();
    lib.update_item(item, item_input()).unwrap();
    assert_eq!(lib.get_item(item).unwrap().last_page, 5);
}
