# PreReviseResearch

A Tauri 2 desktop app (macOS + Windows) for research students. It manages a local-first paper library, reads and annotates PDFs, writes LaTeX with a live PDF preview, and tracks submission and revision. See `README.md` for features and `docs/ROADMAP.md` for milestone status.

> **New session? Read `docs/ROADMAP.md` first.** It has what's done, the open release item, the full M7 (tracker) spec, the backlog and handoff notes. Feature contracts live in `docs/contracts/`.

## Commands (this machine)
```sh
export PATH=/usr/local/bin:$PATH                              # Homebrew node is broken; Node 20 lives here
export DEVELOPER_DIR=/Library/Developer/CommandLineTools      # Xcode license not accepted
pnpm install            # ALWAYS pnpm, never npm
pnpm tauri dev          # run the app (fetches the Tectonic sidecar first)
pnpm exec tsc --noEmit && pnpm test && pnpm build             # frontend checks
cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings   # backend checks
pnpm check                                                    # run BOTH frontend + backend checks (required before push)
```
Rust is pinned in `rust-toolchain.toml`. Vite is pinned to 6.x (Node 20.11).

## Architecture
- `src-tauri/src/`
  - `db/` holds `Library { root, conn }`, SQLite with append-only migrations and FTS5 `search_fts`.
  - `library/` covers items, ids/citekeys, metadata (Crossref/arXiv), organize (tags/collections), bibtex export, bibparse, and import (BibTeX/CSL/Zotero).
  - `projects/` covers LaTeX projects, templates, compile (Tectonic sidecar), logparse, synctex and figures.
  - `commands.rs` / `project_commands.rs` are thin IPC wrappers (`AppState::with_lib`).
- `src/`
  - `lib/types.ts` and `lib/ipc.ts` are **the IPC contract** and must mirror Rust serde (camelCase).
  - `lib/queries.ts` holds the TanStack Query hooks.
  - `features/{library,write,settings,welcome}`, plus `components/ui.tsx`.
- Library folder on disk: `prr.sqlite`, `pdfs/`, `projects/<slug>/` (users may sync it via iCloud/Dropbox).

## Team workflow (use for every feature-sized task)
The user wants a team working **in parallel**: the **lead developer is the main session**, plus three project subagents in `.claude/agents/`: `backend-dev`, `frontend-dev` and `test-engineer` (all on Opus).

1. **Plan and contract (lead).**
   - Define the work, then write and commit to `main`:
     - Rust types and command signatures
     - TS types in `src/lib/types.ts` and wrappers in `src/lib/ipc.ts`
     - helper signatures
     - test file paths
   - The contract is what lets the three agents work at the same time without waiting on each other.
2. **Spawn all three in ONE message** with `isolation: "worktree"`. Each brief must be self-contained:
   - the goal
   - the contract (paste it in)
   - files owned
   - reuse pointers
   - the definition of done
   - the commit attribution trailer
3. **Merge (lead).**
   - Merge the agent branches into `main`: backend, then frontend, then tests.
   - Resolve conflicts in shared registration files (`src-tauri/src/lib.rs`, `src/App.tsx`).
4. **Verify.** Send `test-engineer` a phase 2 request (SendMessage) to run all checks, perf budgets and a diff review on the merged `main`.
5. **Fix loop.** Route each finding to the owning agent via SendMessage (they keep their context), merge, and re-verify.
6. **Ship (lead).** Run `pnpm tauri dev`, check the feature in the real app, update the status in `docs/ROADMAP.md` (and README features if user-visible), commit, and report to the user.

Small one-layer changes (a few lines) skip the team; the lead does them directly.

## Conventions
- Never edit a shipped migration. Validate UI paths with `projects::safe_join`. Slow commands must be `async`.
- UI: use theme tokens (light and dark), keyboard shortcuts (`⌘` maps to `Ctrl`), and lazy-load heavy routes.
- Dev/prod isolation: `pnpm tauri dev` and `pnpm tauri build --debug` automatically merge `src-tauri/tauri.dev.conf.json` (`com.prerevise.research.dev`, `[DEV]` window title) via `scripts/tauri.mjs`, Rust debug builds store settings in `PreReviseResearch-Dev/settings.json` (tests use a temp dir; override with `PRR_CONFIG_DIR`), debug builds refuse to open any library registered in production `PreReviseResearch/settings.json` (override with `PRR_ALLOW_PROD_LIBRARY=1`), and in-app updater installs are disabled in dev. Never weaken this isolation.
- Pre-push gate: **NEVER push to GitHub unless BOTH frontend (`tsc --noEmit`, `vitest run`, `vite build`) AND backend (`cargo test`, `cargo clippy --all-targets -- -D warnings`) pass cleanly** (`pnpm check`). No buggy or partially tested code should ever be pushed to `origin`.
- Commit only when the user or this workflow calls for it. Commit messages end with the attribution trailer from the session.

<!-- claude-reflect: learned rules (saved from the band; edit freely) -->
## Learned rules
- For development work, coordinate one lead, one frontend, one backend, and one test agent working in parallel to speed up development and optimize the app.
<!-- end claude-reflect -->

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
