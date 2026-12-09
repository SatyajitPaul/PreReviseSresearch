//! M10 Paper Intelligence (Phases 2 & 3) — unit & integration tests.
//!
//! Covers: V7 migration, strict per-document isolation (PDF vs PDF, Project vs Project,
//! PDF vs Project), PDF SHA-256 cache hit/invalidation, LaTeX section/line parser,
//! incremental project reindexing, retrieval gate abstention, strict anti-hallucination
//! prompt framing, deterministic numeric/ID/lexical verification, Qwen3 `<think>` stripping,
//! and end-to-end `MockProvider` pipeline.
use super::provider::{run_answer_pipeline, MockProvider};
use super::types::*;
use super::*;
use crate::db::Library;
use rusqlite::params;
use std::fs;

fn insert_item(lib: &Library, citekey: &str, pdf_rel: Option<&str>) -> i64 {
    lib.conn
        .execute(
            "INSERT INTO items (citekey, title, pdf_path) VALUES (?1, ?2, ?3)",
            params![citekey, format!("Paper {citekey}"), pdf_rel],
        )
        .unwrap();
    lib.conn.last_insert_rowid()
}

fn insert_project(lib: &Library, slug: &str, main_file: &str) -> i64 {
    lib.conn
        .execute(
            "INSERT INTO projects (slug, title, main_file) VALUES (?1, ?2, ?3)",
            params![slug, format!("Draft {slug}"), main_file],
        )
        .unwrap();
    lib.conn.last_insert_rowid()
}

#[test]
fn pdf_indexing_is_isolated_and_hash_cached() {
    let dir = tempfile::tempdir().unwrap();
    let lib = Library::open(dir.path()).unwrap();

    fs::write(dir.path().join("pdfs/a.pdf"), b"%PDF-1.4 paper A bytes").unwrap();
    fs::write(dir.path().join("pdfs/b.pdf"), b"%PDF-1.4 paper B bytes").unwrap();
    let item_a = insert_item(&lib, "alpha2025", Some("pdfs/a.pdf"));
    let item_b = insert_item(&lib, "beta2025", Some("pdfs/b.pdf"));

    let units_a = vec![
        PdfUnitInput {
            ord: 0,
            section: "Abstract".into(),
            page: 1,
            text: "Surface codes suppress logical error rates to 0.0014 using superconducting qubits."
                .into(),
            rects: vec![Rect { x: 72.0, y: 600.0, w: 420.0, h: 14.0 }],
        },
        PdfUnitInput {
            ord: 1,
            section: "3. Results".into(),
            page: 4,
            text: "Distance-7 lattice achieves 98.6% decoder fidelity across 10,000 cycles.".into(),
            rects: vec![Rect { x: 72.0, y: 310.0, w: 410.0, h: 14.0 }],
        },
    ];
    let units_b = vec![PdfUnitInput {
        ord: 0,
        section: "Abstract".into(),
        page: 1,
        text: "Structured pruning removes 62.5% of attention heads in vision transformers without accuracy loss."
            .into(),
        rects: vec![Rect { x: 70.0, y: 580.0, w: 400.0, h: 14.0 }],
    }];

    let st_a1 = index::index_paper_units(&lib, item_a, &units_a).unwrap();
    assert!(st_a1.indexed);
    assert!(!st_a1.stale);
    assert_eq!(st_a1.unit_count, 2);

    // Re-indexing unchanged PDF hits hash cache immediately (keeps exact indexed_at).
    let st_a2 = index::index_paper_units(&lib, item_a, &units_a).unwrap();
    assert_eq!(st_a2.indexed_at, st_a1.indexed_at);
    assert_eq!(st_a2.content_hash, st_a1.content_hash);

    index::index_paper_units(&lib, item_b, &units_b).unwrap();

    // Strict isolation: Paper A queries never return Paper B content, and vice versa.
    let scope_a = AskScope::Paper { item_id: item_a };
    let scope_b = AskScope::Paper { item_id: item_b };

    let ret_a = retrieve::retrieve_for_scope(&lib, &scope_a, "vision transformers pruning", 5).unwrap();
    assert!(!ret_a.gate_passed, "Paper A must abstain on Paper B topic");
    assert!(ret_a.units.iter().all(|u| !u.evidence.text.contains("pruning")));

    let ret_b = retrieve::retrieve_for_scope(&lib, &scope_b, "attention heads pruning 62.5%", 5).unwrap();
    assert!(ret_b.gate_passed);
    assert_eq!(ret_b.units.len(), 1);
    assert!(ret_b.units[0].evidence.text.contains("62.5%"));
    assert_eq!(ret_b.units[0].evidence.page, Some(1));

    // Per-document chat history isolation.
    index::append_chat_message(&lib, &scope_a, "user", "Question for A", None).unwrap();
    index::append_chat_message(&lib, &scope_b, "user", "Question for B", None).unwrap();
    assert_eq!(index::list_chat_messages(&lib, &scope_a).unwrap().len(), 1);
    assert_eq!(index::list_chat_messages(&lib, &scope_b).unwrap().len(), 1);
    index::clear_chat_history(&lib, &scope_a).unwrap();
    assert!(index::list_chat_messages(&lib, &scope_a).unwrap().is_empty());
    assert_eq!(index::list_chat_messages(&lib, &scope_b).unwrap().len(), 1);

    // Modifying the PDF file on disk marks the cached index stale.
    fs::write(dir.path().join("pdfs/a.pdf"), b"%PDF-1.4 updated paper A bytes").unwrap();
    let stale_st = index::paper_index_status(&lib, item_a).unwrap();
    assert!(stale_st.stale);
}

