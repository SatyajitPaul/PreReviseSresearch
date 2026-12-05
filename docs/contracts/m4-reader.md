# Contract: M4, built-in PDF reader with highlights and notes

Owner: lead. Backend, frontend and tests are built **in parallel** against this contract. Don't change it unilaterally; report problems to the lead.

## Data model (backend)
- **Migration V2** (append to `src-tauri/src/db/migrations.rs`; never edit V1):
  `ALTER TABLE items ADD COLUMN last_page INTEGER NOT NULL DEFAULT 1;`
- `Item` gains `last_page: i64`, serialized as `lastPage`. Include it in `ITEM_COLS` / `row_to_item`.
- The existing tables `annotations` and `notes` are used as they are. Their FTS triggers already exist in V1, so annotation quote and comment text, and item notes, become searchable through `list_items({ query })`.
- Annotations are deleted with their item (FK `ON DELETE CASCADE`, already in V1).

## Rust module `src-tauri/src/annotations/mod.rs`
It is declared in `lib.rs` as `mod annotations;`, and contains `#[cfg(test)] mod tests;` (the file `tests.rs` is owned by the test engineer).

```rust
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct Rect { pub x1: f64, pub y1: f64, pub x2: f64, pub y2: f64 }
// PDF user-space points, origin bottom-left (pdf.js convention); stored normalised x1<=x2, y1<=y2.

#[derive(Debug, Clone, Serialize, PartialEq)] #[serde(rename_all = "camelCase")]
pub struct Annotation {
    pub id: i64, pub item_id: i64, pub page: i64,            // page is 1-based
    pub kind: String,                                        // "highlight" | "note" | "area"
    pub color: String,                                       // "yellow" | "green" | "blue" | "pink" | "purple"
    pub rects: Vec<Rect>, pub quote: String, pub comment: String, pub created_at: String,
}

#[derive(Debug, Clone, Deserialize)] #[serde(rename_all = "camelCase")]
pub struct AnnotationInput {
    pub item_id: i64, pub page: i64, pub kind: String, pub color: String,
    pub rects: Vec<Rect>, #[serde(default)] pub quote: String, #[serde(default)] pub comment: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)] #[serde(rename_all = "camelCase")]
pub struct ItemNote { pub id: i64, pub item_id: i64, pub body: String, pub modified_at: String }

impl Library {
    /// Ordered by page ASC, then top of first rect DESC (higher y = higher on the page), then id.
    pub fn list_annotations(&self, item_id: i64) -> AppResult<Vec<Annotation>>;
    /// Validates: item exists (else AppError::NotFound), page >= 1, kind and color in the allowed sets
    /// (else AppError::Msg), rects normalised before storing. A "note" may have exactly one rect (its anchor).
    pub fn create_annotation(&self, input: AnnotationInput) -> AppResult<Annotation>;
    /// Only the provided fields change. Unknown id -> NotFound. Invalid color -> Msg.
    pub fn update_annotation(&self, id: i64, color: Option<String>, comment: Option<String>) -> AppResult<Annotation>;
    /// Unknown id -> NotFound.
    pub fn delete_annotation(&self, id: i64) -> AppResult<()>;
    /// The single note attached to an item (notes.item_id = item_id, project_id NULL), if any.
    pub fn get_item_note(&self, item_id: i64) -> AppResult<Option<ItemNote>>;
    /// Upsert: creates the note or replaces its body, and bumps modified_at. Unknown item -> NotFound.
    pub fn save_item_note(&self, item_id: i64, body: &str) -> AppResult<ItemNote>;
    /// Clamps page to >= 1. Unknown item -> NotFound.
    pub fn set_last_page(&self, item_id: i64, page: i64) -> AppResult<()>;
    /// Markdown export, see the format below.
    pub fn export_annotations_markdown(&self, item_id: i64) -> AppResult<String>;
}
```

