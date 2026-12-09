# PreReviseResearch: roadmap and handoff

**Start here in a new chat.** This file holds the source of truth for what is built, what is left, and how to continue. Read `CLAUDE.md` first for commands, environment workarounds and the **team workflow**: lead (main session) plus the `backend-dev`, `frontend-dev` and `test-engineer` agents working in parallel git worktrees. Every feature-sized task must use that workflow.

Last updated: 2026-12-09.

---

## 1. Status at a glance

| # | Milestone | Status | Notes |
|---|---|---|---|
| M1 | Scaffold, SQLite + migrations, library-folder wizard, settings | ✅ Done | |
| M2 | Library: DOI/arXiv add, PDF drop with ID detection, tags, collections, FTS search | ✅ Done | |
| M3 | Import/export: BibTeX, CSL-JSON, direct Zotero (`zotero.sqlite`), BibTeX export | ✅ Done | Zotero tested only against a schema fixture, never a real library |
| M4 | Built-in PDF reader: highlights, sticky notes, areas, notes, last page, Markdown export | ✅ Done | Contract: `docs/contracts/m4-reader.md`. **Not yet exercised by the user in the app.** |
| M5 | LaTeX editor: projects, 6 templates, Tectonic compile, PDF preview, problems panel | ✅ Done | |
| M6 | SyncTeX both ways, `\cite` autocomplete from library, auto bibliography | ✅ Done | Writes library entries to the file named in `\bibliography{…}`, never touches hand-written `.bib` |
| M7 | Submission and revision tracker: Kanban, review rounds, comment splitter, response letter, git snapshots (private `.prr-snapshots/`), deadline notifications | ✅ Done | Contract: `docs/contracts/m7-tracker.md`. **Not yet clicked through by the user in the real app.** |
| M8 | App icon, auto-updater, release CI (macOS + Windows) | ✅ Done | v0.1.3 published with signed latest.json for all 3 platforms. End-to-end update test still pending (§2 step 4). |
| M9 | v0.1.6: Editor Snapshot button, Smart Find & Replace, Problems fix suggestions + jump, bidirectional Paper ↔ Manuscript relations, Offline Hybrid AI Detector (TF-IDF + 8-family stylometry + Logistic Regression + Pro Humanize placeholder), Tracker Research Hub (Notes, Brainstorm, Discussion, Related Papers, Checklist) | ✅ Done | Contract: `docs/contracts/m9-research-hub.md`. Migration V4. |
| M10 | Paper Intelligence (free, local-only, opt-in AI): ask questions about a paper in the Reader or your own LaTeX draft in the Editor and get answers with exact, clickable quotes, or no answer when it isn't confident. Runs a local model (llama.cpp `llama-server`, downloaded at setup) inside a resource ceiling set at first-run setup; off by default, fully offline once the model is downloaded | 🚧 Phase 1 merged (setup) | Contract: `docs/contracts/m10-paper-intelligence.md` (§16 frozen Phase 1). **Phase 1 done 2026-12-09:** Settings → Paper Intelligence wizard (device analysis, Eco/Balanced/Performance ceiling, bundled catalog with grayed-out models, verified resumable downloads of runtime b13090 + model, single-pass calibration), cloud "Pro · Soon" placeholders. **Not yet verified with a real download/calibration or on Windows.** Next: Phase 2 (Reader ingest, retrieval, constrained answers, verifier; migration V6; log-prob spike). Free v1 = Phases 0–4 (setup, Reader answers, Editor index, resource control); figures and vision in v1.1. Migration V6. No plan checks. |

Tests after M10 Phase 1: **308 Rust** (1 ignored manual test), **388 Vitest**, clippy `-D warnings` clean, `tsc` clean.

---

## 2. Open item: finish the first release (do this before M7)

- **Repo:** https://github.com/SatyajitPaul/PreReviseSresearch (public). The spelling "Sresearch" is the real name.
- **Release run #1** (v0.1.1, commit `27181d9`) failed:
  - **Windows:** "Fetch the Tectonic sidecar" failed because `renameSync` can't move a file across drives (temp is on `C:`, the checkout on `D:`). **Fixed in `822fe73`**, which copies instead.
  - **Intel macOS:** "Build and upload" failed after about 212 s. This is **probably the missing `TAURI_SIGNING_PRIVATE_KEY` secret**, unconfirmed because logs need a GitHub login.