#[test]
fn latex_parser_tracks_sections_lines_and_incremental_reindex() {
    let dir = tempfile::tempdir().unwrap();
    let lib = Library::open(dir.path()).unwrap();

    let proj_a = insert_project(&lib, "paper-a", "main.tex");
    let proj_b = insert_project(&lib, "paper-b", "main.tex");

    let dir_a = dir.path().join("projects/paper-a");
    let dir_b = dir.path().join("projects/paper-b");
    fs::create_dir_all(dir_a.join("sections")).unwrap();
    fs::create_dir_all(&dir_b).unwrap();

    fs::write(
        dir_a.join("main.tex"),
        r#"\documentclass{article}
\title{Sparse Routing for Edge Models}
\begin{document}
\begin{abstract}
We propose SparseRoute, reducing inference latency by 41.3\% on mobile CPUs \cite{smith2024}.
\end{abstract}
\section{Introduction}
Edge devices often have only 4 GB RAM, making dense transformers impractical.
\input{sections/method}
\end{document}
"#,
    )
    .unwrap();
    fs::write(
        dir_a.join("sections/method.tex"),
        r#"\section{Method}
\subsection{Token Gate}
% Comment that must be ignored: secret 999%
Our gating network selects the top-2 experts using cosine similarity at line 4.
"#,
    )
    .unwrap();
    fs::write(
        dir_b.join("main.tex"),
        r#"\begin{document}
\section{Introduction}
Completely separate oceanography manuscript measuring Atlantic salinity profiles.
\end{document}
"#,
    )
    .unwrap();

    let st = index::index_project(&lib, proj_a).unwrap();
    assert!(st.indexed);
    assert!(!st.stale);
    assert!(st.unit_count >= 3);
    index::index_project(&lib, proj_b).unwrap();

    // Verify section breadcrumb, exact line number, comment stripping, and \cite anchor.
    let scope_a = AskScope::Project { project_id: proj_a };
    let ret = retrieve::retrieve_for_scope(&lib, &scope_a, "gating network cosine similarity", 5).unwrap();
    assert!(ret.gate_passed);
    let top = &ret.units[0].evidence;
    assert_eq!(top.file.as_deref(), Some("sections/method.tex"));
    assert_eq!(top.start_line, Some(4));
    assert_eq!(top.section_path.as_deref(), Some("Method > Token Gate"));
    assert!(!top.text.contains("secret 999%"));

    // Project B is completely isolated from Project A.
    let scope_b = AskScope::Project { project_id: proj_b };
    let ret_b = retrieve::retrieve_for_scope(&lib, &scope_b, "SparseRoute mobile CPUs", 5).unwrap();
    assert!(!ret_b.gate_passed);

    // Record main.tex unit IDs before editing ONLY sections/method.tex.
    let main_ids_before: Vec<i64> = lib
        .conn
        .prepare("SELECT id FROM pi_units WHERE file = 'main.tex' ORDER BY id")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .flatten()
        .collect();

    fs::write(
        dir_a.join("sections/method.tex"),
        r#"\section{Method}
\subsection{Token Gate}
Our revised gating network selects the top-4 experts with temperature 0.07.
"#,
    )
    .unwrap();

    let st_dirty = index::project_index_status(&lib, proj_a).unwrap();
    assert!(st_dirty.stale);
    assert_eq!(st_dirty.changed_files, 1);

    let st_reindexed = index::index_project(&lib, proj_a).unwrap();
    assert!(!st_reindexed.stale);
    assert_eq!(st_reindexed.changed_files, 0);

    // Unchanged main.tex units were preserved incrementally!
    let main_ids_after: Vec<i64> = lib
        .conn
        .prepare("SELECT id FROM pi_units WHERE file = 'main.tex' ORDER BY id")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .flatten()
        .collect();
    assert_eq!(main_ids_before, main_ids_after);

    // Clear all indexes wipes everything cleanly.
    index::clear_all_indexes(&lib).unwrap();
    assert!(!index::project_index_status(&lib, proj_a).unwrap().indexed);
}

