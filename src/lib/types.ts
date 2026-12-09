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
  aiScore?: number | null;
  aiScannedAt?: string | null;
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
  /** M10. Owned by the assistant_* commands; save_settings ignores changes to it. */
  paperIntelligence: PaperIntelligenceSettings;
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
  aiScore?: number | null;
  aiScannedAt?: string | null;
  githubOwner?: string | null;
  githubRepo?: string | null;
  githubBranch?: string;
  githubLastSha?: string | null;
  githubLastSyncedAt?: string | null;
  githubPrivate?: boolean;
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
  suggestion?: string | null;
  code?: string | null;
  symbol?: string | null;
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

// ---- M9 (v0.1.6): Relations, Offline Hybrid AI Detector & Research Hub ----

export type PaperRole =
  | "related"
  | "background"
  | "baseline"
  | "methodology"
  | "dataset"
  | "compare";

export interface CiteOccurrence {
  file: string;
  line: number;
}

export interface ItemUsageSummary {
  itemId: number;
  projectIds: number[];
  projectCount: number;
  citedCount: number;
}

export interface ItemProjectLink {
  projectId: number;
  projectTitle: string;
  stage: string;
  venue: string;
  citedCount: number;
  occurrences: CiteOccurrence[];
  manualRole: PaperRole | null;
  note: string;
}

export interface ProjectPaperLink {
  item: Item;
  citedCount: number;
  occurrences: CiteOccurrence[];
  manualRole: PaperRole | null;
  note: string;
}

export interface ProjectPapersReport {
  papers: ProjectPaperLink[];
  undefinedCitekeys: string[];
}

export interface AiSignalBreakdown {
  key: string;
  label: string;
  /** 0-100 contribution intensity for this feature family. */
  score: number;
  weight: number;
  detail: string;
}

export interface AiNgramHit {
  term: string;
  weight: number;
}

export interface AiFlaggedSpan {
  file: string | null;
  startLine: number | null;
  endLine: number | null;
  startOffset: number;
  endOffset: number;
  excerpt: string;
  /** 0-100 estimated AI likelihood for this passage. */
  score: number;
  confidence: "moderate" | "high";
  reasons: string[];
}

export interface AiReport {
  overallScore: number | null;
  band: "insufficient" | "low" | "moderate" | "high";
  wordCount: number;
  scannedAt: string;
  modelVersion: string;
  disclaimer: string;
  signals: AiSignalBreakdown[];
  topNgrams: AiNgramHit[];
  spans: AiFlaggedSpan[];
}

export interface ProjectNote {
  id: number;
  projectId: number;
  body: string;
  modifiedAt: string;
}

export type BrainstormSection =
  | "rq"
  | "hypothesis"
  | "contribution"
  | "gap"
  | "experiment"
  | "risk";

export type BrainstormStatus = "idea" | "active" | "validated" | "dropped";

export interface BrainstormItem {
  id: number;
  projectId: number;
  section: BrainstormSection;
  title: string;
  body: string;
  status: BrainstormStatus;
  position: number;
  createdAt: string;
  modifiedAt: string;
}

export type DiscussionKind = "meeting" | "advisor" | "decision" | "question" | "note";

export interface DiscussionEntry {
  id: number;
  projectId: number;
  author: string;
  kind: DiscussionKind;
  body: string;
  resolved: boolean;
  linkedFile: string | null;
  linkedLine: number | null;
  createdAt: string;
  modifiedAt: string;
}

export type TaskKind = "todo" | "checklist";

export interface ProjectTask {
  id: number;
  projectId: number;
  kind: TaskKind;
  category: string;
  title: string;
  done: boolean;
  position: number;
  createdAt: string;
}

export interface AutoCheck {
  key: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
  actionTab: string | null;
}