### Markdown export format (exact)
```
# <title>
<Authors comma-separated "Given Family">, <year> · \cite{<citekey>}

## Notes
<item note body>                       ← section omitted if there is no note or it's empty

## Highlights
- **p. <page>** “<quote>”              ← kind highlight/area; quote omitted for area if empty
  - <comment>                          ← only when comment is non-empty
- **p. <page>** 📝 <comment>            ← kind note
```
Entries follow `list_annotations` order. The "## Highlights" section is omitted when there are no annotations. The output ends with a single newline.

## Tauri commands (register in `src-tauri/src/lib.rs`)
| command | args (camelCase over IPC) | returns |
|---|---|---|
| `list_annotations` | `itemId` | `Annotation[]` |
| `create_annotation` | `input: AnnotationInput` | `Annotation` |
| `update_annotation` | `id, color?: string \| null, comment?: string \| null` | `Annotation` |
| `delete_annotation` | `id` | `void` |
| `get_item_note` | `itemId` | `ItemNote \| null` |
| `save_item_note` | `itemId, body` | `ItemNote` |
| `set_last_page` | `itemId, page` | `void` |
| `export_annotations_markdown` | `itemId` | `string` |

The TS mirrors live in `src/lib/types.ts` and the wrappers in `src/lib/ipc.ts`. Both are already committed by the lead.

## Frontend geometry helpers: `src/features/reader/geometry.ts`
The signatures are committed as stubs. The frontend implements them and the test engineer tests them.
```ts
export interface CssRect { left: number; top: number; width: number; height: number }
export interface ViewportLike { width: number; height: number; transform: number[] } // pdf.js PageViewport satisfies this
export function viewportTransform(viewBox: [number, number, number, number], scale: number, rotation: 0 | 90 | 180 | 270): ViewportLike;
export function clientRectsToPdfRects(rects: CssRect[], pageBox: { left: number; top: number }, viewport: ViewportLike): Rect[];
export function pdfRectsToCss(rects: Rect[], viewport: ViewportLike): CssRect[];
export function mergeLineRects(rects: CssRect[], tolerance?: number): CssRect[];
```
- **`viewportTransform`**: identical to pdf.js `PageViewport`'s `transform` with `offsetX = offsetY = 0` and `dontFlip = false`. `width` and `height` are the viewport size in CSS px (they swap at 90° and 270°).
  - Example, viewBox `[0,0,612,792]`, scale 1, rotation 0: the transform is `[1,0,0,-1,0,792]`, so PDF point (0,792) maps to CSS (0,0).
- **`clientRectsToPdfRects`**:
  - Input: client rects (for example from `Range.getClientRects()`) plus the page element's client top-left.
  - Subtract the page origin, then map each corner through the inverse transform.
  - Output: normalised PDF rects (x1<=x2, y1<=y2).
- **`pdfRectsToCss`**: maps through the transform. Output: normalised CSS rects relative to the page's top-left, with non-negative width and height.
- **Round trip**: `pdfRectsToCss(clientRectsToPdfRects(r, {left:0,top:0}, v), v)` equals `r` within 1e-6, for every rotation and scale.
- **`mergeLineRects`** (default `tolerance = 3`), applied in this order:
  1. Drop rects with width ≤ 0.5 or height ≤ 0.5.
  2. Drop rects fully contained in another rect.
  3. Two rects are on the same line when their vertical overlap is at least 50% of the smaller height.
  4. Same-line rects whose horizontal gap is ≤ `tolerance` (or that overlap) merge into their bounding box. Repeat until stable.
  5. Return the result sorted by `top`, then `left`.

## Reader UI (frontend)
- **Route:** `/read/:itemId`, lazy-loaded. Library double-click, Enter and "Open PDF" go here; "Open in system viewer" stays as a secondary action.
- **Reading position:** restore `item.lastPage` on open, and save the current page via `setLastPage` (debounced, about 1 s).
- **Persistence:** highlights are stored as `create_annotation` with `rects` from `clientRectsToPdfRects(mergeLineRects(range rects))` and `quote` set to the selected text.
