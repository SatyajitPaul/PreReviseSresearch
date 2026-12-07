# Graph Report - PreReviseSresearch  (2026-12-07)

## Corpus Check
- 198 files · ~216,190 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .toml 1, .css 1)

## Summary
- 2898 nodes · 8121 edges · 109 communities (100 shown, 9 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 94 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `32e7b34f`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- commands.rs
- import.rs
- TrackerBoard.tsx
- annotations/mod.rs
- logparse.rs
- ItemDetail.tsx
- annotations/tests.rs
- version.test.ts
- letter.rs
- ids.rs
- bundle
- release-config.test.ts
- queries.ts
- types.ts
- setup
- App.tsx
- steps
- package.json
- dependencies
- LeftSidebar.tsx
- tracker/mod.rs
- snapshots.rs
- AppResult
- split.rs
- latexdiff.rs
- RelatedPapersTab.tsx
- pdf_embed.rs
- geometry.ts
- fetch-tectonic.mjs
- ReaderPage.tsx
- compilerOptions
- tauri.mjs
- Editor.tsx
- super
- ai_detector/mod.rs
- snapshot
- PreReviseResearch
- figures.rs
- github/mod.rs
- hub.rs
- env
- RightSidebar.tsx
- AppState
- PageView.tsx
- build
- with
- KnowledgeGraphPage.tsx
- import.rs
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
- migrations.rs
- Library
- default.json
- webrtcProvider.ts
- prereviseresearch
- tauri.dev.conf.json
- projects/mod.rs
- check.mjs
- train_model.py
- AGENTS.md
- findReplace.ts
- completions.ts
- Workspace.tsx
- Snapshots.tsx
- SettingsPage.tsx
- styleAudit.ts
- annotation_commands.rs
- merge.rs
- PreReviseResearch
- settings.rs
- NotesTab.tsx
- AppError
- api_headers
- Button
- diff.test.ts
- load_auth
- Contract: M7, submission and revision tracker
- geometry.test.ts
- MathParser
- Contract: M8, app icon, auto-updater, release CI (macOS and Windows)
- tex_cache.rs
- sync_project_files
- usePdfDocument.ts
- bibtex.rs
- set-version.mjs
- find.ts
- entitlements.ts
- commandPaletteLogic.ts
- writingGoals.ts
- Contract: M4, built-in PDF reader with highlights and notes
- selection.ts
- M9 Contract — v0.1.6 Research Hub, Offline Hybrid AI Detector, Relations & Smart Editor
- ref_node_path

## God Nodes (most connected - your core abstractions)
1. `AppResult` - 357 edges
2. `AppState` - 126 edges
3. `errorMessage()` - 100 edges
4. `Button` - 83 edges
5. `react` - 60 edges
6. `lucide-react` - 57 edges
7. `Workspace()` - 48 edges
8. `Input` - 47 edges
9. `clsx` - 42 edges
10. `Library` - 39 edges

## Surprising Connections (you probably didn't know these)
- `Scope` --references--> `PdfPreview()`  [INFERRED]
  docs/ROADMAP.md → src/features/write/PdfPreview.tsx
- `4. Backlog (smaller items, roughly by value)` --references--> `Workspace()`  [INFERRED]
  docs/ROADMAP.md → src/features/write/Workspace.tsx
- `Data model (backend)` --references--> `Item`  [INFERRED]
  docs/contracts/m4-reader.md → src/lib/types.ts
- `Already in place (reuse it)` --references--> `ComingSoon()`  [INFERRED]
  docs/ROADMAP.md → src/app/ComingSoon.tsx
- `Scope` --references--> `Reviews()`  [INFERRED]
  docs/contracts/m9-research-hub.md → src/features/tracker/Reviews.tsx

## Import Cycles
- None detected.

## Communities (109 total, 9 thin omitted)

### Community 0 - "commands.rs"
Cohesion: 0.10
Nodes (35): add_by_identifier(), add_tag_to_items(), add_to_collection(), AddResult, attach_pdf(), bibtex_for_items(), check_library(), close_library() (+27 more)

### Community 1 - "import.rs"
Cohesion: 0.13
Nodes (11): Author, create_get_list_and_search(), duplicate_detection(), Item, ITEM_COLS, ItemFilter, ItemInput, Library (+3 more)

### Community 2 - "TrackerBoard.tsx"
Cohesion: 0.11
Nodes (41): Frontend (`src/**`), daysUntil(), DeadlineTone, deadlineTone(), formatDaysLeft(), formatPlainDate(), parseLocalDate(), RFC-3339 (+33 more)

### Community 3 - "annotations/mod.rs"
Cohesion: 0.13
Nodes (27): ANN_COLS, Annotation, AnnotationInput, annotations_cascade_with_item(), check_color(), COLORS, create_normalises_and_orders(), fts_count() (+19 more)

### Community 4 - "logparse.rs"
Cohesion: 0.14
Nodes (30): AT_LINES, CMD_TOKEN_RE, collect_tex_files(), current_file(), enrich(), enrich_all(), ENV_MISMATCH_RE, find_symbol_in_tex() (+22 more)

### Community 5 - "ItemDetail.tsx"
Cohesion: 0.07
Nodes (55): @tauri-apps/api, Select(), Textarea, copyBib(), exportBib(), findCollectionDropTarget(), formatDragLabel(), hasExceededDragThreshold() (+47 more)

### Community 6 - "annotations/tests.rs"
Cohesion: 0.14
Nodes (43): annotation_and_note_text_is_searchable(), annotation_serializes_camel_case(), create_and_list_round_trip_all_fields(), create_for_unknown_item_is_not_found(), create_rejects_page_zero_and_negative(), create_rejects_unknown_color(), create_rejects_unknown_kind(), delete_removes_annotation_and_unknown_id_is_not_found() (+35 more)

### Community 7 - "version.test.ts"
Cohesion: 0.20
Nodes (12): Backend-dev: Rust, Tauri config, scripts, CI, Test-engineer: phase 1 tests, applyVersion(), computeVersion(), findTopLevelStringValue(), PLAIN_RE, replaceCargoVersion(), replaceJsonVersion() (+4 more)

### Community 8 - "letter.rs"
Cohesion: 0.20
Nodes (14): c(), latex_escape(), PREAMBLE, render_response_letter(), renders_groups_and_links(), write_atomic(), letter_comment_block_shape(), letter_escapes_reviewer_and_text_but_not_response() (+6 more)

### Community 9 - "ids.rs"
Cohesion: 0.06
Nodes (40): accent(), accent_arg(), BIB, BibEntry, decode_latex(), KNOWN, map_entry(), Mapped (+32 more)

### Community 10 - "bundle"
Cohesion: 0.05
Nodes (38): app, security, windows, enable, scope, build, beforeBuildCommand, beforeDevCommand (+30 more)

### Community 11 - "release-config.test.ts"
Cohesion: 0.27
Nodes (8): blockUnder(), indentOf(), listValue(), p(), readJson(), readText(), root, stepContaining()

### Community 12 - "queries.ts"
Cohesion: 0.10
Nodes (41): Kbd(), flushPendingResponses(), pendingFlushes, Banner(), LetterDialog(), State, Draft, PasteReviewsDialog() (+33 more)

### Community 13 - "types.ts"
Cohesion: 0.05
Nodes (66): sampleGitHub, sampleLocal, BrainstormTab(), submitAdd(), brainstormToLatexOutline(), SECTIONS, STATUS_STYLE, useBrainstormItems() (+58 more)

### Community 14 - "setup"
Cohesion: 0.07
Nodes (46): add_comments_accepts_an_empty_draft_and_letter_still_renders(), add_comments_appends_after_max_even_after_reorder_and_delete(), add_comments_appends_in_order_with_defaults(), cards_count_open_comments_of_latest_round_only(), cards_empty_library(), cards_follow_latest_round_after_deleting_it(), d(), date() (+38 more)

### Community 15 - "App.tsx"
Cohesion: 0.06
Nodes (48): @tauri-apps/plugin-updater@^2.14.1, @tauri-apps/plugin-updater, App(), KnowledgeGraphPage, Lazy(), ProjectTracker, ReaderPage, TrackerBoard (+40 more)

### Community 16 - "steps"
Cohesion: 0.07
Nodes (30): name, runs-on, steps, concurrency, cancel-in-progress, group, name, runs-on (+22 more)

### Community 17 - "package.json"
Cohesion: 0.08
Nodes (30): description, devDependencies, tailwindcss@^4.0.0, @tauri-apps/cli@^2, @types/node@^20.11.0, @types/react@^19.1.8, @types/react-dom@^19.1.6, typescript@~5.8.3 (+22 more)

### Community 18 - "dependencies"
Cohesion: 0.07
Nodes (29): dependencies, clsx@^2.1.1, @codemirror/commands@^6.11.2, @codemirror/legacy-modes@^6.5.5, @codemirror/lint@^6.9.8, lucide-react@^0.460.0, pdfjs-dist@~4.10.38, react@^19.1.0 (+21 more)

### Community 19 - "LeftSidebar.tsx"
Cohesion: 0.31
Nodes (8): LeftSidebar(), Outline(), OutlineItem(), OutlineNode, Size, TabBtn(), Thumb, Thumbnails()

### Community 20 - "tracker/mod.rs"
Cohesion: 0.10
Nodes (21): COMMENT_COLS, COMMENT_STATUSES, CommentDraft, DeadlineAlert, deadlines_window(), draft(), letter_compiles_from_subdir(), Library (+13 more)

### Community 21 - "snapshots.rs"
Cohesion: 0.08
Nodes (37): AUTHOR_EMAIL, AUTHOR_NAME, BRANCH, clear_stale_locks(), commit_tree(), concurrent_snapshots_all_succeed(), diff_snapshots(), DiffLine (+29 more)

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
Cohesion: 0.10
Nodes (37): AiScoreBadge(), writeText(), DiscussionTab(), exportMarkdown(), submit(), KIND_META, DEFAULT_MATRIX_COLUMNS, defaultLitMatrix() (+29 more)

### Community 26 - "pdf_embed.rs"
Cohesion: 0.06
Nodes (54): apply_decode_parms(), build_annotation_dict(), build_pdf15_objstm_xref_stream(), build_two_page_classic_pdf(), ByteFmtSink, color_to_rgb(), decode_stream_filter(), DictEntrySpan (+46 more)

### Community 27 - "geometry.ts"
Cohesion: 0.30
Nodes (14): Frontend geometry helpers: `src/features/reader/geometry.ts`, bbox(), bottom(), clientRectsToPdfRects(), contains(), cornersBox(), mergeLineRects(), pdfRectsToCss() (+6 more)

### Community 28 - "fetch-tectonic.mjs"
Cohesion: 0.20
Nodes (7): archive, argTriple, isWin, outDir, outFile, root, tmp

### Community 29 - "ReaderPage.tsx"
Cohesion: 0.14
Nodes (19): EMPTY, IconBtn(), isMac, PageInput(), PagePlaceholder, Popover, Reader(), SelectionPopover() (+11 more)

### Community 30 - "compilerOptions"
Cohesion: 0.09
Nodes (21): compilerOptions, allowImportingTsExtensions, baseUrl, isolatedModules, jsx, lib, module, moduleResolution (+13 more)

### Community 31 - "tauri.mjs"
Cohesion: 0.18
Nodes (9): DEV_CONFIG_PATH, resolveTauriArgs(), root, binPath, cliPkg, cliPkgPath, forwarded, require (+1 more)

### Community 32 - "Editor.tsx"
Cohesion: 0.11
Nodes (19): @codemirror/language@^6.13.1, @codemirror/search@^6.7.3, @codemirror/view@^6.44.2, @lezer/highlight@^1.2.5, @codemirror/language, @codemirror/search, @codemirror/view, @lezer/highlight (+11 more)

### Community 33 - "super"
Cohesion: 0.12
Nodes (9): count(), search(), DB_FILE, hostname(), Library, LibraryInfo, LOCK_FILE, open_creates_layout_and_lock() (+1 more)

### Community 34 - "ai_detector/mod.rs"
Cohesion: 0.08
Nodes (51): AI_DISCOURSE, AI_SAMPLE, AiFlaggedSpan, AiNgramHit, AiReport, AiSignalBreakdown, analyze_blocks(), analyze_plain_text() (+43 more)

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

### Community 41 - "RightSidebar.tsx"
Cohesion: 0.14
Nodes (20): Frontend-dev: icon and update UI, zustand, AnnotationCard, AnnotationList(), KIND_ICON, NotesEditor(), buildFtsClaimQuery(), ClaimCitationMatch (+12 more)

### Community 42 - "AppState"
Cohesion: 0.09
Nodes (34): AppState, compile_project(), CompileLine, CompileResponse, create_project(), create_project_entry(), delete_project(), delete_project_entry() (+26 more)

### Community 43 - "PageView.tsx"
Cohesion: 0.24
Nodes (15): Hit, DrawOverlay(), NewAnnotation, NoteComposer(), PageView, pos(), FindHit, hlColor() (+7 more)

### Community 44 - "build"
Cohesion: 0.17
Nodes (12): env, name, needs, runs-on, strategy, VERSION, platform, target (+4 more)

### Community 45 - "with"
Cohesion: 0.17
Nodes (12): with, args, cache, fetch-depth, includeUpdaterJson, key, node-version, releaseId (+4 more)

### Community 46 - "KnowledgeGraphPage.tsx"
Cohesion: 0.11
Nodes (33): buildKnowledgeGraph(), CANVAS_HEIGHT, CANVAS_WIDTH, clamp(), collectionNodeId(), deterministicHash(), filterGraph(), FilterGraphResult (+25 more)

### Community 47 - "import.rs"
Cohesion: 0.13
Nodes (12): bibtex_import_with_pdf_and_dedupe(), csl_json_import(), csl_to_incoming(), ImportSummary, Incoming, Library, line_value(), read_zotero() (+4 more)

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
Cohesion: 0.08
Nodes (39): compile(), CompileResult, compiles_template_with_citation(), EXE, manual_compile(), project_file_mapper(), tectonic_path(), which() (+31 more)

### Community 52 - "release.yml"
Cohesion: 0.22
Nodes (8): concurrency, name, on, push, workflow_dispatch, permissions, contents, branches

### Community 53 - "steps"
Cohesion: 0.31
Nodes (9): steps, steps, steps, id, if, name, run, shell (+1 more)

### Community 54 - "relations.rs"
Cohesion: 0.16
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
Cohesion: 0.17
Nodes (17): @codemirror/state@^6.7.6, @codemirror/state, BLACKBOARD_BOLD, findMathAtOffset(), findUnescapedDelimiter(), GREEK_LETTERS, IGNORED_NO_ARG_COMMANDS, isEscaped() (+9 more)

### Community 60 - ".get_project"
Cohesion: 0.26
Nodes (7): Library, overleaf_style_bibliography(), Project, project_lifecycle_and_bibliography(), row(), safe_join(), slugify()

### Community 61 - "compilerOptions"
Cohesion: 0.25
Nodes (7): compilerOptions, allowSyntheticDefaultImports, composite, module, moduleResolution, skipLibCheck, include

### Community 62 - "migrations.rs"
Cohesion: 0.25
Nodes (5): V1, V2, V3, V4, V5

### Community 63 - "Library"
Cohesion: 0.22
Nodes (3): Collection, Library, Tag

### Community 64 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 65 - "webrtcProvider.ts"
Cohesion: 0.05
Nodes (39): y-protocols, yjs, AwarenessUserState, cleanLogin(), CollabSession, CollabSessionOptions, generatePeerId(), PEER_COLORS (+31 more)

### Community 70 - "tauri.dev.conf.json"
Cohesion: 0.33
Nodes (5): app, windows, identifier, productName, $schema

### Community 71 - "projects/mod.rs"
Cohesion: 0.13
Nodes (16): analyze_project_dir(), bibliography_files(), BIBLIOGRAPHY_RE, BibSync, cite_keys(), CITE_RE, COLS, COMMENT_RE (+8 more)

### Community 72 - "check.mjs"
Cohesion: 0.22
Nodes (3): args, ROOT, TAURI_DIR

### Community 73 - "train_model.py"
Cohesion: 0.06
Nodes (48): build_corpus(), fill(), gen_ai_claude(), gen_ai_gemini(), gen_ai_gpt4(), gen_ai_llama(), gen_ai_subtle_rewrite(), gen_human_clinical_bio() (+40 more)

### Community 75 - "findReplace.ts"
Cohesion: 0.24
Nodes (14): EditorHandle, applyPreserveCase(), buildFindRegex(), escapeRegex(), findMatchesInText(), FindOptions, latexCommentStart(), ProjectSearchHit (+6 more)

### Community 76 - "completions.ts"
Cohesion: 0.17
Nodes (14): @codemirror/autocomplete@^6.20.4, @replit/codemirror-vim@^6.4.0, @codemirror/autocomplete, @replit/codemirror-vim, Editor, loadVim(), vimExtension(), citeSource() (+6 more)

### Community 77 - "Workspace.tsx"
Cohesion: 0.08
Nodes (40): Scope, Props, buildTree(), FileTree(), iconFor(), Node, TinyBtn(), CompletionData (+32 more)

### Community 78 - "Snapshots.tsx"
Cohesion: 0.13
Nodes (25): ComingSoon(), EmptyState(), formatShortRelative(), HistoryFilter, HistorySource, initialsFor(), mergeHistory(), MONTHS (+17 more)

### Community 79 - "SettingsPage.tsx"
Cohesion: 0.12
Nodes (26): react-router-dom, @tanstack/react-query, @tauri-apps/plugin-dialog, CATEGORY_ORDER, CommandPalette(), NAV, RailLink(), Shell() (+18 more)

### Community 80 - "styleAudit.ts"
Cohesion: 0.17
Nodes (14): vitest, auditLatexStyle(), buildLineStarts(), buildMaskedProse(), collectDefinedAcronyms(), COMMON_ACRONYMS, HYPHEN_PAIRS, matchCase() (+6 more)

### Community 81 - "annotation_commands.rs"
Cohesion: 0.18
Nodes (9): create_annotation(), delete_annotation(), export_annotated_pdf(), export_annotations_markdown(), get_item_note(), list_annotations(), save_item_note(), set_last_page() (+1 more)

### Community 82 - "merge.rs"
Cohesion: 0.08
Nodes (29): B64_ALPHABET, base64_decode(), base64_encode(), base64_roundtrip_and_multiline_decode(), compute_hunks(), decode_b64_byte(), DIFF_CONTEXT_LINES, diff_file_maps() (+21 more)

### Community 83 - "PreReviseResearch"
Cohesion: 0.06
Nodes (33): Adding code signing later, How a release happens, Installing an unsigned build for the first time, One-time setup, Releasing PreReviseResearch, 1. Status at a glance, 2. Open item: finish the first release (do this before M7), 3. M7: submission and revision tracker (next feature, team job) (+25 more)

### Community 84 - "settings.rs"
Cohesion: 0.16
Nodes (13): check_not_in_production_libraries(), DEV_DIR_NAME, guard_not_production_library(), is_same_or_nested(), load_from(), normalize_for_compare(), path(), PROD_DIR_NAME (+5 more)

### Community 85 - "NotesTab.tsx"
Cohesion: 0.12
Nodes (31): Props, AddDialog(), addIdentifiers(), addManual(), pickPdfs(), QuickFill(), RightSidebar(), exportAnnotatedPdf() (+23 more)

### Community 86 - "AppError"
Cohesion: 0.14
Nodes (10): AppError, Db, Git, Http, Io, Json, Migration, Msg (+2 more)

### Community 87 - "api_headers"
Cohesion: 0.23
Nodes (24): accept_invitation(), api_headers(), check_github_response(), create_blob(), create_repo(), download_tree_blobs(), fetch_blob_bytes(), fetch_commit_head() (+16 more)

### Community 88 - "Button"
Cohesion: 0.10
Nodes (58): clsx, lucide-react, react, @tauri-apps/plugin-opener, AiDetectorPanel(), aiScoreTone(), HumanizeComingSoonButton(), Kind (+50 more)

### Community 89 - "diff.test.ts"
Cohesion: 0.23
Nodes (6): empty(), SideCell, SideRow, EMPTY, toSideBySide(), DiffLine

### Community 90 - "load_auth"
Cohesion: 0.26
Nodes (16): auth_path(), auth_status(), effective_client_id(), fetch_authenticated_user(), GitHubAuthStatus, GitHubDevicePoll, GitHubDeviceStart, GitHubUser (+8 more)

### Community 91 - "Contract: M7, submission and revision tracker"
Cohesion: 0.25
Nodes (7): Contract: M7, submission and revision tracker, IPC commands (`src-tauri/src/tracker_commands.rs`, registered in `lib.rs`), Rust module `src-tauri/src/tracker/mod.rs`, Tests (test engineer), `tracker/letter.rs`, `tracker/snapshots.rs` (git2, one repo per project dir), `tracker/split.rs`: pure, no DB

### Community 92 - "geometry.test.ts"
Cohesion: 0.24
Nodes (9): css(), expectClose(), expectCssClose(), expectPdfClose(), LETTER, ROTATIONS, sampleRects(), SCALES (+1 more)

### Community 94 - "Contract: M8, app icon, auto-updater, release CI (macOS and Windows)"
Cohesion: 0.50
Nodes (3): Contract: M8, app icon, auto-updater, release CI (macOS and Windows), Decisions (from the user), Updater key

### Community 95 - "tex_cache.rs"
Cohesion: 0.21
Nodes (10): cache_status(), cache_status_returns_sane_metadata(), computes_recursive_cache_dir_size_and_file_count(), dir_stats(), TempDirGuard, TexCacheStatus, TexCacheWarmResult, warm_offline_cache() (+2 more)

### Community 96 - "sync_project_files"
Cohesion: 0.36
Nodes (8): is_binary(), build_sync_conflict(), combine_both_versions(), ConflictResolution, display_conflict_side(), GitHubSyncResult, sync_project_files(), SyncConflict

### Community 97 - "usePdfDocument.ts"
Cohesion: 0.32
Nodes (7): pdfjs-dist, PageSize, PdfDoc, sizeOf(), usePdfDocument(), extractPdfText(), loadPdf()

### Community 98 - "bibtex.rs"
Cohesion: 0.36
Nodes (7): authors_field(), BibOptions, escape(), item_to_bibtex(), items_to_bibtex(), protect_title(), serializes_article()

### Community 99 - "set-version.mjs"
Cohesion: 0.29
Nodes (3): args, paths, root

### Community 100 - "find.ts"
Cohesion: 0.36
Nodes (7): findInPdf(), indexCache, IndexedPage, indexPage(), pageText(), rectsFor(), textCache

### Community 101 - "entitlements.ts"
Cohesion: 0.31
Nodes (6): canConfigureSignalingUrl(), FeatureAccess, getActivePlanTier(), hasBuiltInSignalingUrl(), isPlanTier(), PlanTier

### Community 102 - "commandPaletteLogic.ts"
Cohesion: 0.36
Nodes (6): CommandCategory, CommandEntry, filterCommands(), isSubsequence(), scoreCommand(), SAMPLE

### Community 103 - "writingGoals.ts"
Cohesion: 0.39
Nodes (7): computeWritingStreak(), DEFAULT_DAILY_TARGET, defaultWritingGoals(), loadWritingGoals(), recordWordCountSample(), todayKey(), WritingGoalsState

### Community 104 - "Contract: M4, built-in PDF reader with highlights and notes"
Cohesion: 0.22
Nodes (8): Contract: M4, built-in PDF reader with highlights and notes, Data model (backend), Markdown export format (exact), Reader UI (frontend), Rust module `src-tauri/src/annotations/mod.rs`, Tauri commands (register in `src-tauri/src/lib.rs`), Props, Annotation

### Community 106 - "selection.ts"
Cohesion: 0.53
Nodes (5): CssRect, clipRange(), collect(), PageSelection, selectionByPage()

## Knowledge Gaps
- **29 isolated node(s):** `prereviseresearch`, `Direct`, `Compressed`, `Free`, `Null` (+24 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 680 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AppResult` connect `AppResult` to `commands.rs`, `import.rs`, `annotations/mod.rs`, `letter.rs`, `ids.rs`, `tracker/mod.rs`, `snapshots.rs`, `latexdiff.rs`, `pdf_embed.rs`, `super`, `snapshot`, `figures.rs`, `github/mod.rs`, `hub.rs`, `AppState`, `import.rs`, `submission.rs`, `git_remote.rs`, `relations.rs`, `github_commands.rs`, `.get_project`, `Library`, `projects/mod.rs`, `annotation_commands.rs`, `merge.rs`, `settings.rs`, `AppError`, `api_headers`, `load_auth`, `tex_cache.rs`, `sync_project_files`, `.project_dir_by_id`?**
  _High betweenness centrality (0.121) - this node is a cross-community bridge._
- **What connects `prereviseresearch`, `Direct`, `Compressed` to the rest of the system?**
  _29 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `commands.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.09653092006033183 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `styleAudit.ts` to `TrackerBoard.tsx`, `ItemDetail.tsx`, `version.test.ts`, `release-config.test.ts`, `types.ts`, `App.tsx`, `package.json`, `RelatedPapersTab.tsx`, `tauri.mjs`, `RightSidebar.tsx`, `KnowledgeGraphPage.tsx`, `analysis.ts`, `mathPreview.ts`, `webrtcProvider.ts`, `findReplace.ts`, `Workspace.tsx`, `diff.test.ts`, `geometry.test.ts`, `entitlements.ts`, `commandPaletteLogic.ts`, `writingGoals.ts`?**
  _High betweenness centrality (0.030) - this node is a cross-community bridge._
- **Should `import.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.1310483870967742 - nodes in this community are weakly interconnected._
- **Why does `Workspace()` connect `Workspace.tsx` to `webrtcProvider.ts`, `ItemDetail.tsx`, `writingGoals.ts`, `RightSidebar.tsx`, `findReplace.ts`, `queries.ts`, `completions.ts`, `Snapshots.tsx`, `SettingsPage.tsx`, `analysis.ts`, `styleAudit.ts`, `PreReviseResearch`, `NotesTab.tsx`, `Button`, `RelatedPapersTab.tsx`?**
  _High betweenness centrality (0.020) - this node is a cross-community bridge._
- **Should `TrackerBoard.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.1054421768707483 - nodes in this community are weakly interconnected._