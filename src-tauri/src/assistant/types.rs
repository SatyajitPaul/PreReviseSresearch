//! M10 Paper Intelligence — IPC types (frozen Phase 1 contract).
//!
//! Every type here is mirrored in `src/lib/types.ts` (camelCase serde). Change both together.
//! See `docs/contracts/m10-paper-intelligence.md` §16.

use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------------------
// Settings block (stored inside `settings::Settings.paper_intelligence`)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum CeilingMode {
    Eco,
    #[default]
    Balanced,
    Performance,
}

/// A resource ceiling. `setup_ceiling` in settings is the hard maximum; `ceiling` is the
/// current one and is always <= the maximum in every field.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Ceiling {
    pub ram_gb: f64,
    pub threads: u32,
    pub gpu: bool,
    pub disk_gb: f64,
    pub mode: CeilingMode,
}

/// The parts of the device used to detect a hardware change (contract §5).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HardwareFingerprint {
    /// Stable hash (hex) of os + arch + cpu brand + total RAM (whole GB) + physical cores + GPU name.
    pub hash: String,
    pub total_ram_gb: f64,
    pub physical_cores: u32,
    pub gpu_kind: GpuKind,
}

/// Result of the single-pass calibration (contract §3 step 6).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Calibration {
    pub model_id: String,
    /// Generation speed measured by llama-server (`timings.predicted_per_second`).
    pub tokens_per_second: f64,
    /// Prompt processing speed (`timings.prompt_per_second`).
    pub prompt_tokens_per_second: f64,
    /// Peak resident memory of the llama-server process during calibration, in GB.
    pub peak_ram_gb: f64,
    pub plan: RuntimePlan,
    /// RFC 3339 UTC.
    pub measured_at: String,
}

/// `#[serde(default)]` so older settings files (and a future Pro `cloud` block) parse.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PaperIntelligenceSettings {
    pub enabled: bool,
    pub mode: CeilingMode,
    /// Hard maximum chosen at setup. Never raised automatically.
    pub setup_ceiling: Option<Ceiling>,
    /// Current ceiling (<= setup_ceiling).
    pub ceiling: Option<Ceiling>,
    pub hardware_fingerprint: Option<HardwareFingerprint>,
    pub setup_complete: bool,
    pub generator_model_id: Option<String>,
    pub embedder_model_id: Option<String>,
    /// Id of the installed runtime (catalog `runtimes[].id`).
    pub runtime_id: Option<String>,
    pub calibration: Option<Calibration>,
    /// True once the user explicitly disabled Paper Intelligence or deleted all data,
    /// preventing automatic background download of the starter model.
    #[serde(default)]
    pub auto_download_declined: bool,
}

