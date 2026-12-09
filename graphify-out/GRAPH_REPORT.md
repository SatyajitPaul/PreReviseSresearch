# Graph Report - PreReviseResearch  (2026-12-09)

## Corpus Check
- 224 files · ~252,358 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .toml 1, .css 1)

## Summary
- 3550 nodes · 10118 edges · 132 communities (125 shown, 7 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 371 edges (avg confidence: 0.79)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `c8a8ed2b`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- commands.rs
- .ingest
- TrackerBoard.tsx
- annotations/mod.rs
- logparse.rs
- ItemDetail.tsx
- annotations/tests.rs
- version.test.ts
- render_response_letter
- bibparse.rs
- bundle
- release-config.test.ts
- queries.ts
- types.ts
- setup
- updater.ts
- steps
- package.json
- dependencies
- assistant/tests.rs
- tracker/mod.rs
- snapshots.rs
- AppResult
- split.rs
- latexdiff.rs
- RelatedPapersTab.tsx
- pdf_embed.rs
- WebRtcYjsProvider
- fetch-tectonic.mjs
- ReaderPage.tsx
- compilerOptions
- tauri.mjs
- Editor.tsx
- Library
- ai_detector/mod.rs
- snapshot
- PreReviseResearch
- figures.rs
- github/mod.rs
- hub.rs
- env
- service.rs
- AppState
- PageView.tsx
- build
- with
- KnowledgeGraphPage.tsx
- webrtcProvider.ts
- analysis.ts
- templates.rs
- submission.rs
- git_remote.rs
- release.yml
- steps
- relations.rs
- github_commands.rs
- jobs
- create-release
- scripts
- mathPreview.ts
- .get_project
- compilerOptions
- download.rs
- metadata.rs
- default.json
- CollabSession
- prereviseresearch
- tauri.dev.conf.json
- projects/mod.rs
- check.mjs
- train_model.py
- AGENTS.md
- findReplace.ts
- super
- Workspace.tsx
- Snapshots.tsx
- App.tsx
- styleAudit.ts
- annotation_commands.rs
- merge.rs
- PreReviseResearch
- PaperIntelligenceSection.tsx
- NotesTab.tsx
- AppError
- api_headers
- react
- synctex.rs
- calibrate.rs
- compile.rs
- assistant_commands.rs
- MathParser
- settings.rs
- tex_cache.rs
- sync_project_files
- device.rs
- bibtex.rs
- set-version.mjs
- M10 Contract — Paper Intelligence (opt-in local assistant for papers and drafts)
- entitlements.ts
- commandPaletteLogic.ts
- Catalog
- setup.ts
- notifications.ts
- import_repo_impl
- M9 Contract — v0.1.6 Research Hub, Offline Hybrid AI Detector, Relations & Smart Editor
- import.rs
- types.rs
- support
- 16. Phase 1 frozen contract (2026-12-09)
- ModelPicker.tsx
- AssistantStatus
- GpuKind
- diff.test.ts
- estimate
- useAssistantEvents.ts
- AbstainReason
- QualityLabel
- parse
- AskScope
- AssistantState
- Contract: M7, submission and revision tracker
- CeilingProposal
- SafeModeReason
- diff_lines
- Contract: M8, app icon, auto-updater, release CI (macOS and Windows)
- JobPhase
- ref_node_path
- JobKind
- RemoveScope

## God Nodes (most connected - your core abstractions)
1. `AppResult` - 405 edges
2. `AppState` - 127 edges
3. `errorMessage()` - 105 edges
4. `Button` - 99 edges
5. `react` - 64 edges
6. `lucide-react` - 61 edges
7. `Workspace()` - 49 edges
8. `Input` - 47 edges
9. `clsx` - 46 edges
10. `AppError` - 42 edges

## Surprising Connections (you probably didn't know these)
- `8. Editor integration (drafts)` --references--> `formatLatexQuote()`  [INFERRED]
  docs/contracts/m10-paper-intelligence.md → src/features/write/quoteBridge.ts
- `Data model (backend)` --references--> `Item`  [INFERRED]
  docs/contracts/m4-reader.md → src/lib/types.ts
- `Settings` --references--> `Settings`  [INFERRED]
  docs/contracts/m10-paper-intelligence.md → src/lib/types.ts
- `Scope` --references--> `Problem`  [INFERRED]
  docs/contracts/m9-research-hub.md → src/lib/types.ts
- `10.1 In v1: "Coming soon" placeholders only` --references--> `HumanizeComingSoonButton()`  [INFERRED]
  docs/contracts/m10-paper-intelligence.md → src/components/AiDetectorPanel.tsx

## Import Cycles
- None detected.

## Communities (132 total, 7 thin omitted)

### Community 0 - "commands.rs"
Cohesion: 0.12
Nodes (36): add_by_identifier(), add_tag_to_items(), add_to_collection(), AddResult, AppState, attach_pdf(), bibtex_for_items(), check_library() (+28 more)

### Community 1 - ".ingest"
Cohesion: 0.17
Nodes (6): ImportSummary, Library, Collection, Library, Tag, tags_and_collections()

### Community 2 - "TrackerBoard.tsx"
Cohesion: 0.09
Nodes (45): Frontend (`src/**`), daysUntil(), DeadlineTone, deadlineTone(), formatDaysLeft(), formatPlainDate(), formatTimestamp(), parseLocalDate() (+37 more)

### Community 3 - "annotations/mod.rs"
Cohesion: 0.05
Nodes (57): ANN_COLS, Annotation, AnnotationInput, annotations_cascade_with_item(), check_color(), COLORS, create_normalises_and_orders(), fts_count() (+49 more)

### Community 4 - "logparse.rs"
Cohesion: 0.14
Nodes (30): AT_LINES, CMD_TOKEN_RE, collect_tex_files(), current_file(), enrich(), enrich_all(), ENV_MISMATCH_RE, find_symbol_in_tex() (+22 more)

### Community 5 - "ItemDetail.tsx"
Cohesion: 0.06
Nodes (68): @tauri-apps/api, Select(), Textarea, AddDialog(), addIdentifiers(), addManual(), pickPdfs(), QuickFill() (+60 more)

### Community 6 - "annotations/tests.rs"
Cohesion: 0.14
Nodes (46): annotation_and_note_text_is_searchable(), annotation_input_deserializes_with_default_quote_and_comment(), annotation_serializes_camel_case(), count(), create_and_list_round_trip_all_fields(), create_for_unknown_item_is_not_found(), create_rejects_page_zero_and_negative(), create_rejects_unknown_color() (+38 more)

### Community 7 - "version.test.ts"
Cohesion: 0.20
Nodes (12): Backend-dev: Rust, Tauri config, scripts, CI, Test-engineer: phase 1 tests, applyVersion(), computeVersion(), findTopLevelStringValue(), PLAIN_RE, replaceCargoVersion(), replaceJsonVersion() (+4 more)

### Community 8 - "render_response_letter"
Cohesion: 0.18
Nodes (17): c(), escapes_once(), latex_escape(), PREAMBLE, render_response_letter(), renders_groups_and_links(), write_atomic(), latex_escape_all_specials_single_pass() (+9 more)

### Community 9 - "bibparse.rs"
Cohesion: 0.17
Nodes (16): accent(), accent_arg(), BIB, BibEntry, decode_latex(), KNOWN, map_entry(), Mapped (+8 more)

### Community 10 - "bundle"
Cohesion: 0.05
Nodes (38): app, security, windows, enable, scope, build, beforeBuildCommand, beforeDevCommand (+30 more)

### Community 11 - "release-config.test.ts"
Cohesion: 0.27
Nodes (8): blockUnder(), indentOf(), listValue(), p(), readJson(), readText(), root, stepContaining()

### Community 12 - "queries.ts"
Cohesion: 0.06
Nodes (66): Kbd(), Props, flushPendingResponses(), pendingFlushes, BrainstormTab(), submitAdd(), brainstormToLatexOutline(), SECTIONS (+58 more)

### Community 13 - "types.ts"
Cohesion: 0.05
Nodes (63): buildTree(), FileTree(), iconFor(), Node, TinyBtn(), AbstainReason, AddResult, AiNgramHit (+55 more)

### Community 14 - "setup"
Cohesion: 0.11
Nodes (46): add_comments_accepts_an_empty_draft_and_letter_still_renders(), add_comments_appends_after_max_even_after_reorder_and_delete(), add_comments_appends_in_order_with_defaults(), cards_count_open_comments_of_latest_round_only(), cards_empty_library(), cards_follow_latest_round_after_deleting_it(), count(), date() (+38 more)

### Community 15 - "updater.ts"
Cohesion: 0.13
Nodes (22): @tauri-apps/plugin-updater@^2.14.1, @tauri-apps/plugin-updater, UpdateBanner(), onInstall(), AboutUpdates(), onCheck(), checkForUpdate(), clearDismissed() (+14 more)

### Community 16 - "steps"
Cohesion: 0.07
Nodes (30): name, runs-on, steps, concurrency, cancel-in-progress, group, name, runs-on (+22 more)

### Community 17 - "package.json"
Cohesion: 0.08
Nodes (30): description, devDependencies, tailwindcss@^4.0.0, @tauri-apps/cli@^2, @types/node@^20.11.0, @types/react@^19.1.8, @types/react-dom@^19.1.6, typescript@~5.8.3 (+22 more)

### Community 18 - "dependencies"
Cohesion: 0.07
Nodes (27): dependencies, clsx@^2.1.1, @codemirror/commands@^6.11.2, @codemirror/legacy-modes@^6.5.5, @codemirror/lint@^6.9.8, @codemirror/search@^6.7.3, @lezer/highlight@^1.2.5, lucide-react@^0.460.0 (+19 more)

### Community 19 - "assistant/tests.rs"
Cohesion: 0.05
Nodes (83): model_list(), plan(), bundled_catalog_default_embedder_and_roles(), bundled_catalog_ids_unique_and_one_recommended(), bundled_catalog_parses(), bundled_catalog_urls_sizes_and_hashes(), card(), cat() (+75 more)

### Community 20 - "tracker/mod.rs"
Cohesion: 0.09
Nodes (22): COMMENT_COLS, COMMENT_STATUSES, CommentDraft, DeadlineAlert, deadlines_window(), draft(), letter_compiles_from_subdir(), Library (+14 more)

### Community 21 - "snapshots.rs"
Cohesion: 0.08
Nodes (34): AUTHOR_EMAIL, AUTHOR_NAME, BRANCH, clear_stale_locks(), commit_tree(), concurrent_snapshots_all_succeed(), diff_snapshots(), DiffLine (+26 more)

### Community 22 - "AppResult"
Cohesion: 0.09
Nodes (45): AppResult, add_review_comments(), analyze_item_ai(), analyze_project_ai(), blocking(), create_brainstorm_item(), create_discussion(), create_project_task() (+37 more)

### Community 23 - "split.rs"
Cohesion: 0.09
Nodes (39): COMMENTS_LABEL_RE, d(), EDITOR_RE, finish(), Header, header(), Editor, Reviewer (+31 more)

### Community 24 - "latexdiff.rs"
Cohesion: 0.06
Nodes (57): ARG_PROTECTED_CMDS, build_revision_diff_pdf(), ChangeKind, Add, Del, coalesce_prose_hunks(), diff_latex_body(), diff_paragraph_hunk() (+49 more)

### Community 25 - "RelatedPapersTab.tsx"
Cohesion: 0.11
Nodes (32): writeText(), DEFAULT_MATRIX_COLUMNS, defaultLitMatrix(), exportMatrixToCsv(), exportMatrixToLatex(), LitMatrixState, loadLitMatrix(), MatrixColumn (+24 more)

### Community 26 - "pdf_embed.rs"
Cohesion: 0.06
Nodes (54): apply_decode_parms(), build_annotation_dict(), build_pdf15_objstm_xref_stream(), build_two_page_classic_pdf(), ByteFmtSink, color_to_rgb(), decode_stream_filter(), DictEntrySpan (+46 more)

### Community 28 - "fetch-tectonic.mjs"
Cohesion: 0.20
Nodes (7): archive, argTriple, isWin, outDir, outFile, root, tmp

### Community 29 - "ReaderPage.tsx"
Cohesion: 0.06
Nodes (52): Tauri commands (register in `src-tauri/src/lib.rs`), pdfjs-dist, AiDetectorPanel(), AiScoreBadge(), aiScoreTone(), HumanizeComingSoonButton(), LeftSidebar(), Outline() (+44 more)

### Community 30 - "compilerOptions"
Cohesion: 0.10
Nodes (20): compilerOptions, allowImportingTsExtensions, baseUrl, isolatedModules, jsx, lib, module, moduleResolution (+12 more)

### Community 31 - "tauri.mjs"
Cohesion: 0.18
Nodes (9): DEV_CONFIG_PATH, resolveTauriArgs(), root, binPath, cliPkg, cliPkgPath, forwarded, require (+1 more)

### Community 32 - "Editor.tsx"
Cohesion: 0.09
Nodes (29): @codemirror/autocomplete@^6.20.4, @codemirror/language@^6.13.1, @codemirror/view@^6.44.2, @replit/codemirror-vim@^6.4.0, @codemirror/autocomplete, @codemirror/language, @codemirror/view, @replit/codemirror-vim (+21 more)

### Community 33 - "Library"
Cohesion: 0.10
Nodes (14): migrations(), V1, V2, V3, V4, V5, DB_FILE, hostname() (+6 more)

### Community 34 - "ai_detector/mod.rs"
Cohesion: 0.08
Nodes (53): AI_DISCOURSE, AI_SAMPLE, AiFlaggedSpan, AiNgramHit, AiReport, AiSignalBreakdown, analyze_blocks(), analyze_plain_text() (+45 more)

### Community 35 - "snapshot"
Cohesion: 0.24
Nodes (17): git_snapshot_inline_diff_round_trip(), open_repo(), snapshot(), diff_against_working_files_includes_untracked_and_skips_build(), diff_between_two_snapshots(), find(), list_snapshots_caps_at_200(), list_snapshots_without_repo_is_empty() (+9 more)

### Community 36 - "PreReviseResearch"
Cohesion: 0.25
Nodes (7): Architecture, Commands (this machine), Conventions, graphify, Learned rules, PreReviseResearch, Team workflow (use for every feature-sized task)

### Community 37 - "figures.rs"
Cohesion: 0.25
Nodes (12): exists_with_any_ext(), EXTS, finds_missing_and_respects_graphicspath(), GRAPHICSPATH_RE, INCLUDE_RE, INNER_RE, MissingFigure, placeholder_pdf() (+4 more)

### Community 38 - "github/mod.rs"
Cohesion: 0.08
Nodes (36): github_sign_out(), auth_path(), auth_path_isolates_dev_and_test_from_prod(), auth_status(), BLOB_FETCH_BATCH, commit_message_formats_co_authors_cleanly(), effective_client_id(), fetch_authenticated_user() (+28 more)

### Community 39 - "hub.rs"
Cohesion: 0.08
Nodes (19): AutoCheck, BRAINSTORM_SECTIONS, BRAINSTORM_STATUSES, BrainstormItem, build_readiness(), crud_roundtrip_for_notes_brainstorm_discussions_and_tasks(), DISCUSSION_KINDS, DiscussionEntry (+11 more)

### Community 40 - "env"
Cohesion: 0.12
Nodes (16): GITHUB_TOKEN, PRR_GITHUB_CLIENT_ID, RELEASE_ID, RUN_NUMBER, SECRET_APPLE_CERTIFICATE, SECRET_APPLE_CERTIFICATE_PASSWORD, SECRET_APPLE_ID, SECRET_APPLE_PASSWORD (+8 more)

### Community 41 - "service.rs"
Cohesion: 0.07
Nodes (49): is_installed(), load_bundled(), data_dir(), dir_size(), models_dir(), runtime_dir(), ActiveJob, apply_enable() (+41 more)

### Community 42 - "AppState"
Cohesion: 0.08
Nodes (32): compile_project(), CompileLine, CompileResponse, create_project(), create_project_entry(), delete_project(), delete_project_entry(), export_submission_package() (+24 more)

### Community 43 - "PageView.tsx"
Cohesion: 0.05
Nodes (64): 7. Reader integration (papers), Contract: M4, built-in PDF reader with highlights and notes, Data model (backend), Frontend geometry helpers: `src/features/reader/geometry.ts`, Markdown export format (exact), Reader UI (frontend), Rust module `src-tauri/src/annotations/mod.rs`, findInPdf() (+56 more)

### Community 44 - "build"
Cohesion: 0.17
Nodes (12): env, name, needs, runs-on, strategy, VERSION, platform, target (+4 more)

### Community 45 - "with"
Cohesion: 0.17
Nodes (12): with, args, cache, fetch-depth, includeUpdaterJson, key, node-version, releaseId (+4 more)

### Community 46 - "KnowledgeGraphPage.tsx"
Cohesion: 0.10
Nodes (36): buildKnowledgeGraph(), CANVAS_HEIGHT, CANVAS_WIDTH, clamp(), collectionNodeId(), deterministicHash(), filterGraph(), FilterGraphResult (+28 more)

### Community 47 - "webrtcProvider.ts"
Cohesion: 0.11
Nodes (26): y-protocols@^1.0.7, yjs@^13.6.33, y-protocols, yjs, PEER_COLORS, makeSession(), BroadcastEnvelope, ByteReader (+18 more)

### Community 48 - "analysis.ts"
Cohesion: 0.33
Nodes (9): balanced(), cleanTitle(), labels(), LEVELS, outline(), OutlineEntry, stripComment(), DOC (+1 more)

### Community 49 - "templates.rs"
Cohesion: 0.24
Nodes (10): ACM, ARTICLE, ELSEVIER, find(), IEEE, LNCS, render(), Template (+2 more)

### Community 50 - "submission.rs"
Cohesion: 0.08
Nodes (41): ACK_RE, AFFILIATION_CMD_RE, anonymize_latex_authors(), anonymizes_authors_and_affiliations_with_nested_braces(), AUTHOR_CMD_RE, collect_project_files(), comment_out_span(), crc32_ieee() (+33 more)

### Community 51 - "git_remote.rs"
Cohesion: 0.23
Nodes (26): bare_remote_configure_push_pull_round_trip(), base64_encode(), base64_encodes_rfc4648_vectors(), CmdOutput, configure_remote(), current_branch(), ensure_git_identity(), ensure_gitignore() (+18 more)

### Community 52 - "release.yml"
Cohesion: 0.22
Nodes (8): concurrency, name, on, push, workflow_dispatch, permissions, contents, branches

### Community 53 - "steps"
Cohesion: 0.31
Nodes (9): steps, steps, steps, id, if, name, run, shell (+1 more)

### Community 54 - "relations.rs"
Cohesion: 0.18
Nodes (10): CiteOccurrence, ItemProjectLink, ItemUsageSummary, Library, manual_links_for_project(), ProjectPaperLink, ProjectPapersReport, scan_project_citations() (+2 more)

### Community 55 - "github_commands.rs"
Cohesion: 0.11
Nodes (20): github_accept_and_import_invitation(), github_auth_status(), github_diff_commits(), github_generate_revision_diff_pdf(), github_import_repo(), github_invite_collaborator(), github_list_collaborators(), github_list_commits() (+12 more)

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
Cohesion: 0.18
Nodes (15): vitest, BLACKBOARD_BOLD, findMathAtOffset(), findUnescapedDelimiter(), GREEK_LETTERS, IGNORED_NO_ARG_COMMANDS, isEscaped(), latexMathHoverExtension() (+7 more)

### Community 60 - ".get_project"
Cohesion: 0.23
Nodes (10): FileEntry, Library, overleaf_style_bibliography(), Project, project_lifecycle_and_bibliography(), rel_path(), row(), safe_join() (+2 more)

### Community 61 - "compilerOptions"
Cohesion: 0.25
Nodes (7): compilerOptions, allowSyntheticDefaultImports, composite, module, moduleResolution, skipLibCheck, include

### Community 62 - "download.rs"
Cohesion: 0.07
Nodes (54): client(), content_range_parsing(), content_range_start(), download_file(), downloads_full_resumes_and_restarts(), extract(), extracts_tar_gz_with_symlink_and_sets_exec_bit(), file_label() (+46 more)

### Community 63 - "metadata.rs"
Cohesion: 0.34
Nodes (11): arxiv_parsing(), client(), crossref_parsing(), fetch(), fetch_arxiv(), fetch_crossref(), first_str(), parse_arxiv() (+3 more)

### Community 64 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 65 - "CollabSession"
Cohesion: 0.10
Nodes (14): @codemirror/state@^6.7.6, y-codemirror.next@^0.3.6, @codemirror/state, y-codemirror.next, AwarenessUserState, cleanLogin(), CollabSession, CollabSessionOptions (+6 more)

### Community 70 - "tauri.dev.conf.json"
Cohesion: 0.33
Nodes (5): app, windows, identifier, productName, $schema

### Community 71 - "projects/mod.rs"
Cohesion: 0.15
Nodes (14): bibliography_files(), BIBLIOGRAPHY_RE, BibSync, cite_keys(), CITE_RE, COLS, COMMENT_RE, finds_bibliography_files() (+6 more)

### Community 72 - "check.mjs"
Cohesion: 0.22
Nodes (3): args, ROOT, TAURI_DIR

### Community 73 - "train_model.py"
Cohesion: 0.06
Nodes (48): build_corpus(), fill(), gen_ai_claude(), gen_ai_gemini(), gen_ai_gpt4(), gen_ai_llama(), gen_ai_subtle_rewrite(), gen_human_clinical_bio() (+40 more)

### Community 75 - "findReplace.ts"
Cohesion: 0.24
Nodes (14): EditorHandle, applyPreserveCase(), buildFindRegex(), escapeRegex(), findMatchesInText(), FindOptions, latexCommentStart(), ProjectSearchHit (+6 more)

### Community 76 - "super"
Cohesion: 0.09
Nodes (23): floor_half(), propose(), safe_defaults(), validate_within(), BYTES_PER_GB, DISK_BYTES_PER_GB, fmt_num(), fmt_num_drops_trailing_zero() (+15 more)

### Community 77 - "Workspace.tsx"
Cohesion: 0.07
Nodes (51): zustand, AutoSyncOutcome, formatLeaveLiveToast(), formatSnapshotToast(), syncSnapshotToGitHubIfConnected(), { githubAuthStatus, githubSyncProject }, CitePicker(), buildFtsClaimQuery() (+43 more)

### Community 78 - "Snapshots.tsx"
Cohesion: 0.11
Nodes (29): ComingSoon(), EmptyState(), formatShortRelative(), HistoryFilter, HistorySource, initialsFor(), mergeHistory(), MONTHS (+21 more)

### Community 79 - "App.tsx"
Cohesion: 0.10
Nodes (32): react-router-dom, @tanstack/react-query, App(), CATEGORY_ORDER, CommandPalette(), KnowledgeGraphPage, Lazy(), ProjectTracker (+24 more)

### Community 80 - "styleAudit.ts"
Cohesion: 0.19
Nodes (13): auditLatexStyle(), buildLineStarts(), buildMaskedProse(), collectDefinedAcronyms(), COMMON_ACRONYMS, HYPHEN_PAIRS, matchCase(), offsetToLine() (+5 more)

### Community 81 - "annotation_commands.rs"
Cohesion: 0.29
Nodes (9): create_annotation(), delete_annotation(), export_annotated_pdf(), export_annotations_markdown(), get_item_note(), list_annotations(), save_item_note(), set_last_page() (+1 more)

### Community 82 - "merge.rs"
Cohesion: 0.10
Nodes (32): B64_ALPHABET, base64_decode(), base64_encode(), base64_roundtrip_and_multiline_decode(), compute_hunks(), decode_b64_byte(), detect_main_tex(), detect_main_tex_follows_priority_order() (+24 more)

### Community 83 - "PreReviseResearch"
Cohesion: 0.06
Nodes (33): Adding code signing later, How a release happens, Installing an unsigned build for the first time, One-time setup, Releasing PreReviseResearch, 1. Status at a glance, 2. Open item: finish the first release (do this before M7), 3. M7: submission and revision tracker (next feature, team job) (+25 more)

### Community 84 - "PaperIntelligenceSection.tsx"
Cohesion: 0.14
Nodes (29): CEILING_MODES, CeilingPicker(), MODE_META, modeLabel(), ceilingSummary(), formatGb(), wizardStepFor(), AnalyzeStep() (+21 more)

### Community 85 - "NotesTab.tsx"
Cohesion: 0.24
Nodes (15): ChecklistTab(), addCustom(), seedStandard(), STANDARD_SUBMISSION_CHECKS, NOTE_TEMPLATES, NotesTab(), addTodo(), StatCard() (+7 more)

### Community 86 - "AppError"
Cohesion: 0.13
Nodes (11): join_err(), AppError, Db, Git, Http, Io, Json, Migration (+3 more)

### Community 87 - "api_headers"
Cohesion: 0.24
Nodes (26): github_publish_project(), accept_invitation(), api_headers(), check_github_response(), CommitHeadInfo, create_blob(), create_repo(), download_tree_blobs() (+18 more)

### Community 88 - "react"
Cohesion: 0.10
Nodes (60): clsx, lucide-react, react, @tauri-apps/plugin-dialog, @tauri-apps/plugin-opener, Kind, Toast, toast (+52 more)

### Community 89 - "synctex.rs"
Cohesion: 0.20
Nodes (7): forward_and_inverse(), Node, parse_nums(), PdfLocation, SAMPLE, SourceLocation, SyncTex

### Community 90 - "calibrate.rs"
Cohesion: 0.12
Nodes (15): api_keys_differ_and_ports_are_free(), cancelled(), COMPLETION_TIMEOUT, free_port(), HEALTH_TIMEOUT, kill_slot(), Measurement, N_PREDICT (+7 more)

### Community 91 - "compile.rs"
Cohesion: 0.17
Nodes (7): tectonic_available(), compile(), CompileResult, EXE, project_file_mapper(), tectonic_path(), which()

### Community 92 - "assistant_commands.rs"
Cohesion: 0.16
Nodes (13): assistant_calibrate(), assistant_cancel_job(), assistant_disable(), assistant_download_model(), assistant_enable(), assistant_get_status(), assistant_list_models(), assistant_profile_device() (+5 more)

### Community 93 - "MathParser"
Cohesion: 0.40
Nodes (3): escapeHtml(), MathParser, renderLatexMathHtml()

### Community 94 - "settings.rs"
Cohesion: 0.13
Nodes (15): run(), check_not_in_production_libraries(), DEV_DIR_NAME, guard_not_production_library(), is_same_or_nested(), load_from(), normalize_for_compare(), path() (+7 more)

### Community 95 - "tex_cache.rs"
Cohesion: 0.14
Nodes (10): cache_status(), cache_status_returns_sane_metadata(), computes_recursive_cache_dir_size_and_file_count(), dir_stats(), TempDirGuard, TexCacheStatus, TexCacheWarmResult, warm_offline_cache() (+2 more)

### Community 96 - "sync_project_files"
Cohesion: 0.36
Nodes (8): is_binary(), build_sync_conflict(), combine_both_versions(), ConflictResolution, display_conflict_side(), GitHubSyncResult, sync_project_files(), SyncConflict

### Community 97 - "device.rs"
Cohesion: 0.17
Nodes (17): classifies_gpu_names(), classify_gpu_name(), device_class(), fingerprint_hash(), free_disk_bytes(), hardware_downgraded(), has_avx2(), on_battery() (+9 more)

### Community 98 - "bibtex.rs"
Cohesion: 0.33
Nodes (7): authors_field(), BibOptions, escape(), item_to_bibtex(), items_to_bibtex(), protect_title(), serializes_article()

### Community 99 - "set-version.mjs"
Cohesion: 0.29
Nodes (3): args, paths, root

### Community 100 - "M10 Contract — Paper Intelligence (opt-in local assistant for papers and drafts)"
Cohesion: 0.09
Nodes (21): 10.1 In v1: "Coming soon" placeholders only, 10.2 When Pro is built, 10. Pro cloud (Phase 6, later), 11. Data and storage, 12. Commands, events and types (proposed), 13. Delivery phases and acceptance, 14. Quality gates and testing, 15. Risks and open items (+13 more)

### Community 101 - "entitlements.ts"
Cohesion: 0.25
Nodes (11): LiveCollabBar(), peerInitials(), peerTooltip(), FeatureAccess, getActivePlanTier(), getCollabSignalingUrl(), getFeatureAccess(), isPlanTier() (+3 more)

### Community 102 - "commandPaletteLogic.ts"
Cohesion: 0.36
Nodes (6): CommandCategory, CommandEntry, filterCommands(), isSubsequence(), scoreCommand(), SAMPLE

### Community 103 - "Catalog"
Cohesion: 0.14
Nodes (20): runtime_for(), env_override(), installed_server_path(), server_args(), SERVER_EXE, server_path(), install_runtime(), platform_runtime() (+12 more)

### Community 104 - "setup.ts"
Cohesion: 0.17
Nodes (16): formatEta(), INITIAL_WIZARD, LABELS, modeAllowed(), progressPercent(), calibration(), ceiling(), readyStatus() (+8 more)

### Community 105 - "notifications.ts"
Cohesion: 0.21
Nodes (13): @tauri-apps/plugin-notification@^2.8.1, @tauri-apps/plugin-notification, checkOnce(), loadStore(), notificationKey(), notificationText(), NOTIFY_AT, pickNotifications() (+5 more)

### Community 106 - "import_repo_impl"
Cohesion: 0.16
Nodes (14): import_repo_impl(), diff_commits(), extract_tex_title(), extract_tex_title_reads_simple_title(), fetch_tree_files(), generate_revision_diff_pdf(), is_ignored_rel_path(), optional_token() (+6 more)

### Community 107 - "M9 Contract — v0.1.6 Research Hub, Offline Hybrid AI Detector, Relations & Smart Editor"
Cohesion: 0.50
Nodes (3): M9 Contract — v0.1.6 Research Hub, Offline Hybrid AI Detector, Relations & Smart Editor, Migration V4 (append-only), Scope

### Community 108 - "import.rs"
Cohesion: 0.18
Nodes (10): default_zotero_path(), csl_json_import(), csl_to_incoming(), default_zotero_sqlite(), Incoming, line_value(), read_zotero(), tempfile_path() (+2 more)

### Community 109 - "types.rs"
Cohesion: 0.19
Nodes (14): Capability, Embeddings, Text, Vision, CatalogFile, ConfidenceThresholds, ModelCard, ModelList (+6 more)

### Community 110 - "support"
Cohesion: 0.26
Nodes (9): BUNDLED, missing_bytes(), next_smaller_supported(), range_for(), support(), support_installed(), CatalogModel, SpeedEstimates (+1 more)

### Community 111 - "16. Phase 1 frozen contract (2026-12-09)"
Cohesion: 0.18
Nodes (13): 16.1 Phase 0 spike results, 16.3 Frontend, 16.4 Tests (owned by test-engineer), 16.5 Changes after Phase 1 verification (2026-12-09), 16. Phase 1 frozen contract (2026-12-09), 2.1 Pro-readiness seams (built in v1, used by Pro later), 2. Architecture, AskCloudComingSoonButton() (+5 more)

### Community 112 - "ModelPicker.tsx"
Cohesion: 0.31
Nodes (12): ExtLink(), indexText(), initialModelId(), ModelCardView, ModelPicker(), openExternal(), speedText(), formatBytes() (+4 more)

### Community 113 - "AssistantStatus"
Cohesion: 0.19
Nodes (13): AssistantStatus, Calibration, CalibrationResult, Ceiling, CeilingMode, Balanced, Eco, Performance (+5 more)

### Community 114 - "GpuKind"
Cohesion: 0.15
Nodes (13): DeviceClass, AppleSilicon, Unsupported, WindowsCpu, WindowsGpu, DeviceProfile, GpuInfo, GpuKind (+5 more)

### Community 115 - "diff.test.ts"
Cohesion: 0.23
Nodes (6): empty(), SideCell, SideRow, EMPTY, toSideBySide(), DiffLine

### Community 116 - "estimate"
Cohesion: 0.25
Nodes (8): estimate(), label_for(), qi(), quality_benchmark_basis_when_score_present(), quality_size_only_thresholds_and_boundaries(), quality_unknown_quant_uses_0_9(), QualityInputs, QualityRubric

### Community 117 - "useAssistantEvents.ts"
Cohesion: 0.33
Nodes (8): smoothSpeed(), SPEED_ALPHA, SpeedSample, AssistantEvents, AssistantEventsState, useAssistantEvents(), ASSISTANT_EVENTS, JobProgress

### Community 118 - "AbstainReason"
Cohesion: 0.20
Nodes (10): AbstainReason, ConflictingEvidence, FigureUnreadable, LowConfidence, NotInDocument, AnswerResult, Claim, ProviderKind (+2 more)

### Community 119 - "QualityLabel"
Cohesion: 0.20
Nodes (10): BenchmarkSource, QualityBasis, Benchmarks, SizeOnly, QualityEstimate, QualityLabel, Basic, Best (+2 more)

### Community 120 - "parse"
Cohesion: 0.53
Nodes (3): month_macro(), parse(), Parser<'a>

### Community 121 - "AskScope"
Cohesion: 0.22
Nodes (9): AnswerRequest, AskScope, Paper, Project, Evidence, EvidenceKind, Figure, Sentence (+1 more)

### Community 122 - "AssistantState"
Cohesion: 0.22
Nodes (9): AssistantState, Calibrating, Downloading, Error, NeedsSetup, Off, Paused, Ready (+1 more)

### Community 123 - "Contract: M7, submission and revision tracker"
Cohesion: 0.25
Nodes (7): Contract: M7, submission and revision tracker, IPC commands (`src-tauri/src/tracker_commands.rs`, registered in `lib.rs`), Rust module `src-tauri/src/tracker/mod.rs`, Tests (test engineer), `tracker/letter.rs`, `tracker/snapshots.rs` (git2, one repo per project dir), `tracker/split.rs`: pure, no DB

### Community 124 - "CeilingProposal"
Cohesion: 0.33
Nodes (6): 16.2 Commands (all `async`; never hold the library mutex; none needs a library open), AssistantStatus, CalibrationResult, CeilingProposal, DeviceProfile, ModelList

### Community 125 - "SafeModeReason"
Cohesion: 0.33
Nodes (6): SafeModeReason, DeviceBelowMinimum, HardwareChanged, ModelExceedsCeiling, RepeatedFailures, UnsupportedPlatform

### Community 126 - "diff_lines"
Cohesion: 0.80
Nodes (6): diff_lines(), LineOp, Delete, Equal, Insert, myers_diff_lines()

### Community 127 - "Contract: M8, app icon, auto-updater, release CI (macOS and Windows)"
Cohesion: 0.40
Nodes (4): Contract: M8, app icon, auto-updater, release CI (macOS and Windows), Decisions (from the user), Frontend-dev: icon and update UI, Updater key

### Community 128 - "JobPhase"
Cohesion: 0.40
Nodes (5): JobPhase, Cancelled, Done, Error, Running

### Community 130 - "JobKind"
Cohesion: 0.50
Nodes (4): JobKind, Calibrate, Download, Index

### Community 131 - "RemoveScope"
Cohesion: 0.50
Nodes (4): RemoveScope, All, Index, Models

## Knowledge Gaps
- **91 isolated node(s):** `prereviseresearch`, `Direct`, `Compressed`, `Free`, `Null` (+86 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 818 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AppResult` connect `AppResult` to `commands.rs`, `.ingest`, `annotations/mod.rs`, `render_response_letter`, `tracker/mod.rs`, `snapshots.rs`, `latexdiff.rs`, `pdf_embed.rs`, `Library`, `snapshot`, `figures.rs`, `github/mod.rs`, `hub.rs`, `service.rs`, `AppState`, `submission.rs`, `git_remote.rs`, `relations.rs`, `github_commands.rs`, `.get_project`, `download.rs`, `metadata.rs`, `projects/mod.rs`, `super`, `annotation_commands.rs`, `merge.rs`, `AppError`, `api_headers`, `synctex.rs`, `calibrate.rs`, `compile.rs`, `assistant_commands.rs`, `settings.rs`, `tex_cache.rs`, `sync_project_files`, `bibtex.rs`, `Catalog`, `import_repo_impl`, `import.rs`?**
  _High betweenness centrality (0.123) - this node is a cross-community bridge._
- **Are the 33 inferred relationships involving `AppResult` (e.g. with `free_port()` and `parse_timings()`) actually correct?**
  _`AppResult` has 33 INFERRED edges - model-reasoned connections that need verification._
- **What connects `prereviseresearch`, `Direct`, `Compressed` to the rest of the system?**
  _91 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `commands.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.12470588235294118 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `mathPreview.ts` to `TrackerBoard.tsx`, `ItemDetail.tsx`, `version.test.ts`, `release-config.test.ts`, `package.json`, `RelatedPapersTab.tsx`, `ReaderPage.tsx`, `tauri.mjs`, `PageView.tsx`, `KnowledgeGraphPage.tsx`, `webrtcProvider.ts`, `analysis.ts`, `findReplace.ts`, `Workspace.tsx`, `Snapshots.tsx`, `styleAudit.ts`, `entitlements.ts`, `commandPaletteLogic.ts`, `setup.ts`, `notifications.ts`, `diff.test.ts`, `useAssistantEvents.ts`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Should `TrackerBoard.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.09361393323657474 - nodes in this community are weakly interconnected._
- **Why does `AppError` connect `AppError` to `commands.rs`, `annotations/mod.rs`, `annotations/tests.rs`, `tracker/mod.rs`, `snapshots.rs`, `AppResult`, `latexdiff.rs`, `pdf_embed.rs`, `Library`, `github/mod.rs`, `hub.rs`, `AppState`, `submission.rs`, `git_remote.rs`, `relations.rs`, `github_commands.rs`, `download.rs`, `metadata.rs`, `projects/mod.rs`, `super`, `annotation_commands.rs`, `merge.rs`, `synctex.rs`, `calibrate.rs`, `compile.rs`, `settings.rs`, `import.rs`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._