export interface ProjectReadiness {
  wordCount: number;
  citedPaperCount: number;
  linkedPaperCount: number;
  undefinedCiteCount: number;
  undefinedRefCount: number;
  missingFigureCount: number;
  snapshotCount: number;
  openComments: number;
  aiScore: number | null;
  checks: AutoCheck[];
}

// ---------- v0.2 Free Features: Revision Diff PDF, Submission Anonymizer, Git Remote, Offline TeX Cache ----------

export interface RevisionDiffResult {
  texPath: string;
  pdfPath: string | null;
  additions: number;
  deletions: number;
  success: boolean;
  problems: Problem[];
  output: string;
  durationMs: number;
}

export interface SubmissionLeak {
  file: string;
  line: number;
  kind: "author" | "affiliation" | "acknowledgment" | "email" | "url" | "path";
  severity: "high" | "medium";
  message: string;
  snippet: string;
}

export interface SubmissionScanReport {
  leaks: SubmissionLeak[];
  aiScore: number | null;
  aiHighSpans: number;
  texFileCount: number;
  hasCompiledPdf: boolean;
}

export interface SubmissionExportOptions {
  stripComments: boolean;
  anonymizeAuthors: boolean;
  scrubPdfMetadata: boolean;
  includePdf: boolean;
}

export interface SubmissionExportResult {
  zipPath: string;
  filesIncluded: number;
  bytesWritten: number;
  commentsStripped: number;
  pdfScrubbed: boolean;
}

export interface GitRemoteStatus {
  gitAvailable: boolean;
  initialized: boolean;
  remoteUrl: string | null;
  branch: string;
  ahead: number;
  behind: number;
  dirtyFiles: number;
  lastCommit: string | null;
}

export interface GitSyncResult {
  ok: boolean;
  summary: string;
  conflicts: string[];
}

export interface TexCacheStatus {
  tectonicAvailable: boolean;
  cacheDir: string | null;
  cacheSizeBytes: number;
  fileCount: number;
}

export interface TexCacheWarmResult {
  success: boolean;
  durationMs: number;
  packagesWarmed: number;
  output: string;
}

// ---------- Phase 1: Professor-Friendly GitHub Collaboration & Unified Snapshots ----------

export interface GitHubUser {
  login: string;
  name: string;
  avatarUrl: string;
  email: string;
}

export interface GitHubAuthStatus {
  signedIn: boolean;
  user: GitHubUser | null;
  hasClientId: boolean;
  clientId: string;
}

