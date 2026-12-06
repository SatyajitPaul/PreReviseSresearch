<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="128" height="128" alt="PreReviseResearch app icon">

# PreReviseResearch

### Research paper manager, PDF reader, LaTeX editor and submission tracker for macOS and Windows

**Collect papers → read and annotate → write in LaTeX → submit → answer reviewers.**
One free, open-source, local-first desktop app for PhD students, graduate students and academic researchers.

[![Latest release](https://img.shields.io/github/v/release/SatyajitPaul/PreReviseSresearch?label=download&sort=semver)](https://github.com/SatyajitPaul/PreReviseSresearch/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/SatyajitPaul/PreReviseSresearch/total)](https://github.com/SatyajitPaul/PreReviseSresearch/releases)
[![Platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows-blue)](#download)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-green)](LICENSE)
[![Built with Tauri](https://img.shields.io/badge/built%20with-Tauri%202-24C8DB)](https://tauri.app)

[**Download**](#download) · [Features](#features) · [FAQ](#faq) · [Build from source](#build-from-source)

</div>

---

Most researchers juggle four or five tools: a **reference manager** (Zotero, Mendeley), a **PDF reader** for highlights, an **online LaTeX editor** (Overleaf), and a spreadsheet or sticky notes to track **journal submissions and reviewer comments**. PreReviseResearch puts the whole paper lifecycle into one fast native app. Your files stay on your computer, and it works offline.

- 📚 **Reference library.** Add papers by **DOI**, **arXiv ID** or by dropping a **PDF**. Metadata is filled in automatically. Import from **Zotero**, **BibTeX** and **CSL-JSON**.
- 📖 **PDF reader with annotations.** Highlights in five colours, sticky notes, area selections, per-paper notes, full-text search across everything, and **Markdown export** of your notes.
- ✍️ **Offline LaTeX editor.** Write LaTeX with a **live PDF preview**, journal templates (IEEE, ACM, Springer LNCS, Elsevier), SyncTeX, `\cite` autocomplete from your library, and an automatic bibliography. No TeX installation needed.
- 🗂️ **Submission and revision tracker.** A Kanban board from idea to acceptance, deadlines with reminders, reviewer comments split into a checklist, a **generated response-to-reviewers letter**, and version snapshots with diffs.
- 🔒 **Private and local-first.** One plain folder on disk that you can sync with iCloud, Dropbox or OneDrive. No account, no cloud lock-in, no AI.
- 🔄 **Automatic updates.** Signed updates install in one click.

## Download

**[⬇️ Download the latest release](https://github.com/SatyajitPaul/PreReviseSresearch/releases/latest)**

| Platform | File |
|---|---|
| macOS, Apple Silicon (M1/M2/M3/M4) | `PreReviseResearch_<version>_aarch64.dmg` |
| macOS, Intel | `PreReviseResearch_<version>_x64.dmg` |
| Windows 10/11, 64-bit | `PreReviseResearch_<version>_x64-setup.exe` |

Requires macOS 11 Big Sur or later, or Windows 10/11 x64. The Windows installer is per-user and needs no admin rights.

> **First launch:** the builds aren't signed with an Apple or Microsoft certificate yet, so you'll need to confirm once. Updates after that install without this step.
> - **macOS:** drag the app to Applications, then right-click it → **Open** → **Open**. If macOS says the app is "damaged", run `xattr -cr /Applications/PreReviseResearch.app` once in Terminal.
> - **Windows:** when SmartScreen says "Windows protected your PC", click **More info** → **Run anyway**.

## Features

### Reference manager and citation library
- **Add papers in seconds:** paste a DOI (`10.1038/…`) or arXiv ID (`2401.01234`), and the title, authors, venue and year come from Crossref or arXiv.
- **Drop PDFs** onto the window. The DOI or arXiv ID is detected inside the file and its metadata looked up.
- **Organize** with tags, collections, reading status and stable citation keys.
- **Full-text search** across titles, authors, abstracts, PDF text, your highlights and your notes.
- **Import** your existing library from **Zotero** (directly from `zotero.sqlite`), **BibTeX** (`.bib`) or **CSL-JSON**. **Export** any selection to BibTeX.

### PDF reader with highlights and notes
- A built-in PDF viewer that reopens each paper at the page where you left off.
- **Highlight** text in five colours (`H`), add **sticky notes** (`N`), or box a figure or equation as an **area** (`A`).
- **Copy a quote with its `\cite{key}`**, ready to paste into your paper.
- Thumbnails, document outline and find in PDF (`⌘/Ctrl+F`).
- A notes editor per paper. **Export all annotations and notes as Markdown** for Obsidian, Notion or a literature review.

### LaTeX editor with live PDF preview (an offline Overleaf alternative)
- **Templates:** Article, IEEE conference, ACM, Springer LNCS, Elsevier, thesis chapter.
- **Compilation** uses the bundled [Tectonic](https://tectonic-typesetting.github.io) engine. There's no TeX Live or MiKTeX to install; it runs BibTeX and reruns automatically. Packages download once on first use and are cached.
- **SyncTeX** both ways: `⌘/Ctrl+J` jumps from source to PDF, and double-clicking the PDF jumps back to the source line.
- **Citations from your library:** `\cite{` autocompletes by author, title or year, and `refs.bib` is generated from what you cite. Hand-written `.bib` files are never touched.
- **Autocomplete** for `\ref{}` labels, `\includegraphics{}` paths, commands and snippets. A problems panel turns TeX errors into readable messages.
- **Figures:** drag images onto the editor to copy them into `figures/` and insert a figure block.
- **Overleaf projects** open as-is: copy the folder in, including your own `.bib`, and compile.

### Journal submission and peer-review tracker
- **Kanban board** of your papers by stage: Idea → Drafting → Internal review → Submitted → Under review → Revise → Resubmitted → Accepted.
- **Deadlines** for submissions and reviewer responses, with desktop notifications 7 days, 1 day and on the day.
- **Reviewer comments:** paste the decision letter and it's split into individual comments ("Reviewer 1", numbered points, `R1.2` …). Track each one as open, addressed or rebutted, write your response, and link it to the line in your manuscript.
- **Response letter generator:** a typeset **response to reviewers** PDF, with each reviewer comment quoted and your answer beneath.
- **Version snapshots:** an automatic snapshot every time you submit, compare any two versions side by side, and restore an earlier draft.

### Local-first and private
- Everything lives in one library folder: `prr.sqlite`, `pdfs/` and `projects/<paper>/`. Keep it in **iCloud Drive, Dropbox or OneDrive** to use it on more than one computer. A lock file warns you if the library is already open elsewhere.
- No account and no telemetry. The app only goes online to look up DOI/arXiv metadata, download LaTeX packages and check for updates.

## Keyboard shortcuts

| Action | macOS | Windows |
|---|---|---|
| Save and compile | `⌘S` | `Ctrl+S` |
| Compile | `⌘↵` | `Ctrl+Enter` |
| Show the current line in the PDF (SyncTeX) | `⌘J` | `Ctrl+J` |
| Insert a citation | `⌘⇧C` | `Ctrl+Shift+C` |
| Find in PDF | `⌘F` | `Ctrl+F` |
| Highlight / note / area tool (reader) | `H` / `N` / `A` | `H` / `N` / `A` |

## FAQ

**Is PreReviseResearch free?**
Yes. It's free and open source under the [Apache 2.0 license](LICENSE).

**Is it a Zotero or Mendeley alternative?**
It covers the core of a reference manager: DOI/arXiv import, PDF storage, annotations, tags, collections and BibTeX export. It can import your Zotero library directly. Unlike Zotero, it also includes a LaTeX editor and a submission tracker, so references flow straight into your paper.

**Can I use it as an offline Overleaf alternative?**
Yes. It compiles LaTeX locally with Tectonic, so you can write on a plane. The first compile of a new document class downloads its packages; after that, everything works offline. Overleaf projects can be copied in and compiled as they are.

**Do I need to install TeX Live or MiKTeX?**
No. The LaTeX engine is bundled with the app.

**Does it support biblatex/biber?**
Not yet; Tectonic doesn't support biber. Templates use natbib and BibTeX, which most journals accept.

**Does it use AI or send my papers anywhere?**
No. Version 1 has no AI features, and your PDFs, notes and manuscripts never leave your computer.

**Which platforms are supported?**
macOS 11+ (Apple Silicon and Intel) and Windows 10/11 (x64). Linux isn't planned for now.

**How do updates work?**
The app checks GitHub Releases at start-up and every few hours. When a new version is out, a banner offers **Update & restart**. Updates are verified with a signing key before they're installed.

## Build from source

PreReviseResearch is built with [Tauri 2](https://tauri.app) (Rust), React 19, TypeScript, Vite, Tailwind CSS, CodeMirror 6, pdf.js, SQLite (FTS5) and Tectonic.

Requires Node ≥ 20, [pnpm](https://pnpm.io), Rust (pinned by `rust-toolchain.toml`) and, on macOS, the Xcode Command Line Tools. On Windows, you need the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```sh
pnpm install
pnpm tauri dev                        # run the app (downloads the Tectonic sidecar first)
pnpm typecheck && pnpm test           # frontend checks
cd src-tauri && cargo test            # backend tests
pnpm tauri build                      # build an installer for your platform
```

Project layout:
- `src-tauri/src/` is the Rust backend: library, import/export, PDF annotations, LaTeX projects and compilation, tracker, snapshots.
- `src/` is the React UI.

See [`docs/ROADMAP.md`](docs/ROADMAP.md) for status and plans, and [`docs/RELEASING.md`](docs/RELEASING.md) for how releases and auto-updates work.

## Contributing

Issues and pull requests are welcome: bug reports, journal templates, reviewer-comment formats the splitter misses, and translations. Please run the checks above before opening a PR.

## License

[Apache License 2.0](LICENSE). The bundled Tectonic engine is MIT-licensed.

---

<sub>**Keywords:** research paper manager · reference manager · citation manager · academic writing app · LaTeX editor for Mac and Windows · offline Overleaf alternative · Zotero alternative · Mendeley alternative · PDF annotation tool for researchers · BibTeX manager · literature review tool · thesis writing software · journal submission tracker · peer review response letter generator · PhD student tools · graduate research software</sub>
