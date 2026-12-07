# Graph Report - PreReviseSresearch  (2026-12-07)

## Corpus Check
- 194 files · ~189,531 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 5, .toml 1, .css 1)

## Summary
- 2710 nodes · 7554 edges · 108 communities (100 shown, 8 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 92 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `9e0cc9f5`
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
- Button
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
- Contract: M7, submission and revision tracker
- AppState
- PageView.tsx
- build
- with
- KnowledgeGraphPage.tsx
- PreReviseResearch
- CollabSession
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
- selection.ts
- default.json
- WebRtcYjsProvider
- prereviseresearch
- tauri.dev.conf.json
- projects/mod.rs
- check.mjs
- train_model.py
- AGENTS.md
- findReplace.ts
- webrtcProvider.ts
- Workspace.tsx
- notifications.ts
- SettingsPage.tsx
- styleAudit.ts
- annotation_commands.rs
- merge.rs
- PreReviseResearch: roadmap and handoff
- synctex.rs
- NotesTab.tsx
- path
- api_headers
- Button
- collabSession.ts
- load_auth
- AppError
- geometry.test.ts
- MathParser
- compile.rs
- tex_cache.rs
- sync_project_files
- path
- bibtex.rs
- main
- find.ts
- entitlements.ts
- commandPaletteLogic.ts
- writingGoals.ts
- Contract: M4, built-in PDF reader with highlights and notes
- Features
- M9 Contract — v0.1.6 Research Hub, Offline Hybrid AI Detector, Relations & Smart Editor

## God Nodes (most connected - your core abstractions)
1. `AppResult` - 349 edges
2. `AppState` - 125 edges
3. `errorMessage()` - 97 edges
4. `Button` - 83 edges
5. `react` - 60 edges
6. `lucide-react` - 57 edges
7. `Workspace()` - 48 edges
8. `Input` - 47 edges
9. `clsx` - 42 edges
10. `Library` - 39 edges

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

## Communities (108 total, 8 thin omitted)

### Community 0 - "commands.rs"
Cohesion: 0.10
Nodes (35): add_by_identifier(), add_tag_to_items(), add_to_collection(), AddResult, attach_pdf(), bibtex_for_items(), check_library(), close_library() (+27 more)

### Community 1 - "import.rs"
Cohesion: 0.07
Nodes (23): bibtex_import_with_pdf_and_dedupe(), csl_json_import(), csl_to_incoming(), ImportSummary, Incoming, Library, line_value(), read_zotero() (+15 more)

### Community 2 - "ProjectTracker.tsx"
Cohesion: 0.11
Nodes (37): ComingSoon(), EmptyState(), ReaderPage(), formatTimestamp(), Header(), ProjectTracker(), Tab, TABS (+29 more)

### Community 3 - "annotations/mod.rs"
Cohesion: 0.07
Nodes (40): ANN_COLS, Annotation, AnnotationInput, annotations_cascade_with_item(), check_color(), COLORS, create_normalises_and_orders(), fts_count() (+32 more)

### Community 4 - "logparse.rs"
Cohesion: 0.14
Nodes (30): AT_LINES, CMD_TOKEN_RE, collect_tex_files(), current_file(), enrich(), enrich_all(), ENV_MISMATCH_RE, find_symbol_in_tex() (+22 more)

### Community 5 - "ItemDetail.tsx"
Cohesion: 0.07
Nodes (55): @tauri-apps/api@^2, @tauri-apps/api, Select(), Textarea, AddDialog(), pickPdfs(), QuickFill(), Tab (+47 more)

### Community 6 - "annotations/tests.rs"
Cohesion: 0.13
Nodes (45): annotation_and_note_text_is_searchable(), annotation_serializes_camel_case(), count(), create_and_list_round_trip_all_fields(), create_for_unknown_item_is_not_found(), create_rejects_page_zero_and_negative(), create_rejects_unknown_color(), create_rejects_unknown_kind() (+37 more)

### Community 7 - "version.test.ts"
Cohesion: 0.11
Nodes (18): Backend-dev: Rust, Tauri config, scripts, CI, Contract: M8, app icon, auto-updater, release CI (macOS and Windows), Decisions (from the user), Test-engineer: phase 1 tests, Updater key, applyVersion(), computeVersion(), findTopLevelStringValue() (+10 more)

### Community 8 - "tracker/tests.rs"
Cohesion: 0.08
Nodes (11): render_response_letter(), letter_comment_block_shape(), letter_escapes_reviewer_and_text_but_not_response(), letter_groups_reviewers_in_first_appearance_order(), LETTER_HEAD, letter_header_omits_empty_venue(), letter_header_with_venue(), letter_pending_response_and_linked_file_suffix() (+3 more)

### Community 9 - "ids.rs"
Cohesion: 0.06
Nodes (41): accent(), accent_arg(), BIB, BibEntry, decode_latex(), KNOWN, map_entry(), Mapped (+33 more)

### Community 10 - "bundle"
Cohesion: 0.05
Nodes (38): app, security, windows, enable, scope, build, beforeBuildCommand, beforeDevCommand (+30 more)

### Community 11 - "release-config.test.ts"
Cohesion: 0.24
Nodes (8): blockUnder(), indentOf(), listValue(), p(), readJson(), readText(), root, stepContaining()

### Community 12 - "queries.ts"
Cohesion: 0.08
Nodes (50): Kbd(), flushPendingResponses(), pendingFlushes, DiscussionTab(), exportMarkdown(), submit(), KIND_META, Banner() (+42 more)

### Community 13 - "types.ts"
Cohesion: 0.05
Nodes (68): sampleGitHub, sampleLocal, Props, SharedWithMeBannerProps, CompileStatus, WorkspaceState, formatKb(), KIND_LABELS (+60 more)

### Community 14 - "setup"
Cohesion: 0.11
Nodes (38): add_comments_accepts_an_empty_draft_and_letter_still_renders(), add_comments_appends_after_max_even_after_reorder_and_delete(), add_comments_appends_in_order_with_defaults(), cards_count_open_comments_of_latest_round_only(), cards_empty_library(), cards_follow_latest_round_after_deleting_it(), d(), delete_comment_removes_only_that_comment() (+30 more)

### Community 15 - "updater.ts"
Cohesion: 0.13
Nodes (22): @tauri-apps/plugin-updater@^2.14.1, @tauri-apps/plugin-updater, UpdateBanner(), onInstall(), AboutUpdates(), onCheck(), checkForUpdate(), clearDismissed() (+14 more)

### Community 16 - "steps"
Cohesion: 0.07
Nodes (30): name, runs-on, steps, concurrency, cancel-in-progress, group, name, runs-on (+22 more)

### Community 17 - "package.json"
Cohesion: 0.08
Nodes (32): description, devDependencies, tailwindcss@^4.0.0, @tailwindcss/vite@^4.0.0, @tauri-apps/cli@^2, @types/node@^20.11.0, @types/react@^19.1.8, @types/react-dom@^19.1.6 (+24 more)

### Community 18 - "dependencies"
Cohesion: 0.06
Nodes (31): dependencies, clsx@^2.1.1, @codemirror/commands@^6.11.2, @codemirror/legacy-modes@^6.5.5, @codemirror/lint@^6.9.8, @codemirror/search@^6.7.3, @codemirror/state@^6.7.6, @lezer/highlight@^1.2.5 (+23 more)

### Community 19 - "LeftSidebar.tsx"
Cohesion: 0.16
Nodes (15): pdfjs-dist, LeftSidebar(), Outline(), OutlineItem(), OutlineNode, Size, TabBtn(), Thumb (+7 more)

### Community 20 - "tracker/mod.rs"
Cohesion: 0.10
Nodes (21): COMMENT_COLS, COMMENT_STATUSES, CommentDraft, DeadlineAlert, deadlines_window(), draft(), letter_compiles_from_subdir(), Library (+13 more)

### Community 21 - "snapshots.rs"
Cohesion: 0.09
Nodes (35): AUTHOR_EMAIL, AUTHOR_NAME, BRANCH, clear_stale_locks(), commit_tree(), diff_snapshots(), DiffLine, ensure_exclude() (+27 more)

### Community 22 - "AppResult"
Cohesion: 0.09
Nodes (43): AppState, add_review_comments(), analyze_item_ai(), analyze_project_ai(), blocking(), create_brainstorm_item(), create_discussion(), create_project_task() (+35 more)

### Community 23 - "split.rs"
Cohesion: 0.13
Nodes (21): COMMENTS_LABEL_RE, d(), EDITOR_RE, finish(), Header, header(), Editor, Reviewer (+13 more)

### Community 24 - "latexdiff.rs"
Cohesion: 0.06
Nodes (58): ARG_PROTECTED_CMDS, build_revision_diff_pdf(), ChangeKind, Add, Del, coalesce_prose_hunks(), diff_latex_body(), diff_paragraph_hunk() (+50 more)

### Community 25 - "Input"
Cohesion: 0.18
Nodes (15): DEFAULT_MATRIX_COLUMNS, defaultLitMatrix(), exportMatrixToCsv(), exportMatrixToLatex(), LitMatrixState, loadLitMatrix(), MatrixColumn, SAMPLE_PAPERS (+7 more)

### Community 26 - "Button"
Cohesion: 0.09
Nodes (48): Frontend-dev: icon and update UI, zustand@^5.0.2, clsx, lucide-react, react, @tauri-apps/plugin-dialog, zustand, AiDetectorPanel() (+40 more)

### Community 27 - "geometry.ts"
Cohesion: 0.30
Nodes (14): Frontend geometry helpers: `src/features/reader/geometry.ts`, bbox(), bottom(), clientRectsToPdfRects(), contains(), cornersBox(), mergeLineRects(), pdfRectsToCss() (+6 more)

### Community 28 - "fetch-tectonic.mjs"
Cohesion: 0.20
Nodes (7): archive, argTriple, isWin, outDir, outFile, root, tmp

### Community 29 - "ReaderPage.tsx"
Cohesion: 0.15
Nodes (18): EMPTY, IconBtn(), isMac, PageInput(), PagePlaceholder, Popover, Reader(), SelectionPopover() (+10 more)

### Community 30 - "compilerOptions"
Cohesion: 0.09
Nodes (21): compilerOptions, allowImportingTsExtensions, baseUrl, isolatedModules, jsx, lib, module, moduleResolution (+13 more)

### Community 31 - "tauri.mjs"
Cohesion: 0.19
Nodes (9): DEV_CONFIG_PATH, resolveTauriArgs(), root, binPath, cliPkg, cliPkgPath, forwarded, require (+1 more)

### Community 32 - "Editor.tsx"
Cohesion: 0.09
Nodes (30): @codemirror/autocomplete@^6.20.4, @codemirror/language@^6.13.1, @codemirror/view@^6.44.2, @replit/codemirror-vim@^6.4.0, @codemirror/autocomplete, @codemirror/language, @codemirror/view, @replit/codemirror-vim (+22 more)

### Community 33 - "super"
Cohesion: 0.12
Nodes (5): DB_FILE, hostname(), LibraryInfo, LOCK_FILE, open_creates_layout_and_lock()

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

### Community 38 - "github/mod.rs"
Cohesion: 0.06
Nodes (30): auth_path_isolates_dev_and_test_from_prod(), BLOB_FETCH_BATCH, commit_message_formats_co_authors_cleanly(), CommitHeadInfo, diff_commits(), find_unescaped_percent(), format_commit_message(), generate_revision_diff_pdf() (+22 more)

### Community 39 - "hub.rs"
Cohesion: 0.08
Nodes (19): AutoCheck, BRAINSTORM_SECTIONS, BRAINSTORM_STATUSES, BrainstormItem, build_readiness(), crud_roundtrip_for_notes_brainstorm_discussions_and_tasks(), DISCUSSION_KINDS, DiscussionEntry (+11 more)

### Community 40 - "env"
Cohesion: 0.12
Nodes (16): GITHUB_TOKEN, PRR_GITHUB_CLIENT_ID, RELEASE_ID, RUN_NUMBER, SECRET_APPLE_CERTIFICATE, SECRET_APPLE_CERTIFICATE_PASSWORD, SECRET_APPLE_ID, SECRET_APPLE_PASSWORD (+8 more)

### Community 41 - "Contract: M7, submission and revision tracker"
Cohesion: 0.25
Nodes (7): Contract: M7, submission and revision tracker, IPC commands (`src-tauri/src/tracker_commands.rs`, registered in `lib.rs`), Rust module `src-tauri/src/tracker/mod.rs`, Tests (test engineer), `tracker/letter.rs`, `tracker/snapshots.rs` (git2, one repo per project dir), `tracker/split.rs`: pure, no DB

### Community 42 - "AppState"
Cohesion: 0.08
Nodes (32): compile_project(), CompileLine, CompileResponse, create_project(), create_project_entry(), delete_project(), delete_project_entry(), export_submission_package() (+24 more)

### Community 43 - "PageView.tsx"
Cohesion: 0.19
Nodes (18): Tauri commands (register in `src-tauri/src/lib.rs`), Hit, DrawOverlay(), NewAnnotation, NoteComposer(), PageView, pos(), Props (+10 more)

### Community 44 - "build"
Cohesion: 0.17
Nodes (12): env, name, needs, runs-on, strategy, VERSION, platform, target (+4 more)

### Community 45 - "with"
Cohesion: 0.17
Nodes (12): with, args, cache, fetch-depth, includeUpdaterJson, key, node-version, releaseId (+4 more)

### Community 46 - "KnowledgeGraphPage.tsx"
Cohesion: 0.10
Nodes (35): buildKnowledgeGraph(), CANVAS_HEIGHT, CANVAS_WIDTH, clamp(), collectionNodeId(), deterministicHash(), filterGraph(), FilterGraphResult (+27 more)

### Community 47 - "PreReviseResearch"
Cohesion: 0.18
Nodes (8): Build from source, Contributing, Download, FAQ, Keyboard shortcuts, License, PreReviseResearch, Research paper manager, PDF reader, LaTeX editor and submission tracker for macOS and Windows

### Community 48 - "CollabSession"
Cohesion: 0.14
Nodes (7): cleanLogin(), CollabSession, CollabSessionOptions, makeSession(), LiveCollabBarProps, CollabConnectionState, CollabPeerInfo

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
Cohesion: 0.14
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

### Community 63 - "selection.ts"
Cohesion: 0.53
Nodes (5): CssRect, clipRange(), collect(), PageSelection, selectionByPage()

### Community 64 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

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
Cohesion: 0.18
Nodes (4): extract_style_vector(), norm_entropy(), split_sentences(), tokenize()

### Community 75 - "findReplace.ts"
Cohesion: 0.24
Nodes (14): EditorHandle, applyPreserveCase(), buildFindRegex(), escapeRegex(), findMatchesInText(), FindOptions, latexCommentStart(), ProjectSearchHit (+6 more)

### Community 76 - "webrtcProvider.ts"
Cohesion: 0.17
Nodes (19): BroadcastEnvelope, ByteReader, DEFAULT_ICE_SERVERS, encodeAwarenessFrame(), encodeSyncStep1Frame(), encodeSyncStep2Frame(), encodeUpdateFrame(), InboundSignalingMessage (+11 more)

### Community 77 - "Workspace.tsx"
Cohesion: 0.06
Nodes (54): Scope, @tauri-apps/plugin-opener, CitePicker(), buildFtsClaimQuery(), ClaimCitationMatch, extractClaimKeywords(), rankClaimMatches(), STOPWORDS (+46 more)

### Community 78 - "notifications.ts"
Cohesion: 0.08
Nodes (32): Frontend (`src/**`), daysUntil(), DeadlineTone, deadlineTone(), formatDaysLeft(), formatPlainDate(), parseLocalDate(), RFC-3339 (+24 more)

### Community 79 - "SettingsPage.tsx"
Cohesion: 0.09
Nodes (35): react-router-dom, @tanstack/react-query, App(), CATEGORY_ORDER, CommandPalette(), KnowledgeGraphPage, Lazy(), ProjectTracker (+27 more)

### Community 80 - "styleAudit.ts"
Cohesion: 0.17
Nodes (14): vitest, auditLatexStyle(), buildLineStarts(), buildMaskedProse(), collectDefinedAcronyms(), COMMON_ACRONYMS, HYPHEN_PAIRS, matchCase() (+6 more)

### Community 81 - "annotation_commands.rs"
Cohesion: 0.18
Nodes (12): create_annotation(), delete_annotation(), export_annotations_markdown(), get_item_note(), list_annotations(), save_item_note(), set_last_page(), update_annotation() (+4 more)

### Community 82 - "merge.rs"
Cohesion: 0.09
Nodes (29): B64_ALPHABET, base64_decode(), base64_encode(), base64_roundtrip_and_multiline_decode(), compute_hunks(), decode_b64_byte(), DIFF_CONTEXT_LINES, diff_file_maps() (+21 more)

### Community 83 - "PreReviseResearch: roadmap and handoff"
Cohesion: 0.13
Nodes (15): 1. Status at a glance, 2. Open item: finish the first release (do this before M7), 3. M7: submission and revision tracker (next feature, team job), 4. Backlog (smaller items, roughly by value), 5.1 Reading → Writing Synthesis (Biggest Daily Bottleneck), 5.2 LaTeX Writing & Revision Superpowers (Overleaf-Killer UX), 5.3 Next-Gen Offline AI Detector & Privacy-First Pro Tier, 5.4 Capture, Sync & Collaboration (+7 more)

### Community 84 - "synctex.rs"
Cohesion: 0.20
Nodes (7): forward_and_inverse(), Node, parse_nums(), PdfLocation, SAMPLE, SourceLocation, SyncTex

### Community 85 - "NotesTab.tsx"
Cohesion: 0.17
Nodes (22): addIdentifiers(), addManual(), run(), createCollection(), ChecklistTab(), addCustom(), seedStandard(), STANDARD_SUBMISSION_CHECKS (+14 more)

### Community 86 - "path"
Cohesion: 0.18
Nodes (8): Library, count(), date(), force_stage(), set_deadline(), smoke_full_tracker_flow(), upcoming_deadlines_cross_year_boundary(), upcoming_deadlines_windows_and_sorting()

### Community 87 - "api_headers"
Cohesion: 0.23
Nodes (24): accept_invitation(), api_headers(), check_github_response(), create_blob(), create_repo(), download_tree_blobs(), fetch_blob_bytes(), fetch_commit_head() (+16 more)

### Community 88 - "Button"
Cohesion: 0.09
Nodes (52): AiScoreBadge(), Button, Dialog(), Field(), Input, Choice, CHOICE_DESCRIPTIONS, ConflictResolverModal() (+44 more)

### Community 89 - "collabSession.ts"
Cohesion: 0.19
Nodes (9): y-protocols@^1.0.7, yjs@^13.6.33, y-protocols, yjs, AwarenessUserState, generatePeerId(), PEER_COLORS, pickPeerColor() (+1 more)

### Community 90 - "load_auth"
Cohesion: 0.26
Nodes (16): auth_path(), auth_status(), effective_client_id(), fetch_authenticated_user(), GitHubAuthStatus, GitHubDevicePoll, GitHubDeviceStart, GitHubUser (+8 more)

### Community 91 - "AppError"
Cohesion: 0.14
Nodes (10): AppError, Db, Git, Http, Io, Json, Migration, Msg (+2 more)

### Community 92 - "geometry.test.ts"
Cohesion: 0.24
Nodes (9): css(), expectClose(), expectCssClose(), expectPdfClose(), LETTER, ROTATIONS, sampleRects(), SCALES (+1 more)

### Community 93 - "MathParser"
Cohesion: 0.40
Nodes (3): escapeHtml(), MathParser, renderLatexMathHtml()

### Community 94 - "compile.rs"
Cohesion: 0.23
Nodes (8): compile(), CompileResult, compiles_template_with_citation(), EXE, manual_compile(), project_file_mapper(), tectonic_path(), which()

### Community 95 - "tex_cache.rs"
Cohesion: 0.21
Nodes (10): cache_status(), cache_status_returns_sane_metadata(), computes_recursive_cache_dir_size_and_file_count(), dir_stats(), TempDirGuard, TexCacheStatus, TexCacheWarmResult, warm_offline_cache() (+2 more)

### Community 96 - "sync_project_files"
Cohesion: 0.36
Nodes (8): is_binary(), build_sync_conflict(), combine_both_versions(), ConflictResolution, display_conflict_side(), GitHubSyncResult, sync_project_files(), SyncConflict

### Community 97 - "path"
Cohesion: 0.24
Nodes (5): c(), latex_escape(), PREAMBLE, renders_groups_and_links(), write_atomic()

### Community 98 - "bibtex.rs"
Cohesion: 0.36
Nodes (7): authors_field(), BibOptions, escape(), item_to_bibtex(), items_to_bibtex(), protect_title(), serializes_article()

### Community 99 - "main"
Cohesion: 0.25
Nodes (6): Adding code signing later, How a release happens, Installing an unsigned build for the first time, One-time setup, Releasing PreReviseResearch, main()

### Community 100 - "find.ts"
Cohesion: 0.36
Nodes (7): findInPdf(), indexCache, IndexedPage, indexPage(), pageText(), rectsFor(), textCache

### Community 101 - "entitlements.ts"
Cohesion: 0.25
Nodes (11): LiveCollabBar(), peerInitials(), peerTooltip(), FeatureAccess, getActivePlanTier(), getCollabSignalingUrl(), getFeatureAccess(), isPlanTier() (+3 more)

### Community 102 - "commandPaletteLogic.ts"
Cohesion: 0.36
Nodes (6): CommandCategory, CommandEntry, filterCommands(), isSubsequence(), scoreCommand(), SAMPLE

### Community 103 - "writingGoals.ts"
Cohesion: 0.39
Nodes (7): computeWritingStreak(), DEFAULT_DAILY_TARGET, defaultWritingGoals(), loadWritingGoals(), recordWordCountSample(), todayKey(), WritingGoalsState

### Community 104 - "Contract: M4, built-in PDF reader with highlights and notes"
Cohesion: 0.33
Nodes (5): Contract: M4, built-in PDF reader with highlights and notes, Data model (backend), Markdown export format (exact), Reader UI (frontend), Rust module `src-tauri/src/annotations/mod.rs`

### Community 106 - "Features"
Cohesion: 0.33
Nodes (6): Features, Journal submission and peer-review tracker, LaTeX editor with live PDF preview (an offline Overleaf alternative), Local-first and private, PDF reader with highlights and notes, Reference manager and citation library

## Knowledge Gaps
- **21 isolated node(s):** `prereviseresearch`, `NoLibrary`, `Msg`, `NotFound`, `Db` (+16 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 637 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **8 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `main()` connect `main` to `PreReviseResearch`, `version.test.ts`, `train_model.py`, `Contract: M7, submission and revision tracker`, `PreReviseResearch: roadmap and handoff`?**
  _High betweenness centrality (0.431) - this node is a cross-community bridge._
- **What connects `prereviseresearch`, `NoLibrary`, `Msg` to the rest of the system?**
  _21 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `commands.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.0996078431372549 - nodes in this community are weakly interconnected._
- **Why does `Contract: M7, submission and revision tracker` connect `Contract: M7, submission and revision tracker` to `main`, `notifications.ts`?**
  _High betweenness centrality (0.280) - this node is a cross-community bridge._
- **Should `import.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.0701344243132671 - nodes in this community are weakly interconnected._
- **Why does `Frontend (`src/**`)` connect `notifications.ts` to `Contract: M7, submission and revision tracker`, `ProjectTracker.tsx`, `Workspace.tsx`?**
  _High betweenness centrality (0.279) - this node is a cross-community bridge._
- **Should `ProjectTracker.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.10963455149501661 - nodes in this community are weakly interconnected._