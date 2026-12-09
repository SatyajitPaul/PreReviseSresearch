# Graph Report - PreReviseSresearch  (2026-12-09)

## Corpus Check
- 234 files · ~278,458 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .toml 1, .css 1)

## Summary
- 3872 nodes · 10561 edges · 153 communities (146 shown, 7 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 271 edges (avg confidence: 0.71)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `bb695580`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- commands.rs
- .ingest
- Button
- annotations/mod.rs
- logparse.rs
- react
- annotations/tests.rs
- version.test.ts
- snapshot
- bibparse.rs
- bundle
- release-config.test.ts
- queries.ts
- types.ts
- setup
- verifier.rs
- steps
- package.json
- items.rs
- cat
- tracker/mod.rs
- snapshots.rs
- AppResult
- split.rs
- latexdiff.rs
- RelatedPapersTab.tsx
- pdf_embed.rs
- webrtcProvider.ts
- fetch-tectonic.mjs
- ReaderPage.tsx
- compilerOptions
- tauri.mjs
- Editor.tsx
- migrations.rs
- ai_detector/mod.rs
- dependencies
- PreReviseResearch
- figures.rs
- github/mod.rs
- hub.rs
- env
- service.rs
- AppState
- geometry.ts
- build
- with
- KnowledgeGraphPage.tsx
- settings.rs
- analysis.ts
- templates.rs
- submission.rs
- AppError
- release.yml
- steps
- git_remote.rs
- github_commands.rs
- jobs
- create-release
- scripts
- mathPreview.ts
- .get_project
- compilerOptions
- download.rs
- calibrate.rs
- default.json
- ItemTable.tsx
- prereviseresearch
- tauri.dev.conf.json
- projects/mod.rs
- check.mjs
- train_model.py
- AGENTS.md
- findReplace.ts
- provider.rs
- Workspace.tsx
- hashmap
- commandPaletteLogic.ts
- styleAudit.ts
- annotation_commands.rs
- merge.rs
- PreReviseResearch: roadmap and handoff
- PaperIntelligenceSection.tsx
- assistant/tests.rs
- retrieve.rs
- api_headers
- historyTypes.ts
- download_file_inner
- start_download
- hf_auth.rs
- assistant_commands.rs
- render_response_letter
- notifications.ts
- tex_cache.rs
- sync_project_files
- device.rs
- bibtex.rs
- set-version.mjs
- M10 Contract — Paper Intelligence (opt-in local assistant for papers and drafts)
- graphLayout.ts
- SettingsPage.tsx
- runtime.rs
- AppHandle
- tracker/ui.tsx
- profile
- 16.2 Commands (all `async`; never hold the library mutex; none needs a library open)
- load_auth
- types.rs
- support
- NotesTab.tsx
- stub_server
- completions.ts
- PageView.tsx
- diff.test.ts
- PreReviseResearch
- useAssistantEvents.ts
- AbstainReason
- QualityLabel
- write_tar_gz
- pdf.ts
- AssistantState
- Releasing PreReviseResearch
- errorMessage
- AssistantStatus
- Item
- super
- propose
- assert_ceiling
- GpuKind
- RemoveScope
- reader/store.ts
- MathParser
- AssistantRuntime
- selection.ts
- ids
- CeilingMode
- AskScope
- graphLayout.test.ts
- 5. Engineered for Low-End & 4 GB RAM Computers
- Contract: M7, submission and revision tracker
- status_with
- Contract: M4, built-in PDF reader with highlights and notes
- Library
- citations.ts
- AskScope
- Capability
- LeftSidebar.tsx
- ArchiveKind
- Contract: M8, app icon, auto-updater, release CI (macOS and Windows)
- ref_node_path
- HfAuthSource

## God Nodes (most connected - your core abstractions)
1. `AppResult` - 458 edges
2. `AppState` - 127 edges
3. `errorMessage()` - 119 edges
4. `Button` - 100 edges
5. `react` - 65 edges
6. `lucide-react` - 62 edges
7. `Library` - 59 edges
8. `Workspace()` - 54 edges
9. `Input` - 49 edges
10. `clsx` - 46 edges

## Surprising Connections (you probably didn't know these)
- `4. Backlog (smaller items, roughly by value)` --references--> `Workspace()`  [INFERRED]
  docs/ROADMAP.md → src/features/write/Workspace.tsx
- `8. Editor integration (drafts)` --references--> `formatLatexQuote()`  [INFERRED]
  docs/contracts/m10-paper-intelligence.md → src/features/write/quoteBridge.ts
- `Data model (backend)` --references--> `Item`  [INFERRED]
  docs/contracts/m4-reader.md → src/lib/types.ts
- `Already in place (reuse it)` --references--> `ComingSoon()`  [INFERRED]
  docs/ROADMAP.md → src/app/ComingSoon.tsx
- `10.1 In v1: "Coming soon" placeholders only` --references--> `HumanizeComingSoonButton()`  [INFERRED]
  docs/contracts/m10-paper-intelligence.md → src/components/AiDetectorPanel.tsx

## Import Cycles
- None detected.

## Communities (153 total, 7 thin omitted)

### Community 0 - "commands.rs"
Cohesion: 0.10
Nodes (35): add_by_identifier(), add_tag_to_items(), add_to_collection(), AddResult, attach_pdf(), bibtex_for_items(), check_library(), close_library() (+27 more)

### Community 1 - ".ingest"
Cohesion: 0.17
Nodes (11): bibtex_import_with_pdf_and_dedupe(), csl_json_import(), csl_to_incoming(), ImportSummary, Incoming, Library, line_value(), read_zotero() (+3 more)

### Community 2 - "Button"
Cohesion: 0.15
Nodes (34): Button, Dialog(), Field(), Input, Choice, CHOICE_DESCRIPTIONS, ConflictResolverModal(), Props (+26 more)

### Community 3 - "annotations/mod.rs"
Cohesion: 0.13
Nodes (27): ANN_COLS, Annotation, AnnotationInput, annotations_cascade_with_item(), check_color(), COLORS, create_normalises_and_orders(), fts_count() (+19 more)

### Community 4 - "logparse.rs"
Cohesion: 0.14
Nodes (30): AT_LINES, CMD_TOKEN_RE, collect_tex_files(), current_file(), enrich(), enrich_all(), ENV_MISMATCH_RE, find_symbol_in_tex() (+22 more)

### Community 5 - "react"
Cohesion: 0.08
Nodes (59): 16.3 Frontend, clsx, lucide-react, react, @tauri-apps/plugin-dialog, @tauri-apps/plugin-opener, Kind, Toast (+51 more)

### Community 6 - "annotations/tests.rs"
Cohesion: 0.14
Nodes (43): annotation_and_note_text_is_searchable(), annotation_serializes_camel_case(), create_and_list_round_trip_all_fields(), create_for_unknown_item_is_not_found(), create_rejects_page_zero_and_negative(), create_rejects_unknown_color(), create_rejects_unknown_kind(), delete_removes_annotation_and_unknown_id_is_not_found() (+35 more)

### Community 7 - "version.test.ts"
Cohesion: 0.20
Nodes (12): Backend-dev: Rust, Tauri config, scripts, CI, Test-engineer: phase 1 tests, applyVersion(), computeVersion(), findTopLevelStringValue(), PLAIN_RE, replaceCargoVersion(), replaceJsonVersion() (+4 more)

### Community 8 - "snapshot"
Cohesion: 0.23
Nodes (15): concurrent_snapshots_all_succeed(), snapshot(), diff_against_working_files_includes_untracked_and_skips_build(), diff_between_two_snapshots(), find(), list_snapshots_caps_at_200(), list_snapshots_without_repo_is_empty(), restore_on_clean_tree_makes_no_backup() (+7 more)

### Community 9 - "bibparse.rs"
Cohesion: 0.06
Nodes (40): accent(), accent_arg(), BIB, BibEntry, decode_latex(), KNOWN, map_entry(), Mapped (+32 more)

### Community 10 - "bundle"
Cohesion: 0.05
Nodes (38): app, security, windows, enable, scope, build, beforeBuildCommand, beforeDevCommand (+30 more)

### Community 11 - "release-config.test.ts"
Cohesion: 0.27
Nodes (8): blockUnder(), indentOf(), listValue(), p(), readJson(), readText(), root, stepContaining()

### Community 12 - "queries.ts"
Cohesion: 0.08
Nodes (50): Kbd(), flushPendingResponses(), pendingFlushes, BrainstormTab(), submitAdd(), brainstormToLatexOutline(), SECTIONS, STATUS_STYLE (+42 more)

### Community 13 - "types.ts"
Cohesion: 0.04
Nodes (79): AbstainReason, AddResult, AiNgramHit, AiReport, AiSignalBreakdown, AssistantState, Author, AutoCheck (+71 more)

### Community 14 - "setup"
Cohesion: 0.07
Nodes (46): add_comments_accepts_an_empty_draft_and_letter_still_renders(), add_comments_appends_after_max_even_after_reorder_and_delete(), add_comments_appends_in_order_with_defaults(), cards_count_open_comments_of_latest_round_only(), cards_empty_library(), cards_follow_latest_round_after_deleting_it(), d(), date() (+38 more)

### Community 15 - "verifier.rs"
Cohesion: 0.10
Nodes (20): abstain(), all_numbers_set(), build_chat_answer(), claim_lexical_overlap(), claim_numbers_grounded(), EvidenceIdsField, Empty, List (+12 more)

### Community 16 - "steps"
Cohesion: 0.07
Nodes (30): name, runs-on, steps, concurrency, cancel-in-progress, group, name, runs-on (+22 more)

### Community 17 - "package.json"
Cohesion: 0.08
Nodes (31): description, devDependencies, tailwindcss@^4.0.0, @tauri-apps/cli@^2, @types/node@^20.11.0, @types/react@^19.1.8, @types/react-dom@^19.1.6, typescript@~5.8.3 (+23 more)

### Community 18 - "items.rs"
Cohesion: 0.13
Nodes (11): Author, create_get_list_and_search(), duplicate_detection(), Item, ITEM_COLS, ItemFilter, ItemInput, Library (+3 more)

### Community 19 - "cat"
Cohesion: 0.10
Nodes (43): bundled_catalog_default_embedder_and_roles(), bundled_catalog_ids_unique_and_one_recommended(), bundled_catalog_parses(), bundled_catalog_urls_sizes_and_hashes(), cat(), ceil(), files_of(), fingerprint_hash_is_stable_hex_and_matches_formula() (+35 more)

### Community 20 - "tracker/mod.rs"
Cohesion: 0.08
Nodes (21): COMMENT_COLS, COMMENT_STATUSES, CommentDraft, DeadlineAlert, deadlines_window(), draft(), letter_compiles_from_subdir(), Library (+13 more)

### Community 21 - "snapshots.rs"
Cohesion: 0.09
Nodes (36): AUTHOR_EMAIL, AUTHOR_NAME, BRANCH, clear_stale_locks(), commit_tree(), diff_snapshots(), DiffLine, ensure_exclude() (+28 more)

### Community 22 - "AppResult"
Cohesion: 0.09
Nodes (43): AppState, add_review_comments(), analyze_item_ai(), analyze_project_ai(), blocking(), create_brainstorm_item(), create_discussion(), create_project_task() (+35 more)

### Community 23 - "split.rs"
Cohesion: 0.13
Nodes (21): COMMENTS_LABEL_RE, d(), EDITOR_RE, finish(), Header, header(), Editor, Reviewer (+13 more)

### Community 24 - "latexdiff.rs"
Cohesion: 0.06
Nodes (58): ARG_PROTECTED_CMDS, build_revision_diff_pdf(), ChangeKind, Add, Del, coalesce_prose_hunks(), diff_latex_body(), diff_paragraph_hunk() (+50 more)

### Community 25 - "RelatedPapersTab.tsx"
Cohesion: 0.08
Nodes (44): Select(), Textarea, Props, writeText(), ItemForm(), DiscussionTab(), exportMarkdown(), submit() (+36 more)

### Community 26 - "pdf_embed.rs"
Cohesion: 0.06
Nodes (56): apply_decode_parms(), build_annotation_dict(), build_incremental_suffix(), build_pdf15_objstm_xref_stream(), build_two_page_classic_pdf(), ByteFmtSink, color_to_rgb(), decode_stream_filter() (+48 more)

### Community 27 - "webrtcProvider.ts"
Cohesion: 0.05
Nodes (39): y-protocols, yjs, AwarenessUserState, cleanLogin(), CollabSession, CollabSessionOptions, generatePeerId(), PEER_COLORS (+31 more)

### Community 28 - "fetch-tectonic.mjs"
Cohesion: 0.20
Nodes (7): archive, argTriple, isWin, outDir, outFile, root, tmp

### Community 29 - "ReaderPage.tsx"
Cohesion: 0.14
Nodes (19): EMPTY, IconBtn(), isMac, PageInput(), PagePlaceholder, Popover, Reader(), SelectionPopover() (+11 more)

### Community 30 - "compilerOptions"
Cohesion: 0.10
Nodes (20): compilerOptions, allowImportingTsExtensions, baseUrl, isolatedModules, jsx, lib, module, moduleResolution (+12 more)

### Community 31 - "tauri.mjs"
Cohesion: 0.18
Nodes (9): DEV_CONFIG_PATH, resolveTauriArgs(), root, binPath, cliPkg, cliPkgPath, forwarded, require (+1 more)

### Community 32 - "Editor.tsx"
Cohesion: 0.11
Nodes (20): @codemirror/lint@^6.9.8, @replit/codemirror-vim@^6.4.0, @codemirror/language, @codemirror/lint, @codemirror/view, @replit/codemirror-vim, aiDecoEffect, aiDecoField (+12 more)

### Community 33 - "migrations.rs"
Cohesion: 0.20
Nodes (7): V1, V2, V3, V4, V5, V6, V7

### Community 34 - "ai_detector/mod.rs"
Cohesion: 0.08
Nodes (54): AI_DISCOURSE, AI_SAMPLE, AiFlaggedSpan, AiNgramHit, AiReport, AiSignalBreakdown, analyze_blocks(), analyze_plain_text() (+46 more)

### Community 35 - "dependencies"
Cohesion: 0.06
Nodes (32): dependencies, clsx@^2.1.1, @codemirror/commands@^6.11.2, @codemirror/language@^6.13.1, @codemirror/legacy-modes@^6.5.5, @codemirror/search@^6.7.3, @codemirror/view@^6.44.2, @lezer/highlight@^1.2.5 (+24 more)

### Community 36 - "PreReviseResearch"
Cohesion: 0.25
Nodes (7): Architecture, Commands (this machine), Conventions, graphify, Learned rules, PreReviseResearch, Team workflow (use for every feature-sized task)

### Community 37 - "figures.rs"
Cohesion: 0.25
Nodes (12): exists_with_any_ext(), EXTS, finds_missing_and_respects_graphicspath(), GRAPHICSPATH_RE, INCLUDE_RE, INNER_RE, MissingFigure, placeholder_pdf() (+4 more)

### Community 38 - "github/mod.rs"
Cohesion: 0.06
Nodes (30): auth_path_isolates_dev_and_test_from_prod(), BLOB_FETCH_BATCH, commit_message_formats_co_authors_cleanly(), CommitHeadInfo, diff_commits(), find_unescaped_percent(), format_commit_message(), generate_revision_diff_pdf() (+22 more)

### Community 39 - "hub.rs"
Cohesion: 0.09
Nodes (20): AutoCheck, BRAINSTORM_SECTIONS, BRAINSTORM_STATUSES, BrainstormItem, build_readiness(), crud_roundtrip_for_notes_brainstorm_discussions_and_tasks(), DISCUSSION_KINDS, DiscussionEntry (+12 more)

### Community 40 - "env"
Cohesion: 0.12
Nodes (16): GITHUB_TOKEN, PRR_GITHUB_CLIENT_ID, RELEASE_ID, RUN_NUMBER, SECRET_APPLE_CERTIFICATE, SECRET_APPLE_CERTIFICATE_PASSWORD, SECRET_APPLE_ID, SECRET_APPLE_PASSWORD (+8 more)

### Community 41 - "service.rs"
Cohesion: 0.13
Nodes (18): clear_hf_token(), derive_state_order(), EVENT_PROGRESS, EVENT_STATE, files_of(), hf_auth_status(), index_paper_units(), index_status() (+10 more)

### Community 42 - "AppState"
Cohesion: 0.08
Nodes (32): compile_project(), CompileLine, CompileResponse, create_project(), create_project_entry(), delete_project(), delete_project_entry(), export_submission_package() (+24 more)

### Community 43 - "geometry.ts"
Cohesion: 0.16
Nodes (23): Frontend geometry helpers: `src/features/reader/geometry.ts`, bbox(), bottom(), clientRectsToPdfRects(), contains(), cornersBox(), mergeLineRects(), pdfRectsToCss() (+15 more)

### Community 44 - "build"
Cohesion: 0.17
Nodes (12): env, name, needs, runs-on, strategy, VERSION, platform, target (+4 more)

### Community 45 - "with"
Cohesion: 0.17
Nodes (12): with, args, cache, fetch-depth, includeUpdaterJson, key, node-version, releaseId (+4 more)

### Community 46 - "KnowledgeGraphPage.tsx"
Cohesion: 0.20
Nodes (17): collectionNodeId(), filterGraph(), GraphFilter, manuscriptNodeId(), paperNodeId(), clampScale(), CollectionInspector(), computeFitTransform() (+9 more)

### Community 47 - "settings.rs"
Cohesion: 0.14
Nodes (14): check_not_in_production_libraries(), config_dir(), DEV_DIR_NAME, guard_not_production_library(), is_same_or_nested(), load_from(), normalize_for_compare(), path() (+6 more)

### Community 48 - "analysis.ts"
Cohesion: 0.33
Nodes (9): balanced(), cleanTitle(), labels(), LEVELS, outline(), OutlineEntry, stripComment(), DOC (+1 more)

### Community 49 - "templates.rs"
Cohesion: 0.24
Nodes (10): ACM, ARTICLE, ELSEVIER, find(), IEEE, LNCS, render(), Template (+2 more)

### Community 50 - "submission.rs"
Cohesion: 0.08
Nodes (41): ACK_RE, AFFILIATION_CMD_RE, anonymize_latex_authors(), anonymizes_authors_and_affiliations_with_nested_braces(), AUTHOR_CMD_RE, collect_project_files(), comment_out_span(), crc32_ieee() (+33 more)

### Community 51 - "AppError"
Cohesion: 0.07
Nodes (26): join_err(), AppError, Db, Git, Http, Io, Json, Migration (+18 more)

### Community 52 - "release.yml"
Cohesion: 0.22
Nodes (8): concurrency, name, on, push, workflow_dispatch, permissions, contents, branches

### Community 53 - "steps"
Cohesion: 0.31
Nodes (9): steps, steps, steps, id, if, name, run, shell (+1 more)

### Community 54 - "git_remote.rs"
Cohesion: 0.21
Nodes (24): bare_remote_configure_push_pull_round_trip(), base64_encode(), CmdOutput, configure_remote(), current_branch(), ensure_git_identity(), ensure_gitignore(), first_err_line() (+16 more)

### Community 55 - "github_commands.rs"
Cohesion: 0.10
Nodes (23): github_accept_and_import_invitation(), github_auth_status(), github_diff_commits(), github_generate_revision_diff_pdf(), github_import_repo(), github_invite_collaborator(), github_list_collaborators(), github_list_commits() (+15 more)

### Community 56 - "jobs"
Cohesion: 0.25
Nodes (8): name, uses, jobs, check, publish, name, needs, runs-on

### Community 57 - "create-release"
Cohesion: 0.25
Nodes (8): if, name, needs, outputs, runs-on, create-release, release_id, version

### Community 58 - "scripts"
Cohesion: 0.20
Nodes (10): scripts, build, check, dev, fetch:tectonic, graph:update, preview, tauri (+2 more)

### Community 59 - "mathPreview.ts"
Cohesion: 0.17
Nodes (16): @codemirror/state@^6.7.6, @codemirror/state, BLACKBOARD_BOLD, findMathAtOffset(), findUnescapedDelimiter(), GREEK_LETTERS, IGNORED_NO_ARG_COMMANDS, isEscaped() (+8 more)

### Community 60 - ".get_project"
Cohesion: 0.15
Nodes (13): FileEntry, Library, overleaf_style_bibliography(), Project, project_lifecycle_and_bibliography(), rel_path(), row(), safe_join() (+5 more)

### Community 61 - "compilerOptions"
Cohesion: 0.25
Nodes (7): compilerOptions, allowSyntheticDefaultImports, composite, module, moduleResolution, skipLibCheck, include

### Community 62 - "download.rs"
Cohesion: 0.11
Nodes (14): ChunkState, extract(), extracts_tar_gz_with_symlink_and_sets_exec_bit(), hash_existing(), is_safe_relative(), is_server_binary(), make_executable(), PARALLEL_CHUNK_BYTES (+6 more)

### Community 63 - "calibrate.rs"
Cohesion: 0.12
Nodes (14): cancelled(), COMPLETION_TIMEOUT, free_port(), HEALTH_TIMEOUT, kill_slot(), Measurement, N_PREDICT, parse_timings() (+6 more)

### Community 64 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 65 - "ItemTable.tsx"
Cohesion: 0.15
Nodes (19): ComingSoon(), EmptyState(), findCollectionDropTarget(), formatDragLabel(), hasExceededDragThreshold(), InternalDragState, resolveDraggedIds(), useInternalDrag (+11 more)

### Community 70 - "tauri.dev.conf.json"
Cohesion: 0.33
Nodes (5): app, windows, identifier, productName, $schema

### Community 71 - "projects/mod.rs"
Cohesion: 0.09
Nodes (21): Collection, bibliography_files(), BIBLIOGRAPHY_RE, BibSync, cite_keys(), CITE_RE, COLS, COMMENT_RE (+13 more)

### Community 72 - "check.mjs"
Cohesion: 0.22
Nodes (3): args, ROOT, TAURI_DIR

### Community 73 - "train_model.py"
Cohesion: 0.06
Nodes (48): build_corpus(), fill(), gen_ai_claude(), gen_ai_gemini(), gen_ai_gpt4(), gen_ai_llama(), gen_ai_subtle_rewrite(), gen_human_clinical_bio() (+40 more)

### Community 75 - "findReplace.ts"
Cohesion: 0.20
Nodes (17): EditorHandle, applyPreserveCase(), buildFindRegex(), escapeRegex(), findMatchesInText(), FindOptions, latexCommentStart(), ProjectSearchHit (+9 more)

### Community 76 - "provider.rs"
Cohesion: 0.16
Nodes (6): CHAT_TIMEOUT, HEALTH_TIMEOUT, IDLE_UNLOAD_SECS, LocalProvider, LocalServerPool, WarmServerMeta

### Community 77 - "Workspace.tsx"
Cohesion: 0.06
Nodes (53): @tauri-apps/api, AiDetectorPanel(), AiScoreBadge(), aiScoreTone(), HumanizeComingSoonButton(), AutoSyncOutcome, formatLeaveLiveToast(), formatSnapshotToast() (+45 more)

### Community 78 - "hashmap"
Cohesion: 0.15
Nodes (9): build_prompt(), BuiltPrompt, system_prompt(), AnswerProvider, BoxFuture, MockProvider, run_answer_pipeline(), prompt_and_verifier_block_hallucinations_and_strip_think() (+1 more)

### Community 79 - "commandPaletteLogic.ts"
Cohesion: 0.36
Nodes (6): CommandCategory, CommandEntry, filterCommands(), isSubsequence(), scoreCommand(), SAMPLE

### Community 80 - "styleAudit.ts"
Cohesion: 0.13
Nodes (19): ALL_SPELLING_RE, auditLatexStyle(), buildLineStarts(), buildMaskedProse(), collectDefinedAcronyms(), COMMON_ACRONYMS, COMPILED_HYPHEN_PAIRS, COMPILED_REF_GROUPS (+11 more)

### Community 81 - "annotation_commands.rs"
Cohesion: 0.29
Nodes (9): create_annotation(), delete_annotation(), export_annotated_pdf(), export_annotations_markdown(), get_item_note(), list_annotations(), save_item_note(), set_last_page() (+1 more)

### Community 82 - "merge.rs"
Cohesion: 0.09
Nodes (29): B64_ALPHABET, base64_decode(), base64_encode(), base64_roundtrip_and_multiline_decode(), compute_hunks(), decode_b64_byte(), DIFF_CONTEXT_LINES, diff_file_maps() (+21 more)

### Community 83 - "PreReviseResearch: roadmap and handoff"
Cohesion: 0.13
Nodes (15): 1. Status at a glance, 2. Open item: finish the first release (do this before M7), 3. M7: submission and revision tracker (next feature, team job), 4. Backlog (smaller items, roughly by value), 5.1 Reading → Writing Synthesis (Biggest Daily Bottleneck), 5.2 LaTeX Writing & Revision Superpowers (Overleaf-Killer UX), 5.3 Next-Gen Offline AI Detector & Privacy-First Pro Tier, 5.4 Capture, Sync & Collaboration (+7 more)

### Community 84 - "PaperIntelligenceSection.tsx"
Cohesion: 0.09
Nodes (57): CEILING_MODES, CeilingPicker(), MODE_META, modeLabel(), ExtLink(), indexText(), initialModelId(), ModelCardView (+49 more)

### Community 85 - "assistant/tests.rs"
Cohesion: 0.05
Nodes (29): EMB, enable_keeps_setup_models_and_calibration(), extract_zip_flat(), extract_zip_rejects_parent_traversal(), full_pi(), merged_from_ui_keeps_owned_fields(), pi_settings_tolerate_unknown_future_fields(), Q06 (+21 more)

### Community 86 - "retrieve.rs"
Cohesion: 0.19
Nodes (14): build_fts_query(), content_tokens(), DEFAULT_TOP_K, is_overview_question(), is_stopword(), lexical_overlap_score(), load_unit_evidence(), RETRIEVAL_GATE_MIN (+6 more)

### Community 87 - "api_headers"
Cohesion: 0.23
Nodes (24): accept_invitation(), api_headers(), check_github_response(), create_blob(), create_repo(), download_tree_blobs(), fetch_blob_bytes(), fetch_commit_head() (+16 more)

### Community 88 - "historyTypes.ts"
Cohesion: 0.22
Nodes (11): HistoryFilter, HistorySource, mergeHistory(), MONTHS, parseTimestamp(), splitMessage(), sampleGitHub, sampleLocal (+3 more)

### Community 89 - "download_file_inner"
Cohesion: 0.16
Nodes (22): chunks_state_path(), client(), download_file(), download_file_inner(), download_file_with_auth(), download_parallel(), downloads_full_resumes_and_restarts(), file_label() (+14 more)

### Community 90 - "start_download"
Cohesion: 0.18
Nodes (13): ActiveJob, calibrate(), emit_progress(), installed_files(), is_transient_download_error(), model_parts(), Part, PartKind (+5 more)

### Community 91 - "hf_auth.rs"
Cohesion: 0.22
Nodes (12): auth_path(), clear_token(), HF_WHOAMI_URL, load_saved(), read_system_token(), resolve_token(), save_stored(), saved_token_round_trip_and_clear() (+4 more)

### Community 92 - "assistant_commands.rs"
Cohesion: 0.09
Nodes (27): assistant_ask(), assistant_calibrate(), assistant_cancel_job(), assistant_clear_chat(), assistant_clear_hf_token(), assistant_disable(), assistant_download_model(), assistant_enable() (+19 more)

### Community 93 - "render_response_letter"
Cohesion: 0.20
Nodes (14): c(), latex_escape(), PREAMBLE, render_response_letter(), renders_groups_and_links(), write_atomic(), letter_comment_block_shape(), letter_escapes_reviewer_and_text_but_not_response() (+6 more)

### Community 94 - "notifications.ts"
Cohesion: 0.25
Nodes (11): checkOnce(), loadStore(), notificationKey(), notificationText(), NOTIFY_AT, pickNotifications(), saveStore(), SentStore (+3 more)

### Community 95 - "tex_cache.rs"
Cohesion: 0.19
Nodes (10): cache_status(), cache_status_returns_sane_metadata(), computes_recursive_cache_dir_size_and_file_count(), dir_stats(), TempDirGuard, TexCacheStatus, TexCacheWarmResult, warm_offline_cache() (+2 more)

### Community 96 - "sync_project_files"
Cohesion: 0.36
Nodes (8): is_binary(), build_sync_conflict(), combine_both_versions(), ConflictResolution, display_conflict_side(), GitHubSyncResult, sync_project_files(), SyncConflict

### Community 97 - "device.rs"
Cohesion: 0.11
Nodes (32): classify_gpu_name(), device_class(), fingerprint_hash(), free_disk_bytes(), free_disk_bytes_returns_nonzero_for_temp_dir(), gpu_rank(), hardware_downgraded(), has_avx2() (+24 more)

### Community 98 - "bibtex.rs"
Cohesion: 0.36
Nodes (7): authors_field(), BibOptions, escape(), item_to_bibtex(), items_to_bibtex(), protect_title(), serializes_article()

### Community 99 - "set-version.mjs"
Cohesion: 0.29
Nodes (3): args, paths, root

### Community 100 - "M10 Contract — Paper Intelligence (opt-in local assistant for papers and drafts)"
Cohesion: 0.08
Nodes (27): 10.1 In v1: "Coming soon" placeholders only, 10.2 When Pro is built, 10. Pro cloud (Phase 6, later), 12. Commands, events and types (proposed), 13. Delivery phases and acceptance, 14. Quality gates and testing, 15. Risks and open items, 16.1 Phase 0 spike results (+19 more)

### Community 101 - "graphLayout.ts"
Cohesion: 0.21
Nodes (13): buildKnowledgeGraph(), clamp(), deterministicHash(), FilterGraphResult, formatAuthorsFull(), formatAuthorsShort(), GraphEdge, GraphEdgeKind (+5 more)

### Community 102 - "SettingsPage.tsx"
Cohesion: 0.04
Nodes (78): @tauri-apps/plugin-updater@^2.14.1, react-router-dom, @tanstack/react-query, @tauri-apps/plugin-updater, zustand, App(), CATEGORY_ORDER, CommandPalette() (+70 more)

### Community 103 - "runtime.rs"
Cohesion: 0.27
Nodes (7): env_override(), installed_server_path(), plan(), plan_for_device(), server_args(), SERVER_EXE, server_path()

### Community 104 - "AppHandle"
Cohesion: 0.22
Nodes (17): ask(), clear_chat(), disable(), emit_state(), enable(), ensure_starter_model(), list_chat(), list_models() (+9 more)

### Community 105 - "tracker/ui.tsx"
Cohesion: 0.08
Nodes (48): Frontend (`src/**`), M9 Contract — v0.1.6 Research Hub, Offline Hybrid AI Detector, Relations & Smart Editor, Migration V4 (append-only), Scope, daysUntil(), DeadlineTone, deadlineTone(), formatDaysLeft() (+40 more)

### Community 106 - "profile"
Cohesion: 0.12
Nodes (23): discrete(), four_gb_ram_device_supports_and_recommends_starter_model(), fp(), hardware_downgraded_rules(), mac32(), metal(), model_list_download_bytes_uses_platform_runtime(), model_list_recommends_proper_llm_per_hardware() (+15 more)

### Community 107 - "16.2 Commands (all `async`; never hold the library mutex; none needs a library open)"
Cohesion: 0.19
Nodes (13): 11. Data and storage, 16.2 Commands (all `async`; never hold the library mutex; none needs a library open), 3. First-run setup (Settings → Paper Intelligence), Migration V6 (append-only; never edit V1 to V5), Settings, calibration(), ceiling(), readyStatus() (+5 more)

### Community 108 - "load_auth"
Cohesion: 0.26
Nodes (16): auth_path(), auth_status(), effective_client_id(), fetch_authenticated_user(), GitHubAuthStatus, GitHubDevicePoll, GitHubDeviceStart, GitHubUser (+8 more)

### Community 109 - "types.rs"
Cohesion: 0.18
Nodes (16): estimate(), BenchmarkSource, ModelCard, ModelList, ModelRole, Embedder, Generator, ModelSupport (+8 more)

### Community 110 - "support"
Cohesion: 0.19
Nodes (15): BUNDLED, is_installed(), largest_by_params(), missing_bytes(), model_list(), next_smaller_supported(), range_for(), recommend_generator() (+7 more)

### Community 111 - "NotesTab.tsx"
Cohesion: 0.22
Nodes (15): ChecklistTab(), addCustom(), seedStandard(), STANDARD_SUBMISSION_CHECKS, NOTE_TEMPLATES, NotesTab(), addTodo(), StatCard() (+7 more)

### Community 112 - "stub_server"
Cohesion: 0.21
Nodes (16): body_and_sha(), download_cancel_keeps_part(), download_full_and_verified(), download_refuses_when_disk_too_small(), download_rejects_non_https(), download_restarts_when_server_ignores_range(), download_resumes_with_range_206(), download_sha_mismatch_deletes_part() (+8 more)

### Community 113 - "completions.ts"
Cohesion: 0.29
Nodes (9): @codemirror/autocomplete@^6.20.4, @codemirror/autocomplete, citeSource(), commandSource(), ENVIRONMENTS, fileSource(), latexCompletions(), refSource() (+1 more)

### Community 114 - "PageView.tsx"
Cohesion: 0.31
Nodes (12): Tauri commands (register in `src-tauri/src/lib.rs`), pageText(), DrawOverlay(), NewAnnotation, NoteComposer(), PageView, pos(), Props (+4 more)

### Community 115 - "diff.test.ts"
Cohesion: 0.23
Nodes (6): empty(), SideCell, SideRow, EMPTY, toSideBySide(), DiffLine

### Community 116 - "PreReviseResearch"
Cohesion: 0.22
Nodes (9): Build from source, Collaboration & Real-Time Co-Authoring, Download, FAQ, How PreReviseResearch Compares, Keyboard Shortcuts, License, PreReviseResearch (+1 more)

### Community 117 - "useAssistantEvents.ts"
Cohesion: 0.33
Nodes (8): smoothSpeed(), SPEED_ALPHA, SpeedSample, AssistantEvents, AssistantEventsState, useAssistantEvents(), ASSISTANT_EVENTS, JobProgress

### Community 118 - "AbstainReason"
Cohesion: 0.20
Nodes (10): AbstainReason, ConflictingEvidence, FigureUnreadable, LowConfidence, NotInDocument, AnswerResult, Claim, ProviderKind (+2 more)

### Community 119 - "QualityLabel"
Cohesion: 0.40
Nodes (5): QualityLabel, Basic, Best, Better, Good

### Community 120 - "write_tar_gz"
Cohesion: 0.22
Nodes (11): extract_sets_server_binary_executable(), extract_tar_gz_rejects_nested_traversal(), extract_tar_gz_rejects_parent_traversal(), extract_tar_gz_with_symlink(), octal(), tar_header(), TarEntry, Dir (+3 more)

### Community 121 - "pdf.ts"
Cohesion: 0.18
Nodes (16): 7. Reader integration (papers), pdfjs-dist@~4.10.38, pdfjs-dist, PageSize, PdfDoc, sizeOf(), usePdfDocument(), ExtractedPdf (+8 more)

### Community 122 - "AssistantState"
Cohesion: 0.22
Nodes (9): AssistantState, Calibrating, Downloading, Error, NeedsSetup, Off, Paused, Ready (+1 more)

### Community 123 - "Releasing PreReviseResearch"
Cohesion: 0.25
Nodes (5): Adding code signing later, How a release happens, Installing an unsigned build for the first time, One-time setup, Releasing PreReviseResearch

### Community 124 - "errorMessage"
Cohesion: 0.06
Nodes (54): Frontend-dev: icon and update UI, AskPanel(), handleClearChat(), handleReindex(), submitQuestion(), AddDialog(), addIdentifiers(), addManual() (+46 more)

### Community 125 - "AssistantStatus"
Cohesion: 0.12
Nodes (17): AssistantStatus, JobKind, Calibrate, Download, Index, JobPhase, Cancelled, Done (+9 more)

### Community 126 - "Item"
Cohesion: 0.42
Nodes (7): buildFtsClaimQuery(), ClaimCitationMatch, extractClaimKeywords(), rankClaimMatches(), STOPWORDS, ClaimFinderModal(), Item

### Community 127 - "super"
Cohesion: 0.06
Nodes (20): BYTES_PER_GB, DISK_BYTES_PER_GB, fmt_num(), MIN_TOKENS_PER_SECOND, POLICY_VERSION, STARTER_MODEL_ID, data_dir(), models_dir() (+12 more)

### Community 128 - "propose"
Cohesion: 0.33
Nodes (4): floor_half(), propose(), safe_defaults(), validate_within()

### Community 129 - "assert_ceiling"
Cohesion: 0.39
Nodes (6): assert_ceiling(), assert_mode_flags(), propose_mac16_all_modes(), propose_mac32_all_modes(), propose_mac8_all_modes(), propose_reserve_with_fraction_in_warning()

### Community 130 - "GpuKind"
Cohesion: 0.12
Nodes (17): DeviceClass, AppleSilicon, LinuxCpu, LinuxGpu, MacIntel, Unsupported, WindowsCpu, WindowsGpu (+9 more)

### Community 131 - "RemoveScope"
Cohesion: 0.50
Nodes (4): RemoveScope, All, Index, Models

### Community 132 - "reader/store.ts"
Cohesion: 0.18
Nodes (13): findInPdf(), Hit, indexCache, IndexedPage, indexPage(), rectsFor(), textCache, FindHit (+5 more)

### Community 133 - "MathParser"
Cohesion: 0.40
Nodes (3): escapeHtml(), MathParser, renderLatexMathHtml()

### Community 134 - "AssistantRuntime"
Cohesion: 0.22
Nodes (3): AssistantRuntime, lock(), propose_ceiling()

### Community 135 - "selection.ts"
Cohesion: 0.53
Nodes (5): CssRect, clipRange(), collect(), PageSelection, selectionByPage()

### Community 137 - "CeilingMode"
Cohesion: 0.22
Nodes (10): Calibration, CalibrationResult, Ceiling, CeilingMode, Balanced, Eco, Performance, CeilingProposal (+2 more)

### Community 138 - "AskScope"
Cohesion: 0.22
Nodes (9): ChatAnswer, ChatMessage, Evidence, EvidenceKind, Figure, Sentence, PdfUnitInput, Rect (+1 more)

### Community 139 - "graphLayout.test.ts"
Cohesion: 0.25
Nodes (4): CANVAS_HEIGHT, CANVAS_WIDTH, Collection, ItemUsageSummary

### Community 140 - "5. Engineered for Low-End & 4 GB RAM Computers"
Cohesion: 0.29
Nodes (7): 1. Reference Manager, PDF Reader & Literature Synthesis, 2. Offline LaTeX Studio (Overleaf Alternative), 3. Research Hub, Submission Tracker & Perl-Free `latexdiff`, 4. Paper Intelligence (Private Local LLM — Even on 4 GB RAM), 5. Engineered for Low-End & 4 GB RAM Computers, Features, KnowledgeGraph

### Community 141 - "Contract: M7, submission and revision tracker"
Cohesion: 0.25
Nodes (7): Contract: M7, submission and revision tracker, IPC commands (`src-tauri/src/tracker_commands.rs`, registered in `lib.rs`), Rust module `src-tauri/src/tracker/mod.rs`, Tests (test engineer), `tracker/letter.rs`, `tracker/snapshots.rs` (git2, one repo per project dir), `tracker/split.rs`: pure, no DB

### Community 142 - "status_with"
Cohesion: 0.21
Nodes (10): load_bundled(), runtime_for(), apply_enable(), derive_state(), platform_runtime(), platform_supported(), runtime_installed(), status_with() (+2 more)

### Community 143 - "Contract: M4, built-in PDF reader with highlights and notes"
Cohesion: 0.33
Nodes (5): Contract: M4, built-in PDF reader with highlights and notes, Data model (backend), Markdown export format (exact), Reader UI (frontend), Rust module `src-tauri/src/annotations/mod.rs`

### Community 144 - "Library"
Cohesion: 0.07
Nodes (48): count(), search(), sha256_file(), append_chat_message(), clean_latex_text(), clear_all_indexes(), clear_chat_history(), collect_all_tex_in_dir() (+40 more)

### Community 145 - "citations.ts"
Cohesion: 0.53
Nodes (3): evidenceRectsToPdfRects(), isEditorCitationStale(), tokenizeForStaleCheck()

### Community 146 - "AskScope"
Cohesion: 0.33
Nodes (4): AskScope, Paper, Project, IndexStatus

### Community 147 - "Capability"
Cohesion: 0.50
Nodes (4): Capability, Embeddings, Text, Vision

### Community 148 - "LeftSidebar.tsx"
Cohesion: 0.31
Nodes (8): LeftSidebar(), Outline(), OutlineItem(), OutlineNode, Size, TabBtn(), Thumb, Thumbnails()

### Community 149 - "ArchiveKind"
Cohesion: 0.67
Nodes (3): ArchiveKind, TarGz, Zip

### Community 150 - "Contract: M8, app icon, auto-updater, release CI (macOS and Windows)"
Cohesion: 0.50
Nodes (3): Contract: M8, app icon, auto-updater, release CI (macOS and Windows), Decisions (from the user), Updater key

### Community 152 - "HfAuthSource"
Cohesion: 0.50
Nodes (4): HfAuthSource, None, Saved, HfAuthStatus

## Knowledge Gaps
- **99 isolated node(s):** `prereviseresearch`, `Direct`, `Compressed`, `Free`, `Null` (+94 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 944 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AppResult` connect `assistant_commands.rs` to `propose`, `commands.rs`, `.ingest`, `annotations/mod.rs`, `AssistantRuntime`, `snapshot`, `bibparse.rs`, `status_with`, `Library`, `items.rs`, `tracker/mod.rs`, `snapshots.rs`, `AppResult`, `latexdiff.rs`, `pdf_embed.rs`, `figures.rs`, `github/mod.rs`, `hub.rs`, `service.rs`, `AppState`, `settings.rs`, `submission.rs`, `AppError`, `git_remote.rs`, `github_commands.rs`, `.get_project`, `download.rs`, `calibrate.rs`, `projects/mod.rs`, `provider.rs`, `hashmap`, `annotation_commands.rs`, `merge.rs`, `retrieve.rs`, `api_headers`, `download_file_inner`, `start_download`, `hf_auth.rs`, `render_response_letter`, `tex_cache.rs`, `sync_project_files`, `AppHandle`, `load_auth`, `super`?**
  _High betweenness centrality (0.148) - this node is a cross-community bridge._
- **Are the 75 inferred relationships involving `AppResult` (e.g. with `free_port()` and `parse_timings()`) actually correct?**
  _`AppResult` has 75 INFERRED edges - model-reasoned connections that need verification._
- **What connects `prereviseresearch`, `Direct`, `Compressed` to the rest of the system?**
  _99 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `commands.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.0996078431372549 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `package.json` to `version.test.ts`, `release-config.test.ts`, `graphLayout.test.ts`, `citations.ts`, `RelatedPapersTab.tsx`, `webrtcProvider.ts`, `tauri.mjs`, `geometry.ts`, `analysis.ts`, `mathPreview.ts`, `ItemTable.tsx`, `findReplace.ts`, `Workspace.tsx`, `commandPaletteLogic.ts`, `styleAudit.ts`, `PaperIntelligenceSection.tsx`, `historyTypes.ts`, `notifications.ts`, `SettingsPage.tsx`, `tracker/ui.tsx`, `diff.test.ts`, `useAssistantEvents.ts`, `errorMessage`, `Item`?**
  _High betweenness centrality (0.020) - this node is a cross-community bridge._
- **Should `Button` be split into smaller, more focused modules?**
  _Cohesion score 0.1484480431848853 - nodes in this community are weakly interconnected._
- **Why does `AppError` connect `AppError` to `commands.rs`, `.ingest`, `annotations/mod.rs`, `annotations/tests.rs`, `bibparse.rs`, `items.rs`, `tracker/mod.rs`, `snapshots.rs`, `AppResult`, `latexdiff.rs`, `pdf_embed.rs`, `github/mod.rs`, `hub.rs`, `AppState`, `settings.rs`, `submission.rs`, `git_remote.rs`, `github_commands.rs`, `download.rs`, `calibrate.rs`, `projects/mod.rs`, `annotation_commands.rs`, `merge.rs`, `download_file_inner`, `super`?**
  _High betweenness centrality (0.016) - this node is a cross-community bridge._