# Graph Report - PreReviseSresearch  (2026-12-07)

## Corpus Check
- 200 files · ~218,183 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .toml 1, .css 1)

## Summary
- 2905 nodes · 8149 edges · 106 communities (98 shown, 8 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 94 edges (avg confidence: 0.88)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `4fc775e5`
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
- tracker/tests.rs
- bibparse.rs
- bundle
- release-config.test.ts
- queries.ts
- types.ts
- setup
- App.tsx
- steps
- package.json
- dependencies
- Button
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
- super
- ai_detector/mod.rs
- snapshot
- PreReviseResearch
- figures.rs
- github/mod.rs
- hub.rs
- env
- ids.rs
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
- migrations.rs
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
- completions.ts
- Workspace.tsx
- Snapshots.tsx
- react-router-dom
- styleAudit.ts
- annotation_commands.rs
- merge.rs
- PreReviseResearch
- Library
- NotesTab.tsx
- AppError
- api_headers
- react
- synctex.rs
- load_auth
- compile.rs
- ItemTable
- MathParser
- restore_snapshot
- tex_cache.rs
- sync_project_files
- LiveCollabBar.tsx
- bibtex.rs
- set-version.mjs
- commit_tree
- entitlements.ts
- commandPaletteLogic.ts
- writingGoals.ts
- M9 Contract — v0.1.6 Research Hub, Offline Hybrid AI Detector, Relations & Smart Editor

## God Nodes (most connected - your core abstractions)
1. `AppResult` - 357 edges
2. `AppState` - 126 edges
3. `errorMessage()` - 102 edges
4. `Button` - 83 edges
5. `react` - 60 edges
6. `lucide-react` - 57 edges
7. `Workspace()` - 51 edges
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
- `Frontend (`src/**`)` --references--> `ProjectTracker()`  [INFERRED]
  docs/contracts/m7-tracker.md → src/features/tracker/ProjectTracker.tsx

## Import Cycles
- None detected.

## Communities (106 total, 8 thin omitted)

### Community 0 - "commands.rs"
Cohesion: 0.10
Nodes (35): add_by_identifier(), add_tag_to_items(), add_to_collection(), AddResult, attach_pdf(), bibtex_for_items(), check_library(), close_library() (+27 more)

### Community 1 - "import.rs"
Cohesion: 0.06
Nodes (26): bibtex_import_with_pdf_and_dedupe(), csl_json_import(), csl_to_incoming(), ImportSummary, Incoming, Library, line_value(), read_zotero() (+18 more)

### Community 2 - "TrackerBoard.tsx"
Cohesion: 0.07
Nodes (45): Contract: M7, submission and revision tracker, Frontend (`src/**`), IPC commands (`src-tauri/src/tracker_commands.rs`, registered in `lib.rs`), Rust module `src-tauri/src/tracker/mod.rs`, Tests (test engineer), `tracker/letter.rs`, `tracker/snapshots.rs` (git2, one repo per project dir), `tracker/split.rs`: pure, no DB (+37 more)

### Community 3 - "annotations/mod.rs"
Cohesion: 0.07
Nodes (40): ANN_COLS, Annotation, AnnotationInput, annotations_cascade_with_item(), check_color(), COLORS, create_normalises_and_orders(), fts_count() (+32 more)

### Community 4 - "logparse.rs"
Cohesion: 0.14
Nodes (30): AT_LINES, CMD_TOKEN_RE, collect_tex_files(), current_file(), enrich(), enrich_all(), ENV_MISMATCH_RE, find_symbol_in_tex() (+22 more)

### Community 5 - "ItemDetail.tsx"
Cohesion: 0.07
Nodes (66): @tauri-apps/api, AiScoreBadge(), Select(), Textarea, AddDialog(), addIdentifiers(), addManual(), pickPdfs() (+58 more)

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
Cohesion: 0.10
Nodes (36): Kbd(), flushPendingResponses(), pendingFlushes, Banner(), LetterDialog(), State, PasteReviewsDialog(), save() (+28 more)

### Community 13 - "types.ts"
Cohesion: 0.05
Nodes (72): Tauri commands (register in `src-tauri/src/lib.rs`), aiScoreTone(), BrainstormTab(), submitAdd(), brainstormToLatexOutline(), SECTIONS, STATUS_STYLE, inFlightComment (+64 more)

### Community 14 - "setup"
Cohesion: 0.10
Nodes (38): add_comments_accepts_an_empty_draft_and_letter_still_renders(), add_comments_appends_after_max_even_after_reorder_and_delete(), add_comments_appends_in_order_with_defaults(), cards_count_open_comments_of_latest_round_only(), cards_empty_library(), cards_follow_latest_round_after_deleting_it(), d(), delete_comment_removes_only_that_comment() (+30 more)

### Community 15 - "App.tsx"
Cohesion: 0.06
Nodes (50): @tauri-apps/plugin-updater@^2.14.1, @tauri-apps/plugin-updater, App(), KnowledgeGraphPage, Lazy(), ProjectTracker, ReaderPage, TrackerBoard (+42 more)

### Community 16 - "steps"
Cohesion: 0.07
Nodes (30): name, runs-on, steps, concurrency, cancel-in-progress, group, name, runs-on (+22 more)

### Community 17 - "package.json"
Cohesion: 0.08
Nodes (31): description, devDependencies, tailwindcss@^4.0.0, @tailwindcss/vite@^4.0.0, @tauri-apps/cli@^2, @types/node@^20.11.0, @types/react@^19.1.8, @types/react-dom@^19.1.6 (+23 more)

### Community 18 - "dependencies"
Cohesion: 0.06
Nodes (33): dependencies, clsx@^2.1.1, @codemirror/commands@^6.11.2, @codemirror/lint@^6.9.8, @codemirror/search@^6.7.3, @codemirror/state@^6.7.6, @lezer/highlight@^1.2.5, lucide-react@^0.460.0 (+25 more)

### Community 19 - "Button"
Cohesion: 0.12
Nodes (32): Button, Dialog(), Choice, CHOICE_DESCRIPTIONS, ConflictResolverModal(), Props, GitHubSignInModal(), initialsOf() (+24 more)

### Community 20 - "tracker/mod.rs"
Cohesion: 0.10
Nodes (21): COMMENT_COLS, COMMENT_STATUSES, CommentDraft, DeadlineAlert, deadlines_window(), draft(), letter_compiles_from_subdir(), Library (+13 more)

### Community 21 - "snapshots.rs"
Cohesion: 0.09
Nodes (16): AUTHOR_EMAIL, AUTHOR_NAME, BRANCH, diff_snapshots(), DiffLine, EXCLUDE_RULES, FileDiff, find_commit() (+8 more)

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
Cohesion: 0.12
Nodes (28): AnnotationCard, AnnotationList(), DEFAULT_MATRIX_COLUMNS, defaultLitMatrix(), exportMatrixToCsv(), exportMatrixToLatex(), LitMatrixState, loadLitMatrix() (+20 more)

### Community 26 - "pdf_embed.rs"
Cohesion: 0.06
Nodes (54): apply_decode_parms(), build_annotation_dict(), build_pdf15_objstm_xref_stream(), build_two_page_classic_pdf(), ByteFmtSink, color_to_rgb(), decode_stream_filter(), DictEntrySpan (+46 more)

### Community 28 - "fetch-tectonic.mjs"
Cohesion: 0.20
Nodes (7): archive, argTriple, isWin, outDir, outFile, root, tmp

### Community 29 - "ReaderPage.tsx"
Cohesion: 0.09
Nodes (33): Frontend-dev: icon and update UI, ComingSoon(), AiDetectorPanel(), HumanizeComingSoonButton(), EmptyState(), writeText(), EMPTY, IconBtn() (+25 more)

### Community 30 - "compilerOptions"
Cohesion: 0.09
Nodes (21): compilerOptions, allowImportingTsExtensions, baseUrl, isolatedModules, jsx, lib, module, moduleResolution (+13 more)

### Community 31 - "tauri.mjs"
Cohesion: 0.15
Nodes (10): @tailwindcss/vite, DEV_CONFIG_PATH, resolveTauriArgs(), root, binPath, cliPkg, cliPkgPath, forwarded (+2 more)

### Community 32 - "Editor.tsx"
Cohesion: 0.10
Nodes (23): @codemirror/language@^6.13.1, @codemirror/legacy-modes@^6.5.5, @codemirror/view@^6.44.2, @replit/codemirror-vim@^6.4.0, @codemirror/language, @codemirror/legacy-modes, @codemirror/view, @replit/codemirror-vim (+15 more)

### Community 33 - "super"
Cohesion: 0.12
Nodes (9): DB_FILE, hostname(), LibraryInfo, LOCK_FILE, open_creates_layout_and_lock(), c(), PREAMBLE, renders_groups_and_links() (+1 more)

### Community 34 - "ai_detector/mod.rs"
Cohesion: 0.08
Nodes (52): AI_DISCOURSE, AI_SAMPLE, AiFlaggedSpan, AiNgramHit, AiReport, AiSignalBreakdown, analyze_blocks(), analyze_plain_text() (+44 more)

### Community 35 - "snapshot"
Cohesion: 0.21
Nodes (16): concurrent_snapshots_all_succeed(), snapshot(), stale_index_lock_is_recovered(), diff_against_working_files_includes_untracked_and_skips_build(), diff_between_two_snapshots(), find(), list_snapshots_caps_at_200(), list_snapshots_without_repo_is_empty() (+8 more)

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

### Community 41 - "ids.rs"
Cohesion: 0.15
Nodes (13): arxiv_base(), ARXIV_RE, ARXIV_STRICT_RE, ascii_fold(), clean_doi(), DOI_RE, find_identifier_in_text(), Identifier (+5 more)

### Community 42 - "AppState"
Cohesion: 0.10
Nodes (33): AppResult, compile_project(), CompileLine, CompileResponse, create_project(), create_project_entry(), delete_project(), delete_project_entry() (+25 more)

### Community 43 - "PageView.tsx"
Cohesion: 0.05
Nodes (66): Contract: M4, built-in PDF reader with highlights and notes, Data model (backend), Frontend geometry helpers: `src/features/reader/geometry.ts`, Markdown export format (exact), Reader UI (frontend), Rust module `src-tauri/src/annotations/mod.rs`, pdfjs-dist@~4.10.38, pdfjs-dist (+58 more)

### Community 44 - "build"
Cohesion: 0.17
Nodes (12): env, name, needs, runs-on, strategy, VERSION, platform, target (+4 more)

### Community 45 - "with"
Cohesion: 0.17
Nodes (12): with, args, cache, fetch-depth, includeUpdaterJson, key, node-version, releaseId (+4 more)

### Community 46 - "KnowledgeGraphPage.tsx"
Cohesion: 0.11
Nodes (33): buildKnowledgeGraph(), CANVAS_HEIGHT, CANVAS_WIDTH, clamp(), collectionNodeId(), deterministicHash(), filterGraph(), FilterGraphResult (+25 more)

### Community 47 - "webrtcProvider.ts"
Cohesion: 0.17
Nodes (19): BroadcastEnvelope, ByteReader, DEFAULT_ICE_SERVERS, encodeAwarenessFrame(), encodeQueryAwarenessFrame(), encodeSyncStep1Frame(), encodeSyncStep2Frame(), encodeUpdateFrame() (+11 more)

### Community 48 - "analysis.ts"
Cohesion: 0.33
Nodes (9): balanced(), cleanTitle(), labels(), LEVELS, outline(), OutlineEntry, stripComment(), DOC (+1 more)

### Community 49 - "templates.rs"
Cohesion: 0.24
Nodes (10): ACM, ARTICLE, ELSEVIER, find(), IEEE, LNCS, render(), Template (+2 more)

### Community 50 - "submission.rs"
Cohesion: 0.09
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
Cohesion: 0.15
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

### Community 62 - "migrations.rs"
Cohesion: 0.25
Nodes (5): V1, V2, V3, V4, V5

### Community 63 - "metadata.rs"
Cohesion: 0.25
Nodes (11): arxiv_parsing(), client(), crossref_parsing(), fetch(), fetch_arxiv(), fetch_crossref(), first_str(), parse_arxiv() (+3 more)

### Community 64 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 65 - "CollabSession"
Cohesion: 0.11
Nodes (10): y-protocols, yjs, AwarenessUserState, cleanLogin(), CollabSession, generatePeerId(), PEER_COLORS, pickPeerColor() (+2 more)

### Community 70 - "tauri.dev.conf.json"
Cohesion: 0.33
Nodes (5): app, windows, identifier, productName, $schema

### Community 71 - "projects/mod.rs"
Cohesion: 0.14
Nodes (16): bibliography_files(), BIBLIOGRAPHY_RE, BibSync, cite_keys(), CITE_RE, COLS, COMMENT_RE, FileEntry (+8 more)

### Community 72 - "check.mjs"
Cohesion: 0.22
Nodes (3): args, ROOT, TAURI_DIR

### Community 73 - "train_model.py"
Cohesion: 0.06
Nodes (48): build_corpus(), fill(), gen_ai_claude(), gen_ai_gemini(), gen_ai_gpt4(), gen_ai_llama(), gen_ai_subtle_rewrite(), gen_human_clinical_bio() (+40 more)

### Community 75 - "findReplace.ts"
Cohesion: 0.26
Nodes (13): applyPreserveCase(), buildFindRegex(), escapeRegex(), findMatchesInText(), FindOptions, latexCommentStart(), ProjectSearchHit, searchProjectFiles() (+5 more)

### Community 76 - "completions.ts"
Cohesion: 0.29
Nodes (9): @codemirror/autocomplete@^6.20.4, @codemirror/autocomplete, citeSource(), commandSource(), ENVIRONMENTS, fileSource(), latexCompletions(), refSource() (+1 more)

### Community 77 - "Workspace.tsx"
Cohesion: 0.06
Nodes (48): AutoSyncOutcome, formatLeaveLiveToast(), formatSnapshotToast(), syncSnapshotToGitHubIfConnected(), { githubAuthStatus, githubSyncProject }, CitePicker(), buildFtsClaimQuery(), ClaimCitationMatch (+40 more)

### Community 78 - "Snapshots.tsx"
Cohesion: 0.09
Nodes (34): Scope, formatShortRelative(), HistoryFilter, HistorySource, initialsFor(), mergeHistory(), MONTHS, parseTimestamp() (+26 more)

### Community 79 - "react-router-dom"
Cohesion: 0.15
Nodes (18): react-router-dom, CATEGORY_ORDER, CommandPalette(), NAV, RailLink(), Shell(), Check(), Section() (+10 more)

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

### Community 84 - "Library"
Cohesion: 0.15
Nodes (10): count(), search(), Library, count(), date(), force_stage(), set_deadline(), smoke_full_tracker_flow() (+2 more)

### Community 85 - "NotesTab.tsx"
Cohesion: 0.23
Nodes (17): Input, ChecklistTab(), addCustom(), seedStandard(), STANDARD_SUBMISSION_CHECKS, NOTE_TEMPLATES, NotesTab(), addTodo() (+9 more)

### Community 86 - "AppError"
Cohesion: 0.14
Nodes (10): AppError, Db, Git, Http, Io, Json, Migration, Msg (+2 more)

### Community 87 - "api_headers"
Cohesion: 0.23
Nodes (24): accept_invitation(), api_headers(), check_github_response(), create_blob(), create_repo(), download_tree_blobs(), fetch_blob_bytes(), fetch_commit_head() (+16 more)

### Community 88 - "react"
Cohesion: 0.11
Nodes (41): clsx, lucide-react, react, @tanstack/react-query, @tauri-apps/plugin-dialog, @tauri-apps/plugin-opener, Kind, Toast (+33 more)

### Community 89 - "synctex.rs"
Cohesion: 0.20
Nodes (7): forward_and_inverse(), Node, parse_nums(), PdfLocation, SAMPLE, SourceLocation, SyncTex

### Community 90 - "load_auth"
Cohesion: 0.26
Nodes (16): auth_path(), auth_status(), effective_client_id(), fetch_authenticated_user(), GitHubAuthStatus, GitHubDevicePoll, GitHubDeviceStart, GitHubUser (+8 more)

### Community 91 - "compile.rs"
Cohesion: 0.23
Nodes (8): compile(), CompileResult, compiles_template_with_citation(), EXE, manual_compile(), project_file_mapper(), tectonic_path(), which()

### Community 92 - "ItemTable"
Cohesion: 0.32
Nodes (8): findCollectionDropTarget(), formatDragLabel(), hasExceededDragThreshold(), InternalDragState, resolveDraggedIds(), useInternalDrag, ItemTable(), onRowPointerDown()

### Community 93 - "MathParser"
Cohesion: 0.40
Nodes (3): escapeHtml(), MathParser, renderLatexMathHtml()

### Community 94 - "restore_snapshot"
Cohesion: 0.32
Nodes (12): clear_stale_locks(), ensure_exclude(), gitdir(), has_changes(), index_entries(), open_or_init(), open_repo(), repo() (+4 more)

### Community 95 - "tex_cache.rs"
Cohesion: 0.21
Nodes (10): cache_status(), cache_status_returns_sane_metadata(), computes_recursive_cache_dir_size_and_file_count(), dir_stats(), TempDirGuard, TexCacheStatus, TexCacheWarmResult, warm_offline_cache() (+2 more)

### Community 96 - "sync_project_files"
Cohesion: 0.36
Nodes (8): is_binary(), build_sync_conflict(), combine_both_versions(), ConflictResolution, display_conflict_side(), GitHubSyncResult, sync_project_files(), SyncConflict

### Community 97 - "LiveCollabBar.tsx"
Cohesion: 0.29
Nodes (8): CollabSessionOptions, LiveCollabBar(), LiveCollabBarProps, peerInitials(), peerTooltip(), CollabConnectionState, CollabPeerInfo, getFeatureAccess()

### Community 98 - "bibtex.rs"
Cohesion: 0.36
Nodes (7): authors_field(), BibOptions, escape(), item_to_bibtex(), items_to_bibtex(), protect_title(), serializes_article()

### Community 99 - "set-version.mjs"
Cohesion: 0.18
Nodes (5): FILES, repoRoot, args, paths, root

### Community 100 - "commit_tree"
Cohesion: 0.36
Nodes (7): commit_tree(), head_commit(), list_snapshots(), short(), signature(), Snapshot, to_snapshot()

### Community 101 - "entitlements.ts"
Cohesion: 0.28
Nodes (10): GitHubAccountSection(), canConfigureSignalingUrl(), FeatureAccess, getActivePlanTier(), getCollabSignalingUrl(), hasBuiltInSignalingUrl(), isPlanTier(), PlanTier (+2 more)

### Community 102 - "commandPaletteLogic.ts"
Cohesion: 0.36
Nodes (6): CommandCategory, CommandEntry, filterCommands(), isSubsequence(), scoreCommand(), SAMPLE

### Community 103 - "writingGoals.ts"
Cohesion: 0.39
Nodes (7): computeWritingStreak(), DEFAULT_DAILY_TARGET, defaultWritingGoals(), loadWritingGoals(), recordWordCountSample(), todayKey(), WritingGoalsState

## Knowledge Gaps
- **29 isolated node(s):** `prereviseresearch`, `Direct`, `Compressed`, `Free`, `Null` (+24 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 682 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **8 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AppResult` connect `AppState` to `commands.rs`, `import.rs`, `annotations/mod.rs`, `tracker/mod.rs`, `snapshots.rs`, `AppResult`, `latexdiff.rs`, `pdf_embed.rs`, `super`, `snapshot`, `figures.rs`, `github/mod.rs`, `hub.rs`, `submission.rs`, `git_remote.rs`, `relations.rs`, `github_commands.rs`, `.get_project`, `metadata.rs`, `projects/mod.rs`, `annotation_commands.rs`, `merge.rs`, `Library`, `AppError`, `api_headers`, `synctex.rs`, `load_auth`, `compile.rs`, `restore_snapshot`, `tex_cache.rs`, `sync_project_files`, `commit_tree`, `.project_dir_by_id`?**
  _High betweenness centrality (0.119) - this node is a cross-community bridge._
- **What connects `prereviseresearch`, `Direct`, `Compressed` to the rest of the system?**
  _29 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `commands.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.09653092006033183 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `styleAudit.ts` to `TrackerBoard.tsx`, `release-config.test.ts`, `types.ts`, `App.tsx`, `package.json`, `RelatedPapersTab.tsx`, `tauri.mjs`, `PageView.tsx`, `analysis.ts`, `mathPreview.ts`, `CollabSession`, `findReplace.ts`, `Workspace.tsx`, `Snapshots.tsx`, `ItemTable`, `set-version.mjs`, `entitlements.ts`, `commandPaletteLogic.ts`, `writingGoals.ts`?**
  _High betweenness centrality (0.033) - this node is a cross-community bridge._
- **Should `import.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.056314699792960665 - nodes in this community are weakly interconnected._
- **Why does `AppError` connect `AppError` to `commands.rs`, `import.rs`, `annotations/mod.rs`, `annotations/tests.rs`, `tracker/mod.rs`, `snapshots.rs`, `AppResult`, `latexdiff.rs`, `pdf_embed.rs`, `super`, `github/mod.rs`, `hub.rs`, `AppState`, `submission.rs`, `git_remote.rs`, `relations.rs`, `github_commands.rs`, `metadata.rs`, `projects/mod.rs`, `annotation_commands.rs`, `merge.rs`, `synctex.rs`, `compile.rs`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._
- **Should `TrackerBoard.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06578947368421052 - nodes in this community are weakly interconnected._