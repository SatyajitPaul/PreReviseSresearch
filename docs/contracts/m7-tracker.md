# Contract: M7, submission and revision tracker

Owner: lead. Backend, frontend and tests are built **in parallel** against this contract. Don't change it unilaterally; report problems to the lead.

Already on `main` (lead, contract commit):
- `git2 = { version = "0.19", features = ["vendored-libgit2"], default-features = false }` and `tauri-plugin-notification = "2"` in `src-tauri/Cargo.toml`
- notification plugin registered in `lib.rs`, `notification:default` in `capabilities/default.json`
- `@tauri-apps/plugin-notification` in `package.json`
- TS types in `src/lib/types.ts` and wrappers in `src/lib/ipc.ts` (section "M7 tracker")

Dates: `projects.deadline`, `review_rounds.received_at` and `due_at` are plain dates `YYYY-MM-DD` (from `<input type="date">`). `stage_history.at` and snapshot times are RFC 3339 UTC (`2026-12-06T10:00:00Z`).

No new tables: the V1 tables `stage_history`, `review_rounds` and `review_comments` are used as they are. **No migration.**

## Rust module `src-tauri/src/tracker/mod.rs`
Declared in `lib.rs` as `mod tracker;`. It contains `pub mod split; pub mod letter; pub mod snapshots;` and `#[cfg(test)] mod tests;`. **The test engineer owns `src-tauri/src/tracker/tests.rs`.**

```rust
#[derive(Serialize)] #[serde(rename_all = "camelCase")]
pub struct StageEvent { pub id: i64, pub project_id: i64, pub stage: String, pub at: String, pub note: String }

#[derive(Serialize)] #[serde(rename_all = "camelCase")]
pub struct TrackerCard {
    pub project: Project,
    pub open_comments: i64,              // status = 'open' in the project's LATEST round (0 if no rounds)
    pub total_comments: i64,             // all comments in the latest round
    pub latest_round_no: Option<i64>,
    pub latest_round_due_at: Option<String>,
}

#[derive(Serialize)] #[serde(rename_all = "camelCase")]
pub struct ReviewRound {
    pub id: i64, pub project_id: i64, pub round_no: i64,
    pub received_at: Option<String>, pub due_at: Option<String>, pub decision: String,
    pub total: i64, pub addressed: i64,  // addressed = comments whose status != 'open'
}

#[derive(Serialize)] #[serde(rename_all = "camelCase")]
pub struct ReviewComment {
    pub id: i64, pub round_id: i64, pub position: i64, pub reviewer: String, pub text: String,
    pub status: String,                  // "open" | "addressed" | "rebutted"
    pub response: String, pub linked_file: Option<String>, pub linked_line: Option<i64>,
}

#[derive(Deserialize)] #[serde(rename_all = "camelCase")]
pub struct ReviewCommentUpdate {         // full replacement of the editable fields
    pub id: i64, pub reviewer: String, pub text: String, pub status: String,
    pub response: String, pub linked_file: Option<String>, pub linked_line: Option<i64>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)] #[serde(rename_all = "camelCase")]
pub struct CommentDraft { pub reviewer: String, pub text: String }

#[derive(Serialize)] #[serde(rename_all = "camelCase")]
pub struct DeadlineAlert {
    pub project_id: i64, pub project_title: String,
    pub kind: String,                    // "deadline" | "review_due"
    pub round_no: Option<i64>,           // set for review_due
    pub due: String,                     // YYYY-MM-DD
    pub days_left: i64,                  // due - today, in whole days (local date)
}
```

