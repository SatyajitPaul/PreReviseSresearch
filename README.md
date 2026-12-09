<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="128" height="128" alt="PreReviseResearch — local-first academic research manager, offline LaTeX editor, and private AI paper assistant">

# PreReviseResearch

### The All-in-One, Local-First Research Workspace, Offline LaTeX Editor & Private Paper AI for macOS and Windows

**Collect papers → read & annotate PDFs → ask questions locally → synthesize in a comparison matrix → write in LaTeX → co-author live → submit double-blind → answer reviewers.**

One fast, free, open-source native desktop app for PhD students, graduate researchers, labs, and professors — engineered to run smoothly even on **4 GB RAM laptops**.

[![Latest release](https://img.shields.io/github/v/release/SatyajitPaul/PreReviseSresearch?label=download&sort=semver)](https://github.com/SatyajitPaul/PreReviseSresearch/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/SatyajitPaul/PreReviseSresearch/total)](https://github.com/SatyajitPaul/PreReviseSresearch/releases)
[![Platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows-blue)](#download)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-green)](LICENSE)
[![Built with Tauri](https://img.shields.io/badge/built%20with-Tauri%202-24C8DB)](https://tauri.app)

[**Download**](#download) · [Why PreReviseResearch](#how-prereviseresearch-compares) · [Features](#features) · [Paper Intelligence (Local AI)](#4-paper-intelligence-private-local-llm--even-on-4-gb-ram) · [Collaboration](#collaboration--real-time-co-authoring) · [Keyboard Shortcuts](#keyboard-shortcuts) · [FAQ](#faq) · [Build from source](#build-from-source)

</div>

---

Most researchers juggle five or six disconnected tools: **Zotero or Mendeley** for papers, a **PDF reader** for highlights, **Notion or Excel** for literature comparison tables, **Overleaf** for LaTeX, **ChatPDF / cloud AI** that uploads unpublished PDFs to third-party servers, **Perl/`latexdiff`** for revision markup, and spreadsheets for **journal submissions & reviewer comments**.

**PreReviseResearch** replaces that entire stack with a single native **Tauri 2 (Rust + React)** desktop application that is **100% local-first**, **lightweight on 4 GB RAM hardware**, and keeps your unpublished manuscripts and PDFs strictly on your own machine.

- 📚 **Reference Manager & Interactive Knowledge Graph.** Add papers by **DOI**, **arXiv ID**, or PDF drag-and-drop. Import directly from **Zotero (`zotero.sqlite`)**, **BibTeX**, or **CSL-JSON**. Explore how every manuscript, cited paper, and collection connects in an interactive **Knowledge Graph**.
- 📖 **Built-in PDF Reader & Standard PDF Annotation Export.** Five-colour highlights, sticky notes, area boxes, per-paper notes, **one-click Send Quote + `\cite{key}` into LaTeX**, Markdown export, and **Export Annotated PDF** (writes non-destructive ISO 32000-1 `/Highlight`, `/Text`, and `/Square` annotations into classic and modern XRef-stream PDFs).
- ✍️ **Offline LaTeX Editor (Overleaf Alternative).** Bundled **Tectonic** TeX engine (zero TeX Live or MiKTeX install), two-way SyncTeX, **Split-Pane Reference PDF Reader**, **Visual CSV/Excel → `booktabs` Table Builder**, **Live Math Hover Preview**, **Academic Style Auditor**, **Claim Citation Finder**, **Venue Page-Limit Meter**, **Zen Writing Mode + Daily Word Goals**, and **Offline TeX Cache Warmer**.
- 🧠 **Paper Intelligence (Private Local LLM, 4 GB RAM Ready).** Hardware-aware local AI powered by **llama.cpp** (Apple Metal, Windows/Linux Vulkan GPU, and CPU fallback) with curated **Qwen3** models from **0.6B (runs on 4 GB RAM)** up to **14B (12+ GB VRAM workstations)**, strict RAM/CPU/disk ceilings, and a **native Rust multi-stream parallel downloader** with optional user Hugging Face token authentication.
- 🛡️ **Editor Offline AI Detector & Double-Blind Submission Exporter.** Live AI-signal percentage and flagged passage count right in the **LaTeX Editor** toolbar with inline highlights (zero clutter in your Library or PDF reader), paired with one-click **Double-Blind Anonymizer & Submission ZIP Export** (strips `%` comments, catches author/URL leaks, scrubs PDF metadata).
- 🗂️ **Research Hub, Peer Review Tracker & Pure-Rust `latexdiff`.** Kanban submission tracker, **Literature Comparison Matrix → LaTeX `booktabs` Table**, Quick Notes, Brainstorm board, Discussions, Readiness Checklist, Reviewer Comment Splitter, **Response-to-Reviewers PDF generator**, and **One-Click Marked-Up Revision PDF** between snapshots—no Perl install needed.
- 🤝 **Professor-Friendly GitHub Collaboration & Live P2P Co-Authoring.** One-click **Sign in with GitHub** (zero `git` CLI required), **Publish Private Paper**, **Import Existing Repo**, **Invite Co-authors**, **Visual Conflict Resolver** (no `<<<<<<<` markers), **Unified Co-author Snapshots**, and **Google Docs-style Live P2P Editing** via Yjs CRDT + DTLS-encrypted WebRTC.

---

## How PreReviseResearch Compares

| Capability | PreReviseResearch | Zotero / Mendeley | Overleaf | Cloud PDF AI Tools |
|---|:---:|:---:|:---:|:---:|
| **100% Offline & Local-First** | ✅ | ✅ | ❌ | ❌ |
| **Built-in Zero-Install LaTeX Compiler (Tectonic)** | ✅ | ❌ | ☁️ Cloud only | ❌ |
| **Reference Library + Zotero / BibTeX / DOI / arXiv Import** | ✅ | ✅ | ⚠️ `.bib` only | ❌ |
| **Interactive Library ↔ Manuscript Knowledge Graph** | ✅ | ❌ | ❌ | ❌ |
| **PDF Reader + ISO 32000-1 Annotated PDF Export** | ✅ | ✅ | ❌ | ⚠️ Basic |
| **Private Local LLM (Runs on 4 GB RAM → 12+ GB GPU)** | ✅ | ❌ | ❌ | ❌ Cloud uploads |
| **Offline Editor AI Signal Check & Double-Blind Exporter** | ✅ | ❌ | ❌ | ❌ |
| **Live P2P Co-Authoring + GitHub Sync (Zero Git CLI)** | ✅ | ❌ | ☁️ Paid tiers | ❌ |
| **Submission Kanban, Reviewer Splitter & Perl-Free `latexdiff`** | ✅ | ❌ | ⚠️ Basic history | ❌ |
| **Free & Open Source (Apache-2.0)** | ✅ | ✅ / ❌ | ⚠️ Freemium | ❌ |

---

## Download

**[⬇️ Download the latest release](https://github.com/SatyajitPaul/PreReviseSresearch/releases/latest)**

| Platform | Installer |
|---|---|
| macOS, Apple Silicon (M1 / M2 / M3 / M4) | `PreReviseResearch_<version>_aarch64.dmg` |
| macOS, Intel (x86_64) | `PreReviseResearch_<version>_x64.dmg` |
| Windows 10 / 11, 64-bit | `PreReviseResearch_<version>_x64-setup.exe` |

Requires macOS 11 Big Sur or later, or Windows 10/11 64-bit. The Windows installer is per-user and needs no administrator privileges. Installed apps check for and install signed updates automatically.

> **First launch (unsigned builds):** until Apple/Microsoft code-signing certificates are added, your OS asks you to confirm once on first launch. Updates after that install seamlessly.
> - **macOS:** drag to Applications, then right-click → **Open** → **Open**. If macOS reports the app is "damaged", run `xattr -cr /Applications/PreReviseResearch.app` once in Terminal.
> - **Windows:** on SmartScreen click **More info** → **Run anyway**.

---

## Features

### 1. Reference Manager, PDF Reader & Literature Synthesis
- **Add papers in seconds:** paste a **DOI** (`10.1038/…`), **arXiv ID** (`2401.01234`), or drag-and-drop PDFs anywhere onto the library window (DOIs and arXiv IDs are auto-detected from PDF text).
- **Direct imports & BibTeX export:** import an existing **Zotero** library directly from `zotero.sqlite`, or import **BibTeX (`.bib`)** and **CSL-JSON**. Export any selection or collection to BibTeX.
- **Fast search & smooth organization:** tags, collections (pointer-based drag-and-drop works reliably on both Windows and macOS), reading status (`To read`, `Reading`, `Read`), star ratings, and instant SQLite **FTS5 full-text search** across titles, authors, abstracts, PDF text, highlights, and notes.
- **Built-in PDF Reader:** reopens each paper on your exact last page; five-colour highlights (`H`), sticky notes (`N`), area boxes (`A`), thumbnails, document outline, find-in-PDF, **Markdown notes export**, and **Export Annotated PDF** (embeds standard ISO 32000-1 `/Highlight`, `/Text`, and `/Square` annotations non-destructively into both classic xref and PDF 1.5+ XRef-stream files).
- **Reader → Paper Quote Bridge:** click **Paper** on any highlight or note to insert a properly escaped LaTeX quote + `\cite{key}` directly at your editor cursor, or append it to a manuscript's Research Hub Quick Notes.
- **Literature Comparison Matrix → LaTeX `booktabs` Table:** define custom synthesis columns (*Method, Dataset, Metric, Strengths, Limitations*) across linked/cited papers in the Research Hub and export a publication-ready `booktabs` LaTeX table (or CSV) in one click.
- **Interactive Knowledge Graph (`/graph`):** visualize every manuscript, cited paper, and collection, inspect neighborhood connections, and spot unread or uncited papers across your library.

### 2. Offline LaTeX Studio (Overleaf Alternative)
- **Zero-install LaTeX compiler:** bundled [Tectonic](https://tectonic-typesetting.github.io) compiles IEEE, ACM, Springer LNCS, Elsevier, Article, and Thesis templates automatically with BibTeX reruns. Run **Settings → Warm Offline TeX Cache** once so common packages compile completely offline on flights or lab networks.
- **Two-way SyncTeX & selectable PDF preview:** `⌘/Ctrl+J` jumps from LaTeX line to PDF, double-click anywhere in the PDF to jump back to source, and select/copy text straight from the preview.
- **Split-Pane Reference PDF Reader:** toggle the right pane between **Compiled PDF** and **Reference PDF** to read any cited or library PDF side-by-side with your LaTeX source (with one-click `\cite` insertion).
- **Smart Citations & Offline Claim Finder:** `\cite{` autocomplete by author/title/year with automatic `refs.bib` sync (manual links and hand-written `.bib` files are preserved), plus **Claim Citation Finder**—highlight a sentence to rank supporting papers from your local Library offline.
- **Visual Table Builder & Live Math Hover:** paste from Excel, Google Sheets, CSV, or TSV to generate clean `booktabs` LaTeX tables; hover any `$...$`, `$$...$$`, `\[...\]`, or `equation`/`align` block for an instant offline math preview without compiling.
- **Academic Style Auditor (`< 5 ms`):** catches undefined acronyms, mixed US/UK spelling, inconsistent `Fig.`/`Figure` (`Tab.`, `Eq.`, `Sec.`) labels, duplicate words, and hyphenation drift—with one-click fixes in the Problems panel.
- **Venue Page-Limit Meter & Zen Mode:** track venue page limits (ACL/EMNLP 8p, NeurIPS/ICLR 9p, IEEE 6p, or custom) with automatic body-vs-references page detection; toggle distraction-free **Zen Mode (`⌘/Ctrl+Shift+Z`)** with daily word goals and writing streaks.
- **Editor Offline AI Detector & Double-Blind Submission Exporter:** live **AI % + flagged passage count** right in the LaTeX Editor toolbar (with inline highlights and direct Humanize access) powered by a 100% local Rust TF-IDF + stylometry model (`< 50 ms`, zero cloud calls). Before submitting, run the **Submission Exporter** to scan for leaked authors/affiliations/emails/GitHub URLs/local paths, strip `%` comments, anonymize `\author{...}`, scrub PDF metadata in-place, and generate a clean submission ZIP.

### 3. Research Hub, Submission Tracker & Perl-Free `latexdiff`
- **Unified Paper Hub (`⌘1`–`⌘8`):** Quick Notes, Brainstorm board (research questions, hypotheses, contributions, gaps, risks), Discussions, Linked & Cited Papers + Comparison Matrix, Submission Readiness Checklist, Peer Reviews, Timeline, and Snapshots.
- **Kanban Submission Tracker:** Idea → Drafting → Internal Review → Submitted → Under Review → Revise → Resubmitted → Accepted, with desktop deadline notifications (7 days, 1 day, and day-of).
- **Reviewer Comment Splitter & Response-to-Reviewers PDF:** paste any decision letter to auto-split into individual reviewer comments, track open/addressed/rebutted status, link each comment to a manuscript line, and compile a typeset **Response to Reviewers** PDF.
- **One-Click Marked-Up Revision PDF (`latexdiff`):** generate a red/blue marked-up revision PDF between any two local snapshots or GitHub co-author commits using a pure-Rust LaTeX-aware word diff + Tectonic—zero Perl installation needed.

### 4. Paper Intelligence (Private Local LLM — Even on 4 GB RAM)
Run local AI models completely offline on your own hardware without inflating the app installer:
- **Accurate Cross-Platform Hardware Analysis:** detects Apple Silicon unified memory + Metal GPU, Windows native DXGI dedicated VRAM (accurately reading 8–24+ GB NVIDIA/AMD/Intel GPUs without the legacy 4 GB WMI cap), CPU cores/AVX2, battery state, and real free disk space on macOS, Windows, and Linux.
- **Works Out of the Box on 4 GB RAM → High-End GPUs:** automatically fetches the tiny **Qwen3 0.6B (Starter, ~397 MB)** model quietly in the background on first launch (keeping the app installer lean, and respecting if you disable Paper Intelligence), while recommending hardware-matched models up to **Qwen3 1.7B**, **Qwen3 4B**, **Qwen3 8B**, and **Qwen3 14B** for stronger laptops and GPU workstations.
- **Safe Resource Ceilings & Calibration:** choose **Eco**, **Balanced**, or **Performance** resource limits (RAM, CPU threads, GPU offload, disk cap) so the local `llama-server` sidecar never freezes your computer. Partial GPU layer offload, automatic CPU fallback, low-priority scheduling, and a single-pass speed/RAM calibration verify performance on your exact machine.
- **Fast Native Rust Parallel Downloads + Optional User Hugging Face Token:** downloads models using **6 concurrent HTTP `Range` streams** (similar to `hf_transfer`, with zero Python dependency), full chunk-level pause/resume, and streaming SHA-256 verification. Automatically detects your existing system Hugging Face login (`HF_TOKEN` / `~/.cache/huggingface/token`), or lets you paste your own free **Hugging Face Read token** right in Settings (including a one-click **Save & resume faster** prompt if anonymous downloads are throttled).

### 5. Engineered for Low-End & 4 GB RAM Computers
- **Bounded Memory Footprint:** off-screen PDF canvases are automatically freed, DPI and canvas pixel area are capped safely, PDF pages load strictly on demand, SQLite cache/WAL sizes are bounded, and heavy routes (`Workspace`, `Reader`, `KnowledgeGraph`, `Settings`, `Projects`, `RevisionDiffDialog`) are lazy-loaded on demand.
- **Lag-Free Typing & Panning:** LaTeX style audits, outline parsing, and word counts are debounced off the keystroke path with precompiled regexes; Knowledge Graph pan/zoom updates only the SVG viewport transform at 60 fps.

---

## Collaboration & Real-Time Co-Authoring

Designed so advisors, professors, and co-authors can collaborate effortlessly with **zero `git` CLI installation** and **zero raw Git jargon**:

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
| Focus Library Search | `/` or `⌘F` | `/` or `Ctrl+F` |
| Save & compile | `⌘S` | `Ctrl+S` |
| Full compile | `⌘↵` | `Ctrl+Enter` |
| Smart Find / Replace in Editor | `⌘F` / `⌘H` | `Ctrl+F` / `Ctrl+H` |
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

**Will it run smoothly on a 4 GB RAM laptop?**
Yes. PreReviseResearch is a native Tauri 2 (Rust) app with on-demand PDF canvas recycling, lazy-loaded screens, bounded SQLite memory caches, and a tiny **Qwen3 0.6B** starter model (`~397 MB`, `< 0.9 GB` RAM) tuned specifically for 4 GB RAM systems.

**Why does Paper Intelligence offer an optional Hugging Face token?**
Hugging Face limits download speeds on anonymous requests. PreReviseResearch already accelerates downloads with a built-in Rust parallel `Range` downloader, and if your connection is still throttled, you can optionally connect your **own** free Hugging Face Read token (or log in via `HF_TOKEN` / `huggingface-cli login`). Your token is stored privately on your machine only (`hf_auth.json`, mode `0600` on macOS/Linux) and is sent only to `huggingface.co`.

**Does the Editor AI Detector send my unpublished paper to the cloud?**
No. The AI writing signal detector runs **100% locally on your CPU** using embedded Rust weights—your drafts never leave your computer.

**Do my co-authors or professors need Git or TeX Live installed?**
No. Both the **Tectonic** LaTeX engine and the **GitHub collaboration client** are built straight into PreReviseResearch.

**How does Live P2P Editing protect unpublished manuscripts?**
Live editing uses **Yjs CRDT over DTLS-encrypted WebRTC DataChannels**. A lightweight signaling relay only helps co-authors establish the peer-to-peer connection—manuscript content flows directly between co-authors' computers and is saved only to your local disk and your private GitHub repository.

**Does it support `biblatex`/`biber`?**
Not yet; Tectonic currently supports BibTeX/`natbib`, which works with IEEE, ACM, Springer, Elsevier, ACL, and NeurIPS templates out of the box.

---

## Build from source

Built with [Tauri 2](https://tauri.app) (Rust), React 19, TypeScript, Vite, Tailwind CSS 4, CodeMirror 6, Yjs, pdf.js, SQLite (FTS5), Tectonic, and llama.cpp.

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

<sub>**Keywords:** research paper manager · reference manager · citation manager · academic writing app · offline Overleaf alternative · Zotero alternative · Mendeley alternative · local LLM research assistant · offline PDF AI · private ChatPDF alternative · 4GB RAM local LLM · Qwen3 GGUF · llama.cpp desktop app · PDF annotation tool · ISO 32000-1 annotated PDF · LaTeX editor for macOS and Windows · Tectonic LaTeX studio · latexdiff PDF · literature comparison matrix · journal submission tracker · peer review response letter · offline AI detector for LaTeX · double-blind paper anonymizer · collaborative LaTeX editor · Yjs WebRTC co-authoring · PhD student tools</sub>
