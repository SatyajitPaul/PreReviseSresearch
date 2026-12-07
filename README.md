<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="128" height="128" alt="PreReviseResearch app icon">

# PreReviseResearch

### The all-in-one, local-first research workspace for macOS and Windows

**Collect papers → read & annotate PDFs → synthesize in a comparison matrix → write in LaTeX → co-author live → submit double-blind → answer reviewers.**

One fast, free, open-source native desktop app for PhD students, graduate researchers, labs, and professors.

[![Latest release](https://img.shields.io/github/v/release/SatyajitPaul/PreReviseSresearch?label=download&sort=semver)](https://github.com/SatyajitPaul/PreReviseSresearch/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/SatyajitPaul/PreReviseSresearch/total)](https://github.com/SatyajitPaul/PreReviseSresearch/releases)
[![Platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows-blue)](#download)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-green)](LICENSE)
[![Built with Tauri](https://img.shields.io/badge/built%20with-Tauri%202-24C8DB)](https://tauri.app)

[**Download**](#download) · [Features](#features) · [Collaboration](#collaboration--real-time-co-authoring) · [Keyboard Shortcuts](#keyboard-shortcuts) · [FAQ](#faq) · [Build from source](#build-from-source)

</div>

---

Most researchers juggle five or six disconnected apps: **Zotero/Mendeley** for papers, a **PDF reader** for highlights, **Notion/Excel** for literature comparison tables, **Overleaf** for LaTeX, **Perl/`latexdiff`** for revision markup, and spreadsheets for **journal submissions & reviewer comments**.

**PreReviseResearch** unifies the entire research lifecycle in a single native Tauri 2 desktop app that runs **fast on low-spec laptops**, keeps your files **100% local-first**, and connects reading, writing, collaboration, and peer review into one seamless workflow.

- 📚 **Reference Library & Knowledge Graph.** Add papers by **DOI**, **arXiv ID**, or PDF drop. Import directly from **Zotero (`zotero.sqlite`)**, **BibTeX**, or **CSL-JSON**. Visualize how every manuscript, cited paper, and collection connects in an **interactive Knowledge Graph**.
- 📖 **Built-in PDF Reader & Annotation Export.** Highlights in five colours, sticky notes, area boxes, per-paper notes, **one-click Send Quote + `\cite{key}` into your manuscript**, Markdown export, and **Export Annotated PDF** (embeds highlights & notes directly into standard PDF annotations).
- ✍️ **Offline LaTeX Studio (Overleaf-Killer UX).** Bundled **Tectonic** compiler (zero TeX Live/MiKTeX install), two-way SyncTeX, **Split-Pane Reference PDF Reader**, **Visual CSV/Excel → `booktabs` Table Builder**, **Live Math Hover Preview**, **Academic Style Auditor**, **Claim Citation Finder**, **Venue Page-Limit Meter**, **Zen Writing Mode + Daily Word Goals**, and **Offline TeX Cache Warmer**.
- 🛡️ **Universal Offline AI Detector & Double-Blind Submission Exporter.** Empirically calibrated 100% offline AI-signal screening (your unpublished manuscripts never leave your machine) paired with one-click **Double-Blind Anonymizer & Submission ZIP Export** (strips `%` comments, catches author/URL leaks, scrubs PDF metadata).
- 🗂️ **Research Hub & Submission Tracker.** Kanban board, **Literature Comparison Matrix → LaTeX `booktabs` Table**, Quick Notes, Brainstorm, Discussions, Readiness Checklist, Reviewer Comment Splitter, **Response-to-Reviewers PDF generator**, and **One-Click Marked-Up Revision PDF (`latexdiff`)** from snapshots—no Perl install needed.
- 🤝 **Professor-Friendly GitHub Collaboration & Live P2P Co-Authoring.** One-click **Sign in with GitHub** (zero `git` CLI install), **Publish Private Paper**, **Import Existing GitHub Repo**, **Invite Co-authors**, **Visual Conflict Resolver** (zero `<<<<<<<` markers), **Unified Co-author Snapshots**, and **Google Docs-style Live P2P Editing** (*Free during Early Access*, peer-to-peer encrypted).

---

## Download

**[⬇️ Download the latest release](https://github.com/SatyajitPaul/PreReviseSresearch/releases/latest)**

| Platform | Installer |
|---|---|
| macOS, Apple Silicon (M1/M2/M3/M4) | `PreReviseResearch_<version>_aarch64.dmg` |
| macOS, Intel | `PreReviseResearch_<version>_x64.dmg` |
| Windows 10/11, 64-bit | `PreReviseResearch_<version>_x64-setup.exe` |

Requires macOS 11 Big Sur or later, or Windows 10/11 x64. The Windows installer is per-user and needs no admin rights. Installed apps update themselves automatically via signed releases.

> **First launch (unsigned builds):** until Apple/Microsoft code-signing certificates are added, your OS asks you to confirm once on first launch. Updates after that install seamlessly.
> - **macOS:** drag to Applications, then right-click → **Open** → **Open**. If macOS reports the app is "damaged", run `xattr -cr /Applications/PreReviseResearch.app` once in Terminal.
> - **Windows:** on SmartScreen click **More info** → **Run anyway**.

---

## Features

### 1. Reference Library, Reading & Synthesis
- **Add papers in seconds:** paste a DOI (`10.1038/…`), arXiv ID (`2401.01234`), or drop PDFs onto the window (DOI/arXiv ID auto-detected from PDF text).
- **Direct imports:** import your existing **Zotero** library directly from `zotero.sqlite`, or import **BibTeX** (`.bib`) and **CSL-JSON**. Export any selection to BibTeX.
- **Smooth organization on Windows & macOS:** tags, collections (pointer-based drag-and-drop works reliably on both Windows and macOS), reading status, and full-text SQLite FTS5 search across titles, abstracts, PDF text, highlights, and notes.
- **Built-in PDF Reader:** reopens each paper at your exact last page; five-colour highlights (`H`), sticky notes (`N`), area boxes (`A`), thumbnails, outline, find in PDF, **Markdown notes export**, and **Export Annotated PDF** (writes standard ISO 32000-1 `/Highlight`, `/Text`, and `/Square` annotations non-destructively into a shareable PDF).
- **Reader → Paper Quote Bridge:** click **Paper** on any highlight or note to insert a properly escaped LaTeX quote + `\cite{key}` directly at your cursor, or append it to a manuscript's Research Hub Quick Notes.
- **Literature Comparison Matrix → LaTeX `booktabs` Table:** define custom columns (*Method, Dataset, Metric, Strengths, Limitations*) across linked/cited papers in the Research Hub and export a publication-ready `booktabs` LaTeX table (or CSV) in one click.
- **Interactive Library ↔ Manuscript Graph (`/graph`):** explore how all your manuscripts, cited papers, and collections connect, and spot unread or uncited papers across your library.

### 2. Offline LaTeX Studio (Overleaf-Killer UX)
- **Zero-install LaTeX engine:** bundled [Tectonic](https://tectonic-typesetting.github.io) compiles IEEE, ACM, Springer LNCS, Elsevier, Article, and Thesis templates automatically with BibTeX reruns. Use **Settings → Warm Offline TeX Cache** once so common packages compile on flights with zero internet.
- **Two-way SyncTeX & selectable PDF preview:** `⌘/Ctrl+J` jumps from source to PDF, double-click the PDF to jump back to source, and select/copy text straight from the preview.
- **Split-Pane Reference PDF Reader:** toggle the right pane between **Compiled PDF** and **Reference PDF** to read any cited/library PDF side-by-side with your LaTeX source (with 1-click `\cite` insert).
- **Smart Citations & Claim Finder:** `\cite{` autocomplete by author/title/year with automatic `refs.bib` generation (hand-written `.bib` files are never overwritten), plus **Claim Citation Finder**—highlight a sentence to rank supporting papers from your local Library offline.
- **Visual Table Builder & Live Math Hover:** paste from Excel, Google Sheets, CSV, or TSV to generate clean `booktabs` LaTeX tables; hover any `$...$`, `$$...$$`, `\[...\]`, or `equation`/`align` block for an instant offline math preview without compiling.
- **Academic Style Auditor (`< 10 ms`):** catches undefined acronyms, mixed US/UK spelling, inconsistent `Fig.`/`Figure` (`Tab.`, `Eq.`, `Sec.`) labels, duplicate words, and hyphenation drift—with one-click fixes in the Problems panel.
- **Venue Page-Limit Meter & Zen Mode:** set venue budgets (ACL/EMNLP 8p, NeurIPS/ICLR 9p, IEEE 6p, custom) with automatic body-vs-references page tracking; toggle distraction-free **Zen Mode (`⌘/Ctrl+Shift+Z`)** with daily word goals and writing streaks.
- **Double-Blind Anonymizer & Submission Exporter:** pre-checks universal AI-detection risk, scans for leaked authors/affiliations/emails/GitHub URLs/local paths, strips `%` comments, anonymizes `\author{...}`, scrubs PDF metadata in-place, and zips a clean submission package.

### 3. Research Hub, Peer Review & Revision Diffs
- **Full paper hub (`⌘1`–`⌘8`):** Quick Notes, Brainstorm board (RQs, hypotheses, contributions, gaps, risks), Discussions, Linked & Cited Papers + Comparison Matrix, Submission Readiness Checklist, Reviews, Timeline, and Snapshots.
- **Kanban Submission Tracker:** Idea → Drafting → Internal Review → Submitted → Under Review → Revise → Resubmitted → Accepted, with desktop deadline notifications (7 days, 1 day, and day-of).
- **Reviewer Comment Splitter & Response Letter PDF:** paste any decision letter to auto-split into individual comments, track open/addressed/rebutted status, link each comment to a manuscript line, and compile a typeset **Response to Reviewers** PDF.
- **One-Click Marked-Up Revision PDF (`latexdiff`):** generate a red/blue marked-up revision PDF between any two local snapshots or GitHub co-author commits using a pure-Rust LaTeX-aware word diff + Tectonic—zero Perl installation needed on Windows or macOS.

### 4. Universal Offline AI Detector (100% Local)
- Runs a compact, empirically calibrated **universal** hybrid TF-IDF + 8-family stylometry + style-drift Logistic Regression model completely locally in Rust (`< 50 ms`, zero cloud calls).
- Screens both manuscripts (in Editor & Pre-Submission Exporter) and Library PDFs against universal academic AI-detection signals so authors catch high-signal passages before journal submission.

---

## Collaboration & Real-Time Co-Authoring

Designed so even non-technical advisors and professors can collaborate effortlessly with **zero `git` CLI installation** and **zero raw Git jargon**:

- **One-Click Sign in with GitHub:** friendly Device Flow login (8-character code + browser approval).
- **Publish as Private Paper:** one click creates a **Private** GitHub repository for your manuscript and links it automatically.
- **Import Existing Paper & "Shared With Me" Inbox:** pick any of your own or shared GitHub repos (or paste a GitHub URL) to import with automatic main `.tex` detection and optional `.bib` library import.
- **Invite Co-authors & Visual Conflict Resolver:** invite by GitHub username (or copy a direct invite link), sync safely (auto-snapshots a local backup first), and resolve overlapping edits via a plain-English **Keep Mine / Keep Theirs / Keep Both** dialog—never raw `<<<<<<<` markers.
- **Unified Co-author Snapshots:** view local snapshots and every co-author's GitHub commits in one timeline with avatars, diffs, safe restores, and red/blue `latexdiff` PDFs.
- **Google Docs-Style Live P2P Editing (*Free during Early Access*):** click **Live** in the editor to co-edit simultaneously with colored live cursors via **Yjs CRDT + DTLS-encrypted WebRTC DataChannels**. Manuscript text travels directly peer-to-peer (never stored on a server) and checkpoints cleanly to GitHub with `Co-authored-by:` trailers.

---

## Keyboard Shortcuts

| Action | macOS | Windows |
|---|---|---|
| Global Command Palette (jump to paper, manuscript, graph, action) | `⌘P` / `⌘K` | `Ctrl+P` / `Ctrl+K` |
| Save & compile | `⌘S` | `Ctrl+S` |
| Full compile | `⌘↵` | `Ctrl+Enter` |
| Smart Find / Replace | `⌘F` / `⌘H` | `Ctrl+F` / `Ctrl+H` |
| Create Snapshot | `⌘⇧S` | `Ctrl+Shift+S` |
| Zen Writing Mode | `⌘⇧Z` | `Ctrl+Shift+Z` |
| Forward SyncTeX (line → PDF) | `⌘J` | `Ctrl+J` |
| Insert Citation | `⌘⇧C` | `Ctrl+Shift+C` |
| Switch Research Hub tabs | `⌘1`–`⌘8` | `Ctrl+1`–`Ctrl+8` |
| Reader Highlight / Note / Area tool | `H` / `N` / `A` | `H` / `N` / `A` |

---

## FAQ

**Is PreReviseResearch free and private?**
Yes. Core PreReviseResearch is free and open source under the [Apache 2.0 license](LICENSE). Your library (`prr.sqlite`, `pdfs/`, `projects/`) lives in one plain local folder you control—sync it via iCloud, Dropbox, OneDrive, or Private GitHub repositories. There is no telemetry and no mandatory cloud account.

**Does the AI Detector send my unpublished paper to the cloud?**
No. The universal AI detector runs **100% locally on your CPU** using embedded Rust weights—your drafts and PDFs never leave your computer.

**Do my co-authors or professors need Git or TeX Live installed?**
No. Both the **Tectonic** LaTeX engine and the **GitHub collaboration client** are built straight into PreReviseResearch.

**How does Live P2P Editing protect unpublished manuscripts?**
Live editing uses **Yjs CRDT over DTLS-encrypted WebRTC DataChannels**. A lightweight signaling relay only helps co-authors establish the peer-to-peer connection—manuscript content flows directly between co-authors' computers and is saved only to your local disk and your private GitHub repository.

**Does it support `biblatex`/`biber`?**
Not yet; Tectonic currently supports BibTeX/`natbib`, which works with IEEE, ACM, Springer, Elsevier, ACL, and NeurIPS templates out of the box.

---

## Build from source

Built with [Tauri 2](https://tauri.app) (Rust), React 19, TypeScript, Vite, Tailwind CSS 4, CodeMirror 6, Yjs, pdf.js, SQLite (FTS5), and Tectonic.

Requires Node ≥ 20, [pnpm](https://pnpm.io), Rust (pinned in `rust-toolchain.toml`), and platform build tools ([Tauri prerequisites](https://tauri.app/start/prerequisites/)).

```sh
pnpm install
pnpm tauri dev          # run dev app (isolated from production library/settings)
pnpm check              # run full frontend (tsc, vitest, vite build) + backend (cargo test, clippy) checks
pnpm tauri build        # build platform installer
```

See [`docs/ROADMAP.md`](docs/ROADMAP.md) for milestone status and [`docs/RELEASING.md`](docs/RELEASING.md) for release & code-signing details.

## License

[Apache License 2.0](LICENSE). The bundled Tectonic engine is MIT-licensed.

---

<sub>**Keywords:** research paper manager · reference manager · citation manager · academic writing app · offline Overleaf alternative · Zotero alternative · PDF annotation tool · LaTeX editor for Mac and Windows · latexdiff PDF · literature comparison matrix · journal submission tracker · peer review response letter · offline AI detector for researchers · collaborative LaTeX editor · PhD student tools</sub>