`impl Library` methods (all errors are `AppError` with student-readable messages):
| Method | Behaviour |
|---|---|
| `list_tracker_cards() -> Vec<TrackerCard>` | One per project, ordered like `list_projects`. |
| `set_project_stage(id, stage: &str, note: &str) -> Project` | Rejects stages not in `projects::STAGES` ("Unknown stage …"). Updates `projects.stage`, inserts a `stage_history` row. When the stage is unchanged it's a no-op that returns the project (no history row, no snapshot). Then makes an automatic snapshot, message `"Stage: <Label>"` plus `"\n\n<note>"` when the note isn't empty. Labels: Idea, Drafting, Internal review, Submitted, Under review, Revise, Resubmitted, Accepted, Rejected. A snapshot failure must **not** fail the stage change (log with `eprintln!`). Remove the `#[allow(dead_code)]` on `STAGES`. |
| `list_stage_history(project_id) -> Vec<StageEvent>` | Ordered by `at`, then `id`, ascending. |
| `list_review_rounds(project_id) -> Vec<ReviewRound>` | Ordered by `round_no` ascending. |
| `create_review_round(project_id, received_at: Option<String>, due_at: Option<String>) -> ReviewRound` | `round_no` = max + 1 (1 for the first). `decision` = "". |
| `update_review_round(id, received_at: Option<String>, due_at: Option<String>, decision: String) -> ReviewRound` | Full replacement of the three fields. |
| `delete_review_round(id)` | Comments cascade. Doesn't renumber other rounds. |
| `list_review_comments(round_id) -> Vec<ReviewComment>` | Ordered by `position`, then `id`. |
| `add_review_comments(round_id, drafts: Vec<CommentDraft>) -> Vec<ReviewComment>` | Appends after the current max position, in draft order, status `open`. Returns only the new rows. |
| `update_review_comment(u: ReviewCommentUpdate) -> ReviewComment` | Rejects an unknown status. `linked_file` is validated with `safe_join` against the project dir when present. |
| `delete_review_comment(id)` | |
| `reorder_review_comments(round_id, ids: Vec<i64>)` | Sets `position = index` for each id. Errors if an id isn't in that round. |
| `upcoming_deadlines(within_days: i64, today: NaiveDate) -> Vec<DeadlineAlert>` | Projects whose stage is not `accepted`/`rejected`. `deadline` → kind `deadline`. The **latest** round's `due_at` → `review_due`, only when that round's decision is "". Includes `days_left` from **-1** to `within_days` inclusive (yesterday counts as overdue). Sorted by `days_left`, then project id. Unparseable dates are skipped. The command wrapper passes `chrono::Local::now().date_naive()`. |

### `tracker/split.rs`: pure, no DB
`pub fn split_review_text(text: &str) -> Vec<CommentDraft>`
1. Normalise `\r\n` to `\n`. Work line by line.
2. **Reviewer header**: a line matching (case-insensitive) `^\s*(?:reviewer|referee)\s*#?\s*([0-9]+|[A-Za-z])\b\s*[:.\-–—]?\s*(.*)$`. It sets the current reviewer to `Reviewer <ID>` (letters upper-cased) and ends the current comment. If the trailing capture is non-empty, it's treated as the next line of text. Also `^\s*(associate editor|editor)\s*[:.]?\s*$` gives `Associate Editor` or `Editor`.
   - Header detection only applies to short lines (≤ 80 chars), so prose like "Reviewer 2 suggests …" in the middle of a paragraph isn't a header. Ignore (don't treat as a header) when the line starts with `reviewer` but the word after is not an ID.
3. **Item marker** at the start of a line (marker stripped from the text), any of:
   `1.` `1)` `(1)` `1:` `[1]` · `R1.2` / `R1.2:` (also sets the reviewer to `Reviewer 1` if the current reviewer is "") · `Comment 3:` / `Comment 3.` · `Q3:` / `Q3.`
   Numbers up to 3 digits. Markers must be followed by whitespace or end of line. A new marker starts a new comment.
4. Within a reviewer section (text between headers), **if the section has at least one item marker**, text before the first marker becomes its own comment if non-empty, and each marker starts a comment that continues until the next marker or header (blank lines inside are kept as `\n\n`). **If the section has no markers**, each blank-line-separated paragraph is a comment.
5. Each comment's text: lines joined with `\n`, runs of blank lines collapsed to one `\n\n`, trimmed. Empty comments are dropped. The reviewer is "" before any header.

