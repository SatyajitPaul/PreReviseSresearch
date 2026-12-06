# M9 Contract — v0.1.6 Research Hub, Offline Hybrid AI Detector, Relations & Smart Editor

## Scope
1. **Editor Snapshot Button**: Flush dirty buffers and create a project snapshot from `Workspace.tsx` (`⌘⇧S` / toolbar button).
2. **Bidirectional Paper ↔ Manuscript Relations**:
   - Automatic `\cite{...}` scanning across project `.tex` files + explicit manual links in `project_items` (`role`, `note`).
   - Commands: `list_items_usage_summary`, `list_item_projects`, `list_project_papers`, `link_project_item`, `unlink_project_item`.
3. **Fully Offline Hybrid AI Detector**:
   - Pure-Rust sparse TF-IDF (word 1–2-grams + char 3–5-grams) + 8-family stylometric vector + intra-document style drift → L2-regularized calibrated Logistic Regression (`src-tauri/src/ai_detector/`).
   - Embedded calibrated weights (`model.json`) + reproducible offline training script (`scripts/ai_detector/train_model.py`).
   - Commands: `analyze_project_ai`, `analyze_item_ai` (both `async` via `spawn_blocking`, never holding the SQLite mutex during I/O/compute).
   - "Humanize text" UI actions show `Pro · Coming soon`.
4. **Problems Panel Fix Suggestions & Reliable Click-to-Jump**:
   - Additive `Problem` fields: `suggestion`, `code`, `symbol`.
   - Windows path normalization + source fallback locator in `compile.rs`.
   - Severity-tinted line flash on jump in `Editor.tsx`.
5. **App-Styled Smart Find & Replace**:
   - Custom floating React panel (`FindReplaceBar.tsx`) synced with `@codemirror/search` (`Ctrl+F` / `Ctrl+H`), supporting case sensitivity, whole word, regex, preserve-case replace, search in selection, skip LaTeX comments (`%`), and project-wide `.tex` search.
6. **Project Tracker Research Hub**:
   - Tabs: `Notes`, `Brainstorm`, `Discussion`, `Papers`, `Checklist`, `Reviews`, `Timeline`, `Snapshots` (`⌘1`–`⌘8`).
   - Commands: `get_project_note`, `save_project_note`, `list_brainstorm_items`, `create_brainstorm_item`, `update_brainstorm_item`, `delete_brainstorm_item`, `list_discussions`, `create_discussion`, `update_discussion`, `delete_discussion`, `list_project_tasks`, `create_project_task`, `update_project_task`, `delete_project_task`, `get_project_readiness`.

## Migration V4 (append-only)
- `project_items`: add `role`, `note`, `added_at`.
- `items`: add `ai_score`, `ai_scanned_at`.
- `projects`: add `ai_score`, `ai_scanned_at`.
- New tables: `project_brainstorm`, `project_discussions`, `project_tasks`.