- **Release run #2** (v0.1.2, commit `822fe73`) was queued behind run #1.
- **What to do:**
  1. Confirm with the user that the repo secret `TAURI_SIGNING_PRIVATE_KEY` is set. It holds the contents of `~/.tauri/prereviseresearch.key`.
     - The key has an empty password. **Don't** create `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`; GitHub rejects empty secrets, and a missing secret becomes an empty string.
     - The user must keep this key backed up. Losing it means installed apps can never auto-update again.
  2. Check the latest run: `curl -s https://api.github.com/repos/SatyajitPaul/PreReviseSresearch/actions/runs?per_page=3`, plus `/jobs` for each run. Failed step names and annotations are public; full logs aren't, so ask the user to paste them.
     - If builds fail, fix the cause, push again (every push to `main` publishes `0.1.<run_number>`), or use **"Re-run failed jobs"**. `create-release` reuses the existing draft.
  3. Once a run succeeds:
     - Check that the release `v0.1.N` is published and marked latest.
     - Check that `https://github.com/SatyajitPaul/PreReviseSresearch/releases/latest/download/latest.json` lists `darwin-aarch64`, `darwin-x86_64` and `windows-x86_64`, each with a signature.
  4. **End-to-end update test:**
     1. The user installs v0.1.N. It's unsigned:
        - macOS: right-click → Open, or `xattr -cr /Applications/PreReviseResearch.app`.
        - Windows: SmartScreen → More info → Run anyway.
     2. Push any commit.
     3. After that release publishes, the app shows the update banner within 10 s of starting (or via Settings → About & updates → Check for updates).
     4. Update & restart should install and relaunch.
- **How the pipeline works** (`.github/workflows/release.yml`):
  1. `check`: reuses `ci.yml` (frontend on ubuntu, Rust on macOS).
  2. `create-release`: an idempotent draft, tag `v<MAJOR.MINOR from package.json>.<run_number>`, guarded to `main`/`master`.
  3. `build` matrix: `aarch64-apple-darwin`, `x86_64-apple-darwin` (cross-compiled), `x86_64-pc-windows-msvc`. `tauri-action` runs with `includeUpdaterJson: false`.
  4. `publish`: rebuilds `latest.json` from the uploaded `.sig` assets, fails if any platform is missing, then un-drafts the release.
  - Optional Apple and Windows signing secrets are exported only if they're set.
- **Code signing:** builds are unsigned for now (macOS ad-hoc `signingIdentity: "-"`). To add it later, set the secrets listed in the README section "Releases & updates": `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`, `WINDOWS_CERTIFICATE`, `WINDOWS_CERTIFICATE_PASSWORD`. No code changes are needed.

---

## 3. M7: submission and revision tracker (next feature, team job)

**Goal:** take each paper from idea to acceptance in one place: stage, deadlines, review rounds, reviewer comments with responses, a generated response letter, and version snapshots with diffs.

### Already in place (reuse it)
- **Tables from migration V1** (`src-tauri/src/db/migrations.rs`), so no new tables are needed for the core:
  - `projects`: `stage`, `deadline`, `venue`
  - `stage_history` (`project_id`, `stage`, `at`, `note`). A "drafting" row is inserted on project creation in `projects/mod.rs` → `create_project`.
  - `review_rounds` (`project_id`, `round_no`, `received_at`, `due_at`, `decision`)
  - `review_comments` (`round_id`, `position`, `reviewer`, `text`, `status` open|addressed|rebutted, `response`, `linked_file`, `linked_line`)
- **Stage list:** `pub const STAGES` in `src-tauri/src/projects/mod.rs`: idea, drafting, internal_review, submitted, under_review, revise, resubmitted, accepted, rejected. It's currently `#[allow(dead_code)]`. Labels are in `STAGE_LABEL` in `src/features/write/ProjectsPage.tsx`.
- **Placeholder route:** `/tracker` renders `ComingSoon` in `src/App.tsx`, with a Tracker rail icon in `src/app/Shell.tsx`.
- **Existing project API:** `update_project` (title, venue, deadline, main_file) in `project_commands.rs`.

### Scope
1. **Kanban board** (`/tracker`):
   - Columns per stage, cards for projects (title, venue, deadline badge with days left and red when overdue, open-comment count).
   - Drag a card to change its stage. This writes `projects.stage` plus a `stage_history` row with an optional note prompt.
2. **Project tracker page** (`/tracker/:projectId`, also linked from the Write workspace header):
   - A timeline from `stage_history`.
   - Venue and deadline editing.
   - Review rounds as a list.