// ---------------------------------------------------------------------------
// Device analysis
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum GpuKind {
    /// Apple Silicon: unified memory, Metal.
    AppleMetal,
    Discrete,
    Integrated,
    None,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub kind: GpuKind,
    pub name: Option<String>,
    /// Dedicated VRAM in GB when known. Apple Silicon reports None (unified memory).
    pub vram_gb: Option<f64>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DeviceClass {
    AppleSilicon,
    MacIntel,
    WindowsGpu,
    WindowsCpu,
    LinuxGpu,
    LinuxCpu,
    /// Any platform without a runtime in the catalog.
    Unsupported,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceProfile {
    /// "macos" | "windows" | "linux" | other `std::env::consts::OS` value.
    pub os: String,
    /// "aarch64" | "x86_64" | ... (`std::env::consts::ARCH`).
    pub arch: String,
    pub cpu_brand: String,
    pub physical_cores: u32,
    pub logical_cores: u32,
    /// x86_64 only; false elsewhere.
    pub avx2: bool,
    pub total_ram_gb: f64,
    pub available_ram_gb: f64,
    pub gpu: GpuInfo,
    /// Free space on the volume holding the config dir.
    pub free_disk_gb: f64,
    /// None when unknown (desktop, or detection failed).
    pub on_battery: Option<bool>,
    pub device_class: DeviceClass,
    pub fingerprint: HardwareFingerprint,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CeilingProposal {
    pub ceiling: Ceiling,
    /// RAM kept free for the OS and other apps.
    pub reserve_gb: f64,
    /// True for the Performance mode (the hard maximum). UI must confirm before using it.
    pub is_maximum: bool,
    /// Shown with the maximum: "Your computer may slow down while Paper Intelligence works. X GB stays reserved."
    pub warning: Option<String>,
}

// ---------------------------------------------------------------------------
// Catalog (bundled `catalog.json`; same schema for a future signed remote catalog)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ModelRole {
    Generator,
    Embedder,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Capability {
    Text,
    Embeddings,
    Vision,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CatalogFile {
    pub url: String,
    /// File name on disk under the models dir.
    pub file_name: String,
    pub size_bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Requirements {
    /// Weights + KV cache at the default context + runtime overhead.
    pub ram_gb: f64,
    /// Only set for models that need a GPU (none in v1).
    pub vram_gb: Option<f64>,
    pub disk_gb: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BenchmarkSource {
    pub name: String,
    pub url: String,
    /// YYYY-MM-DD
    pub date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct QualityInputs {
    pub params_b: f64,
    /// e.g. "Q4_K_M", "Q8_0", "F16"
    pub quant: String,
    /// Normalized 0..100 benchmark score; None when no reviewed published number exists.
    pub benchmark_score: Option<f64>,
    pub sources: Vec<BenchmarkSource>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SpeedRange {
    pub min_tps: f64,
    pub max_tps: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct SpeedEstimates {
    pub apple_silicon: Option<SpeedRange>,
    pub windows_gpu: Option<SpeedRange>,
    pub windows_cpu: Option<SpeedRange>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConfidenceThresholds {
    /// Minimum retrieval score to call the model at all (Phase 2).
    pub retrieval_min: f64,
    /// Minimum calibrated answer confidence (Phase 2).
    pub answer_min: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CatalogModel {
    pub id: String,
    pub name: String,
    pub role: ModelRole,
    pub capabilities: Vec<Capability>,
    pub files: Vec<CatalogFile>,
    pub official_source: String,
    pub license: String,
    pub requirements: Requirements,
    pub quality: QualityInputs,
    pub speed_estimates: SpeedEstimates,
    pub confidence_thresholds: Option<ConfidenceThresholds>,
    /// Native context the runtime plan may use at most.
    pub max_context: u32,
    /// Seconds to index a typical 20-page paper on each device class (estimate).
    pub index_seconds_estimate: Option<SpeedEstimates>,
    /// Exactly one generator in the catalog is the default recommendation when it fits.
    #[serde(default)]
    pub recommended: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ArchiveKind {
    TarGz,
    Zip,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CatalogRuntime {
    /// e.g. "llama-b13090-macos-arm64"
    pub id: String,
    /// "macos-aarch64" | "windows-x86_64" (`{os}-{arch}`)
    pub platform: String,
    /// "metal" | "vulkan" (vulkan build falls back to CPU when no Vulkan device)
    pub variant: String,
    pub url: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub archive: ArchiveKind,
    /// Path of the server binary inside the extracted archive (forward slashes).
    pub server_rel_path: String,
    pub license: String,
    pub official_source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct QualityRubric {
    /// Size-only basis: effective params (paramsB × quant factor) thresholds for Good, Better, Best.
    pub size_thresholds_b: [f64; 3],
    /// Benchmark basis: score thresholds (0..100) for Good, Better, Best.
    pub benchmark_thresholds: [f64; 3],
    /// Quant name → factor (unknown quant ⇒ 0.9).
    pub quant_factors: std::collections::BTreeMap<String, f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    pub catalog_version: String,
    pub default_embedder_id: String,
    pub quality_rubric: QualityRubric,
    pub runtimes: Vec<CatalogRuntime>,
    pub models: Vec<CatalogModel>,
}

// ---------------------------------------------------------------------------
// Model picker
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelSupport {
    pub supported: bool,
    /// Exact reason when unsupported, e.g. "Needs about 6 GB RAM; your ceiling is 3 GB."
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "camelCase")]
pub enum QualityLabel {
    Basic,
    Good,
    Better,
    Best,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum QualityBasis {
    Benchmarks,
    SizeOnly,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct QualityEstimate {
    pub label: QualityLabel,
    pub params_b: f64,
    pub quant: String,
    pub sources: Vec<BenchmarkSource>,
    pub basis: QualityBasis,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SpeedEstimate {
    pub min_tps: f64,
    pub max_tps: f64,
    /// True once replaced by the calibrated value (min == max == measured).
    pub measured: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelCard {
    pub id: String,
    pub name: String,
    pub role: ModelRole,
    pub capabilities: Vec<Capability>,
    pub license: String,
    pub official_source: String,
    pub size_bytes: u64,
    /// Bytes still to download for this model to become usable: its own files not yet
    /// installed + the runtime and default embedder if missing.
    pub download_bytes: u64,
    pub requirements: Requirements,
    pub quality: QualityEstimate,
    /// None when the catalog has no estimate for this device class.
    pub speed: Option<SpeedEstimate>,
    pub index_seconds_estimate: Option<f64>,
    pub support: ModelSupport,
    pub installed: bool,
    pub recommended: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelList {
    pub catalog_version: String,
    pub device_class: DeviceClass,
    /// The supported generator to preselect: the catalog's `recommended` one if it fits,
    /// else the largest supported generator by params. None if nothing fits.
    pub recommended_id: Option<String>,
    /// Generators first (by params ascending), then embedders.
    pub models: Vec<ModelCard>,
}

// ---------------------------------------------------------------------------
// Runtime
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RuntimePlan {
    pub ctx_size: u32,
    pub threads: u32,
    /// 0 = CPU only; 999 = offload everything.
    pub gpu_layers: u32,
    pub batch_size: u32,
    /// Always 1 (one request at a time, contract §5 layer 2).
    pub parallel: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CalibrationResult {
    pub calibration: Calibration,
    /// False when the model is too slow (< 2 tok/s) or exceeded the RAM ceiling.
    pub supported: bool,
    /// Next smaller supported generator to suggest when unsupported.
    pub suggestion: Option<String>,
    pub message: String,
}

// ---------------------------------------------------------------------------
// Status, jobs, events
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AssistantState {
    /// Not enabled.
    Off,
    /// Enabled but setup not complete.
    NeedsSetup,
    Downloading,
    Calibrating,
    Ready,
    SafeMode,
    /// Runtime monitor paused work (Phase 4).
    Paused,
    Error,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SafeModeReason {
    /// No generator fits the device even at the maximum ceiling.
    DeviceBelowMinimum,
    /// Stored fingerprint shows clearly more resources than now (contract §5).
    HardwareChanged,
    /// Ceiling was lowered below the installed generator's needs.
    ModelExceedsCeiling,
    /// No runtime for this platform (Intel Mac, Windows ARM, Linux).
    UnsupportedPlatform,
    /// Repeated sidecar crashes (Phase 4).
    RepeatedFailures,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum JobKind {
    Download,
    Calibrate,
    Index,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum JobPhase {
    Running,
    Done,
    Cancelled,
    Error,
}

/// Payload of the `assistant://progress` event, and `AssistantStatus.active_job`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JobProgress {
    pub job_id: String,
    pub kind: JobKind,
    pub phase: JobPhase,
    /// Human label, e.g. "Downloading Qwen3 4B (2 of 3)".
    pub label: String,
    /// Model or runtime id currently being processed.
    pub target_id: Option<String>,
    pub done_bytes: u64,
    pub total_bytes: u64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AssistantStatus {
    pub enabled: bool,
    pub setup_complete: bool,
    pub state: AssistantState,
    pub safe_mode_reason: Option<SafeModeReason>,
    pub mode: CeilingMode,
    pub ceiling: Option<Ceiling>,
    pub setup_ceiling: Option<Ceiling>,
    pub generator_model_id: Option<String>,
    pub embedder_model_id: Option<String>,
    pub runtime_installed: bool,
    pub installed_model_ids: Vec<String>,
    pub calibration: Option<Calibration>,
    pub active_job: Option<JobProgress>,
    pub catalog_version: String,
    pub policy_version: String,
    /// Bytes used under the paper-intelligence data dir (models + runtime + index).
    pub disk_used_bytes: u64,
    /// Cheap OS/arch check (a runtime exists for this platform); computed without probing hardware.
    pub platform_supported: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum RemoveScope {
    /// Model files and the runtime.
    Models,
    /// Index data (Phase 2+; no-op in Phase 1).
    Index,
    /// Everything, and reset the settings block to defaults (enabled=false).
    All,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum HfAuthSource {
    /// Token saved by the user inside PreReviseResearch settings.
    Saved,
    /// Existing user token detected from HF_TOKEN / ~/.cache/huggingface/token.
    System,
    /// No Hugging Face token configured (unauthenticated downloads).
    None,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HfAuthStatus {
    pub connected: bool,
    pub source: HfAuthSource,
    pub username: Option<String>,
}

// ---------------------------------------------------------------------------
// Pro-readiness seams (§2.1) and Phase 2-3 Ask & Indexing types.
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum ProviderKind {
    #[default]
    Local,
    Cloud,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum EvidenceKind {
    Sentence,
    Figure,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Evidence {
    pub id: String,
    pub kind: EvidenceKind,
    pub text: String,
    pub page: Option<u32>,
    pub file: Option<String>,
    #[serde(default)]
    pub start_line: Option<u32>,
    #[serde(default)]
    pub end_line: Option<u32>,
    pub rects: Vec<Rect>,
    pub section_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase", tag = "kind")]
pub enum AskScope {
    Paper { item_id: i64 },
    Project { project_id: i64 },
}

impl AskScope {
    pub fn kind_str(&self) -> &'static str {
        match self {
            AskScope::Paper { .. } => "paper",
            AskScope::Project { .. } => "project",
        }
    }

    pub fn ref_id(&self) -> i64 {
        match self {
            AskScope::Paper { item_id } => *item_id,
            AskScope::Project { project_id } => *project_id,
        }
    }
}

/// Self-contained: never file paths, the whole PDF or the project (§2.1 seam 2).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AnswerRequest {
    pub question: String,
    pub evidence: Vec<Evidence>,
    pub policy_version: String,
    pub scope: AskScope,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Claim {
    pub text: String,
    pub evidence_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum AbstainReason {
    NotInDocument,
    LowConfidence,
    ConflictingEvidence,
    FigureUnreadable,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AnswerResult {
    pub answerable: bool,
    pub claims: Vec<Claim>,
    pub confidence: f64,
    pub abstained: bool,
    pub abstain_reason: Option<AbstainReason>,
    pub index_version: u32,
    #[serde(default)]
    pub provider: ProviderKind,
}

/// Extracted passage sent from the frontend PDF.js extractor to persist in SQLite.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PdfUnitInput {
    pub ord: u32,
    pub section: String,
    pub page: u32,
    pub text: String,
    pub rects: Vec<Rect>,
}

/// Indexing state for a single paper or writing project.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IndexStatus {
    pub scope: AskScope,
    pub indexed: bool,
    pub stale: bool,
    pub changed_files: u32,
    pub unit_count: u32,
    pub content_hash: Option<String>,
    pub indexed_at: Option<String>,
    pub index_version: u32,
}

/// Exact stored passage looked up from SQLite by `evidence_id` (cite by ID, render by lookup).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedCitation {
    pub index: u32,
    pub evidence_id: String,
    pub text: String,
    pub page: Option<u32>,
    pub file: Option<String>,
    pub start_line: Option<u32>,
    pub end_line: Option<u32>,
    pub rects: Vec<Rect>,
    pub section_path: Option<String>,
}

/// Full grounded answer returned to the Ask UI and persisted in `pi_chat_messages`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ChatAnswer {
    pub result: AnswerResult,
    /// Exact indexed citations referenced by `result.claims`.
    pub citations: Vec<ResolvedCitation>,
    /// Nearest retrieved passages shown when abstained (never presented as an answer).
    pub related: Vec<ResolvedCitation>,
    /// True when the answer was produced by retrieval-only fallback (no local model ready).
    #[serde(default)]
    pub retrieval_only: bool,
}

/// Single persisted turn in a document's isolated chat history.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub id: i64,
    pub role: String,
    pub content: String,
    pub answer: Option<ChatAnswer>,
    pub created_at: String,
}
