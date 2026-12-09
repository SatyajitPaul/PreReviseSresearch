# Graph Report - PreReviseSresearch  (2026-12-09)

## Corpus Check
- 224 files · ~256,660 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .toml 1, .css 1)

## Summary
- 3586 nodes · 9795 edges · 141 communities (133 shown, 8 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 203 edges (avg confidence: 0.75)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `2aa4d761`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- commands.rs
- .ingest
- NotesTab.tsx
- annotations/mod.rs
- logparse.rs
- ItemDetail.tsx
- annotations/tests.rs
- version.test.ts
- tracker/tests.rs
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
- snapshot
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
- DeviceClass
- prereviseresearch
- tauri.dev.conf.json
- projects/mod.rs
- check.mjs
- train_model.py
- AGENTS.md
- findReplace.ts
- assistant/mod.rs
- Workspace.tsx
- Snapshots.tsx
- App.tsx
- styleAudit.ts
- annotation_commands.rs
- merge.rs
- PreReviseResearch
- PaperIntelligenceSection.tsx
- assistant/tests.rs
- AppError
- api_headers
- errorMessage
- items.rs
- synctex.rs
- setup.ts
- assistant_commands.rs
- MathParser
- ids.rs
- tex_cache.rs
- sync_project_files
- device.rs
- bibtex.rs
- set-version.mjs
- M10 Contract — Paper Intelligence (opt-in local assistant for papers and drafts)
- super
- commandPaletteLogic.ts
- runtime.rs
- compile.rs
- tracker/ui.tsx
- profile
- ModelPicker.tsx
- load_auth
- types.rs
- support
- 16. Phase 1 frozen contract (2026-12-09)
- stub_server
- restore_snapshot
- PageView.tsx
- diff.test.ts
- geometry.test.ts
- useAssistantEvents.ts
- AbstainReason
- QualityLabel
- write_tar_gz
- usePdfDocument.ts
- AssistantState
- completions.ts
- LeftSidebar.tsx
- AssistantStatus
- Item
- path
- propose
- assert_ceiling
- CeilingMode
- RemoveScope
- find.ts
- Library
- Contract: M4, built-in PDF reader with highlights and notes
- selection.ts
- ids
- fp
- estimate
- Capability
- M9 Contract — v0.1.6 Research Hub, Offline Hybrid AI Detector, Relations & Smart Editor

## God Nodes (most connected - your core abstractions)
1. `AppResult` - 405 edges
2. `AppState` - 127 edges
3. `errorMessage()` - 105 edges
4. `Button` - 99 edges
5. `react` - 64 edges
6. `lucide-react` - 61 edges
7. `Workspace()` - 51 edges
8. `Input` - 47 edges
9. `clsx` - 46 edges
10. `AppError` - 42 edges

## Surprising Connections (you probably didn't know these)
- `Scope` --references--> `PdfPreview()`  [INFERRED]
  docs/ROADMAP.md → src/features/write/PdfPreview.tsx
- `4. Backlog (smaller items, roughly by value)` --references--> `Workspace()`  [INFERRED]
  docs/ROADMAP.md → src/features/write/Workspace.tsx
- `8. Editor integration (drafts)` --references--> `formatLatexQuote()`  [INFERRED]
  docs/contracts/m10-paper-intelligence.md → src/features/write/quoteBridge.ts
- `Data model (backend)` --references--> `Item`  [INFERRED]
  docs/contracts/m4-reader.md → src/lib/types.ts
- `Already in place (reuse it)` --references--> `ComingSoon()`  [INFERRED]
  docs/ROADMAP.md → src/app/ComingSoon.tsx

## Import Cycles
- None detected.

## Communities (141 total, 8 thin omitted)

### Community 0 - "commands.rs"
Cohesion: 0.12
Nodes (36): add_by_identifier(), add_tag_to_items(), add_to_collection(), AddResult, AppState, attach_pdf(), bibtex_for_items(), check_library() (+28 more)

### Community 1 - ".ingest"
Cohesion: 0.10
Nodes (14): bibtex_import_with_pdf_and_dedupe(), csl_json_import(), csl_to_incoming(), ImportSummary, Incoming, Library, line_value(), read_zotero() (+6 more)

### Community 2 - "NotesTab.tsx"
Cohesion: 0.15
Nodes (22): LiveCollabBar(), LiveCollabBarProps, peerInitials(), peerTooltip(), Props, ChecklistTab(), addCustom(), seedStandard() (+14 more)

### Community 3 - "annotations/mod.rs"
Cohesion: 0.13
Nodes (27): ANN_COLS, Annotation, AnnotationInput, annotations_cascade_with_item(), check_color(), COLORS, create_normalises_and_orders(), fts_count() (+19 more)

### Community 4 - "logparse.rs"
Cohesion: 0.14
Nodes (30): AT_LINES, CMD_TOKEN_RE, collect_tex_files(), current_file(), enrich(), enrich_all(), ENV_MISMATCH_RE, find_symbol_in_tex() (+22 more)

### Community 5 - "ItemDetail.tsx"
Cohesion: 0.05
Nodes (81): zustand@^5.0.2, @tauri-apps/api, @tauri-apps/plugin-dialog, zustand, Kind, Toast, toast, Select() (+73 more)

### Community 6 - "annotations/tests.rs"
Cohesion: 0.14
Nodes (43): annotation_and_note_text_is_searchable(), annotation_serializes_camel_case(), create_and_list_round_trip_all_fields(), create_for_unknown_item_is_not_found(), create_rejects_page_zero_and_negative(), create_rejects_unknown_color(), create_rejects_unknown_kind(), delete_removes_annotation_and_unknown_id_is_not_found() (+35 more)

### Community 7 - "version.test.ts"
Cohesion: 0.20
Nodes (13): Backend-dev: Rust, Tauri config, scripts, CI, Contract: M8, app icon, auto-updater, release CI (macOS and Windows), Decisions (from the user), Test-engineer: phase 1 tests, Updater key, applyVersion(), computeVersion(), findTopLevelStringValue() (+5 more)

### Community 8 - "tracker/tests.rs"
Cohesion: 0.08
Nodes (12): latex_escape(), render_response_letter(), letter_comment_block_shape(), letter_escapes_reviewer_and_text_but_not_response(), letter_groups_reviewers_in_first_appearance_order(), LETTER_HEAD, letter_header_omits_empty_venue(), letter_header_with_venue() (+4 more)

### Community 9 - "bibparse.rs"
Cohesion: 0.15
Nodes (16): accent(), accent_arg(), BIB, BibEntry, decode_latex(), KNOWN, map_entry(), Mapped (+8 more)

### Community 10 - "bundle"
Cohesion: 0.05
Nodes (38): app, security, windows, enable, scope, build, beforeBuildCommand, beforeDevCommand (+30 more)

### Community 11 - "release-config.test.ts"
Cohesion: 0.27
Nodes (8): blockUnder(), indentOf(), listValue(), p(), readJson(), readText(), root, stepContaining()

### Community 12 - "queries.ts"
Cohesion: 0.05
Nodes (76): Kbd(), Textarea, flushPendingResponses(), pendingFlushes, BrainstormTab(), submitAdd(), brainstormToLatexOutline(), SECTIONS (+68 more)

### Community 13 - "types.ts"
Cohesion: 0.04
Nodes (70): 16.2 Commands (all `async`; never hold the library mutex; none needs a library open), Props, buildTree(), FileTree(), iconFor(), Node, TinyBtn(), formatKb() (+62 more)

### Community 14 - "setup"
Cohesion: 0.11
Nodes (38): add_comments_accepts_an_empty_draft_and_letter_still_renders(), add_comments_appends_after_max_even_after_reorder_and_delete(), add_comments_appends_in_order_with_defaults(), cards_count_open_comments_of_latest_round_only(), cards_empty_library(), cards_follow_latest_round_after_deleting_it(), d(), delete_comment_removes_only_that_comment() (+30 more)

### Community 15 - "updater.ts"
Cohesion: 0.11
Nodes (22): @tauri-apps/plugin-process@^2.4.0, @tauri-apps/plugin-updater@^2.14.1, @tauri-apps/plugin-process, @tauri-apps/plugin-updater, UpdateBanner(), onInstall(), onCheck(), checkForUpdate() (+14 more)

### Community 16 - "steps"
Cohesion: 0.07
Nodes (30): name, runs-on, steps, concurrency, cancel-in-progress, group, name, runs-on (+22 more)

### Community 17 - "package.json"
Cohesion: 0.08
Nodes (31): description, devDependencies, tailwindcss@^4.0.0, @tailwindcss/vite@^4.0.0, @tauri-apps/cli@^2, @types/node@^20.11.0, @types/react@^19.1.8, @types/react-dom@^19.1.6 (+23 more)

### Community 18 - "dependencies"
Cohesion: 0.07
Nodes (29): dependencies, clsx@^2.1.1, @codemirror/commands@^6.11.2, @codemirror/language@^6.13.1, @codemirror/lint@^6.9.8, @codemirror/search@^6.7.3, @codemirror/state@^6.7.6, @codemirror/view@^6.44.2 (+21 more)

### Community 19 - "cat"
Cohesion: 0.10
Nodes (43): bundled_catalog_default_embedder_and_roles(), bundled_catalog_ids_unique_and_one_recommended(), bundled_catalog_parses(), bundled_catalog_urls_sizes_and_hashes(), cat(), ceil(), files_of(), fingerprint_hash_is_stable_hex_and_matches_formula() (+35 more)

### Community 20 - "tracker/mod.rs"
Cohesion: 0.08
Nodes (21): COMMENT_COLS, COMMENT_STATUSES, CommentDraft, DeadlineAlert, deadlines_window(), draft(), letter_compiles_from_subdir(), Library (+13 more)

### Community 21 - "snapshots.rs"
Cohesion: 0.08
Nodes (18): AUTHOR_EMAIL, AUTHOR_NAME, BRANCH, clear_stale_locks(), concurrent_snapshots_all_succeed(), diff_snapshots(), DiffLine, EXCLUDE_RULES (+10 more)

### Community 22 - "AppResult"
Cohesion: 0.09
Nodes (43): AppResult, add_review_comments(), analyze_item_ai(), analyze_project_ai(), blocking(), create_brainstorm_item(), create_discussion(), create_project_task() (+35 more)

### Community 23 - "split.rs"
Cohesion: 0.13
Nodes (21): COMMENTS_LABEL_RE, d(), EDITOR_RE, finish(), Header, header(), Editor, Reviewer (+13 more)

### Community 24 - "latexdiff.rs"
Cohesion: 0.06
Nodes (58): ARG_PROTECTED_CMDS, build_revision_diff_pdf(), ChangeKind, Add, Del, coalesce_prose_hunks(), diff_latex_body(), diff_paragraph_hunk() (+50 more)

### Community 25 - "RelatedPapersTab.tsx"
Cohesion: 0.08
Nodes (43): Frontend-dev: icon and update UI, writeText(), Props, AnnotationCard, AnnotationList(), KIND_ICON, NotesEditor(), RightSidebar() (+35 more)

### Community 26 - "pdf_embed.rs"
Cohesion: 0.06
Nodes (54): apply_decode_parms(), build_annotation_dict(), build_pdf15_objstm_xref_stream(), build_two_page_classic_pdf(), ByteFmtSink, color_to_rgb(), decode_stream_filter(), DictEntrySpan (+46 more)

### Community 27 - "webrtcProvider.ts"
Cohesion: 0.06
Nodes (36): y-protocols@^1.0.7, yjs@^13.6.33, y-protocols, yjs, AwarenessUserState, cleanLogin(), CollabSession, CollabSessionOptions (+28 more)

### Community 28 - "fetch-tectonic.mjs"
Cohesion: 0.20
Nodes (7): archive, argTriple, isWin, outDir, outFile, root, tmp

### Community 29 - "ReaderPage.tsx"
Cohesion: 0.15
Nodes (18): EMPTY, IconBtn(), isMac, PageInput(), PagePlaceholder, Popover, Reader(), SelectionPopover() (+10 more)

### Community 30 - "compilerOptions"
Cohesion: 0.10
Nodes (20): compilerOptions, allowImportingTsExtensions, baseUrl, isolatedModules, jsx, lib, module, moduleResolution (+12 more)

### Community 31 - "tauri.mjs"
Cohesion: 0.15
Nodes (10): @vitejs/plugin-react, DEV_CONFIG_PATH, resolveTauriArgs(), root, binPath, cliPkg, cliPkgPath, forwarded (+2 more)

### Community 32 - "Editor.tsx"
Cohesion: 0.11
Nodes (20): @codemirror/legacy-modes@^6.5.5, @replit/codemirror-vim@^6.4.0, @codemirror/language, @codemirror/legacy-modes, @codemirror/view, @replit/codemirror-vim, aiDecoEffect, aiDecoField (+12 more)

### Community 33 - "migrations.rs"
Cohesion: 0.25
Nodes (5): V1, V2, V3, V4, V5

### Community 34 - "ai_detector/mod.rs"
Cohesion: 0.08
Nodes (52): AI_DISCOURSE, AI_SAMPLE, AiFlaggedSpan, AiNgramHit, AiReport, AiSignalBreakdown, analyze_blocks(), analyze_plain_text() (+44 more)

### Community 35 - "snapshot"
Cohesion: 0.25
Nodes (14): snapshot(), diff_against_working_files_includes_untracked_and_skips_build(), diff_between_two_snapshots(), find(), list_snapshots_caps_at_200(), list_snapshots_without_repo_is_empty(), restore_on_clean_tree_makes_no_backup(), restore_removes_newer_files_after_backing_up_dirty_work() (+6 more)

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
Cohesion: 0.08
Nodes (19): AutoCheck, BRAINSTORM_SECTIONS, BRAINSTORM_STATUSES, BrainstormItem, build_readiness(), crud_roundtrip_for_notes_brainstorm_discussions_and_tasks(), DISCUSSION_KINDS, DiscussionEntry (+11 more)

### Community 40 - "env"
Cohesion: 0.12
Nodes (16): GITHUB_TOKEN, PRR_GITHUB_CLIENT_ID, RELEASE_ID, RUN_NUMBER, SECRET_APPLE_CERTIFICATE, SECRET_APPLE_CERTIFICATE_PASSWORD, SECRET_APPLE_ID, SECRET_APPLE_PASSWORD (+8 more)

### Community 41 - "service.rs"
Cohesion: 0.07
Nodes (50): load_bundled(), runtime_for(), ActiveJob, apply_enable(), AssistantRuntime, calibrate(), derive_state(), derive_state_order() (+42 more)

### Community 42 - "AppState"
Cohesion: 0.08
Nodes (32): compile_project(), CompileLine, CompileResponse, create_project(), create_project_entry(), delete_project(), delete_project_entry(), export_submission_package() (+24 more)

### Community 43 - "geometry.ts"
Cohesion: 0.30
Nodes (14): Frontend geometry helpers: `src/features/reader/geometry.ts`, bbox(), bottom(), clientRectsToPdfRects(), contains(), cornersBox(), mergeLineRects(), pdfRectsToCss() (+6 more)

### Community 44 - "build"
Cohesion: 0.17
Nodes (12): env, name, needs, runs-on, strategy, VERSION, platform, target (+4 more)

### Community 45 - "with"
Cohesion: 0.17
Nodes (12): with, args, cache, fetch-depth, includeUpdaterJson, key, node-version, releaseId (+4 more)

### Community 46 - "KnowledgeGraphPage.tsx"
Cohesion: 0.11
Nodes (33): buildKnowledgeGraph(), CANVAS_HEIGHT, CANVAS_WIDTH, clamp(), collectionNodeId(), deterministicHash(), filterGraph(), FilterGraphResult (+25 more)

### Community 47 - "settings.rs"
Cohesion: 0.13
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

### Community 51 - "git_remote.rs"
Cohesion: 0.21
Nodes (24): bare_remote_configure_push_pull_round_trip(), base64_encode(), CmdOutput, configure_remote(), current_branch(), ensure_git_identity(), ensure_gitignore(), first_err_line() (+16 more)

### Community 52 - "release.yml"
Cohesion: 0.22
Nodes (8): concurrency, name, on, push, workflow_dispatch, permissions, contents, branches

### Community 53 - "steps"
Cohesion: 0.31
Nodes (9): steps, steps, steps, id, if, name, run, shell (+1 more)

### Community 54 - "relations.rs"
Cohesion: 0.17
Nodes (11): CiteOccurrence, ItemProjectLink, ItemUsageSummary, Library, manual_links_for_item(), manual_links_for_project(), ProjectPaperLink, ProjectPapersReport (+3 more)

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
Cohesion: 0.20
Nodes (14): BLACKBOARD_BOLD, findMathAtOffset(), findUnescapedDelimiter(), GREEK_LETTERS, IGNORED_NO_ARG_COMMANDS, isEscaped(), latexMathHoverExtension(), MATH_ENV_NAMES (+6 more)

### Community 60 - ".get_project"
Cohesion: 0.26
Nodes (7): Library, overleaf_style_bibliography(), Project, project_lifecycle_and_bibliography(), row(), safe_join(), slugify()

### Community 61 - "compilerOptions"
Cohesion: 0.25
Nodes (7): compilerOptions, allowSyntheticDefaultImports, composite, module, moduleResolution, skipLibCheck, include

### Community 62 - "download.rs"
Cohesion: 0.05
Nodes (39): cancelled(), COMPLETION_TIMEOUT, free_port(), HEALTH_TIMEOUT, kill_slot(), Measurement, N_PREDICT, parse_timings() (+31 more)

### Community 63 - "metadata.rs"
Cohesion: 0.25
Nodes (11): arxiv_parsing(), client(), crossref_parsing(), fetch(), fetch_arxiv(), fetch_crossref(), first_str(), parse_arxiv() (+3 more)

### Community 64 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 65 - "DeviceClass"
Cohesion: 0.12
Nodes (17): DeviceClass, AppleSilicon, LinuxCpu, LinuxGpu, MacIntel, Unsupported, WindowsCpu, WindowsGpu (+9 more)

### Community 70 - "tauri.dev.conf.json"
Cohesion: 0.33
Nodes (5): app, windows, identifier, productName, $schema

### Community 71 - "projects/mod.rs"
Cohesion: 0.13
Nodes (16): bibliography_files(), BIBLIOGRAPHY_RE, BibSync, cite_keys(), CITE_RE, COLS, COMMENT_RE, FileEntry (+8 more)

### Community 72 - "check.mjs"
Cohesion: 0.22
Nodes (3): args, ROOT, TAURI_DIR

### Community 73 - "train_model.py"
Cohesion: 0.06
Nodes (48): build_corpus(), fill(), gen_ai_claude(), gen_ai_gemini(), gen_ai_gpt4(), gen_ai_llama(), gen_ai_subtle_rewrite(), gen_human_clinical_bio() (+40 more)

### Community 75 - "findReplace.ts"
Cohesion: 0.24
Nodes (14): EditorHandle, applyPreserveCase(), buildFindRegex(), escapeRegex(), findMatchesInText(), FindOptions, latexCommentStart(), ProjectSearchHit (+6 more)

### Community 76 - "assistant/mod.rs"
Cohesion: 0.22
Nodes (6): BYTES_PER_GB, DISK_BYTES_PER_GB, fmt_num(), MIN_TOKENS_PER_SECOND, POLICY_VERSION, types

### Community 77 - "Workspace.tsx"
Cohesion: 0.06
Nodes (55): Scope, AiDetectorPanel(), AiScoreBadge(), aiScoreTone(), HumanizeComingSoonButton(), AutoSyncOutcome, formatLeaveLiveToast(), formatSnapshotToast() (+47 more)

### Community 78 - "Snapshots.tsx"
Cohesion: 0.10
Nodes (31): ComingSoon(), EmptyState(), formatShortRelative(), HistoryFilter, HistorySource, initialsFor(), mergeHistory(), MONTHS (+23 more)

### Community 79 - "App.tsx"
Cohesion: 0.10
Nodes (29): clsx, react-router-dom, @tanstack/react-query, App(), CATEGORY_ORDER, CommandPalette(), KnowledgeGraphPage, Lazy() (+21 more)

### Community 80 - "styleAudit.ts"
Cohesion: 0.17
Nodes (14): vitest, auditLatexStyle(), buildLineStarts(), buildMaskedProse(), collectDefinedAcronyms(), COMMON_ACRONYMS, HYPHEN_PAIRS, matchCase() (+6 more)

### Community 81 - "annotation_commands.rs"
Cohesion: 0.18
Nodes (9): create_annotation(), delete_annotation(), export_annotated_pdf(), export_annotations_markdown(), get_item_note(), list_annotations(), save_item_note(), set_last_page() (+1 more)

### Community 82 - "merge.rs"
Cohesion: 0.09
Nodes (29): B64_ALPHABET, base64_decode(), base64_encode(), base64_roundtrip_and_multiline_decode(), compute_hunks(), decode_b64_byte(), DIFF_CONTEXT_LINES, diff_file_maps() (+21 more)

### Community 83 - "PreReviseResearch"
Cohesion: 0.06
Nodes (33): Adding code signing later, How a release happens, Installing an unsigned build for the first time, One-time setup, Releasing PreReviseResearch, 1. Status at a glance, 2. Open item: finish the first release (do this before M7), 3. M7: submission and revision tracker (next feature, team job) (+25 more)

### Community 84 - "PaperIntelligenceSection.tsx"
Cohesion: 0.14
Nodes (29): CEILING_MODES, CeilingPicker(), MODE_META, modeLabel(), ceilingSummary(), formatGb(), formatTps(), wizardStepFor() (+21 more)

### Community 85 - "assistant/tests.rs"
Cohesion: 0.05
Nodes (28): EMB, enable_keeps_setup_models_and_calibration(), extract_zip_flat(), extract_zip_rejects_parent_traversal(), full_pi(), merged_from_ui_keeps_owned_fields(), pi_settings_tolerate_unknown_future_fields(), Q14 (+20 more)

### Community 86 - "AppError"
Cohesion: 0.13
Nodes (11): join_err(), AppError, Db, Git, Http, Io, Json, Migration (+3 more)

### Community 87 - "api_headers"
Cohesion: 0.23
Nodes (24): accept_invitation(), api_headers(), check_github_response(), create_blob(), create_repo(), download_tree_blobs(), fetch_blob_bytes(), fetch_commit_head() (+16 more)

### Community 88 - "errorMessage"
Cohesion: 0.08
Nodes (63): lucide-react, react, @tauri-apps/plugin-opener, Button, Dialog(), Field(), Input, Variant (+55 more)

### Community 89 - "items.rs"
Cohesion: 0.15
Nodes (11): Author, create_get_list_and_search(), duplicate_detection(), Item, ITEM_COLS, ItemFilter, ItemInput, Library (+3 more)

### Community 90 - "synctex.rs"
Cohesion: 0.20
Nodes (7): forward_and_inverse(), Node, parse_nums(), PdfLocation, SAMPLE, SourceLocation, SyncTex

### Community 91 - "setup.ts"
Cohesion: 0.21
Nodes (13): formatEta(), INITIAL_WIZARD, LABELS, modeAllowed(), progressPercent(), WizardLocal, WizardStep, DownloadStep() (+5 more)

### Community 92 - "assistant_commands.rs"
Cohesion: 0.16
Nodes (13): assistant_calibrate(), assistant_cancel_job(), assistant_disable(), assistant_download_model(), assistant_enable(), assistant_get_status(), assistant_list_models(), assistant_profile_device() (+5 more)

### Community 93 - "MathParser"
Cohesion: 0.40
Nodes (3): escapeHtml(), MathParser, renderLatexMathHtml()

### Community 94 - "ids.rs"
Cohesion: 0.15
Nodes (13): arxiv_base(), ARXIV_RE, ARXIV_STRICT_RE, ascii_fold(), clean_doi(), DOI_RE, find_identifier_in_text(), Identifier (+5 more)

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
Cohesion: 0.21
Nodes (8): authors_field(), BibOptions, escape(), item_to_bibtex(), items_to_bibtex(), protect_title(), serializes_article(), Tag

### Community 99 - "set-version.mjs"
Cohesion: 0.18
Nodes (5): FILES, repoRoot, args, paths, root

### Community 100 - "M10 Contract — Paper Intelligence (opt-in local assistant for papers and drafts)"
Cohesion: 0.09
Nodes (25): 10.1 In v1: "Coming soon" placeholders only, 10.2 When Pro is built, 10. Pro cloud (Phase 6, later), 11. Data and storage, 12. Commands, events and types (proposed), 13. Delivery phases and acceptance, 14. Quality gates and testing, 15. Risks and open items (+17 more)

### Community 101 - "super"
Cohesion: 0.14
Nodes (8): data_dir(), models_dir(), runtime_dir(), DB_FILE, hostname(), LibraryInfo, LOCK_FILE, open_creates_layout_and_lock()

### Community 102 - "commandPaletteLogic.ts"
Cohesion: 0.36
Nodes (6): CommandCategory, CommandEntry, filterCommands(), isSubsequence(), scoreCommand(), SAMPLE

### Community 103 - "runtime.rs"
Cohesion: 0.27
Nodes (7): env_override(), installed_server_path(), plan(), plan_for_device(), server_args(), SERVER_EXE, server_path()

### Community 104 - "compile.rs"
Cohesion: 0.29
Nodes (8): compile(), CompileResult, compiles_template_with_citation(), EXE, manual_compile(), project_file_mapper(), tectonic_path(), which()

### Community 105 - "tracker/ui.tsx"
Cohesion: 0.07
Nodes (52): Contract: M7, submission and revision tracker, Frontend (`src/**`), IPC commands (`src-tauri/src/tracker_commands.rs`, registered in `lib.rs`), Rust module `src-tauri/src/tracker/mod.rs`, Tests (test engineer), `tracker/letter.rs`, `tracker/snapshots.rs` (git2, one repo per project dir), `tracker/split.rs`: pure, no DB (+44 more)

### Community 106 - "profile"
Cohesion: 0.16
Nodes (21): discrete(), mac32(), metal(), model_list_download_bytes_uses_platform_runtime(), model_list_recommends_proper_llm_per_hardware(), no_gpu(), plan_for_device_optimizes_vram_threads_and_platform(), profile() (+13 more)

### Community 107 - "ModelPicker.tsx"
Cohesion: 0.33
Nodes (11): ExtLink(), indexText(), initialModelId(), ModelCardView, ModelPicker(), openExternal(), speedText(), formatBytes() (+3 more)

### Community 108 - "load_auth"
Cohesion: 0.26
Nodes (16): auth_path(), auth_status(), effective_client_id(), fetch_authenticated_user(), GitHubAuthStatus, GitHubDevicePoll, GitHubDeviceStart, GitHubUser (+8 more)

### Community 109 - "types.rs"
Cohesion: 0.11
Nodes (28): AnswerRequest, AskScope, Paper, Project, BenchmarkSource, Calibration, CalibrationResult, CatalogFile (+20 more)

### Community 110 - "support"
Cohesion: 0.21
Nodes (13): BUNDLED, is_installed(), largest_by_params(), missing_bytes(), model_list(), next_smaller_supported(), range_for(), recommend_generator() (+5 more)

### Community 111 - "16. Phase 1 frozen contract (2026-12-09)"
Cohesion: 0.15
Nodes (15): 16.1 Phase 0 spike results, 16.3 Frontend, 16.4 Tests (owned by test-engineer), 16.5 Changes after Phase 1 verification (2026-12-09), 16.6 Cross-device & Windows device-analysis fixes (2026-12-09), 16. Phase 1 frozen contract (2026-12-09), 2.1 Pro-readiness seams (built in v1, used by Pro later), 2. Architecture (+7 more)

### Community 112 - "stub_server"
Cohesion: 0.21
Nodes (16): body_and_sha(), download_cancel_keeps_part(), download_full_and_verified(), download_refuses_when_disk_too_small(), download_rejects_non_https(), download_restarts_when_server_ignores_range(), download_resumes_with_range_206(), download_sha_mismatch_deletes_part() (+8 more)

### Community 113 - "restore_snapshot"
Cohesion: 0.22
Nodes (19): commit_tree(), ensure_exclude(), find_commit(), gitdir(), has_changes(), head_commit(), index_entries(), list_snapshots() (+11 more)

### Community 114 - "PageView.tsx"
Cohesion: 0.22
Nodes (16): Hit, pageText(), DrawOverlay(), NewAnnotation, NoteComposer(), PageView, pos(), FindHit (+8 more)

### Community 115 - "diff.test.ts"
Cohesion: 0.23
Nodes (6): empty(), SideCell, SideRow, EMPTY, toSideBySide(), DiffLine

### Community 116 - "geometry.test.ts"
Cohesion: 0.24
Nodes (9): css(), expectClose(), expectCssClose(), expectPdfClose(), LETTER, ROTATIONS, sampleRects(), SCALES (+1 more)

### Community 117 - "useAssistantEvents.ts"
Cohesion: 0.29
Nodes (9): smoothSpeed(), SPEED_ALPHA, SpeedSample, AssistantEvents, AssistantEventsState, useAssistantEvents(), ASSISTANT_EVENTS, AssistantStatus (+1 more)

### Community 118 - "AbstainReason"
Cohesion: 0.20
Nodes (10): AbstainReason, ConflictingEvidence, FigureUnreadable, LowConfidence, NotInDocument, AnswerResult, Claim, ProviderKind (+2 more)

### Community 119 - "QualityLabel"
Cohesion: 0.40
Nodes (5): QualityLabel, Basic, Best, Better, Good

### Community 120 - "write_tar_gz"
Cohesion: 0.22
Nodes (11): extract_sets_server_binary_executable(), extract_tar_gz_rejects_nested_traversal(), extract_tar_gz_rejects_parent_traversal(), extract_tar_gz_with_symlink(), octal(), tar_header(), TarEntry, Dir (+3 more)

### Community 121 - "usePdfDocument.ts"
Cohesion: 0.24
Nodes (9): 7. Reader integration (papers), pdfjs-dist@~4.10.38, pdfjs-dist, PageSize, PdfDoc, sizeOf(), usePdfDocument(), extractPdfText() (+1 more)

### Community 122 - "AssistantState"
Cohesion: 0.22
Nodes (9): AssistantState, Calibrating, Downloading, Error, NeedsSetup, Off, Paused, Ready (+1 more)

### Community 123 - "completions.ts"
Cohesion: 0.29
Nodes (9): @codemirror/autocomplete@^6.20.4, @codemirror/autocomplete, citeSource(), commandSource(), ENVIRONMENTS, fileSource(), latexCompletions(), refSource() (+1 more)

### Community 124 - "LeftSidebar.tsx"
Cohesion: 0.31
Nodes (8): LeftSidebar(), Outline(), OutlineItem(), OutlineNode, Size, TabBtn(), Thumb, Thumbnails()

### Community 125 - "AssistantStatus"
Cohesion: 0.12
Nodes (17): AssistantStatus, JobKind, Calibrate, Download, Index, JobPhase, Cancelled, Done (+9 more)

### Community 126 - "Item"
Cohesion: 0.42
Nodes (7): buildFtsClaimQuery(), ClaimCitationMatch, extractClaimKeywords(), rankClaimMatches(), STOPWORDS, ClaimFinderModal(), Item

### Community 127 - "path"
Cohesion: 0.27
Nodes (4): c(), PREAMBLE, renders_groups_and_links(), write_atomic()

### Community 128 - "propose"
Cohesion: 0.33
Nodes (4): floor_half(), propose(), safe_defaults(), validate_within()

### Community 129 - "assert_ceiling"
Cohesion: 0.48
Nodes (5): assert_ceiling(), assert_mode_flags(), propose_mac16_all_modes(), propose_mac32_all_modes(), propose_mac8_all_modes()

### Community 130 - "CeilingMode"
Cohesion: 0.33
Nodes (7): Ceiling, CeilingMode, Balanced, Eco, Performance, CeilingProposal, PaperIntelligenceSettings

### Community 131 - "RemoveScope"
Cohesion: 0.50
Nodes (4): RemoveScope, All, Index, Models

### Community 132 - "find.ts"
Cohesion: 0.38
Nodes (6): findInPdf(), indexCache, IndexedPage, indexPage(), rectsFor(), textCache

### Community 133 - "Library"
Cohesion: 0.15
Nodes (10): count(), search(), Library, count(), date(), force_stage(), set_deadline(), smoke_full_tracker_flow() (+2 more)

### Community 134 - "Contract: M4, built-in PDF reader with highlights and notes"
Cohesion: 0.29
Nodes (6): Contract: M4, built-in PDF reader with highlights and notes, Data model (backend), Markdown export format (exact), Reader UI (frontend), Rust module `src-tauri/src/annotations/mod.rs`, Tauri commands (register in `src-tauri/src/lib.rs`)

### Community 135 - "selection.ts"
Cohesion: 0.53
Nodes (5): CssRect, clipRange(), collect(), PageSelection, selectionByPage()

### Community 138 - "estimate"
Cohesion: 0.40
Nodes (3): estimate(), label_for(), QualityRubric

### Community 139 - "Capability"
Cohesion: 0.50
Nodes (4): Capability, Embeddings, Text, Vision

## Knowledge Gaps
- **94 isolated node(s):** `prereviseresearch`, `Direct`, `Compressed`, `Free`, `Null` (+89 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 889 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **8 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AppResult` connect `AppResult` to `propose`, `commands.rs`, `.ingest`, `annotations/mod.rs`, `Library`, `tracker/mod.rs`, `snapshots.rs`, `latexdiff.rs`, `pdf_embed.rs`, `snapshot`, `figures.rs`, `github/mod.rs`, `hub.rs`, `service.rs`, `AppState`, `settings.rs`, `submission.rs`, `git_remote.rs`, `relations.rs`, `github_commands.rs`, `.get_project`, `download.rs`, `metadata.rs`, `projects/mod.rs`, `assistant/mod.rs`, `annotation_commands.rs`, `merge.rs`, `AppError`, `api_headers`, `items.rs`, `synctex.rs`, `assistant_commands.rs`, `tex_cache.rs`, `sync_project_files`, `bibtex.rs`, `super`, `compile.rs`, `load_auth`, `restore_snapshot`, `path`?**
  _High betweenness centrality (0.127) - this node is a cross-community bridge._
- **Are the 33 inferred relationships involving `AppResult` (e.g. with `free_port()` and `parse_timings()`) actually correct?**
  _`AppResult` has 33 INFERRED edges - model-reasoned connections that need verification._
- **What connects `prereviseresearch`, `Direct`, `Compressed` to the rest of the system?**
  _94 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `commands.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.12066365007541478 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `styleAudit.ts` to `ItemDetail.tsx`, `release-config.test.ts`, `package.json`, `RelatedPapersTab.tsx`, `webrtcProvider.ts`, `tauri.mjs`, `KnowledgeGraphPage.tsx`, `analysis.ts`, `mathPreview.ts`, `findReplace.ts`, `Workspace.tsx`, `Snapshots.tsx`, `errorMessage`, `setup.ts`, `set-version.mjs`, `commandPaletteLogic.ts`, `tracker/ui.tsx`, `diff.test.ts`, `geometry.test.ts`, `useAssistantEvents.ts`, `Item`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Should `.ingest` be split into smaller, more focused modules?**
  _Cohesion score 0.10317460317460317 - nodes in this community are weakly interconnected._
- **Why does `Workspace()` connect `Workspace.tsx` to `Editor.tsx`, `NotesTab.tsx`, `ItemDetail.tsx`, `findReplace.ts`, `queries.ts`, `types.ts`, `App.tsx`, `analysis.ts`, `styleAudit.ts`, `PreReviseResearch`, `errorMessage`, `RelatedPapersTab.tsx`, `webrtcProvider.ts`, `Item`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._