3. **Review round:**
   - Paste or import reviewer text, auto-split into comments, then let the user edit, merge or split. Splitting rules: "Reviewer 1/2/#", numbered items `1.` `(1)` `R1.2`, otherwise paragraphs.
   - Per comment: status, response editor, and **link to source**: pick a file and line; double-click opens the Write workspace at that line. Reuse `openFile(path, line)` in `src/features/write/Workspace.tsx`, via a route param or query, e.g. `/write/:id?file=main.tex&line=120`.
   - Progress: N of M addressed.
4. **Response letter:**
   - Generate `reviews/round-<n>/response.tex` in the project folder from the comments and responses, as a LaTeX template with reviewer comments in quote boxes and responses below.
   - Compile it with the existing Tectonic pipeline. `projects::compile::compile(root, main_file, quick, on_line)` accepts any main file.
   - Show it in the existing `PdfPreview`.
5. **Snapshots** (git per project): add the crate `git2`, with `vendored-libgit2` so Windows CI needs no system libgit2.
   - Automatic snapshot (commit) on every stage change ("Submitted v1", "Resubmitted v2"), plus a manual "Snapshot now".
   - Snapshot list, side-by-side text diff of `.tex` files between any two snapshots, and restore.
   - **Remember:** the project dir lives inside the user's library folder, which may be synced by iCloud/Dropbox. Keep `.git` per project, and `build/` is already in each project's `.gitignore`.
6. **Deadline notifications:** `tauri-plugin-notification` for 7 days, 1 day and the day of `deadline` and `due_at`, checked on start-up and hourly.

### Suggested contract split (lead writes `docs/contracts/m7-tracker.md` first)
- **backend-dev:**
  - `tracker` module: `set_project_stage(id, stage, note)`, `list_stage_history`, review round CRUD, comment CRUD plus `split_review_text(text) -> Vec<CommentDraft>` (pure, testable), `generate_response_letter(round_id) -> path`.
  - `snapshots` module (git2): `snapshot(project_id, message)`, `list_snapshots`, `diff(project_id, a, b) -> Vec<FileDiff>`, `restore(project_id, commit)`.
  - Notification scheduling.
  - Make all slow commands `async`.