### `tracker/letter.rs`
- `pub fn latex_escape(s: &str) -> String`: `\` → `\textbackslash{}`, `{` `}` `$` `&` `#` `_` `%` → backslash-prefixed, `~` → `\textasciitilde{}`, `^` → `\textasciicircum{}`. Single pass (don't double-escape the braces you just emitted).
- `pub fn render_response_letter(project_title: &str, venue: &str, round_no: i64, comments: &[ReviewComment]) -> String`, pure. Exact shape (tests check these lines):
```latex
\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage[T1]{fontenc}
\usepackage{xcolor}
\usepackage{framed}
\definecolor{reviewbar}{gray}{0.6}
\renewcommand{\FrameCommand}{{\color{reviewbar}\vrule width 2pt}\hspace{8pt}}
\newenvironment{reviewercomment}{\begin{leftbar}\itshape}{\end{leftbar}}
\setlength{\parindent}{0pt}
\setlength{\parskip}{6pt}
\begin{document}
\section*{Response to Reviewers}
\textbf{Paper:} <escaped title>\\
\textbf{Venue:} <escaped venue>\\          % only when venue is non-empty
\textbf{Round:} <round_no>

We thank the editor and reviewers for their careful reading and helpful comments. Our responses to each comment follow.
```
  Then one group per reviewer, in order of first appearance (`reviewer == ""` → heading `General comments`):
```latex
\subsection*{<escaped reviewer>}
\paragraph{Comment <k>.}                     % k = 1-based within the reviewer group
\begin{reviewercomment}
<escaped comment text; "\n\n" kept as paragraph breaks>
\end{reviewercomment}
\textbf{Response.} <response RAW, not escaped: authors write LaTeX here>
```
  - An empty response renders `\textit{[Response pending]}`.
  - When `linked_file` is set, append ` (See \texttt{<escaped file>}` + `, line <n>` if there's a line + `.)`.
  - Status `rebutted` adds nothing special.
  - The file ends with `\end{document}\n`.
- `impl Library::generate_response_letter(round_id) -> String`: writes `reviews/round-<n>/response.tex` in the project dir (atomic write; creates dirs). Returns the **project-relative** path `reviews/round-<n>/response.tex`. Overwrites the previous one.

### `tracker/snapshots.rs` (git2, one repo per project dir)
```rust
#[derive(Serialize)] #[serde(rename_all = "camelCase")]
pub struct Snapshot { pub id: String, pub short_id: String, pub message: String, pub at: String }  // id = full sha, short_id = 7 chars

#[derive(Serialize)] #[serde(rename_all = "camelCase")]
pub struct DiffLine { pub kind: String, pub old_line: Option<u32>, pub new_line: Option<u32>, pub text: String }
// kind: "hunk" (text = "@@ -a,b +c,d @@") | "context" | "add" | "del"; text without the trailing newline

#[derive(Serialize)] #[serde(rename_all = "camelCase")]
pub struct FileDiff { pub path: String, pub status: String, pub binary: bool, pub lines: Vec<DiffLine> }
// status: "added" | "deleted" | "modified" | "renamed"; lines empty when binary
```
Free functions on a project dir (testable on a temp dir without a Library), plus thin `impl Library` wrappers taking `project_id`:
- `snapshot(dir, message) -> Snapshot`: init the repo if missing. Ensure `.gitignore` contains `build/` (append if absent). Stage everything (respecting `.gitignore`, including deletions) and commit even when nothing changed (an empty commit marks the moment). Signature `PreReviseResearch <snapshots@prerevise.local>`. Never use the user's git config identity.
- `list_snapshots(dir) -> Vec<Snapshot>`: newest first, max 200. Empty when there's no repo.
- `diff_snapshots(dir, from: &str, to: Option<&str>) -> Vec<FileDiff>`: `to = None` means the current working files. 3 lines of context. Only changed files, sorted by path.
- `restore_snapshot(dir, id) -> Snapshot`: if the working tree differs from HEAD, first `snapshot(dir, "Before restoring <short>")`. Then force-checkout the target tree into the working dir (files absent from the target are removed, ignored files untouched), keep the branch linear (HEAD stays on the branch), and commit `"Restored snapshot <short>"`. Returns that new commit.