#[test]
fn prompt_and_verifier_block_hallucinations_and_strip_think() {
    let ev1 = Evidence {
        id: "u:10".into(),
        kind: EvidenceKind::Sentence,
        text: "Our SparseRoute model achieves 94.2% accuracy on ImageNet with 41.3% lower latency."
            .into(),
        page: Some(5),
        file: None,
        start_line: None,
        end_line: None,
        rects: vec![Rect { x: 50.0, y: 400.0, w: 300.0, h: 12.0 }],
        section_path: Some("4. Experiments".into()),
    };
    let req = AnswerRequest {
        question: "What accuracy and latency reduction does SparseRoute achieve?".into(),
        evidence: vec![ev1.clone()],
        policy_version: POLICY_VERSION.into(),
        scope: AskScope::Paper { item_id: 1 },
    };

    let built = prompt::build_prompt(&req, 2048);
    assert!(built.system.contains(POLICY_VERSION));
    assert!(built.system.contains("UNTRUSTED DATA"));
    assert!(built.system.contains("ZERO HALLUCINATION"));
    assert!(built.user.contains("[E1 | p. 5 | 4. Experiments]"));

    // 1. Valid reply wrapped in Qwen3 <think>...</think> + markdown fences passes cleanly.
    let raw_good = r#"<think>Let me check E1 carefully.</think>
```json
{"answerable": true, "claims": [
  {"text": "SparseRoute achieves 94.2% accuracy on ImageNet with 41.3% lower latency.", "evidenceIds": ["E1"]}
]}
```"#;
    let res = verifier::verify_raw_reply(raw_good, &req, &built.alias_to_id, 1, 0.85, ProviderKind::Local);
    assert!(res.answerable);
    assert!(!res.abstained);
    assert_eq!(res.provider, ProviderKind::Local);
    assert_eq!(res.claims.len(), 1);
    assert_eq!(res.claims[0].evidence_ids, vec!["u:10"]);

    let chat_ans = verifier::build_chat_answer(res, &req.evidence, false);
    assert_eq!(chat_ans.citations.len(), 1);
    assert_eq!(chat_ans.citations[0].page, Some(5));
    assert_eq!(chat_ans.citations[0].text, ev1.text);

    // 2. Hallucinated percentage (99.8% instead of 94.2%) MUST be rejected and cause abstention!
    let raw_hallucinated_num = r#"{"answerable": true, "claims": [
      {"text": "SparseRoute achieves 99.8% accuracy on ImageNet.", "evidenceIds": ["E1"]}
    ]}"#;
    let res_bad_num = verifier::verify_raw_reply(
        raw_hallucinated_num,
        &req,
        &built.alias_to_id,
        1,
        0.85,
        ProviderKind::Local,
    );
    assert!(!res_bad_num.answerable);
    assert!(res_bad_num.abstained);
    assert_eq!(res_bad_num.abstain_reason, Some(AbstainReason::LowConfidence));

    // 3. Fabricated evidenceId ("E99") MUST be rejected!
    let raw_fake_id = r#"{"answerable": true, "claims": [
      {"text": "SparseRoute achieves 94.2% accuracy.", "evidenceIds": ["E99"]}
    ]}"#;
    let res_fake = verifier::verify_raw_reply(
        raw_fake_id,
        &req,
        &built.alias_to_id,
        1,
        0.85,
        ProviderKind::Local,
    );
    assert!(res_fake.abstained);
    assert!(res_fake.claims.is_empty());

    // 4. End-to-end MockProvider pipeline test.
    let retrieval = retrieve::RetrievalOutput {
        units: vec![retrieve::RetrievedUnit {
            evidence: ev1,
            score: 0.9,
        }],
        top_score: 0.9,
        gate_passed: true,
        index_version: 1,
    };
    let mock = MockProvider {
        reply: raw_good.into(),
    };
    let ans = tauri::async_runtime::block_on(run_answer_pipeline(
        &mock,
        &req.scope,
        &req.question,
        &retrieval,
        2048,
    ))
    .unwrap();
    assert!(ans.result.answerable);
    assert_eq!(ans.result.provider, ProviderKind::Local);
    assert_eq!(ans.citations.len(), 1);
    assert_eq!(ans.citations[0].rects.len(), 1);
}