- **frontend-dev:** the Kanban board (HTML5 DnD; on Windows, check that it works with Tauri's drag-drop handler, or use pointer events), the project tracker page, the round and comment editor, the diff viewer, and deep links into the Write workspace.
- **test-engineer:**
  - Tests from the contract: the review-text splitter (many real reviewer formats), stage transition plus history, letter generation (exact LaTeX snippets), snapshot, diff and restore round-trips on a temp dir.
  - Phase 2 review plus performance check.

---

## 4. Backlog (smaller items, roughly by value)
- **Reader → paper:** an "Insert quote into paper" action from a highlight. It inserts `\cite{key}` plus the quote at the cursor of an open Write project.
- **Editor chunk size:** the `Workspace` chunk is about 564 kB, over Vite's 500 kB warning but under the team budget of 600 kB. Lazy-load CodeMirror's language and search extras.
- **PDF preview in the editor** *(✅ Done)*: Text selection enabled via pdf.js `TextLayer` alongside SyncTeX double-click jump.
- **Big-PDF check:** open a 1,000-page PDF at a saved `lastPage` and confirm the reader lands there and stays put (L1 lazy page sizes). Pages of mixed sizes are the most likely trouble spot.
- **Real Zotero import test** on an actual `~/Zotero/zotero.sqlite`.
- **Windows drag-and-drop** *(✅ Done)*: Pointer-event internal drag-and-drop (`internalDrag.ts`) works identically on Windows WebView2 and macOS WKWebView alongside Tauri's native OS PDF file-drop.
- **Bibliography tools:** biblatex/biber isn't supported (a Tectonic limitation), so templates use natbib/BibTeX. Consider an offline Tectonic bundle for first-run without internet.
- **PDF annotations** *(✅ Done)*: Non-destructive ISO 32000-1 incremental PDF export (`pdf_embed.rs`) embeds highlights, sticky notes, and area boxes into a shareable annotated PDF (`Export → PDF` in Reader).
- **Cleanup:**
  - Unused template files `src/App.css`, `src/assets/react.svg`, `public/tauri.svg`, `public/vite.svg`.
  - Old agent worktrees under `.claude/worktrees/` (about 1.3 GB, all merged). Remove with `git worktree remove <path>` after asking the user. Some hold untracked scratch files whose deletion was held by permissions.
  - `src-tauri/target-agents/`, an APFS clone of the build cache that agents use. Keep it for the team workflow.
- **AI scope by user decision (updated 2026-12-09):** local, opt-in AI that runs on the user's machine is in scope (M9 AI Detector, M10 Paper Intelligence). Cloud AI and Linux builds are out of scope.

---

## 5. Future Ideas & Product Roadmap (v0.2 → v1.0)

PreReviseResearch v0.1.6+ already unifies **Library + PDF Reader + LaTeX Editor + Offline AI Detector + Research Hub** in one local-first app. The next leap is turning those connected pieces into workflows that no combination of Zotero + Overleaf + Notion + Grammarly can match — while keeping the app fast, private, and usable on low-spec laptops.

### 5.1 Reading → Writing Synthesis (Biggest Daily Bottleneck)
| Idea | Researcher Pain Point Solved | Offline / Low-Spec? | Complexity | Est. Time (AI team / Solo) |
|---|---|---|---|---|
| **Literature Comparison Matrix → LaTeX Table** *(✅ Done)* | Define columns (Method, Dataset, Metric, Pros, Limitations) across linked papers in the Hub, fill while reading, and one-click export a clean `booktabs` LaTeX table. | 100% offline, instant | Medium | 1.5–2.5 days / 1–1.5 wks |
| **Reader → Editor Quote & Citation Bridge** *(✅ Done)* | Add "Send to paper…" on any highlight/note in PDF Reader to insert a quote/scaffold + `\cite{key}` into an open manuscript or its Quick Notes. | 100% offline | Low–Medium | 0.5–1 day / 1–2 days |
| **Split-Pane Reference Reader in Editor** *(✅ Done)* | Open any linked Library PDF in the right pane alongside the LaTeX editor (toggling with the compiled PDF preview) to avoid constant alt-tabbing. | 100% offline | Medium | 1–2 days / 3–5 days |
| **Interactive Library ↔ Manuscript Graph** *(✅ Done)* | Interactive local SVG graph (`/graph`) showing Manuscripts ↔ Cited/Linked Papers ↔ Collections with pan/zoom, filters (Cited, Unread, Uncited), search highlight, and inspector navigation. | 100% offline | Medium | 1.5–2.5 days / 1 wk |

### 5.2 LaTeX Writing & Revision Superpowers (Overleaf-Killer UX)
| Idea | Researcher Pain Point Solved | Offline / Low-Spec? | Complexity | Est. Time (AI team / Solo) |
|---|---|---|---|---|
| **One-Click Marked-Up Revision PDF (`latexdiff`)** *(✅ Done)* | Pure-Rust LaTeX-aware word-level red/blue diff between any two Git Snapshots (or snapshot vs current) compiled directly with Tectonic — no Perl/`latexdiff` install needed on Windows. | 100% offline (pure Rust) | High | 2–4 days / 1.5–2.5 wks |
| **Acronym, Notation & Academic Style Auditor** *(✅ Done)* | Fast offline linter (`< 10 ms`) detecting undefined acronyms, mixed US/UK spelling, inconsistent `Fig.`/`Figure` labels, hyphenation drift, and duplicate words — surfaced in Problems panel (Style Audit tab) with one-click fixes. | 100% offline (`< 10 ms`) | Medium | 1–2 days / 4–6 days |
| **Visual Table (CSV/Excel Paste) + Live Math Preview** *(✅ Done)* | Paste CSV/Excel → clean `booktabs` LaTeX table in Visual Table Builder; hover any `$...$`, `$$...$$`, `\[...\]`, or `equation`/`align` block for an instant zero-dependency local math preview. | 100% offline | Medium | 1.5–2.5 days / 1 wk |
| **Venue Page-Limit & Budget Meter** *(✅ Done)* | Set a target page limit per paper (e.g. 8-page NeurIPS/ACL/IEEE); show live `7 / 8 pages` (body vs. references) in the editor status bar. | 100% offline | Low–Medium | 0.5–1 day / 2–3 days |
| **Double-Blind Anonymizer & Submission Exporter** *(✅ Done)* | One-click "Export Submission Package": runs universal AI pre-check, scans for leaked author names/affiliations/emails/GitHub URLs, strips `%` comments, anonymizes authors, scrubs PDF metadata in-place, and zips clean source + PDF. | 100% offline | Medium–High | 1.5–3 days / 1–1.5 wks |
| **Global Command Palette (`⌘P` / `Ctrl+P`)** *(✅ Done)* | Fast keyboard navigation across papers, `.tex` files, Hub tabs, Graph, and actions from anywhere in the app. | 100% offline | Low–Medium | 0.5–1 day / 2–3 days |

### 5.3 Next-Gen Offline AI Detector & Privacy-First Pro Tier
| Idea | Researcher Pain Point Solved | Offline / Low-Spec? | Complexity | Est. Time (AI team / Solo) |
|---|---|---|---|---|
| **Empirically Trained Academic `model.json` (v2)** *(✅ Done)* | Empirically trained & Platt-calibrated `hybrid-tfidf-stylometry-lr-v2-universal` (~59 KB, 850 word 1–3-grams + 300 char 3–5-grams + 16 stylometry features) via `scripts/ai_detector/build_universal_academic_corpus.py` + `train_model.py` (with pure-Python L-BFGS fallback), protecting non-native L2 human prose while flagging modern LLM prose. | 100% offline (~30 ms CPU) | Medium–High | Done |
| **Personal Writing Baseline Calibration** *(Skipped by design)* | Intentionally kept universal (no personal baseline tuning) so manuscripts are screened against standard submission AI detectors consistently. | 100% offline | — | — |
| **Humanize & Academic Polish (Pro / BYOK / Local Ollama)** *(Deferred — Pro)* | Turn `Humanize (Pro · Soon)` into a side-by-side diff rewriter preserving `\cite{}`, `$math$`, and technical accuracy — supporting PreReviseResearch Pro, BYOK (Claude/OpenAI/Gemini), or 100% local Ollama. | Hybrid (local Ollama or cloud Pro) | High | 2–4 days (BYOK/Ollama) / 1–2 wks (full Pro billing/auth) |
| **"Reviewer 2" Pre-Submission Simulator (Pro / BYOK)** *(Deferred — Pro)* | Generates a realistic mock peer review (Strengths, Weaknesses, Missing Baselines, Clarity) straight into a "Mock Review" round in Tracker to catch methodology gaps before submission. | Hybrid (local Ollama or cloud Pro) | Medium–High | 1.5–3 days / 1–1.5 wks |
| **Paper Intelligence — local Q&A for papers and drafts** *(🚧 In progress — M10 Phase 1 merged, Free)* | Ask "what dataset did they use?" in the Reader or "where do I define X?" in the Editor; answers cite exact quotes that jump to the page or line, and it says "not in the document" instead of guessing. Runs a local model within a ceiling set once at setup. | 100% offline after one model download; never exceeds the device ceiling | High | ~2–3 wks with AI team (Phases 0–4) |
| **Library-Grounded Claim Citation Finder** *(✅ Done)* | Highlight a sentence in a draft → searches local Library FTS5 + weighted fields to recommend which saved papers support the claim. | 100% offline (BM25/FTS5) | Medium | 1–2 days / 4–6 days |

### 5.4 Capture, Sync & Collaboration
| Idea | Researcher Pain Point Solved | Offline / Low-Spec? | Complexity | Est. Time (AI team / Solo) |
|---|---|---|---|---|
| **Browser Connector Extension (Chrome / Edge / Firefox)** *(Deferred — Last)* | One-click save from arXiv, Google Scholar, IEEE Xplore, ACM DL, PubMed straight into PreReviseResearch via a local Tauri HTTP bridge (like Zotero Connector). | Local bridge | High | 3–5 days / 2–3 wks |
| **GitHub Private Repo Collaboration & Unified Snapshots** *(✅ Done — Phase 1)* | Professor-friendly GitHub integration (zero `git` CLI required): 1-click Device Flow Sign-In, Publish Private Paper, Invite Co-authors, 1-click Import Existing Paper / Shared-With-Me inbox, safe 3-way merge with visual Keep Mine/Theirs/Both conflict resolver, and Unified Co-author Snapshots timeline with red/blue `latexdiff` PDFs. | Local + GitHub API (zero git CLI) | High | Done |
| **Google Docs-Style Live P2P Editing (CRDT + WebRTC + GitHub Persistence)** *(✅ Done — Phase 2, Free Early Access → future Pro)* | Lazy-loaded Yjs CRDT + `y-codemirror.next` + WebRTC P2P DataChannel mesh with colored live cursors, multi-file co-authoring, `Co-authored-by:` GitHub checkpoints, and clean Early-Access → Pro entitlement gate (`entitlements.ts`). Signaling Cloudflare Worker lives in a separate private repo outside this public repo. | P2P DTLS + GitHub persistence | High | Done |
| **Git Remote Sync (Custom GitLab / Overleaf Git)** *(✅ Done)* | Advanced fallback panel for custom non-GitHub Git remotes via `<project>/.git` (isolated from `.prr-snapshots/`), kept cleanly tucked under Advanced in Snapshots. | Local + Git remote | High | Done |
| **Zen Writing Mode & Daily Word Goals** *(✅ Done)* | Distraction-free full-screen LaTeX mode with daily word-count targets & streaks for thesis/dissertation momentum. | 100% offline | Low | 0.5–1 day / 2–3 days |
| **Offline LaTeX Package Pack** *(✅ Done)* | Settings → Offline LaTeX Package Cache displays Tectonic cache size/files and provides one-click **Warm Offline TeX Cache** for common academic packages so first-time compilation works offline on flights/restricted networks. | 100% offline | Medium | 1–2 days / 3–5 days |

### 5.5 Recommended Phased Delivery Plan

- **Phase A — v0.2.0 ("Highest-ROI Core Leap")** · *~5–8 days with AI team / 3–4 weeks solo* · **Medium–High**
  1. **One-Click Marked-Up Revision PDF (`latexdiff` from Snapshots)** — builds directly on existing `git2` snapshots + Tectonic pipeline.
  2. **Literature Comparison Matrix → LaTeX `booktabs` Table** — turns the Research Hub Papers tab into a direct LaTeX synthesis workspace.
  3. **Reader → Editor Quote & Citation Bridge** + **Acronym, Notation & Academic Style Auditor** — tightens the PDF-to-clean-LaTeX loop (both 100% offline and lightweight).
- **Phase B — v0.3.0 ("Overleaf-Killer Editor & Submission Guardrails")** · *~5–8 days with AI team / 3–4 weeks solo* · **Medium**
  - Global Command Palette (`⌘P`/`Ctrl+P`), Venue Page-Limit & Budget Meter, Visual Table (CSV/Excel Paste) + Live KaTeX Math Preview, Split-Pane Reference Reader, Double-Blind Anonymizer & Submission Exporter, Zen Writing Mode & Daily Word Goals.
- **Phase C — v0.4.0 ("Smarter Offline Intelligence & Synthesis")** · *~5–8 days with AI team / 3–4 weeks solo* · **Medium–High**
  - Empirically Trained Academic `model.json` (v2), Personal Writing Baseline Calibration, Library-Grounded Claim Citation Finder, Interactive Library ↔ Manuscript Graph, Offline LaTeX Package Pack.
- **Phase D — v0.5.0–v1.0 ("Ecosystem, Collaboration & Privacy-First Pro")** · *~2–3 weeks with AI team / 6–10 weeks solo* · **High**
  - Browser Connector Extension (Chrome/Edge/Firefox), Git Remote Sync (GitHub/GitLab/Overleaf Git), Humanize & Academic Polish (BYOK / Ollama / Pro), "Reviewer 2" Pre-Submission Simulator, plus macOS/Windows code signing.

---

## 6. Environment reminders (this Mac)
- `export PATH=/usr/local/bin:$PATH`: Homebrew node is broken (missing libsimdutf), so use Node 20.11. **pnpm only.**
- `export DEVELOPER_DIR=/Library/Developer/CommandLineTools`: the Xcode license isn't accepted.
- Rust is pinned to 1.100.1 by `rust-toolchain.toml`. Vite is pinned to 6.x.
- The dev app is `pnpm tauri dev`. Worktree agents build with `CARGO_TARGET_DIR=<repo>/src-tauri/target-agents`, so they never clobber the running dev binary.
- The user's library is at `~/MyMac/Study/Paper1Final` (schema v3). It has one project, `paper1`, an Overleaf paper with `Reference.bib`.
- The updater private key is at `~/.tauri/prereviseresearch.key`. **Never print or commit it.** The public key is in `src-tauri/tauri.conf.json`.
- Every push to `main` creates a public release that installed apps update to. Push deliberately.
- The app identifier is `com.prerevise.research` (set before the first release). **Never change it again.** Installed apps are tied to it, so changing it would break their auto-update.
