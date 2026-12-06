# PreReviseResearch

A local-first desktop app (Tauri 2, macOS + Windows) for research students: collect papers, read and annotate them, write in LaTeX with a live PDF, and track manuscripts through submission and revision.

## Status
| Milestone | State |
|---|---|
| 1. Scaffold, SQLite + migrations, library folder wizard, settings | ✅ |
| 2. Library: DOI/arXiv add, PDF drop with ID detection, tags, collections, full-text search | ✅ |
| 3. BibTeX / CSL-JSON / Zotero import & export | ✅ |
| 4. Built-in PDF reader with highlights & notes | ✅ |
| 5. LaTeX editor + Tectonic compile + PDF preview | ✅ |
| 6. SyncTeX, `\cite` autocomplete, auto `refs.bib` | ✅ |
| 7. Submission/revision tracker, response letters, snapshots | ⏳ |
| 8. Packaging & CI (dmg, msi), updater | ⏳ |

## Reading PDFs
- **Opening:** double-click a paper (or press Enter) in the Library to open it in the built-in reader. It reopens at the page where you left off.
- **Tools:**
  - **Select:** a popover lets you highlight, copy the quote, or copy it with its `\cite{key}`.
  - **Highlight (H):** five colours.
  - **Sticky note (N):** click to place a note.
  - **Area (A):** drag to box a figure or equation.
- **Navigating:** thumbnails and outline on the left. Find in the PDF with `⌘/Ctrl+F`.
- **Annotations and notes:** the right sidebar lists your annotations (jump, recolour, comment, delete) and has a notes editor per paper. **Export notes** saves everything as Markdown.
- **Search:** Library search also finds papers by the text of your highlights, comments and notes.

## Writing in LaTeX
- **Templates:** Article, IEEE, ACM, Springer LNCS, Elsevier, thesis chapter.
- **Compiling:** uses the bundled [Tectonic](https://tectonic-typesetting.github.io) engine, which runs BibTeX and reruns automatically. The first compile downloads the packages it needs, then they're cached.
- **Bibliography:** `refs.bib` is regenerated from your library on every compile, from whatever you `\cite`. Put hand-written entries in a separate `.bib` file.
- **Shortcuts:**
  - `⌘/Ctrl+S` saves and compiles
  - `⌘/Ctrl+Enter` compiles
  - `⌘/Ctrl+J` shows the current line in the PDF; double-click the PDF to jump back to the source
  - `⌘/Ctrl+Shift+C` opens the citation picker
- **Autocomplete:** `\cite{` searches your library by author, title or year. `\ref{` completes your labels, `\includegraphics{` completes project files, and `\` offers commands and snippets.
- **Figures:** drag images onto the editor. They're copied to `figures/` and a figure block is inserted.

## Develop
Requires Node ≥ 20, Rust (pinned by `rust-toolchain.toml`) and, on macOS, the Xcode Command Line Tools.

```sh
pnpm install
pnpm fetch:tectonic       # download the LaTeX engine sidecar (also run automatically by tauri dev/build)
pnpm tauri dev           # run the app
cd src-tauri && cargo test # backend tests
pnpm typecheck
pnpm test                # frontend unit tests
```

### Notes for this machine
- Homebrew's `node` is currently broken (missing `libsimdutf`). Use the working Node at `/usr/local/bin`:
  `export PATH=/usr/local/bin:$PATH` (or fix it with `brew reinstall simdutf node`).
- The Xcode license hasn't been accepted, so build with the Command Line Tools:
  `export DEVELOPER_DIR=/Library/Developer/CommandLineTools` (or run `sudo xcodebuild -license` once).

## Library folder
```
<Library>/prr.sqlite   pdfs/<citekey>.pdf   projects/<slug>/
```
You can keep it in iCloud, Dropbox or OneDrive. A lock file warns you when the library is already open on another computer.
