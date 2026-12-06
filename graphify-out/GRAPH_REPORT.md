# Graph Report - PreReviseSresearch  (2026-12-06)

## Corpus Check
- 178 files · ~161,655 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .toml 1, .css 1)

## Summary
- 2377 nodes · 6506 edges · 105 communities (98 shown, 7 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 77 edges (avg confidence: 0.9)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `27d232bc`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- commands.rs
- import.rs
- ProjectTracker.tsx
- annotations/mod.rs
- logparse.rs
- ItemDetail.tsx
- annotations/tests.rs
- version.test.ts
- tracker/tests.rs
- ids.rs
- bundle
- release-config.test.ts
- queries.ts
- types.ts
- setup
- updater.ts
- steps
- package.json
- dependencies
- LeftSidebar.tsx
- tracker/mod.rs
- snapshots.rs
- AppResult
- split.rs
- latexdiff.rs
- Input
- react
- geometry.ts
- fetch-tectonic.mjs
- ReaderPage.tsx
- compilerOptions
- tauri.mjs
- Editor.tsx
- path
- ai_detector/mod.rs
- snapshot
- PreReviseResearch
- figures.rs
- super
- hub.rs
- env
- Contract: M7, submission and revision tracker
- AppState
- PageView.tsx
- build
- with
- KnowledgeGraphPage.tsx
- PreReviseResearch
- bibtex.rs
- templates.rs
- submission.rs
- git_remote.rs
- release.yml
- steps
- usePdfDocument.ts
- set-version.mjs
- jobs
- create-release
- scripts
- mathPreview.ts
- .get_project
- compilerOptions
- migrations.rs
- selection.ts
- default.json
- projects/mod.rs
- prereviseresearch
- tauri.dev.conf.json
- relations.rs
- check.mjs
- train_model.py
- AGENTS.md
- findReplace.ts
- RightSidebar.tsx
- Workspace.tsx
- ProjectTracker.tsx
- App.tsx
- Contract: M4, built-in PDF reader with highlights and notes
- annotation_commands.rs
- Contract: M8, app icon, auto-updater, release CI (macOS and Windows)
- PreReviseResearch: roadmap and handoff
- main
- ProjectTracker.tsx
- path
- compile.rs
- Features
- M9 Contract — v0.1.6 Research Hub, Offline Hybrid AI Detector, Relations & Smart Editor
- synctex.rs
- ProblemsPanel.tsx
- notifications.ts
- PdfPreview.tsx
- MathParser
- tex_cache.rs
- language.ts
- analysis.ts
- diff.test.ts
- Library
- dates.ts
- commandPaletteLogic.ts
- FileTree.tsx
- Welcome

## God Nodes (most connected - your core abstractions)
1. `AppResult` - 281 edges
2. `AppState` - 110 edges
3. `errorMessage()` - 89 edges
4. `Button` - 70 edges
5. `react` - 55 edges
6. `lucide-react` - 51 edges
7. `Workspace()` - 43 edges
8. `Input` - 40 edges
9. `Library` - 39 edges
10. `clsx` - 38 edges

## Surprising Connections (you probably didn't know these)
- `Team workflow (use for every feature-sized task)` --references--> `main()`  [INFERRED]
  CLAUDE.md → scripts/ai_detector/train_model.py
- `Decisions (from the user)` --references--> `main()`  [INFERRED]
  docs/contracts/m8-release.md → scripts/ai_detector/train_model.py
- `2. Open item: finish the first release (do this before M7)` --references--> `main()`  [INFERRED]
  docs/ROADMAP.md → scripts/ai_detector/train_model.py
- `6. Environment reminders (this Mac)` --references--> `main()`  [INFERRED]
  docs/ROADMAP.md → scripts/ai_detector/train_model.py
- `Scope` --references--> `PdfPreview()`  [INFERRED]
  docs/ROADMAP.md → src/features/write/PdfPreview.tsx

## Import Cycles
- None detected.

## Communities (105 total, 7 thin omitted)

### Community 0 - "commands.rs"
Cohesion: 0.12
Nodes (36): add_by_identifier(), add_tag_to_items(), add_to_collection(), AddResult, AppState, attach_pdf(), bibtex_for_items(), check_library() (+28 more)

### Community 1 - "import.rs"
Cohesion: 0.07
Nodes (23): bibtex_import_with_pdf_and_dedupe(), csl_json_import(), csl_to_incoming(), ImportSummary, Incoming, Library, line_value(), read_zotero() (+15 more)

### Community 2 - "ProjectTracker.tsx"
Cohesion: 0.13
Nodes (34): formatPlainDate(), Header(), ProjectTracker(), Tab, TABS, DONE_STAGES, STAGE_DOT, STAGE_PILL (+26 more)

### Community 3 - "annotations/mod.rs"
Cohesion: 0.07
Nodes (40): ANN_COLS, Annotation, AnnotationInput, annotations_cascade_with_item(), check_color(), COLORS, create_normalises_and_orders(), fts_count() (+32 more)

### Community 4 - "logparse.rs"
Cohesion: 0.14
Nodes (30): AT_LINES, CMD_TOKEN_RE, collect_tex_files(), current_file(), enrich(), enrich_all(), ENV_MISMATCH_RE, find_symbol_in_tex() (+22 more)

### Community 5 - "ItemDetail.tsx"
Cohesion: 0.09
Nodes (43): Kbd(), Select(), Textarea, copyBib(), exportBib(), AddToCollection(), BulkPanel(), DetailInner() (+35 more)

### Community 6 - "annotations/tests.rs"
Cohesion: 0.13
Nodes (45): annotation_and_note_text_is_searchable(), annotation_serializes_camel_case(), count(), create_and_list_round_trip_all_fields(), create_for_unknown_item_is_not_found(), create_rejects_page_zero_and_negative(), create_rejects_unknown_color(), create_rejects_unknown_kind() (+37 more)

### Community 7 - "version.test.ts"
Cohesion: 0.20
Nodes (12): Backend-dev: Rust, Tauri config, scripts, CI, Test-engineer: phase 1 tests, applyVersion(), computeVersion(), findTopLevelStringValue(), PLAIN_RE, replaceCargoVersion(), replaceJsonVersion() (+4 more)

### Community 8 - "tracker/tests.rs"
Cohesion: 0.08
Nodes (11): render_response_letter(), letter_comment_block_shape(), letter_escapes_reviewer_and_text_but_not_response(), letter_groups_reviewers_in_first_appearance_order(), LETTER_HEAD, letter_header_omits_empty_venue(), letter_header_with_venue(), letter_pending_response_and_linked_file_suffix() (+3 more)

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
Nodes (33): Scope, @tanstack/react-query, flushPendingResponses(), pendingFlushes, Banner(), LetterDialog(), State, CommentCard (+25 more)

### Community 13 - "types.ts"
Cohesion: 0.06
Nodes (63): Popover, BrainstormTab(), submitAdd(), brainstormToLatexOutline(), SECTIONS, STATUS_STYLE, inFlightComment, useBrainstormItems() (+55 more)

### Community 14 - "setup"
Cohesion: 0.11
Nodes (38): add_comments_accepts_an_empty_draft_and_letter_still_renders(), add_comments_appends_after_max_even_after_reorder_and_delete(), add_comments_appends_in_order_with_defaults(), cards_count_open_comments_of_latest_round_only(), cards_empty_library(), cards_follow_latest_round_after_deleting_it(), d(), delete_comment_removes_only_that_comment() (+30 more)

### Community 15 - "updater.ts"
Cohesion: 0.11
Nodes (25): @tauri-apps/api@^2, @tauri-apps/api, @tauri-apps/plugin-updater, UpdateBanner(), onInstall(), AboutUpdates(), onCheck(), appVersion() (+17 more)

### Community 16 - "steps"
Cohesion: 0.07
Nodes (30): name, runs-on, steps, concurrency, cancel-in-progress, group, name, runs-on (+22 more)

### Community 17 - "package.json"
Cohesion: 0.08
Nodes (32): description, devDependencies, tailwindcss@^4.0.0, @tailwindcss/vite@^4.0.0, @tauri-apps/cli@^2, @types/node@^20.11.0, @types/react@^19.1.8, @types/react-dom@^19.1.6 (+24 more)

### Community 18 - "dependencies"
Cohesion: 0.07
Nodes (28): dependencies, clsx@^2.1.1, @codemirror/autocomplete@^6.20.4, @codemirror/commands@^6.11.2, @codemirror/lint@^6.9.8, @codemirror/search@^6.7.3, lucide-react@^0.460.0, pdfjs-dist@~4.10.38 (+20 more)

### Community 19 - "LeftSidebar.tsx"
Cohesion: 0.31
Nodes (8): LeftSidebar(), Outline(), OutlineItem(), OutlineNode, Size, TabBtn(), Thumb, Thumbnails()

### Community 20 - "tracker/mod.rs"
Cohesion: 0.10
Nodes (21): COMMENT_COLS, COMMENT_STATUSES, CommentDraft, DeadlineAlert, deadlines_window(), draft(), letter_compiles_from_subdir(), Library (+13 more)

### Community 21 - "snapshots.rs"
Cohesion: 0.06
Nodes (46): AppError, Db, Git, Http, Io, Json, Migration, Msg (+38 more)

### Community 22 - "AppResult"
Cohesion: 0.07
Nodes (42): add_review_comments(), analyze_item_ai(), analyze_project_ai(), blocking(), create_brainstorm_item(), create_discussion(), create_project_task(), create_review_round() (+34 more)

### Community 23 - "split.rs"
Cohesion: 0.13
Nodes (21): COMMENTS_LABEL_RE, d(), EDITOR_RE, finish(), Header, header(), Editor, Reviewer (+13 more)

### Community 24 - "latexdiff.rs"
Cohesion: 0.06
Nodes (58): ARG_PROTECTED_CMDS, build_revision_diff_pdf(), ChangeKind, Add, Del, coalesce_prose_hunks(), diff_latex_body(), diff_paragraph_hunk() (+50 more)

### Community 25 - "Input"
Cohesion: 0.10
Nodes (37): Input, writeText(), exportNotes(), DiscussionTab(), exportMarkdown(), submit(), KIND_META, DEFAULT_MATRIX_COLUMNS (+29 more)

### Community 26 - "react"
Cohesion: 0.11
Nodes (36): clsx, lucide-react, react, react-router-dom, @tauri-apps/plugin-dialog, @tauri-apps/plugin-opener, CATEGORY_ORDER, CommandPalette() (+28 more)

### Community 27 - "geometry.ts"
Cohesion: 0.17
Nodes (21): Frontend geometry helpers: `src/features/reader/geometry.ts`, bbox(), bottom(), clientRectsToPdfRects(), contains(), cornersBox(), mergeLineRects(), pdfRectsToCss() (+13 more)

### Community 28 - "fetch-tectonic.mjs"
Cohesion: 0.20
Nodes (7): archive, argTriple, isWin, outDir, outFile, root, tmp

### Community 29 - "ReaderPage.tsx"
Cohesion: 0.16
Nodes (17): EMPTY, IconBtn(), isMac, PageInput(), PagePlaceholder, Reader(), onMouseUp(), readSelection() (+9 more)

### Community 30 - "compilerOptions"
Cohesion: 0.09
Nodes (21): compilerOptions, allowImportingTsExtensions, baseUrl, isolatedModules, jsx, lib, module, moduleResolution (+13 more)

### Community 31 - "tauri.mjs"
Cohesion: 0.15
Nodes (10): @tailwindcss/vite, DEV_CONFIG_PATH, resolveTauriArgs(), root, binPath, cliPkg, cliPkgPath, forwarded (+2 more)

### Community 32 - "Editor.tsx"
Cohesion: 0.12
Nodes (22): @codemirror/autocomplete, aiDecoEffect, aiDecoField, Editor, flashEffect, flashField, FlashKind, loadVim() (+14 more)

### Community 33 - "path"
Cohesion: 0.24
Nodes (5): c(), latex_escape(), PREAMBLE, renders_groups_and_links(), write_atomic()

### Community 34 - "ai_detector/mod.rs"
Cohesion: 0.09
Nodes (49): AI_DISCOURSE, AI_SAMPLE, AiFlaggedSpan, AiNgramHit, AiReport, AiSignalBreakdown, analyze_blocks(), analyze_plain_text() (+41 more)

### Community 35 - "snapshot"
Cohesion: 0.23
Nodes (15): concurrent_snapshots_all_succeed(), snapshot(), diff_against_working_files_includes_untracked_and_skips_build(), diff_between_two_snapshots(), find(), list_snapshots_caps_at_200(), list_snapshots_without_repo_is_empty(), restore_on_clean_tree_makes_no_backup() (+7 more)

### Community 36 - "PreReviseResearch"
Cohesion: 0.25
Nodes (7): Architecture, Commands (this machine), Conventions, graphify, Learned rules, PreReviseResearch, Team workflow (use for every feature-sized task)

### Community 37 - "figures.rs"
Cohesion: 0.25
Nodes (12): exists_with_any_ext(), EXTS, finds_missing_and_respects_graphicspath(), GRAPHICSPATH_RE, INCLUDE_RE, INNER_RE, MissingFigure, placeholder_pdf() (+4 more)

### Community 38 - "super"
Cohesion: 0.12
Nodes (5): DB_FILE, hostname(), LibraryInfo, LOCK_FILE, open_creates_layout_and_lock()

### Community 39 - "hub.rs"
Cohesion: 0.08
Nodes (19): AutoCheck, BRAINSTORM_SECTIONS, BRAINSTORM_STATUSES, BrainstormItem, build_readiness(), crud_roundtrip_for_notes_brainstorm_discussions_and_tasks(), DISCUSSION_KINDS, DiscussionEntry (+11 more)

### Community 40 - "env"
Cohesion: 0.14
Nodes (14): GITHUB_TOKEN, RELEASE_ID, RUN_NUMBER, SECRET_APPLE_CERTIFICATE, SECRET_APPLE_CERTIFICATE_PASSWORD, SECRET_APPLE_ID, SECRET_APPLE_PASSWORD, SECRET_APPLE_SIGNING_IDENTITY (+6 more)

### Community 41 - "Contract: M7, submission and revision tracker"
Cohesion: 0.25
Nodes (7): Contract: M7, submission and revision tracker, IPC commands (`src-tauri/src/tracker_commands.rs`, registered in `lib.rs`), Rust module `src-tauri/src/tracker/mod.rs`, Tests (test engineer), `tracker/letter.rs`, `tracker/snapshots.rs` (git2, one repo per project dir), `tracker/split.rs`: pure, no DB

### Community 42 - "AppState"
Cohesion: 0.10
Nodes (33): AppResult, compile_project(), CompileLine, CompileResponse, create_project(), create_project_entry(), delete_project(), delete_project_entry() (+25 more)

### Community 43 - "PageView.tsx"
Cohesion: 0.16
Nodes (22): findInPdf(), Hit, indexCache, IndexedPage, indexPage(), pageText(), rectsFor(), textCache (+14 more)

### Community 44 - "build"
Cohesion: 0.17
Nodes (12): env, name, needs, runs-on, strategy, VERSION, platform, target (+4 more)

### Community 45 - "with"
Cohesion: 0.17
Nodes (12): with, args, cache, fetch-depth, includeUpdaterJson, key, node-version, releaseId (+4 more)

### Community 46 - "KnowledgeGraphPage.tsx"
Cohesion: 0.09
Nodes (40): buildKnowledgeGraph(), CANVAS_HEIGHT, CANVAS_WIDTH, clamp(), collectionNodeId(), deterministicHash(), filterGraph(), FilterGraphResult (+32 more)

### Community 47 - "PreReviseResearch"
Cohesion: 0.18
Nodes (8): Build from source, Contributing, Download, FAQ, Keyboard shortcuts, License, PreReviseResearch, Research paper manager, PDF reader, LaTeX editor and submission tracker for macOS and Windows

### Community 48 - "bibtex.rs"
Cohesion: 0.36
Nodes (7): authors_field(), BibOptions, escape(), item_to_bibtex(), items_to_bibtex(), protect_title(), serializes_article()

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

### Community 54 - "usePdfDocument.ts"
Cohesion: 0.32
Nodes (7): pdfjs-dist, PageSize, PdfDoc, sizeOf(), usePdfDocument(), extractPdfText(), loadPdf()

### Community 55 - "set-version.mjs"
Cohesion: 0.29
Nodes (3): args, paths, root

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
Cohesion: 0.24
Nodes (10): FileEntry, Library, overleaf_style_bibliography(), Project, project_lifecycle_and_bibliography(), rel_path(), row(), safe_join() (+2 more)

### Community 61 - "compilerOptions"
Cohesion: 0.25
Nodes (7): compilerOptions, allowSyntheticDefaultImports, composite, module, moduleResolution, skipLibCheck, include

### Community 62 - "migrations.rs"
Cohesion: 0.29
Nodes (4): V1, V2, V3, V4

### Community 63 - "selection.ts"
Cohesion: 0.53
Nodes (5): CssRect, clipRange(), collect(), PageSelection, selectionByPage()

### Community 64 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 65 - "projects/mod.rs"
Cohesion: 0.13
Nodes (13): bibliography_files(), BIBLIOGRAPHY_RE, BibSync, cite_keys(), CITE_RE, COLS, COMMENT_RE, finds_cite_keys() (+5 more)

### Community 70 - "tauri.dev.conf.json"
Cohesion: 0.33
Nodes (5): app, windows, identifier, productName, $schema

### Community 71 - "relations.rs"
Cohesion: 0.17
Nodes (11): CiteOccurrence, ItemProjectLink, ItemUsageSummary, Library, manual_links_for_item(), manual_links_for_project(), ProjectPaperLink, ProjectPapersReport (+3 more)

### Community 72 - "check.mjs"
Cohesion: 0.22
Nodes (3): args, ROOT, TAURI_DIR

### Community 73 - "train_model.py"
Cohesion: 0.18
Nodes (4): extract_style_vector(), norm_entropy(), split_sentences(), tokenize()

### Community 75 - "findReplace.ts"
Cohesion: 0.24
Nodes (14): EditorHandle, applyPreserveCase(), buildFindRegex(), escapeRegex(), findMatchesInText(), FindOptions, latexCommentStart(), ProjectSearchHit (+6 more)

### Community 76 - "RightSidebar.tsx"
Cohesion: 0.23
Nodes (14): zustand, AnnotationCard, AnnotationList(), KIND_ICON, NotesEditor(), RightSidebar(), formatLatexQuote(), formatNoteQuote() (+6 more)

### Community 77 - "Workspace.tsx"
Cohesion: 0.15
Nodes (23): BudgetStatus, evaluatePageBudget(), loadPageBudget(), PageBudgetConfig, PdfPageStats, savePageBudget(), VENUE_PRESETS, VenuePreset (+15 more)

### Community 78 - "ProjectTracker.tsx"
Cohesion: 0.08
Nodes (47): ComingSoon(), Button, Dialog(), EmptyState(), AddDialog(), addIdentifiers(), addManual(), pickPdfs() (+39 more)

### Community 79 - "App.tsx"
Cohesion: 0.21
Nodes (13): App(), KnowledgeGraphPage, Lazy(), ProjectTracker, ReaderPage, TrackerBoard, useTheme(), Workspace (+5 more)

### Community 80 - "Contract: M4, built-in PDF reader with highlights and notes"
Cohesion: 0.22
Nodes (8): Contract: M4, built-in PDF reader with highlights and notes, Data model (backend), Markdown export format (exact), Reader UI (frontend), Rust module `src-tauri/src/annotations/mod.rs`, Tauri commands (register in `src-tauri/src/lib.rs`), Props, Annotation

### Community 81 - "annotation_commands.rs"
Cohesion: 0.33
Nodes (8): create_annotation(), delete_annotation(), export_annotations_markdown(), get_item_note(), list_annotations(), save_item_note(), set_last_page(), update_annotation()

### Community 82 - "Contract: M8, app icon, auto-updater, release CI (macOS and Windows)"
Cohesion: 0.40
Nodes (4): Contract: M8, app icon, auto-updater, release CI (macOS and Windows), Decisions (from the user), Frontend-dev: icon and update UI, Updater key

### Community 83 - "PreReviseResearch: roadmap and handoff"
Cohesion: 0.13
Nodes (15): 1. Status at a glance, 2. Open item: finish the first release (do this before M7), 3. M7: submission and revision tracker (next feature, team job), 4. Backlog (smaller items, roughly by value), 5.1 Reading → Writing Synthesis (Biggest Daily Bottleneck), 5.2 LaTeX Writing & Revision Superpowers (Overleaf-Killer UX), 5.3 Next-Gen Offline AI Detector & Privacy-First Pro Tier, 5.4 Capture, Sync & Collaboration (+7 more)

### Community 84 - "main"
Cohesion: 0.25
Nodes (6): Adding code signing later, How a release happens, Installing an unsigned build for the first time, One-time setup, Releasing PreReviseResearch, main()

### Community 85 - "ProjectTracker.tsx"
Cohesion: 0.16
Nodes (21): AiDetectorPanel(), AiScoreBadge(), aiScoreTone(), HumanizeComingSoonButton(), ChecklistTab(), addCustom(), seedStandard(), STANDARD_SUBMISSION_CHECKS (+13 more)

### Community 86 - "path"
Cohesion: 0.18
Nodes (8): Library, count(), date(), force_stage(), set_deadline(), smoke_full_tracker_flow(), upcoming_deadlines_cross_year_boundary(), upcoming_deadlines_windows_and_sorting()

### Community 87 - "compile.rs"
Cohesion: 0.21
Nodes (8): compile(), CompileResult, compiles_template_with_citation(), EXE, manual_compile(), project_file_mapper(), tectonic_path(), which()

### Community 88 - "Features"
Cohesion: 0.33
Nodes (6): Features, Journal submission and peer-review tracker, LaTeX editor with live PDF preview (an offline Overleaf alternative), Local-first and private, PDF reader with highlights and notes, Reference manager and citation library

### Community 90 - "synctex.rs"
Cohesion: 0.20
Nodes (7): forward_and_inverse(), Node, parse_nums(), PdfLocation, SAMPLE, SourceLocation, SyncTex

### Community 91 - "ProblemsPanel.tsx"
Cohesion: 0.14
Nodes (17): auditLatexStyle(), buildLineStarts(), buildMaskedProse(), collectDefinedAcronyms(), COMMON_ACRONYMS, HYPHEN_PAIRS, matchCase(), offsetToLine() (+9 more)

### Community 92 - "notifications.ts"
Cohesion: 0.25
Nodes (11): formatDaysLeft(), checkOnce(), loadStore(), notificationKey(), notificationText(), NOTIFY_AT, pickNotifications(), saveStore() (+3 more)

### Community 93 - "PdfPreview.tsx"
Cohesion: 0.21
Nodes (11): buildPdfPageStats(), detectReferencesStartPage(), IconBtn(), PdfPage, PdfPreview(), Props, Zoom, CompileStatus (+3 more)

### Community 94 - "MathParser"
Cohesion: 0.40
Nodes (3): escapeHtml(), MathParser, renderLatexMathHtml()

### Community 95 - "tex_cache.rs"
Cohesion: 0.21
Nodes (10): cache_status(), cache_status_returns_sane_metadata(), computes_recursive_cache_dir_size_and_file_count(), dir_stats(), TempDirGuard, TexCacheStatus, TexCacheWarmResult, warm_offline_cache() (+2 more)

### Community 96 - "language.ts"
Cohesion: 0.15
Nodes (12): @codemirror/language@^6.13.1, @codemirror/legacy-modes@^6.5.5, @codemirror/view@^6.44.2, @lezer/highlight@^1.2.5, @codemirror/language, @codemirror/legacy-modes, @codemirror/view, @lezer/highlight (+4 more)

### Community 97 - "analysis.ts"
Cohesion: 0.27
Nodes (10): balanced(), cleanTitle(), labels(), LEVELS, outline(), OutlineEntry, stripComment(), DOC (+2 more)

### Community 98 - "diff.test.ts"
Cohesion: 0.23
Nodes (6): empty(), SideCell, SideRow, EMPTY, toSideBySide(), DiffLine

### Community 99 - "Library"
Cohesion: 0.22
Nodes (3): Collection, Library, Tag

### Community 100 - "dates.ts"
Cohesion: 0.36
Nodes (6): Frontend (`src/**`), daysUntil(), DeadlineTone, deadlineTone(), parseLocalDate(), RFC-3339

### Community 101 - "commandPaletteLogic.ts"
Cohesion: 0.36
Nodes (6): CommandCategory, CommandEntry, filterCommands(), isSubsequence(), scoreCommand(), SAMPLE

### Community 102 - "FileTree.tsx"
Cohesion: 0.43
Nodes (5): buildTree(), FileTree(), iconFor(), Node, TinyBtn()

### Community 104 - "Welcome"
Cohesion: 0.67
Nodes (4): ChoiceCard(), Welcome(), openAt(), pick()

## Knowledge Gaps
- **20 isolated node(s):** `prereviseresearch`, `NoLibrary`, `Msg`, `NotFound`, `Db` (+15 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 581 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AppResult` connect `AppState` to `commands.rs`, `import.rs`, `annotations/mod.rs`, `ids.rs`, `tracker/mod.rs`, `snapshots.rs`, `AppResult`, `latexdiff.rs`, `path`, `snapshot`, `figures.rs`, `super`, `hub.rs`, `submission.rs`, `git_remote.rs`, `.get_project`, `projects/mod.rs`, `relations.rs`, `annotation_commands.rs`, `path`, `compile.rs`, `synctex.rs`, `tex_cache.rs`, `Library`, `.project_dir_by_id`?**
  _High betweenness centrality (0.104) - this node is a cross-community bridge._
- **What connects `prereviseresearch`, `NoLibrary`, `Msg` to the rest of the system?**
  _20 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `commands.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.12066365007541478 - nodes in this community are weakly interconnected._
- **Why does `AppError` connect `snapshots.rs` to `commands.rs`, `import.rs`, `path`, `annotations/mod.rs`, `projects/mod.rs`, `annotations/tests.rs`, `relations.rs`, `hub.rs`, `ids.rs`, `AppState`, `submission.rs`, `git_remote.rs`, `tracker/mod.rs`, `AppResult`, `compile.rs`, `latexdiff.rs`, `synctex.rs`?**
  _High betweenness centrality (0.024) - this node is a cross-community bridge._
- **Should `import.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.07199032062915911 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `package.json` to `analysis.ts`, `diff.test.ts`, `dates.ts`, `commandPaletteLogic.ts`, `version.test.ts`, `mathPreview.ts`, `ProblemsPanel.tsx`, `release-config.test.ts`, `findReplace.ts`, `RightSidebar.tsx`, `KnowledgeGraphPage.tsx`, `Workspace.tsx`, `ProjectTracker.tsx`, `Input`, `geometry.ts`, `notifications.ts`, `PdfPreview.tsx`, `tauri.mjs`?**
  _High betweenness centrality (0.020) - this node is a cross-community bridge._
- **Should `ProjectTracker.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.12955465587044535 - nodes in this community are weakly interconnected._