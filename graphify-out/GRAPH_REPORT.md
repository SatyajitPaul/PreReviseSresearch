# Graph Report - PreReviseSresearch  (2026-12-06)

## Corpus Check
- 143 files · ~121,568 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .toml 1, .css 1)

## Summary
- 1990 nodes · 5366 edges · 93 communities (86 shown, 7 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 73 edges (avg confidence: 0.9)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `8a7b86c7`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- commands.rs
- import.rs
- ProjectTracker.tsx
- annotations/mod.rs
- logparse.rs
- errorMessage
- annotations/tests.rs
- version.test.ts
- tracker/tests.rs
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
- geometry.test.ts
- updater.ts
- Workspace.tsx
- geometry.ts
- fetch-tectonic.mjs
- ReaderPage.tsx
- compilerOptions
- tauri.mjs
- Editor.tsx
- letter.rs
- ai_detector/mod.rs
- Snapshots.tsx
- PreReviseResearch
- LetterDialog.tsx
- settings.rs
- AppResult
- env
- Contract: M7, submission and revision tracker
- AppState
- PageView.tsx
- build
- with
- diff.test.ts
- PreReviseResearch
- bibtex.rs
- templates.rs
- completions.ts
- ProjectTracker.tsx
- release.yml
- steps
- usePdfDocument.ts
- set-version.mjs
- jobs
- create-release
- scripts
- find.ts
- hub.rs
- compilerOptions
- migrations.rs
- selection.ts
- default.json
- projects/mod.rs
- prereviseresearch
- tauri.dev.conf.json
- relations.rs
- ref_node_path
- train_model.py
- AGENTS.md
- findReplace.ts
- NotesTab.tsx
- Library
- synctex.rs
- AppError
- compile.rs
- annotation_commands.rs
- analysis.ts
- PreReviseResearch: roadmap and handoff
- main
- find.ts
- path
- smoke_full_tracker_flow
- Features
- M9 Contract — v0.1.6 Research Hub, Offline Hybrid AI Detector, Relations & Smart Editor
- figures.rs
- Library
- repository

## God Nodes (most connected - your core abstractions)
1. `AppResult` - 249 edges
2. `AppState` - 103 edges
3. `errorMessage()` - 80 edges
4. `Button` - 51 edges
5. `react` - 44 edges
6. `lucide-react` - 41 edges
7. `Library` - 39 edges
8. `lib()` - 38 edges
9. `setup()` - 36 edges
10. `new_item()` - 34 edges

## Surprising Connections (you probably didn't know these)
- `Team workflow (use for every feature-sized task)` --references--> `main()`  [INFERRED]
  CLAUDE.md → scripts/ai_detector/train_model.py
- `Decisions (from the user)` --references--> `main()`  [INFERRED]
  docs/contracts/m8-release.md → scripts/ai_detector/train_model.py
- `2. Open item: finish the first release (do this before M7)` --references--> `main()`  [INFERRED]
  docs/ROADMAP.md → scripts/ai_detector/train_model.py
- `5. Environment reminders (this Mac)` --references--> `main()`  [INFERRED]
  docs/ROADMAP.md → scripts/ai_detector/train_model.py
- `Scope` --references--> `PdfPreview()`  [INFERRED]
  docs/ROADMAP.md → src/features/write/PdfPreview.tsx

## Import Cycles
- None detected.

## Communities (93 total, 7 thin omitted)

### Community 0 - "commands.rs"
Cohesion: 0.11
Nodes (32): add_by_identifier(), add_tag_to_items(), add_to_collection(), AddResult, attach_pdf(), bibtex_for_items(), close_library(), create_collection() (+24 more)

### Community 1 - "import.rs"
Cohesion: 0.07
Nodes (23): bibtex_import_with_pdf_and_dedupe(), csl_json_import(), csl_to_incoming(), ImportSummary, Incoming, Library, line_value(), read_zotero() (+15 more)

### Community 2 - "ProjectTracker.tsx"
Cohesion: 0.08
Nodes (44): Frontend (`src/**`), daysUntil(), DeadlineTone, deadlineTone(), formatDaysLeft(), formatPlainDate(), parseLocalDate(), RFC-3339 (+36 more)

### Community 3 - "annotations/mod.rs"
Cohesion: 0.19
Nodes (20): ANN_COLS, Annotation, AnnotationInput, annotations_cascade_with_item(), check_color(), COLORS, create_normalises_and_orders(), highlights_and_notes_are_searchable() (+12 more)

### Community 4 - "logparse.rs"
Cohesion: 0.14
Nodes (30): AT_LINES, CMD_TOKEN_RE, collect_tex_files(), current_file(), enrich(), enrich_all(), ENV_MISMATCH_RE, find_symbol_in_tex() (+22 more)

### Community 5 - "errorMessage"
Cohesion: 0.08
Nodes (57): Kind, Toast, toast, Select(), Textarea, AddDialog(), addIdentifiers(), addManual() (+49 more)

### Community 6 - "annotations/tests.rs"
Cohesion: 0.10
Nodes (47): annotation_and_note_text_is_searchable(), annotation_serializes_camel_case(), count(), create_and_list_round_trip_all_fields(), create_for_unknown_item_is_not_found(), create_rejects_page_zero_and_negative(), create_rejects_unknown_color(), create_rejects_unknown_kind() (+39 more)

### Community 7 - "version.test.ts"
Cohesion: 0.18
Nodes (14): Backend-dev: Rust, Tauri config, scripts, CI, Contract: M8, app icon, auto-updater, release CI (macOS and Windows), Decisions (from the user), Frontend-dev: icon and update UI, Test-engineer: phase 1 tests, Updater key, applyVersion(), computeVersion() (+6 more)

### Community 8 - "tracker/tests.rs"
Cohesion: 0.08
Nodes (18): concurrent_snapshots_all_succeed(), snapshot(), diff_against_working_files_includes_untracked_and_skips_build(), diff_between_two_snapshots(), find(), LETTER_HEAD, list_snapshots_caps_at_200(), list_snapshots_without_repo_is_empty() (+10 more)

### Community 9 - "ids.rs"
Cohesion: 0.06
Nodes (41): accent(), accent_arg(), BIB, BibEntry, decode_latex(), KNOWN, map_entry(), Mapped (+33 more)

### Community 10 - "bundle"
Cohesion: 0.05
Nodes (38): app, security, windows, enable, scope, build, beforeBuildCommand, beforeDevCommand (+30 more)

### Community 11 - "release-config.test.ts"
Cohesion: 0.27
Nodes (8): blockUnder(), indentOf(), listValue(), p(), readJson(), readText(), root, stepContaining()

### Community 12 - "queries.ts"
Cohesion: 0.13
Nodes (33): Button, Kbd(), Draft, PasteReviewsDialog(), split(), ToolBtn(), withKey(), CommentCard (+25 more)

### Community 13 - "types.ts"
Cohesion: 0.08
Nodes (55): Tauri commands (register in `src-tauri/src/lib.rs`), KIND_ICON, NotesEditor(), inFlightComment, keys, useItemNote(), useSaveItemNote(), AddResult (+47 more)

### Community 14 - "setup"
Cohesion: 0.11
Nodes (37): add_comments_accepts_an_empty_draft_and_letter_still_renders(), add_comments_appends_after_max_even_after_reorder_and_delete(), add_comments_appends_in_order_with_defaults(), cards_count_open_comments_of_latest_round_only(), cards_empty_library(), cards_follow_latest_round_after_deleting_it(), d(), delete_comment_removes_only_that_comment() (+29 more)

### Community 15 - "App.tsx"
Cohesion: 0.09
Nodes (34): react-router-dom, @tanstack/react-query, App(), Lazy(), ProjectTracker, ReaderPage, NAV, RailLink() (+26 more)

### Community 16 - "steps"
Cohesion: 0.07
Nodes (30): name, runs-on, steps, concurrency, cancel-in-progress, group, name, runs-on (+22 more)

### Community 17 - "package.json"
Cohesion: 0.09
Nodes (28): description, devDependencies, tailwindcss@^4.0.0, @tauri-apps/cli@^2, @types/node@^20.11.0, @types/react@^19.1.8, @types/react-dom@^19.1.6, typescript@~5.8.3 (+20 more)

### Community 18 - "dependencies"
Cohesion: 0.06
Nodes (31): dependencies, clsx@^2.1.1, @codemirror/commands@^6.11.2, @codemirror/legacy-modes@^6.5.5, @codemirror/lint@^6.9.8, @codemirror/search@^6.7.3, @codemirror/state@^6.7.6, @lezer/highlight@^1.2.5 (+23 more)

### Community 19 - "LeftSidebar.tsx"
Cohesion: 0.31
Nodes (8): LeftSidebar(), Outline(), OutlineItem(), OutlineNode, Size, TabBtn(), Thumb, Thumbnails()

### Community 20 - "tracker/mod.rs"
Cohesion: 0.09
Nodes (21): COMMENT_COLS, COMMENT_STATUSES, CommentDraft, DeadlineAlert, deadlines_window(), draft(), letter_compiles_from_subdir(), Library (+13 more)

### Community 21 - "snapshots.rs"
Cohesion: 0.09
Nodes (35): AUTHOR_EMAIL, AUTHOR_NAME, BRANCH, clear_stale_locks(), commit_tree(), diff_snapshots(), DiffLine, ensure_exclude() (+27 more)

### Community 22 - "AppResult"
Cohesion: 0.10
Nodes (38): AppState, add_review_comments(), analyze_item_ai(), analyze_project_ai(), blocking(), create_brainstorm_item(), create_discussion(), create_project_task() (+30 more)

### Community 23 - "split.rs"
Cohesion: 0.13
Nodes (21): COMMENTS_LABEL_RE, d(), EDITOR_RE, finish(), Header, header(), Editor, Reviewer (+13 more)

### Community 24 - "geometry.test.ts"
Cohesion: 0.24
Nodes (9): css(), expectClose(), expectCssClose(), expectPdfClose(), LETTER, ROTATIONS, sampleRects(), SCALES (+1 more)

### Community 25 - "updater.ts"
Cohesion: 0.11
Nodes (26): @tauri-apps/api@^2, @tauri-apps/api, @tauri-apps/plugin-updater, UpdateBanner(), onInstall(), AboutUpdates(), onCheck(), appVersion() (+18 more)

### Community 26 - "Workspace.tsx"
Cohesion: 0.11
Nodes (33): clsx, lucide-react, react, @tauri-apps/plugin-dialog, AiDetectorPanel(), AiScoreBadge(), aiScoreTone(), HumanizeComingSoonButton() (+25 more)

### Community 27 - "geometry.ts"
Cohesion: 0.18
Nodes (18): Contract: M4, built-in PDF reader with highlights and notes, Data model (backend), Frontend geometry helpers: `src/features/reader/geometry.ts`, Markdown export format (exact), Reader UI (frontend), Rust module `src-tauri/src/annotations/mod.rs`, bbox(), bottom() (+10 more)

### Community 28 - "fetch-tectonic.mjs"
Cohesion: 0.20
Nodes (7): archive, argTriple, isWin, outDir, outFile, root, tmp

### Community 29 - "ReaderPage.tsx"
Cohesion: 0.15
Nodes (19): EMPTY, IconBtn(), isMac, PageInput(), PagePlaceholder, Popover, Reader(), SelectionPopover() (+11 more)

### Community 30 - "compilerOptions"
Cohesion: 0.09
Nodes (21): compilerOptions, allowImportingTsExtensions, baseUrl, isolatedModules, jsx, lib, module, moduleResolution (+13 more)

### Community 31 - "tauri.mjs"
Cohesion: 0.18
Nodes (9): DEV_CONFIG_PATH, resolveTauriArgs(), root, binPath, cliPkg, cliPkgPath, forwarded, require (+1 more)

### Community 32 - "Editor.tsx"
Cohesion: 0.10
Nodes (24): @codemirror/language@^6.13.1, @codemirror/view@^6.44.2, @replit/codemirror-vim@^6.4.0, @codemirror/language, @codemirror/view, @replit/codemirror-vim, aiDecoEffect, aiDecoField (+16 more)

### Community 33 - "letter.rs"
Cohesion: 0.18
Nodes (14): c(), latex_escape(), PREAMBLE, render_response_letter(), renders_groups_and_links(), write_atomic(), letter_comment_block_shape(), letter_escapes_reviewer_and_text_but_not_response() (+6 more)

### Community 34 - "ai_detector/mod.rs"
Cohesion: 0.09
Nodes (49): AI_DISCOURSE, AI_SAMPLE, AiFlaggedSpan, AiNgramHit, AiReport, AiSignalBreakdown, analyze_blocks(), analyze_plain_text() (+41 more)

### Community 35 - "Snapshots.tsx"
Cohesion: 0.17
Nodes (18): Scope, ComingSoon(), EmptyState(), formatTimestamp(), Cell(), CELL_BG, DiffViewer(), FilePane (+10 more)

### Community 36 - "PreReviseResearch"
Cohesion: 0.25
Nodes (7): Architecture, Commands (this machine), Conventions, graphify, Learned rules, PreReviseResearch, Team workflow (use for every feature-sized task)

### Community 37 - "LetterDialog.tsx"
Cohesion: 0.16
Nodes (14): flushPendingResponses(), pendingFlushes, Banner(), LetterDialog(), State, IconBtn(), PdfPage, PdfPreview() (+6 more)

### Community 38 - "settings.rs"
Cohesion: 0.15
Nodes (13): check_not_in_production_libraries(), DEV_DIR_NAME, guard_not_production_library(), is_same_or_nested(), load_from(), normalize_for_compare(), path(), PROD_DIR_NAME (+5 more)

### Community 39 - "AppResult"
Cohesion: 0.10
Nodes (21): AppResult, FileEntry, Library, overleaf_style_bibliography(), Project, project_lifecycle_and_bibliography(), rel_path(), row() (+13 more)

### Community 40 - "env"
Cohesion: 0.14
Nodes (14): GITHUB_TOKEN, RELEASE_ID, RUN_NUMBER, SECRET_APPLE_CERTIFICATE, SECRET_APPLE_CERTIFICATE_PASSWORD, SECRET_APPLE_ID, SECRET_APPLE_PASSWORD, SECRET_APPLE_SIGNING_IDENTITY (+6 more)

### Community 41 - "Contract: M7, submission and revision tracker"
Cohesion: 0.25
Nodes (7): Contract: M7, submission and revision tracker, IPC commands (`src-tauri/src/tracker_commands.rs`, registered in `lib.rs`), Rust module `src-tauri/src/tracker/mod.rs`, Tests (test engineer), `tracker/letter.rs`, `tracker/snapshots.rs` (git2, one repo per project dir), `tracker/split.rs`: pure, no DB

### Community 42 - "AppState"
Cohesion: 0.09
Nodes (29): compile_project(), CompileLine, CompileResponse, create_project(), create_project_entry(), delete_project(), delete_project_entry(), get_project() (+21 more)

### Community 43 - "PageView.tsx"
Cohesion: 0.31
Nodes (12): pdfRectsToCss(), DrawOverlay(), NewAnnotation, NoteComposer(), PageView, pos(), Props, AnnotationCard (+4 more)

### Community 44 - "build"
Cohesion: 0.17
Nodes (12): env, name, needs, runs-on, strategy, VERSION, platform, target (+4 more)

### Community 45 - "with"
Cohesion: 0.17
Nodes (12): with, args, cache, fetch-depth, includeUpdaterJson, key, node-version, releaseId (+4 more)

### Community 46 - "diff.test.ts"
Cohesion: 0.23
Nodes (6): empty(), SideCell, SideRow, EMPTY, toSideBySide(), DiffLine

### Community 47 - "PreReviseResearch"
Cohesion: 0.18
Nodes (8): Build from source, Contributing, Download, FAQ, Keyboard shortcuts, License, PreReviseResearch, Research paper manager, PDF reader, LaTeX editor and submission tracker for macOS and Windows

### Community 48 - "bibtex.rs"
Cohesion: 0.36
Nodes (7): authors_field(), BibOptions, escape(), item_to_bibtex(), items_to_bibtex(), protect_title(), serializes_article()

### Community 49 - "templates.rs"
Cohesion: 0.24
Nodes (10): ACM, ARTICLE, ELSEVIER, find(), IEEE, LNCS, render(), Template (+2 more)

### Community 50 - "completions.ts"
Cohesion: 0.29
Nodes (9): @codemirror/autocomplete@^6.20.4, @codemirror/autocomplete, citeSource(), commandSource(), ENVIRONMENTS, fileSource(), latexCompletions(), refSource() (+1 more)

### Community 51 - "ProjectTracker.tsx"
Cohesion: 0.11
Nodes (27): writeText(), exportNotes(), BrainstormTab(), submitAdd(), brainstormToLatexOutline(), SECTIONS, STATUS_STYLE, DiscussionTab() (+19 more)

### Community 52 - "release.yml"
Cohesion: 0.22
Nodes (8): concurrency, name, on, push, workflow_dispatch, permissions, contents, branches

### Community 53 - "steps"
Cohesion: 0.31
Nodes (9): steps, steps, steps, id, if, name, run, shell (+1 more)

### Community 54 - "usePdfDocument.ts"
Cohesion: 0.31
Nodes (8): pdfjs-dist, PageSize, PdfDoc, sizeOf(), usePdfDocument(), ExtractedPdf, extractPdfText(), loadPdf()

### Community 55 - "set-version.mjs"
Cohesion: 0.18
Nodes (5): FILES, repoRoot, args, paths, root

### Community 56 - "jobs"
Cohesion: 0.25
Nodes (8): name, uses, jobs, check, publish, name, needs, runs-on

### Community 57 - "create-release"
Cohesion: 0.25
Nodes (8): if, name, needs, outputs, runs-on, create-release, release_id, version

### Community 58 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, fetch:tectonic, graph:update, preview, tauri, test (+1 more)

### Community 59 - "find.ts"
Cohesion: 0.24
Nodes (9): zustand@^5.0.2, zustand, Hit, FindHit, PendingNote, ReaderUi, Tool, AnnotationColor (+1 more)

### Community 60 - "hub.rs"
Cohesion: 0.16
Nodes (14): AutoCheck, BRAINSTORM_SECTIONS, BRAINSTORM_STATUSES, build_readiness(), DISCUSSION_KINDS, INC_GFX_RE, LABEL_RE, ProjectReadiness (+6 more)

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
Cohesion: 0.16
Nodes (13): bibliography_files(), BIBLIOGRAPHY_RE, BibSync, cite_keys(), CITE_RE, COLS, COMMENT_RE, finds_cite_keys() (+5 more)

### Community 70 - "tauri.dev.conf.json"
Cohesion: 0.33
Nodes (5): app, windows, identifier, productName, $schema

### Community 71 - "relations.rs"
Cohesion: 0.23
Nodes (6): CiteOccurrence, ItemProjectLink, ItemUsageSummary, ProjectPaperLink, ProjectPapersReport, VALID_ROLES

### Community 73 - "train_model.py"
Cohesion: 0.17
Nodes (4): extract_style_vector(), norm_entropy(), split_sentences(), tokenize()

### Community 75 - "findReplace.ts"
Cohesion: 0.26
Nodes (13): applyPreserveCase(), buildFindRegex(), escapeRegex(), findMatchesInText(), FindOptions, latexCommentStart(), ProjectSearchHit, searchProjectFiles() (+5 more)

### Community 76 - "NotesTab.tsx"
Cohesion: 0.24
Nodes (15): ChecklistTab(), addCustom(), seedStandard(), STANDARD_SUBMISSION_CHECKS, NOTE_TEMPLATES, NotesTab(), addTodo(), StatCard() (+7 more)

### Community 77 - "Library"
Cohesion: 0.22
Nodes (7): fts_count(), item_fts_rowid(), item_note_upsert_keeps_one_row(), ItemNote, Library, search(), top_of()

### Community 78 - "synctex.rs"
Cohesion: 0.20
Nodes (7): forward_and_inverse(), Node, parse_nums(), PdfLocation, SAMPLE, SourceLocation, SyncTex

### Community 79 - "AppError"
Cohesion: 0.14
Nodes (10): AppError, Db, Git, Http, Io, Json, Migration, Msg (+2 more)

### Community 80 - "compile.rs"
Cohesion: 0.23
Nodes (7): compile(), compiles_template_with_citation(), EXE, manual_compile(), project_file_mapper(), tectonic_path(), which()

### Community 81 - "annotation_commands.rs"
Cohesion: 0.33
Nodes (8): create_annotation(), delete_annotation(), export_annotations_markdown(), get_item_note(), list_annotations(), save_item_note(), set_last_page(), update_annotation()

### Community 82 - "analysis.ts"
Cohesion: 0.33
Nodes (9): balanced(), cleanTitle(), labels(), LEVELS, outline(), OutlineEntry, stripComment(), DOC (+1 more)

### Community 83 - "PreReviseResearch: roadmap and handoff"
Cohesion: 0.22
Nodes (9): 1. Status at a glance, 2. Open item: finish the first release (do this before M7), 3. M7: submission and revision tracker (next feature, team job), 4. Backlog (smaller items, roughly by value), 5. Environment reminders (this Mac), Already in place (reuse it), PreReviseResearch: roadmap and handoff, Scope (+1 more)

### Community 84 - "main"
Cohesion: 0.29
Nodes (6): Adding code signing later, How a release happens, Installing an unsigned build for the first time, One-time setup, Releasing PreReviseResearch, main()

### Community 85 - "find.ts"
Cohesion: 0.36
Nodes (7): findInPdf(), indexCache, IndexedPage, indexPage(), pageText(), rectsFor(), textCache

### Community 86 - "path"
Cohesion: 0.10
Nodes (8): check_library(), OpenCheck, DB_FILE, hostname(), LibraryInfo, LOCK_FILE, LockConflict, open_creates_layout_and_lock()

### Community 87 - "smoke_full_tracker_flow"
Cohesion: 0.33
Nodes (6): date(), force_stage(), set_deadline(), smoke_full_tracker_flow(), upcoming_deadlines_cross_year_boundary(), upcoming_deadlines_windows_and_sorting()

### Community 88 - "Features"
Cohesion: 0.33
Nodes (6): Features, Journal submission and peer-review tracker, LaTeX editor with live PDF preview (an offline Overleaf alternative), Local-first and private, PDF reader with highlights and notes, Reference manager and citation library

### Community 90 - "figures.rs"
Cohesion: 0.25
Nodes (12): exists_with_any_ext(), EXTS, finds_missing_and_respects_graphicspath(), GRAPHICSPATH_RE, INCLUDE_RE, INNER_RE, MissingFigure, placeholder_pdf() (+4 more)

### Community 91 - "Library"
Cohesion: 0.18
Nodes (3): Collection, Library, Tag

### Community 92 - "repository"
Cohesion: 0.67
Nodes (3): repository, type, url

## Knowledge Gaps
- **13 isolated node(s):** `prereviseresearch`, `NoLibrary`, `Msg`, `NotFound`, `Db` (+8 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 501 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AppResult` connect `AppResult` to `commands.rs`, `import.rs`, `annotations/mod.rs`, `annotations/tests.rs`, `tracker/tests.rs`, `ids.rs`, `tracker/mod.rs`, `snapshots.rs`, `AppResult`, `letter.rs`, `settings.rs`, `AppState`, `hub.rs`, `projects/mod.rs`, `relations.rs`, `Library`, `synctex.rs`, `AppError`, `compile.rs`, `annotation_commands.rs`, `path`, `figures.rs`, `Library`?**
  _High betweenness centrality (0.081) - this node is a cross-community bridge._
- **What connects `prereviseresearch`, `NoLibrary`, `Msg` to the rest of the system?**
  _13 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `commands.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.10815602836879433 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `package.json` to `ProjectTracker.tsx`, `release-config.test.ts`, `findReplace.ts`, `diff.test.ts`, `analysis.ts`, `ProjectTracker.tsx`, `set-version.mjs`, `geometry.test.ts`, `tauri.mjs`?**
  _High betweenness centrality (0.026) - this node is a cross-community bridge._
- **Should `import.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.07199032062915911 - nodes in this community are weakly interconnected._
- **Why does `Library` connect `annotations/tests.rs` to `commands.rs`, `import.rs`, `projects/mod.rs`, `annotations/mod.rs`, `relations.rs`, `AppResult`, `tracker/tests.rs`, `setup`, `bibtex.rs`, `compile.rs`, `tracker/mod.rs`, `path`, `AppResult`, `smoke_full_tracker_flow`, `Library`, `hub.rs`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Should `ProjectTracker.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.08245981830887492 - nodes in this community are weakly interconnected._