export interface GitHubDeviceStart {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export interface GitHubDevicePoll {
  status: "pending" | "slow_down" | "authorized" | "expired" | "denied";
  user: GitHubUser | null;
  error: string | null;
}

export interface GitHubRepoSummary {
  owner: string;
  name: string;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  description: string;
  updatedAt: string;
  htmlUrl: string;
  isCollaborator: boolean;
}

export interface GitHubCollaborator {
  login: string;
  avatarUrl: string;
  roleName: string;
  pending: boolean;
  invitationId: number | null;
}

export interface GitHubInvitation {
  id: number;
  repoOwner: string;
  repoName: string;
  repoFullName: string;
  private: boolean;
  inviterLogin: string;
  inviterAvatarUrl: string;
  createdAt: string;
  htmlUrl: string;
}

export interface GitHubCommitEntry {
  sha: string;
  shortSha: string;
  message: string;
  authorName: string;
  authorLogin: string;
  authorAvatarUrl: string;
  at: string;
  htmlUrl: string;
}

export interface SyncConflict {
  path: string;
  baseContent: string;
  localContent: string;
  remoteContent: string;
  remoteAuthor: string;
}

export interface ConflictResolution {
  path: string;
  choice: "mine" | "theirs" | "both";
}

export interface GitHubSyncResult {
  status: "up_to_date" | "pushed" | "pulled" | "merged" | "conflict";
  newSha: string | null;
  summary: string;
  filesUpdated: string[];
  filesPushed: string[];
  conflicts: SyncConflict[];
}

export interface GitHubImportResult {
  project: Project;
  filesImported: number;
  bibImportedCount: number;
  detectedMainFile: string;
}

export interface PdfAnnotExportResult {
  outPath: string;
  annotationsWritten: number;
  pagesUpdated: number;
  bytesWritten: number;
}

// ---------------------------------------------------------------------------
// M10 Paper Intelligence (mirrors src-tauri/src/assistant/types.rs; contract §16)
// ---------------------------------------------------------------------------

export type CeilingMode = "eco" | "balanced" | "performance";

export interface Ceiling {
  ramGb: number;
  threads: number;
  gpu: boolean;
  diskGb: number;
  mode: CeilingMode;
}

export type GpuKind = "appleMetal" | "discrete" | "integrated" | "none" | "unknown";

export interface HardwareFingerprint {
  hash: string;
  totalRamGb: number;
  physicalCores: number;
  gpuKind: GpuKind;
}

export interface RuntimePlan {
  ctxSize: number;
  threads: number;
  gpuLayers: number;
  batchSize: number;
  parallel: number;
}

export interface Calibration {
  modelId: string;
  tokensPerSecond: number;
  promptTokensPerSecond: number;
  peakRamGb: number;
  plan: RuntimePlan;
  measuredAt: string;
}

export interface PaperIntelligenceSettings {
  enabled: boolean;
  mode: CeilingMode;
  setupCeiling: Ceiling | null;
  ceiling: Ceiling | null;
  hardwareFingerprint: HardwareFingerprint | null;
  setupComplete: boolean;
  generatorModelId: string | null;
  embedderModelId: string | null;
  runtimeId: string | null;
  calibration: Calibration | null;
  autoDownloadDeclined?: boolean;
}

export interface GpuInfo {
  kind: GpuKind;
  name: string | null;
  vramGb: number | null;
}

export type DeviceClass =
  | "appleSilicon"
  | "macIntel"
  | "windowsGpu"
  | "windowsCpu"
  | "linuxGpu"
  | "linuxCpu"
  | "unsupported";

export interface DeviceProfile {
  os: string;
  arch: string;
  cpuBrand: string;
  physicalCores: number;
  logicalCores: number;
  avx2: boolean;
  totalRamGb: number;
  availableRamGb: number;
  gpu: GpuInfo;
  freeDiskGb: number;
  onBattery: boolean | null;
  deviceClass: DeviceClass;
  fingerprint: HardwareFingerprint;
}

export interface CeilingProposal {
  ceiling: Ceiling;
  reserveGb: number;
  isMaximum: boolean;
  warning: string | null;
}

export type ModelRole = "generator" | "embedder";
export type Capability = "text" | "embeddings" | "vision";

export interface Requirements {
  ramGb: number;
  vramGb: number | null;
  diskGb: number;
}

export interface BenchmarkSource {
  name: string;
  url: string;
  date: string;
}

export type QualityLabel = "basic" | "good" | "better" | "best";
export type QualityBasis = "benchmarks" | "sizeOnly";

export interface QualityEstimate {
  label: QualityLabel;
  paramsB: number;
  quant: string;
  sources: BenchmarkSource[];
  basis: QualityBasis;
}

export interface ModelSupport {
  supported: boolean;
  reason: string | null;
}

export interface SpeedEstimate {
  minTps: number;
  maxTps: number;
  measured: boolean;
}

export interface ModelCard {
  id: string;
  name: string;
  role: ModelRole;
  capabilities: Capability[];
  license: string;
  officialSource: string;
  sizeBytes: number;
  downloadBytes: number;
  requirements: Requirements;
  quality: QualityEstimate;
  speed: SpeedEstimate | null;
  indexSecondsEstimate: number | null;
  support: ModelSupport;
  installed: boolean;
  recommended: boolean;
}

export interface ModelList {
  catalogVersion: string;
  deviceClass: DeviceClass;
  recommendedId: string | null;
  models: ModelCard[];
}

export interface CalibrationResult {
  calibration: Calibration;
  supported: boolean;
  suggestion: string | null;
  message: string;
}

export type AssistantState =
  | "off"
  | "needsSetup"
  | "downloading"
  | "calibrating"
  | "ready"
  | "safeMode"
  | "paused"
  | "error";

export type SafeModeReason =
  | "deviceBelowMinimum"
  | "hardwareChanged"
  | "modelExceedsCeiling"
  | "unsupportedPlatform"
  | "repeatedFailures";

export type JobKind = "download" | "calibrate" | "index";
export type JobPhase = "running" | "done" | "cancelled" | "error";

/** Payload of the `assistant://progress` event. */
export interface JobProgress {
  jobId: string;
  kind: JobKind;
  phase: JobPhase;
  label: string;
  targetId: string | null;
  doneBytes: number;
  totalBytes: number;
  error: string | null;
}

/** Returned by assistant_get_status and emitted as `assistant://state`. */
export interface AssistantStatus {
  enabled: boolean;
  setupComplete: boolean;
  state: AssistantState;
  safeModeReason: SafeModeReason | null;
  mode: CeilingMode;
  ceiling: Ceiling | null;
  setupCeiling: Ceiling | null;
  generatorModelId: string | null;
  embedderModelId: string | null;
  runtimeInstalled: boolean;
  installedModelIds: string[];
  calibration: Calibration | null;
  activeJob: JobProgress | null;
  catalogVersion: string;
  policyVersion: string;
  diskUsedBytes: number;
  /** Cheap OS/arch check (a runtime exists for this platform); computed without probing hardware. */
  platformSupported: boolean;
}

export type RemoveScope = "models" | "index" | "all";

export type HfAuthSource = "saved" | "system" | "none";

export interface HfAuthStatus {
  connected: boolean;
  source: HfAuthSource;
  username: string | null;
}

export const ASSISTANT_EVENTS = {
  progress: "assistant://progress",
  state: "assistant://state",
  token: "assistant://token",
  answer: "assistant://answer",
} as const;

// Pro-readiness seams (§2.1) & Phase 2-3 Ask / Indexing types.
export type ProviderKind = "local" | "cloud";
export type EvidenceKind = "sentence" | "figure";
export interface EvidenceRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Evidence {
  id: string;
  kind: EvidenceKind;
  text: string;
  page: number | null;
  file: string | null;
  startLine?: number | null;
  endLine?: number | null;
  rects: EvidenceRect[];
  sectionPath: string | null;
}
export type AskScope = { kind: "paper"; itemId: number } | { kind: "project"; projectId: number };
export interface Claim {
  text: string;
  evidenceIds: string[];
}
export type AbstainReason = "notInDocument" | "lowConfidence" | "conflictingEvidence" | "figureUnreadable";
export interface AnswerResult {
  answerable: boolean;
  claims: Claim[];
  confidence: number;
  abstained: boolean;
  abstainReason: AbstainReason | null;
  indexVersion: number;
  provider: ProviderKind;
}

export interface PdfUnitInput {
  ord: number;
  section: string;
  page: number;
  text: string;
  rects: EvidenceRect[];
}

export interface IndexStatus {
  scope: AskScope;
  indexed: boolean;
  stale: boolean;
  changedFiles: number;
  unitCount: number;
  contentHash: string | null;
  indexedAt: string | null;
  indexVersion: number;
}

export interface ResolvedCitation {
  index: number;
  evidenceId: string;
  text: string;
  page: number | null;
  file: string | null;
  startLine: number | null;
  endLine: number | null;
  rects: EvidenceRect[];
  sectionPath: string | null;
}

export interface ChatAnswer {
  result: AnswerResult;
  citations: ResolvedCitation[];
  related: ResolvedCitation[];
  retrievalOnly?: boolean;
}

export interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  answer: ChatAnswer | null;
  createdAt: string;
}