## IPC commands (`src-tauri/src/tracker_commands.rs`, registered in `lib.rs`)
Thin wrappers. Args are camelCase on the JS side. **async** (spawn_blocking with the lib) for: `snapshot_project`, `diff_snapshots`, `restore_snapshot`, `set_project_stage` (it snapshots). The rest are sync.
```
list_tracker_cards() -> TrackerCard[]
set_project_stage(id, stage, note) -> Project
list_stage_history(projectId) -> StageEvent[]
list_review_rounds(projectId) -> ReviewRound[]
create_review_round(projectId, receivedAt?, dueAt?) -> ReviewRound
update_review_round(id, receivedAt, dueAt, decision) -> ReviewRound
delete_review_round(id)
list_review_comments(roundId) -> ReviewComment[]
split_review_text(text) -> CommentDraft[]
add_review_comments(roundId, drafts) -> ReviewComment[]
update_review_comment(update) -> ReviewComment
delete_review_comment(id)
reorder_review_comments(roundId, ids)
generate_response_letter(roundId) -> string          // project-relative path
upcoming_deadlines(withinDays) -> DeadlineAlert[]
snapshot_project(projectId, message) -> Snapshot
list_snapshots(projectId) -> Snapshot[]
diff_snapshots(projectId, from, to?) -> FileDiff[]
restore_snapshot(projectId, id) -> Snapshot
```
**Changed:** `compile_project(id, quick?, mainFile?)`. `mainFile` (project-relative, validated with `safe_join`) overrides the project's main file for this compile, so `reviews/round-1/response.tex` compiles in place. Check that a main file in a subdirectory compiles and that `pdfPath` points at the right PDF (`build/response.pdf`; if the stem clashes with the main file's stem, that's acceptable for now).

## Frontend (`src/**`)
Routes (in `src/App.tsx`, both lazy-loaded into one `tracker` chunk):
- `/tracker`: `TrackerBoard`, a Kanban with one column per stage (labels from `STAGE_LABEL` in `features/write/ProjectsPage.tsx`; move it to `src/features/tracker/stages.ts` and re-export from ProjectsPage). Cards show the title, the venue, a deadline badge (`daysUntil` + `deadlineTone`: red when overdue, amber ≤ 7 days), "N open" comments, and round number. **Drag a card to another column**: use pointer events, not HTML5 DnD, because Tauri's native file-drop handler interferes on Windows. Also provide a keyboard/menu alternative ("Move to…"). On drop, prompt for an optional note (small popover with Skip and Save) and call `setProjectStage`. Clicking a card opens `/tracker/:projectId`.
- `/tracker/:projectId`: `ProjectTracker`.
  - **Header:** title, stage select, venue and deadline inputs (via the existing `updateProject`), and an "Open in editor" link to `/write/:id`.
  - **Tabs:** Timeline (stage history, newest first, with notes), Reviews, Snapshots.
  - **Reviews:** round list with "New round", and per round:
    - received/due dates and a decision field
    - "Paste reviews" dialog: textarea → `splitReviewText` → editable preview list (merge with next, split at cursor, delete, edit the reviewer) → `addReviewComments`
    - comment cards with status pills (open/addressed/rebutted), a response textarea (autosave on blur or 800 ms debounce; hint "Responses are LaTeX"), "Link to source" (a file picker from `listProjectFiles` `.tex` files plus a line number), double-click the link to open `/write/:id?file=<path>&line=<n>`
    - drag or ↑↓ reorder, and "N of M addressed" progress
    - "Generate response letter" → `generateResponseLetter` → `compileProject(id, false, path)` → shows the PDF in the existing `PdfPreview` (or opens the Write workspace on that file; pick whichever reuses more code)
  - **Snapshots:**
    - "Snapshot now" (message input) and a list
    - pick two (or one vs "Current files") → `diffSnapshots` → side-by-side viewer using `toSideBySide`, file list on the left
    - "Restore", with a confirm dialog that says a backup snapshot is made first
