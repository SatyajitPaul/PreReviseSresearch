# Graph Report - PreReviseSresearch  (2026-12-06)

## Corpus Check
- 144 files · ~122,097 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .toml 1, .css 1)

## Summary
- 2001 nodes · 5380 edges · 89 communities (83 shown, 6 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 73 edges (avg confidence: 0.9)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `0377fc75`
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
- Input
- Workspace.tsx
- geometry.ts
- fetch-tectonic.mjs
- ReaderPage.tsx
- compilerOptions
- tauri.mjs
- Editor.tsx
- letter.rs
- ai_detector/mod.rs
- BrainstormTab.tsx
- PreReviseResearch
- LetterDialog.tsx
- settings.rs
- hub.rs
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
- RightSidebar.tsx
- release.yml
- steps
- usePdfDocument.ts
- set-version.mjs
- jobs
- create-release
- scripts
- find.ts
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
- errorMessage
- vitest
- update_of
- AppError
- annotation_commands.rs
- analysis.ts
- PreReviseResearch: roadmap and handoff
- main
- path
- smoke_full_tracker_flow
- Features
- M9 Contract — v0.1.6 Research Hub, Offline Hybrid AI Detector, Relations & Smart Editor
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

## Communities (89 total, 6 thin omitted)

### Community 0 - "commands.rs"
Cohesion: 0.10
Nodes (34): add_by_identifier(), add_tag_to_items(), add_to_collection(), AddResult, attach_pdf(), bibtex_for_items(), check_library(), close_library() (+26 more)

### Community 1 - "import.rs"
Cohesion: 0.06
Nodes (26): bibtex_import_with_pdf_and_dedupe(), csl_json_import(), csl_to_incoming(), ImportSummary, Incoming, Library, line_value(), read_zotero() (+18 more)

### Community 2 - "ProjectTracker.tsx"
Cohesion: 0.08
Nodes (53): Frontend (`src/**`), Scope, ComingSoon(), EmptyState(), Kbd(), daysUntil(), DeadlineTone, deadlineTone() (+45 more)

### Community 3 - "annotations/mod.rs"
Cohesion: 0.13
Nodes (27): ANN_COLS, Annotation, AnnotationInput, annotations_cascade_with_item(), check_color(), COLORS, create_normalises_and_orders(), fts_count() (+19 more)

### Community 4 - "logparse.rs"
Cohesion: 0.06
Nodes (44): compile(), compiles_template_with_citation(), EXE, manual_compile(), project_file_mapper(), tectonic_path(), which(), AT_LINES (+36 more)

### Community 5 - "errorMessage"
Cohesion: 0.12
Nodes (32): zustand, Select(), copyBib(), exportBib(), ImportDialog(), Stat(), AddToCollection(), BulkPanel() (+24 more)

### Community 6 - "annotations/tests.rs"
Cohesion: 0.13
Nodes (45): annotation_and_note_text_is_searchable(), annotation_serializes_camel_case(), count(), create_and_list_round_trip_all_fields(), create_for_unknown_item_is_not_found(), create_rejects_page_zero_and_negative(), create_rejects_unknown_color(), create_rejects_unknown_kind() (+37 more)

### Community 7 - "version.test.ts"
Cohesion: 0.20
Nodes (13): Backend-dev: Rust, Tauri config, scripts, CI, Contract: M8, app icon, auto-updater, release CI (macOS and Windows), Decisions (from the user), Test-engineer: phase 1 tests, Updater key, applyVersion(), computeVersion(), findTopLevelStringValue() (+5 more)

### Community 8 - "tracker/tests.rs"
Cohesion: 0.08
Nodes (16): snapshot(), diff_against_working_files_includes_untracked_and_skips_build(), diff_between_two_snapshots(), find(), LETTER_HEAD, list_snapshots_caps_at_200(), list_snapshots_without_repo_is_empty(), restore_on_clean_tree_makes_no_backup() (+8 more)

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
Cohesion: 0.15
Nodes (30): CommentCard, DateField(), DECISIONS, DropLine(), IconBtn(), isTextField(), LetterDialog, LinkEditor() (+22 more)

### Community 13 - "types.ts"
Cohesion: 0.07
Nodes (48): Tauri commands (register in `src-tauri/src/lib.rs`), CompileStatus, WorkspaceState, AddResult, AiNgramHit, AiReport, AiSignalBreakdown, Annotation (+40 more)

### Community 14 - "setup"
Cohesion: 0.12
Nodes (33): add_comments_accepts_an_empty_draft_and_letter_still_renders(), add_comments_appends_after_max_even_after_reorder_and_delete(), add_comments_appends_in_order_with_defaults(), cards_count_open_comments_of_latest_round_only(), cards_empty_library(), cards_follow_latest_round_after_deleting_it(), d(), delete_comment_removes_only_that_comment() (+25 more)

### Community 15 - "App.tsx"
Cohesion: 0.05
Nodes (54): App(), Lazy(), ProjectTracker, ReaderPage, RailLink(), Shell(), TrackerBoard, UpdateBanner() (+46 more)

### Community 16 - "steps"
Cohesion: 0.07
Nodes (30): name, runs-on, steps, concurrency, cancel-in-progress, group, name, runs-on (+22 more)

### Community 17 - "package.json"
Cohesion: 0.10
Nodes (26): description, devDependencies, tailwindcss@^4.0.0, @tauri-apps/cli@^2, @types/node@^20.11.0, @types/react@^19.1.8, @types/react-dom@^19.1.6, typescript@~5.8.3 (+18 more)

### Community 18 - "dependencies"
Cohesion: 0.06
Nodes (34): dependencies, clsx@^2.1.1, @codemirror/commands@^6.11.2, @codemirror/legacy-modes@^6.5.5, @codemirror/lint@^6.9.8, @codemirror/search@^6.7.3, @codemirror/state@^6.7.6, @lezer/highlight@^1.2.5 (+26 more)

### Community 19 - "LeftSidebar.tsx"
Cohesion: 0.31
Nodes (8): LeftSidebar(), Outline(), OutlineItem(), OutlineNode, Size, TabBtn(), Thumb, Thumbnails()

### Community 20 - "tracker/mod.rs"
Cohesion: 0.09
Nodes (21): COMMENT_COLS, COMMENT_STATUSES, CommentDraft, DeadlineAlert, deadlines_window(), draft(), letter_compiles_from_subdir(), Library (+13 more)

### Community 21 - "snapshots.rs"
Cohesion: 0.09
Nodes (36): AUTHOR_EMAIL, AUTHOR_NAME, BRANCH, clear_stale_locks(), commit_tree(), concurrent_snapshots_all_succeed(), diff_snapshots(), DiffLine (+28 more)

### Community 22 - "AppResult"
Cohesion: 0.08
Nodes (37): add_review_comments(), analyze_item_ai(), analyze_project_ai(), blocking(), create_brainstorm_item(), create_discussion(), create_project_task(), create_review_round() (+29 more)

### Community 23 - "split.rs"
Cohesion: 0.13
Nodes (21): COMMENTS_LABEL_RE, d(), EDITOR_RE, finish(), Header, header(), Editor, Reviewer (+13 more)

### Community 24 - "geometry.test.ts"
Cohesion: 0.24
Nodes (9): css(), expectClose(), expectCssClose(), expectPdfClose(), LETTER, ROTATIONS, sampleRects(), SCALES (+1 more)

### Community 25 - "Input"
Cohesion: 0.20
Nodes (16): Field(), Input, Textarea, ItemForm(), RelatedPapersTab(), ROLES, CitePicker(), authorShort() (+8 more)

### Community 26 - "Workspace.tsx"
Cohesion: 0.10
Nodes (39): clsx, lucide-react, react, react-router-dom, @tanstack/react-query, @tauri-apps/api, @tauri-apps/plugin-dialog, NAV (+31 more)

### Community 27 - "geometry.ts"
Cohesion: 0.18
Nodes (19): Contract: M4, built-in PDF reader with highlights and notes, Data model (backend), Frontend geometry helpers: `src/features/reader/geometry.ts`, Markdown export format (exact), Reader UI (frontend), Rust module `src-tauri/src/annotations/mod.rs`, bbox(), bottom() (+11 more)

### Community 28 - "fetch-tectonic.mjs"
Cohesion: 0.20
Nodes (7): archive, argTriple, isWin, outDir, outFile, root, tmp

### Community 29 - "ReaderPage.tsx"
Cohesion: 0.14
Nodes (20): EMPTY, IconBtn(), isMac, PageInput(), PagePlaceholder, Popover, Reader(), ReaderPage() (+12 more)

### Community 30 - "compilerOptions"
Cohesion: 0.09
Nodes (21): compilerOptions, allowImportingTsExtensions, baseUrl, isolatedModules, jsx, lib, module, moduleResolution (+13 more)

### Community 31 - "tauri.mjs"
Cohesion: 0.22
Nodes (6): binPath, cliPkg, cliPkgPath, forwarded, require, res

### Community 32 - "Editor.tsx"
Cohesion: 0.10
Nodes (23): @codemirror/language@^6.13.1, @codemirror/view@^6.44.2, @replit/codemirror-vim@^6.4.0, @codemirror/language, @codemirror/view, @replit/codemirror-vim, aiDecoEffect, aiDecoField (+15 more)

### Community 33 - "letter.rs"
Cohesion: 0.20
Nodes (14): c(), latex_escape(), PREAMBLE, render_response_letter(), renders_groups_and_links(), write_atomic(), letter_comment_block_shape(), letter_escapes_reviewer_and_text_but_not_response() (+6 more)

### Community 34 - "ai_detector/mod.rs"
Cohesion: 0.09
Nodes (48): AI_DISCOURSE, AI_SAMPLE, AiFlaggedSpan, AiNgramHit, AiReport, AiSignalBreakdown, analyze_blocks(), analyze_plain_text() (+40 more)

### Community 35 - "BrainstormTab.tsx"
Cohesion: 0.27
Nodes (10): BrainstormTab(), submitAdd(), brainstormToLatexOutline(), SECTIONS, STATUS_STYLE, useBrainstormItems(), useCreateBrainstormItem(), useDeleteBrainstormItem() (+2 more)

### Community 36 - "PreReviseResearch"
Cohesion: 0.25
Nodes (7): Architecture, Commands (this machine), Conventions, graphify, Learned rules, PreReviseResearch, Team workflow (use for every feature-sized task)

### Community 37 - "LetterDialog.tsx"
Cohesion: 0.22
Nodes (10): flushPendingResponses(), pendingFlushes, Banner(), LetterDialog(), State, IconBtn(), PdfPage, PdfPreview() (+2 more)

### Community 38 - "settings.rs"
Cohesion: 0.08
Nodes (25): exists_with_any_ext(), EXTS, finds_missing_and_respects_graphicspath(), GRAPHICSPATH_RE, INCLUDE_RE, INNER_RE, MissingFigure, placeholder_pdf() (+17 more)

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
Cohesion: 0.12
Nodes (30): AppResult, compile_project(), CompileLine, CompileResponse, create_project(), create_project_entry(), delete_project(), delete_project_entry() (+22 more)

### Community 43 - "PageView.tsx"
Cohesion: 0.42
Nodes (9): DrawOverlay(), NewAnnotation, NoteComposer(), PageView, pos(), Props, hlColor(), useReaderUi (+1 more)

### Community 44 - "build"
Cohesion: 0.17
Nodes (12): env, name, needs, runs-on, strategy, VERSION, platform, target (+4 more)

### Community 45 - "with"
Cohesion: 0.17
Nodes (12): with, args, cache, fetch-depth, includeUpdaterJson, key, node-version, releaseId (+4 more)

### Community 46 - "diff.test.ts"
Cohesion: 0.16
Nodes (12): empty(), SideCell, SideRow, EMPTY, toSideBySide(), Cell(), CELL_BG, DiffViewer() (+4 more)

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

### Community 51 - "RightSidebar.tsx"
Cohesion: 0.14
Nodes (21): Frontend-dev: icon and update UI, writeText(), AnnotationCard, AnnotationList(), KIND_ICON, NotesEditor(), RightSidebar(), exportNotes() (+13 more)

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
Cohesion: 0.20
Nodes (10): scripts, build, check, dev, fetch:tectonic, graph:update, preview, tauri (+2 more)

### Community 59 - "find.ts"
Cohesion: 0.17
Nodes (14): findInPdf(), Hit, indexCache, IndexedPage, indexPage(), pageText(), rectsFor(), textCache (+6 more)

### Community 60 - ".get_project"
Cohesion: 0.23
Nodes (11): analyze_project_dir(), FileEntry, Library, overleaf_style_bibliography(), Project, project_lifecycle_and_bibliography(), rel_path(), row() (+3 more)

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
Cohesion: 0.18
Nodes (11): CiteOccurrence, ItemProjectLink, ItemUsageSummary, Library, manual_links_for_item(), manual_links_for_project(), ProjectPaperLink, ProjectPapersReport (+3 more)

### Community 72 - "check.mjs"
Cohesion: 0.15
Nodes (5): @tailwindcss/vite@^4.0.0, @tailwindcss/vite, args, ROOT, TAURI_DIR

### Community 73 - "train_model.py"
Cohesion: 0.17
Nodes (4): extract_style_vector(), norm_entropy(), split_sentences(), tokenize()

### Community 75 - "findReplace.ts"
Cohesion: 0.26
Nodes (13): applyPreserveCase(), buildFindRegex(), escapeRegex(), findMatchesInText(), FindOptions, latexCommentStart(), ProjectSearchHit, searchProjectFiles() (+5 more)

### Community 76 - "errorMessage"
Cohesion: 0.10
Nodes (39): AiScoreBadge(), Button, AddDialog(), addIdentifiers(), addManual(), pickPdfs(), QuickFill(), run() (+31 more)

### Community 77 - "vitest"
Cohesion: 0.38
Nodes (5): vitest@~3.1.4, vitest, DEV_CONFIG_PATH, resolveTauriArgs(), root

### Community 78 - "update_of"
Cohesion: 0.33
Nodes (5): set_status(), update_comment_rejects_paths_escaping_the_project(), update_comment_rejects_unknown_status(), update_comment_round_trips_every_field(), update_of()

### Community 79 - "AppError"
Cohesion: 0.14
Nodes (10): AppError, Db, Git, Http, Io, Json, Migration, Msg (+2 more)

### Community 81 - "annotation_commands.rs"
Cohesion: 0.34
Nodes (9): create_annotation(), delete_annotation(), export_annotations_markdown(), get_item_note(), list_annotations(), save_item_note(), set_last_page(), update_annotation() (+1 more)

### Community 82 - "analysis.ts"
Cohesion: 0.33
Nodes (9): balanced(), cleanTitle(), labels(), LEVELS, outline(), OutlineEntry, stripComment(), DOC (+1 more)

### Community 83 - "PreReviseResearch: roadmap and handoff"
Cohesion: 0.22
Nodes (9): 1. Status at a glance, 2. Open item: finish the first release (do this before M7), 3. M7: submission and revision tracker (next feature, team job), 4. Backlog (smaller items, roughly by value), 5. Environment reminders (this Mac), Already in place (reuse it), PreReviseResearch: roadmap and handoff, Scope (+1 more)

### Community 84 - "main"
Cohesion: 0.29
Nodes (6): Adding code signing later, How a release happens, Installing an unsigned build for the first time, One-time setup, Releasing PreReviseResearch, main()

### Community 86 - "path"
Cohesion: 0.13
Nodes (8): DB_FILE, hostname(), Library, LibraryInfo, LOCK_FILE, LockConflict, open_creates_layout_and_lock(), count()

### Community 87 - "smoke_full_tracker_flow"
Cohesion: 0.33
Nodes (6): date(), force_stage(), set_deadline(), smoke_full_tracker_flow(), upcoming_deadlines_cross_year_boundary(), upcoming_deadlines_windows_and_sorting()

### Community 88 - "Features"
Cohesion: 0.33
Nodes (6): Features, Journal submission and peer-review tracker, LaTeX editor with live PDF preview (an offline Overleaf alternative), Local-first and private, PDF reader with highlights and notes, Reference manager and citation library

### Community 92 - "repository"
Cohesion: 0.67
Nodes (3): repository, type, url

## Knowledge Gaps
- **13 isolated node(s):** `prereviseresearch`, `NoLibrary`, `Msg`, `NotFound`, `Db` (+8 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 510 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **6 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `AppResult` connect `AppState` to `commands.rs`, `import.rs`, `projects/mod.rs`, `annotations/mod.rs`, `logparse.rs`, `letter.rs`, `settings.rs`, `relations.rs`, `hub.rs`, `ids.rs`, `tracker/tests.rs`, `AppError`, `annotation_commands.rs`, `tracker/mod.rs`, `snapshots.rs`, `path`, `AppResult`, `.get_project`?**
  _High betweenness centrality (0.073) - this node is a cross-community bridge._
- **What connects `prereviseresearch`, `NoLibrary`, `Msg` to the rest of the system?**
  _13 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `commands.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.10204081632653061 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `vitest` to `ProjectTracker.tsx`, `BrainstormTab.tsx`, `release-config.test.ts`, `findReplace.ts`, `diff.test.ts`, `App.tsx`, `package.json`, `analysis.ts`, `set-version.mjs`, `geometry.test.ts`?**
  _High betweenness centrality (0.030) - this node is a cross-community bridge._
- **Should `import.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.05924920850293985 - nodes in this community are weakly interconnected._
- **Why does `Library` connect `path` to `commands.rs`, `import.rs`, `projects/mod.rs`, `annotations/mod.rs`, `logparse.rs`, `annotations/tests.rs`, `relations.rs`, `hub.rs`, `tracker/tests.rs`, `setup`, `update_of`, `bibtex.rs`, `annotation_commands.rs`, `tracker/mod.rs`, `smoke_full_tracker_flow`?**
  _High betweenness centrality (0.022) - this node is a cross-community bridge._
- **Should `ProjectTracker.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.08090117767537122 - nodes in this community are weakly interconnected._