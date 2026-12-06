// Mirrors the serde types in src-tauri. Keep in sync.

export interface Author {
  given: string;
  family: string;
}

export interface ItemInput {
  citekey?: string | null;
  itemType: string;
  title: string;
  authors: Author[];
  year?: number | null;
  venue: string;
  volume: string;
  issue: string;
  pages: string;
  publisher: string;
  doi?: string | null;
  arxivId?: string | null;
  url: string;
  abstract: string;
  extra?: Record<string, unknown>;
}

export interface Item extends Omit<ItemInput, "citekey"> {
  id: number;
  citekey: string;
  pdfPath: string | null;
  /** 1-based page the reader was last on. */
  lastPage: number;
  readStatus: ReadStatus;
  rating: number;
  addedAt: string;
  modifiedAt: string;
  tags: string[];
  collectionIds: number[];
}

export type ReadStatus = "unread" | "reading" | "read";

export interface ItemFilter {
  collectionId?: number | null;
  tag?: string | null;
  readStatus?: ReadStatus | null;
  query?: string | null;
  unfiled?: boolean;
}

export interface Tag {
  id: number;
  name: string;
  color: string;
  count: number;
}

export interface Collection {
  id: number;
  name: string;
  parentId: number | null;
  count: number;
}

export interface LibraryInfo {
  root: string;
  item_count: number;
  project_count: number;
}

export interface Settings {
  libraryPath: string | null;
  recentLibraries: string[];
  theme: "light" | "dark" | "system";
  crossrefEmail: string;
  compileOnSave: boolean;
  editorFontSize: number;
  vimMode: boolean;
}

export interface OpenCheck {
  exists: boolean;
  isLibrary: boolean;
  lock: { host: string; since: string } | null;
}

export interface AddResult {
  item: Item;
  duplicate: boolean;
}

export interface PdfImport extends AddResult {
  matchedBy: "doi" | "arxiv" | "none";
}

export const ITEM_TYPES: { value: string; label: string }[] = [
  { value: "article", label: "Journal article" },
  { value: "inproceedings", label: "Conference paper" },
  { value: "book", label: "Book" },
  { value: "incollection", label: "Book chapter" },
  { value: "phdthesis", label: "PhD thesis" },
  { value: "mastersthesis", label: "Master's thesis" },
  { value: "techreport", label: "Technical report" },
  { value: "misc", label: "Preprint / other" },
];

export function emptyInput(): ItemInput {
  return {
    itemType: "article",
    title: "",
    authors: [],
    year: null,
    venue: "",
    volume: "",
    issue: "",
    pages: "",
    publisher: "",
    doi: null,
    arxivId: null,
    url: "",
    abstract: "",
  };
}

// ---------- writing projects ----------

export interface Project {
  id: number;
  slug: string;
  title: string;
  venue: string;
  stage: string;
  deadline: string | null;
  mainFile: string;
  createdAt: string;
  dir: string;
}

export interface TemplateInfo {
  id: string;
  name: string;
  description: string;
}

export interface FileEntry {
  path: string;
  isDir: boolean;
  size: number;
}

export interface Problem {
  severity: "error" | "warning" | "info";
  file: string | null;
  line: number | null;
  message: string;
}

export interface CompileResponse {
  success: boolean;
  pdfPath: string | null;
  problems: Problem[];
  output: string;
  durationMs: number;
  missingCitations: string[];
}

export interface PdfLocation {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SourceHit {
  path: string;
  line: number;
}

export interface ImportSummary {
  total: number;
  added: number;
  duplicates: number;
  pdfsAttached: number;
  collectionsCreated: number;
  errors: string[];
}

// ---------- reader: annotations & notes (contract: docs/contracts/m4-reader.md) ----------

/** PDF user-space points, origin bottom-left (pdf.js convention), normalised x1<=x2, y1<=y2. */
export interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type AnnotationKind = "highlight" | "note" | "area";
export type AnnotationColor = "yellow" | "green" | "blue" | "pink" | "purple";
export const ANNOTATION_COLORS: AnnotationColor[] = ["yellow", "green", "blue", "pink", "purple"];

export interface Annotation {
  id: number;
  itemId: number;
  /** 1-based */
  page: number;
  kind: AnnotationKind;
  color: AnnotationColor;
  rects: Rect[];
  quote: string;
  comment: string;
  createdAt: string;
}

export type AnnotationInput = Omit<Annotation, "id" | "createdAt">;

export interface ItemNote {
  id: number;
  itemId: number;
  body: string;
  modifiedAt: string;
}

// ---- M7 tracker (contract: docs/contracts/m7-tracker.md) ----

export type Stage =
  | "idea"
  | "drafting"
  | "internal_review"
  | "submitted"
  | "under_review"
  | "revise"
  | "resubmitted"
  | "accepted"
  | "rejected";

export interface StageEvent {
  id: number;
  projectId: number;
  stage: Stage;
  /** RFC 3339 UTC */
  at: string;
  note: string;
}

export interface TrackerCard {
  project: Project;
  openComments: number;
  totalComments: number;
  latestRoundNo: number | null;
  latestRoundDueAt: string | null;
}

export interface ReviewRound {
  id: number;
  projectId: number;
  roundNo: number;
  /** YYYY-MM-DD */
  receivedAt: string | null;
  /** YYYY-MM-DD */
  dueAt: string | null;
  decision: string;
  total: number;
  addressed: number;
}

export type CommentStatus = "open" | "addressed" | "rebutted";

export interface ReviewComment {
  id: number;
  roundId: number;
  position: number;
  reviewer: string;
  text: string;
  status: CommentStatus;
  /** LaTeX, inserted raw into the response letter */
  response: string;
  linkedFile: string | null;
  linkedLine: number | null;
}

export type ReviewCommentUpdate = Omit<ReviewComment, "roundId" | "position">;

export interface CommentDraft {
  reviewer: string;
  text: string;
}

export interface DeadlineAlert {
  projectId: number;
  projectTitle: string;
  kind: "deadline" | "review_due";
  roundNo: number | null;
  /** YYYY-MM-DD */
  due: string;
  daysLeft: number;
}

export interface Snapshot {
  id: string;
  shortId: string;
  message: string;
  at: string;
}

export interface DiffLine {
  kind: "hunk" | "context" | "add" | "del";
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface FileDiff {
  path: string;
  status: "added" | "deleted" | "modified" | "renamed";
  binary: boolean;
  lines: DiffLine[];
}