- **Write workspace:** read `?file=&line=` with `useSearchParams` on mount and when it changes, then `openFile(file, line)`. Add a "Tracker" button in the workspace header linking to `/tracker/:id`.
- **Notifications:** `src/lib/notifications.ts` exports `startDeadlineChecks(): () => void` (runs on start, then hourly; returns cleanup). It is called from `App.tsx` when a library is open. It uses `@tauri-apps/plugin-notification` (`isPermissionGranted`/`requestPermission`/`sendNotification`) and remembers sent keys in `localStorage["prr.notified"]` (keep at most 500).
- Invalidate the TanStack keys you add in `src/lib/queries.ts` (`trackerCards`, `stageHistory(id)`, `reviewRounds(id)`, `reviewComments(roundId)`, `snapshots(id)`) and also `projects` / `project(id)` after a stage change.

Pure helpers with **fixed signatures** (frontend implements them, test engineer tests them):
```ts
// src/features/tracker/dates.ts
export function daysUntil(due: string /* YYYY-MM-DD */, today: Date): number;   // local calendar days; "2026-12-07" vs Dec 6 → 1; invalid → NaN
export function deadlineTone(daysLeft: number): "overdue" | "soon" | "normal" | "none"; // NaN → none, <0 overdue, <=7 soon
export function formatDaysLeft(daysLeft: number): string; // 0 "Due today", 1 "1 day left", n "n days left", -1 "1 day overdue", -n "n days overdue", NaN ""

// src/lib/notifications.ts
export function notificationKey(a: DeadlineAlert): string; // `${a.kind}:${a.projectId}:${a.roundNo ?? 0}:${a.due}:${a.daysLeft}`
export function pickNotifications(alerts: DeadlineAlert[], sent: Set<string>): DeadlineAlert[];
// keeps alerts with daysLeft in {7, 1, 0} whose key isn't in `sent`, preserving order
export function notificationText(a: DeadlineAlert): { title: string; body: string };
// title: deadline → `Deadline: ${projectTitle}`, review_due → `Reviews due: ${projectTitle}`
// body: formatDaysLeft(daysLeft) + (review_due ? ` (round ${roundNo})` : "")

// src/features/tracker/diff.ts
export interface SideCell { line: number | null; text: string; kind: "context" | "add" | "del" | "empty" }
export interface SideRow { left: SideCell; right: SideCell; hunk?: string }
export function toSideBySide(lines: DiffLine[]): SideRow[];
// "hunk" → a row with hunk = text and both cells {line:null,text:"",kind:"empty"};
// "context" → same text both sides (old/new line numbers);
// a run of consecutive "del" followed by a run of "add" is paired row by row (del left, add right);
// leftover dels get an empty right cell, leftover adds an empty left cell.
```

## Tests (test engineer)
- `src-tauri/src/tracker/tests.rs`:
  - Stage change writes history; it's a no-op for the same stage; an unknown stage errors.
  - Cards count open comments of the latest round only.
  - Round numbering and the cascade on delete.
  - Comment add/update/reorder/delete, and status validation.
  - `upcoming_deadlines` windows (−1, 0, 1, 7, out of range, accepted excluded, decided round excluded) with a fixed `today`.
  - **The splitter against many real reviewer formats** (≥ 12 cases): Elsevier, IEEE, Springer, ACL-style, "Referee #2", "R1.3", mixed numbering, no numbering, CRLF, editor section.
  - `latex_escape` and exact letter lines.
  - `generate_response_letter` writes the file.
  - Snapshot / list / diff / restore round-trip on a temp dir:
    - restore removes files created after the snapshot
    - the backup snapshot is made first
    - `build/` is ignored
    - an empty commit is allowed
- `src/features/tracker/dates.test.ts`, `src/lib/notifications.test.ts`, `src/features/tracker/diff.test.ts`, each against the signatures above.
