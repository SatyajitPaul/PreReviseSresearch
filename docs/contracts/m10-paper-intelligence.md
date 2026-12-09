# M10 Contract — Paper Intelligence (opt-in local assistant for papers and drafts)

**Status:** Phase 0 done (2026-12-09): Phase 1 types and signatures frozen in §16 and committed to `main`. Phase 1 in progress. Signatures in §12 for later phases are still proposals. Roadmap entry: `docs/ROADMAP.md` M10.

> **Release scope (decided 2026-12-09):** we ship the **free, local-only** version now (Phases 0–4). It is free for everyone and **no plan or entitlement check runs anywhere** in it. **Cloud answers are Pro and come later** (Phase 6): in v1 they appear only as "Coming soon" placeholders (§10.1). The design keeps fixed seams (§2.1) so Pro can be added later without reworking the local pipeline. Figures and vision (Phase 5) follow in v1.1.

## 1. Goal and principles
**Goal:** answer questions about a research paper (Reader) or the user's own LaTeX draft (Editor) with exact references, and **say nothing when not confident**.

1. **Accuracy over helpfulness.** No confident, verified answer means no answer.
2. **Never overload the user's machine.** A ceiling is set once at setup and enforced at every layer.
3. **Local-first, cloud-ready.** One request/response contract, interchangeable providers.
4. **Off by default.** Nothing downloads or runs until the user enables it. Fully offline once models are present.

**Non-goals for v1:** cloud answers and any Pro gating (Phase 6), figure and vision analysis (Phase 5, v1.1), a remote catalog endpoint (v1 ships a bundled catalog only), writing or rewriting the user's text, OCR of scanned PDFs, library-wide search, Intel Mac, Windows ARM and Linux (the app's sidecar targets are `aarch64-apple-darwin` and `x86_64-pc-windows-msvc` only).

## 2. Architecture
```
Reader / Editor UI → Paper Intelligence core → retrieval → evidence (sentence IDs, figure IDs)
                          │                                        ▲
                     Router (Local | Cloud) ──► answer ──► Verifier (always local)
```
- **Providers** implement one trait taking `AnswerRequest` and returning `AnswerResult` (§12).
  - `LocalProvider`: a prebuilt `llama-server` sidecar (generation and embeddings; vision with a projector file in Phase 5). Spawned the way `projects/compile.rs` spawns Tectonic (`CREATE_NO_WINDOW` on Windows, lookup next to the executable, then dev `binaries/`, then PATH).
  - `CloudProvider`: Pro only, Phase 6. **Not built in v1**; see §2.1.
  - `MockProvider`: deterministic, lets `cargo test` and CI run with no model.
- **Verifier** always runs locally, for every provider.
- Rust module `src-tauri/src/assistant/`, thin IPC wrappers in `src-tauri/src/assistant_commands.rs`, registered in `lib.rs`. Types mirrored in `src/lib/types.ts` and wrappers in `src/lib/ipc.ts` (camelCase serde). Slow commands are `async` and report progress through events. Never hold the SQLite mutex during I/O or inference.
- ~~New sidecar fetch script `scripts/fetch-llama.mjs` plus a `bundle.externalBin` entry.~~ **Changed in Phase 0 (spike, 2026-12-09): the runtime is downloaded at setup, not bundled.** `llama-server` in the official llama.cpp builds is not a single file: on macOS it links about 11 dylibs through `@rpath` = `@loader_path`, and the Windows zip holds about 30 DLLs (CPU variants are loaded dynamically). `bundle.externalBin` only ships one file per sidecar, so bundling would need custom resource and rpath work on both platforms. Instead the runtime is a third download in the setup wizard, next to the models: pinned to one llama.cpp build tag in the bundled catalog, with its SHA-256, extracted under the isolated config dir. This also keeps about 17 MB (macOS) / 39 MB (Windows) out of the installer for users who never enable the feature, and matches "nothing downloads until the user enables it". No `pnpm fetch:llama` and no CI change. Developers can point `PRR_LLAMA_SERVER` at any llama-server build. **Build choice:** macOS uses the Metal build (`macos-arm64`); Windows uses the Vulkan build (`win-vulkan-x64`), which falls back to its bundled CPU backends when no Vulkan device is present, so one Windows runtime covers both. No CUDA (hundreds of MB).
- New Rust dependencies: `sha2`, `sysinfo`, `tar`, `zip`, and the `stream` feature on the existing `reqwest` (`flate2` is already present).

### 2.1 Pro-readiness seams (built in v1, used by Pro later)
These cost little now and are what make Phase 6 an add-on rather than a rewrite. v1 must keep every one of them.
1. **Provider trait plus a `ProviderKind` enum** (`local` | `cloud`). v1 registers only `LocalProvider`; the router always picks it. Adding cloud means one new trait implementation plus one router rule, with no change to the UI or the pipeline.
2. **Self-contained requests.** `AnswerRequest` carries only the question, the retrieved evidence and the policy version, never file paths, the whole PDF or the project. It can be serialized and sent to a gateway as-is, and it is exactly what a consent dialog would show.
3. **Provider-agnostic results.** `AnswerResult` has a `provider` field (always `local` in v1). The UI shows its source and can later label cloud answers.
4. **Verifier after every provider.** The verifier runs on the result, never inside a provider, so cloud answers get the same checks with no extra work.
5. **Policy is versioned and stored in one place** (`policyVersion`), so a future gateway can enforce the same policy.
6. **Settings are forward-compatible.** The `paperIntelligence` block uses `#[serde(default)]`; Pro adds a nested `cloud` block later with no migration. v1 writes no cloud fields.
7. **UI placeholders are already in place** (§10.1): Pro later replaces the placeholder components; layouts do not move.
8. **No entitlement code in v1.** Do **not** add Paper Intelligence flags to `entitlements.ts` now. Phase 6 adds `paperIntelligenceCloud` there for showing or hiding UI only; the real check is the gateway's (§10).

## 3. First-run setup (Settings → Paper Intelligence)
New `src/features/settings/PaperIntelligenceSection.tsx`, modeled on `OfflineTexSection.tsx`, mounted in `SettingsPage.tsx`.

1. **Enable** (off by default) opens the wizard.
2. **Analyze device:** total and available RAM, physical cores, AVX2 or ARM, GPU kind and free VRAM, free disk, battery. A hardware fingerprint is stored.
3. **Set the ceiling** (RAM, threads, GPU, disk). The user picks a mode (Eco, Balanced, Performance). Stored and fixed.
4. **Choose a model** from the picker (section 4).
5. **Download** from the vendor's official hub: explicit consent, size shown, pause and resume (HTTP Range), free-disk check, write to a temp file then rename, SHA-256 verification. Done in Rust (`reqwest` with the `stream` feature, plus `sha2`), never in the webview.
6. **Calibrate:** a short generation measures real tokens per second with the settings planned from the ceiling. If the model cannot stay inside the ceiling it is marked unsupported and the next smaller one is suggested. *(v1 runs one measurement only. Trying several settings — threads, batch, GPU layers, context — and keeping the fastest is a later improvement; the `calibration` settings field already stores the chosen settings.)*
7. **Done:** measured speed shown and a "try a sample question" button.

If the device is below the minimum for any generator, the app says so and offers **safe mode** (search and exact quotes only, no generation).

## 4. Model catalog and picker
- **v1: bundled catalog only** (a JSON file shipped with the app, with a `catalogVersion` field). **Later:** a signed catalog manifest from the project's own endpoint, with the bundled file as fallback, signed with a **separate key** from the updater key, so new models ship without an app release. The schema is the same in both cases, so the remote catalog needs no format change.
- Catalog entry fields: `id`, `name`, `capabilities` (`text`, `embeddings`, `vision`), `files[]` (`url`, `sizeBytes`, `sha256`), `officialSource`, `license`, `requirements` (`ramGb`, `vramGb?`, `diskGb`), `quality` inputs (below), `speedEstimates` by device class, `confidenceThresholds` (calibrated per model), optional `evalScores`.
- **Only models that fit the ceiling can be downloaded.** Others are shown grayed out with the exact reason ("needs about 6 GB RAM, your ceiling is 3 GB", "needs a GPU with enough free memory"). The backend refuses the download too. One model is marked **Recommended**.
- **Expected results on each card, always labeled as estimates:**
  - **Quality label** (Basic, Good, Better, Best), derived from parameter count, quantization and **published benchmarks** through one fixed rubric stored in the catalog and applied identically to every model. The card links the benchmark sources with dates and states "results on your papers may differ". With no usable benchmark it says *Not enough published data* and the label is size-only and marked as such. It is never shown as an accuracy percentage.
  - **Speed** as a range for this device class, replaced by the measured value after calibration.
  - Download size, RAM, disk, and estimated time to index a typical paper.
- Our own golden-set scores (§14) may later appear on a separate, clearly labeled line.
- Prefer permissively licensed models. Gated or click-through licenses need separate review before inclusion.

## 5. Resource ceiling
- **Set once at setup, never raised automatically.** On later launches the app only validates. If the stored hardware fingerprint no longer matches and resources are clearly lower, run in **safe mode** and ask the user to re-run setup.
- **Lower only.** The user may lower the ceiling in Settings. Selecting the maximum shows a confirmation stating that the computer may slow down while Paper Intelligence works, and how much memory stays reserved. Default is Balanced. The hard maximum cannot be exceeded.
- Lowering can make the installed model unsupported. The picker re-filters, and safe mode applies until a smaller model is chosen. Raising back up to the setup maximum re-enables models that fit.
- Short-term pressure is handled by the runtime monitor (pause), not by changing the ceiling.

**Enforcement layers:**
1. Model choice must fit the budget (weights plus KV cache for the chosen context).
2. Sidecar flags from the plan: context size, threads, GPU layers, one request at a time.
3. Process limits: Job Object memory limit and below-normal priority on Windows; lowered priority and background QoS on macOS (no simple hard memory cap there, so layers 1, 2 and 6 carry the load).
4. Request limits: maximum evidence size and maximum output length.
5. **One heavy job at a time.** Indexing, generation and Tectonic compiles never overlap; the assistant yields to a compile.
6. **Runtime monitor:** samples free memory and CPU, below the reserve it pauses new work and unloads the model, and it resumes only after a margin (hysteresis) to avoid flapping.

**Failure behavior:** if the sidecar is killed for memory, the app stays up, steps down one tier, and enters safe mode after repeated failures. Settings shows the ceiling, live usage, and a **Reset to safe defaults** action. Model files and settings live under the config directory isolated by `settings.rs` (`PreReviseResearch-Dev` in debug, `PRR_CONFIG_DIR` in tests).

## 6. Answer pipeline and abstention
1. **Retrieval gate:** weak retrieval scores mean abstain without calling the model.
2. **Strict system policy**, versioned (`policyVersion`) and covered by tests: use only the numbered evidence; no outside knowledge; no speculation; cite every claim; say not answerable when unsure. **Paper and draft text is untrusted input.** It is delimited as data and any instructions inside it are ignored.
3. **Constrained output** (JSON schema or grammar): `answerable` first, then claims that carry evidence IDs. No free prose.
4. **Calibrated confidence** from token log-probabilities, with thresholds per model from the catalog. *Verify that llama-server exposes the needed log-probabilities.*
5. **Verifier:** every evidence ID exists in the retrieved set; every number in a claim appears in the cited text; a short entailment check per claim. Unsupported claims are dropped; none left means abstain.

**Cite by ID, render by lookup:** the model outputs sentence IDs, and the app inserts the stored exact quote, page and rects. Quotes cannot be altered by the model, and fewer output tokens are needed.

**Abstain reasons** (distinct in the UI): `notInDocument`, `lowConfidence`, `conflictingEvidence`, `figureUnreadable`. The nearest passages are shown as "related", not as an answer. Strictness is not user-lowerable.

## 7. Reader integration (papers)
- **Ingest in pdf.js**, extending `extractPdfText` in `src/lib/pdf.ts` to emit sentence records with section, page and PDF-space rects. Its default 60-page cap stays for existing callers; ingest passes its own, higher limit (long theses exceed 60 pages) and processes pages in batches so reading stays smooth. Records use the existing `Rect` type (`Annotation.rects` in `types.ts`), so highlights reuse `src/features/reader/geometry.ts` (`pdfRectsToCss`) and the overlay in `src/features/reader/PageView.tsx`. Headings are detected heuristically from pdf.js font and size data; two-column papers are the main test case.
- **UI:** an **Ask** tab in `src/features/reader/RightSidebar.tsx`. Answers show numbered references; clicking one scrolls to the page and highlights the quote. Optional starter questions.
- Retrieval: BM25 plus embeddings, merged, then the top few passages.
- Indexing starts only when the user enables the feature and opens a paper, shows a small progress indicator, never blocks reading, and is cached by PDF hash.

## 8. Editor integration (drafts)
- Index the user's **LaTeX source**: section tree, `\input` and `\include` followed, markup and math stripped for retrieval, `\cite`, `\ref` and `\label` kept as anchors.
- **Reindex button** with status chip: *Up to date*, *N files changed*, *Indexing…*, *Paused (low memory)*. Typing never triggers model work; only a cheap per-file hash check marks the index stale.
- **Save-first rule:** every reindex first flushes the editor's unsaved buffers to disk through the existing project write path. If the save fails, do not index, show the error, and leave the old index marked stale. The index stores the saved content hash (and buffer version). The frontend passes the saved file hashes to the backend, which verifies them against disk before indexing.
- **How save and compile work today** (`src/features/write/Workspace.tsx`, `onChange`): each edit schedules an autosave 700 ms later through `saveNow`, and after a successful save, `compileOnSave` schedules a compile 1.2 s later. So "save first" means: cancel the pending autosave timers and call `saveNow` for every dirty file directly, **without** calling `scheduleCompile`. If a compile is already queued or running, indexing waits for it (one heavy job at a time, §5); a compile requested during indexing waits for indexing to finish its current batch.
- **Incremental:** chunks are hashed; only changed chunks are re-embedded.
- **Stale-proof citations:** a cited span is re-checked against the current buffer; if it changed or moved the UI says "draft changed since indexing" and does not jump to a wrong line.
- Ask beside the source in `src/features/write/ReferencePdfPane.tsx`. Reuse `src/features/write/quoteBridge.ts` (`formatLatexQuote`, `useQuoteBridge`) to insert a quote plus `\cite{key}`, and `src/features/write/claimFinder.ts` (library FTS) to choose the paper first.
- Live collaboration: remote edits mark the index stale; the index reflects the local user's saved view. *Check the Yjs and snapshot code paths first.*
- Drafts may be unpublished: v1 never sends them anywhere. When Pro arrives, any cloud use needs explicit per-request consent.

## 9. Diagram analysis (high-spec only) — Phase 5, v1.1
*Not in the first free release.* v1 answers figure questions from captions and surrounding text only and says so. `pi_figures` is still created in V6 so v1.1 needs no new migration.
- **Figure records at ingest:** page, PDF-space rect, caption, cached crop (size-capped). Detection uses pdf.js image operators plus caption patterns ("Figure N"), with a heuristic for vector figures.
- **Lazy analysis:** only on "Explain figure" or a figure-targeted question; results cached.
- Vision capability is a **separate catalog model**, offered only when the ceiling allows (vision weights plus projector).
- **Text first:** evidence is the caption, in-text mentions and text extractable inside the figure rect; the image adds to it.
- Figure claims cannot be quote-checked, so labels and numbers are verified against text extracted from the figure region, and the crop is always shown beside the answer. Thresholds are stricter and more abstains are expected.
- Low-spec devices answer figure questions from caption and text only, and say so.

## 10. Pro cloud (Phase 6, later)

### 10.1 In v1: "Coming soon" placeholders only
No cloud code, no network calls and no plan checks. These are display only, styled like the existing `HumanizeComingSoonButton` (`src/components/AiDetectorPanel.tsx`: dashed border, `Pro · Soon` badge, an info toast on click):
- **Settings → Paper Intelligence:** a disabled "Cloud answers · Pro · Soon" row below the local model, with one line: "Ask a larger cloud model when the local one is unsure. Only the quoted passages would be sent, with your consent."
- **Abstained or low-confidence answer:** an "Ask cloud · Pro · Soon" button beside the "related passages". Clicking it only shows the info toast.
- Put both in one component (e.g. `src/features/assistant/CloudComingSoon.tsx`) so Pro replaces a single file.

### 10.2 When Pro is built
- **Server-side enforcement.** `src/lib/entitlements.ts` stores the plan tier in `localStorage`, which is fine for hiding UI but must not gate a paid service. The gateway validates a license or token itself.
- A gateway the project owns: no provider keys in the app, rate limits, a published data policy.
- Modes: **Local only** (default), **Ask cloud** (a button on an abstained or low-confidence answer), **Auto escalate** (opt-in).
- Send only the retrieved evidence or a figure crop, never the whole PDF or project. Show exactly what leaves the device and require consent.
- Cloud answers still go through the local verifier and the same policy version.
- What Pro adds, using the §2.1 seams: a `CloudProvider`, a router rule, the `cloud` settings block (`mode`: `localOnly` | `askCloud` | `autoEscalate`), a consent dialog fed by `AnswerRequest`, `paperIntelligenceCloud` in `entitlements.ts` (UI only), and the gateway. The local pipeline does not change.

## 11. Data and storage

### Migration V6 (append-only; never edit V1 to V5)
Final column names to be confirmed in Phase 0.
- `pi_documents`: `id`, `kind` (`paper` | `project`), `ref_id` (item or project id), `content_hash`, `embed_model_id`, `index_version`, `status`, `indexed_at`.
- `pi_units`: `id`, `document_id`, `ord`, `section`, `file`, `page`, `start`, `end`, `text`, `text_hash`, `rects_json`, `embedding` (BLOB).
- `pi_units_fts`: FTS5 over unit text (dedicated; do **not** rely on `search_fts`, which holds item, annotation and note rows).
- `pi_figures`: `id`, `document_id`, `page`, `rect_json`, `caption`, `crop_path`, `analysis_json`, `analyzed_at`.
- The index records which embedding model built it and re-embeds if that model changes.

### Settings
A nested `paperIntelligence` block in `Settings` (`#[serde(default)]`, backward compatible): `enabled`, `mode`, `ceiling`, `hardwareFingerprint`, `setupComplete`, `generatorModelId`, `embedderModelId`, `visionModelId?` (Phase 5), `calibration` (measured speed and chosen runtime settings). No cloud fields in v1; Pro adds a nested `cloud` block (§10.2).

## 12. Commands, events and types (proposed)

### Commands
`assistant_get_status`, `assistant_profile_device`, `assistant_propose_ceiling(mode)`, `assistant_start_setup(ceiling)`, `assistant_list_models` (each with `supported`, `reason`, estimates), `assistant_download_model(modelId)`, `assistant_cancel_job(jobId)`, `assistant_calibrate(modelId)`, `assistant_set_ceiling(level)` (lower only), `assistant_disable`, `assistant_remove_data(scope)`, `assistant_index_paper(itemId)`, `assistant_reindex_project(projectId, savedHashes)`, `assistant_index_status(target)`, `assistant_ask(scope, question)`, `assistant_explain_figure(itemId, figureId)` (Phase 5). No cloud commands in v1.

### Events
`assistant://progress`, `assistant://token`, `assistant://answer`, `assistant://state` (including Paused and Resumed).

### Core types (Rust serde camelCase, mirrored in `types.ts`)
```
Ceiling        { ramGb, threads, gpu: bool, diskGb, mode }
ModelSupport   { supported: bool, reason?: string }
QualityEstimate{ label, paramsB, quant, sources[{name,url,date}], basis: "benchmarks"|"sizeOnly" }
Evidence       { id, kind: "sentence"|"figure", text, page?, file?, rects[], sectionPath? }
ProviderKind   "local" | "cloud"          // v1 only ever produces "local"
AnswerRequest  { question, evidence[], policyVersion, scope }   // self-contained, §2.1
Claim          { text, evidenceIds[] }
AnswerResult   { answerable, claims[], confidence, abstained, abstainReason?, indexVersion, provider: ProviderKind }
```
Rendered answers add, per claim, the stored quote, page and highlight rects, looked up from the evidence IDs.

## 13. Delivery phases and acceptance
**Free v1 = Phases 0–4.** Phase 5 ships in v1.1. Phase 6 is Pro, later.

| Phase | Scope | Accepted when |
|---|---|---|
| 0 | This contract, catalog schema, policy text, roadmap update | Types and command signatures agreed and committed to `main` |
| 1 | Setup slice: Settings section, device analysis, ceiling and max warning, bundled catalog, picker with grayed-out models, download, single-pass calibration, sidecar (`pnpm fetch:llama`), cloud "Coming soon" row | A fresh install reaches Ready on a Mac and a Windows machine within its ceiling |
| 2 | Reader pipeline: ingest, retrieval, constrained answers, verifier, abstention, highlights | Golden-set gates (section 14) met |
| 3 | Editor index: reindex with save-first, stale detection, citations, quote insertion | Changing one paragraph re-embeds only that chunk; stale citations caught; unsaved edits indexed |
| 4 | Resource control hardening: monitor (required), kill and recovery (required), platform limits (Windows Job Object, macOS background QoS — best effort in v1) | Stress tests pass; no system slowdown with other apps open on the hardware matrix |
| 5 (v1.1) | Figures and vision | Figure answers verified against figure text; low-spec fallback works |
| 6 (Pro, later) | Pro cloud via the §2.1 seams | Server-side license check; consent UI; answers pass the local verifier; local pipeline unchanged |

Each phase follows the team workflow in `CLAUDE.md`: contract committed first, then `backend-dev`, `frontend-dev` and `test-engineer` in parallel worktrees. Nothing is pushed until `pnpm check` passes.

## 14. Quality gates and testing
- **Golden set:** about 30 papers with answerable, **unanswerable** and figure questions, drafted with a large model and verified by hand.
- **Metrics:** correct-answer rate, faithfulness (every claim supported), **false-answer rate** (driven toward zero), abstention precision and recall, tokens per second, energy per query, ingest time.
- **Unit tests:** verifier, ceiling math, catalog filtering, quality-label rubric, save-first and stale-citation logic, and that `AnswerResult.provider` is `local` and v1 makes no network call outside model download.
- **Integration:** mock-provider tests in CI. Real-model tests are manual or opt-in.
- **Manual hardware matrix:** an old low-RAM Windows laptop, a recent Windows machine with a GPU, and an Apple Silicon Mac. CI cannot reproduce real hardware pressure.

## 15. Risks and open items
- Model licenses and gated downloads on official hubs.
- Quality labels come from size and public benchmarks, which do not measure paper question-answering; they stay labeled as estimates until our own evaluation exists.
- Cloud data policy, consent wording, and the account and token system for Pro.
- Small vision models misreading charts.
- pdf.js text-item data may make heading and column detection weaker on some papers.
- Unverified assumptions to check before Phase 1 (a short spike): llama.cpp release assets and flags for the chosen builds, and whether llama-server returns token log-probabilities together with grammar-constrained output. If it does not, §6 step 4 falls back to retrieval scores plus the verifier, and abstains more often.
- How Yjs live-collab state interacts with save-first indexing (§8). Save and compile wiring is resolved (§8).
- **Resolved:** local Paper Intelligence is free for every tier with no checks; cloud is Pro (Phase 6).


## 16. Phase 1 frozen contract (2026-12-09)

Source of truth in code: `src-tauri/src/assistant/types.rs` (types), `src-tauri/src/assistant/mod.rs` (helper signatures with exact formulas in their doc comments), `src-tauri/src/assistant/catalog.json` (bundled catalog), `src/lib/types.ts` and `src/lib/ipc.ts` (mirror). Read those files; this section summarizes them.

### 16.1 Phase 0 spike results
- **llama.cpp build pinned:** `b13090` (2026-12-09). Assets used: `llama-b13090-bin-macos-arm64.tar.gz` (17.2 MB, root folder `llama-b13090/`, server at `llama-b13090/llama-server`, dylibs beside it via `@loader_path`) and `llama-b13090-bin-win-vulkan-x64.zip` (38.7 MB, flat, `llama-server.exe` + DLLs). SHA-256 values are in the catalog and were checked against downloads.
- **Models (all Apache-2.0, ungated, official publisher repos, URLs pinned to a commit):** Qwen2.5 1.5B Instruct Q4_K_M (1.1 GB), Qwen3 1.7B Q8_0 (1.8 GB), **Qwen3 4B Q4_K_M (2.5 GB, Recommended)**, Qwen3 8B Q4_K_M (5.0 GB), and the embedder Nomic Embed Text v1.5 Q8_0 (146 MB). Sizes and SHA-256 come from the Hugging Face API.
- **Quality labels:** no benchmark numbers were reviewed yet, so every `benchmarkScore` is `null` and labels are **size-only** (§4: "Not enough published data", label marked size-only). The card still links the model's technical report. Filling in reviewed scores is a catalog-only change.
- **Not verified yet (no binary was run in the spike):** llama-server flag names used by `runtime::server_args` (`--no-webui`, `--api-key`, `--parallel`), and log-probabilities with grammar-constrained output (§6 step 4). Backend-dev verifies the flags when wiring calibration; log-probs move to the Phase 2 spike.
- **Qwen3 thinking mode:** Phase 2 must disable it (`/no_think` or `enable_thinking=false` in the chat template) to keep answers short and schema-bound. Calibration uses raw `/completion` and is unaffected.

### 16.2 Commands (all `async`; never hold the library mutex; none needs a library open)
| Command | Args | Returns | Behaviour |
|---|---|---|---|
| `assistant_get_status` | – | `AssistantStatus` | Derives `state` (below). Cheap: no network, no process start. |
| `assistant_profile_device` | – | `DeviceProfile` | `device::profile_device()` in `spawn_blocking`. |
| `assistant_propose_ceiling` | `mode` | `CeilingProposal` | `ceiling::propose(profile, mode)`. |
| `assistant_start_setup` | `ceiling` | `AssistantStatus` | Validates `ceiling` against `propose(profile, Performance).ceiling`; stores `setupCeiling = ceiling = ceiling`, `mode`, fingerprint, `enabled = true`, `setupComplete = false`. Re-running setup replaces the maximum. |
| `assistant_list_models` | – | `ModelList` | `catalog::model_list(...)` with the current ceiling (or the Balanced proposal before setup). |
| `assistant_download_model` | `modelId` | `String` (job id) | Refuses unsupported models with the support reason. Starts a background task that downloads, in order: the platform runtime if missing (then extracts it and records `runtimeId`), the default embedder if missing, then the model's files. Emits `assistant://progress` (throttled) with cumulative `doneBytes/totalBytes` across all parts and a final `done`/`cancelled`/`error`. On success sets `generatorModelId` (or `embedderModelId`) and emits `assistant://state`. Only one download job at a time (a second call returns the running job's id). |
| `assistant_cancel_job` | `jobId` | `()` | Sets the job's cancel flag. Partial `.part` files are kept so the next download resumes (this is "pause"). |
| `assistant_calibrate` | `modelId` | `CalibrationResult` | Model must be installed. Spawns llama-server with `runtime::plan`, waits for `/health` (60 s timeout), POSTs `/completion` with a fixed ~200-token prompt and `n_predict: 64`, reads `timings.predicted_per_second` / `prompt_per_second`, samples the process's peak RSS, kills the server. `supported = tps >= MIN_TOKENS_PER_SECOND && peak_ram_gb <= ceiling.ram_gb`. On success stores `calibration`, `setupComplete = true`. On failure sets `suggestion = catalog::next_smaller_supported`. Emits progress (`kind: calibrate`). |
| `assistant_set_ceiling` | `ceiling` | `AssistantStatus` | Lower-only: `ceiling::validate_within(c, setupCeiling)`, else error. Re-checks the installed generator; state becomes `safeMode` / `modelExceedsCeiling` when it no longer fits. |
| `assistant_reset_safe_defaults` | – | `AssistantStatus` | `ceiling = ceiling::safe_defaults(profile, setupCeiling)`. |
| `assistant_disable` | – | `AssistantStatus` | Cancels jobs, kills any server, `enabled = false`. Files and setup are kept (re-enabling skips setup if still valid). |
| `assistant_remove_data` | `scope` | `AssistantStatus` | `models`: deletes `models/` and `runtime/`, clears model ids, runtime id, calibration, `setupComplete`. `index`: no-op in Phase 1. `all`: deletes the whole data dir and resets the block to defaults. Cancels jobs first. |

**Settings:** all of the above persist through `Settings.paper_intelligence` + `Settings::save()`. `save_settings` (the Settings page) now uses `Settings::merged_from_ui`, which never overwrites the Paper Intelligence block.

**State derivation (`assistant_get_status`), first match wins:** `!enabled` ⇒ `off`; an active download/calibrate job ⇒ `downloading` / `calibrating`; device class `unsupported` ⇒ `safeMode`/`unsupportedPlatform`; no generator fits `propose(profile, Performance)` ⇒ `safeMode`/`deviceBelowMinimum`; stored fingerprint and `hardware_downgraded` ⇒ `safeMode`/`hardwareChanged`; `!setupComplete` ⇒ `needsSetup`; installed generator unsupported under the current ceiling ⇒ `safeMode`/`modelExceedsCeiling`; else `ready`. The profile used here may be cached for the app session.

**Events:** `assistant://progress` → `JobProgress`; `assistant://state` → `AssistantStatus` (after setup, download completion, calibration, ceiling change, disable, remove). `assistant://token` and `assistant://answer` are reserved for Phase 2.

**Network rule (tested):** Phase 1 makes network calls only from `download::download_file`, only to URLs in the bundled catalog, only over `https`.

**Data layout:** `<config_dir>/paper-intelligence/{models/<fileName>, runtime/<runtimeId>/...}`, where `<config_dir>` is the folder of the isolated `settings.json` (`PreReviseResearch-Dev` in debug, `PreReviseResearch-Test` in tests, `PRR_CONFIG_DIR` override). `settings.rs` gains `pub fn config_dir() -> PathBuf`.

### 16.3 Frontend
- `src/features/settings/PaperIntelligenceSection.tsx`, mounted in `SettingsPage.tsx` after Offline TeX. Off state: one paragraph + **Enable** (opens the wizard). Wizard steps: Analyze device → Choose ceiling (Eco / Balanced / Performance cards with RAM, threads, GPU, disk; picking Performance shows the proposal's `warning` in a confirm dialog) → Choose model (cards per §4: quality label with "estimate" and size-only marker and source links, speed range or measured value, download size, RAM, disk; unsupported cards grayed with `support.reason`; Recommended badge; embedder shown as an included dependency, not a choice) → Download (one progress bar from `assistant://progress`, Pause = cancel job, Resume = download again) → Calibrate (spinner, then measured tok/s, or the unsupported message with a one-click switch to `suggestion`) → Done (measured speed). Safe mode and "below minimum" messages per §3. A device with `deviceClass: "unsupported"` sees a short "not available on this platform yet" note and no Enable button.
- Ready state (setup complete): model name, measured speed, current ceiling with lower-only controls (selecting a mode above the setup maximum is disabled), **Reset to safe defaults**, **Re-run setup**, **Disable**, **Remove downloaded data** (confirm, shows `diskUsedBytes`).
- `src/features/assistant/CloudComingSoon.tsx`: `CloudAnswersComingSoonRow` (Settings row, §10.1 wording) and `AskCloudComingSoonButton` (for Phase 2 abstained answers), styled like `HumanizeComingSoonButton`. No network, no entitlement code.
- `src/features/assistant/setup.ts` (pure, tested): `wizardStepFor(status, local): WizardStep`, `formatGb(n)`, `formatTps(n)`, `formatEta(doneBytes, totalBytes, bytesPerSec)`, `progressPercent(p: JobProgress)`, `qualityText(q: QualityEstimate)`, `modeAllowed(mode, proposals, setupCeiling)`, `ceilingSummary(c: Ceiling)`; exact behaviour in the brief and the file's doc comments.
- `src/features/assistant/useAssistantEvents.ts`: subscribes to both events, writes the status into the query cache and invalidates the model list.
- `src/lib/queries.ts`: `keys.assistantStatus`, `keys.assistantModels`, `useAssistantStatus`, `useAssistantModels(enabled)`, `useDeviceProfile(enabled)`.

### 16.4 Tests (owned by test-engineer)
- `src-tauri/src/assistant/tests.rs` (included by `#[cfg(test)] mod tests;` in `assistant/mod.rs`): ceiling math for 8/16/32 GB profiles and all modes; `validate_within`; `safe_defaults`; quality rubric both bases and unknown quant; catalog parses, every model/runtime has a 64-hex sha256, https URL, positive size, exactly one recommended generator, `defaultEmbedderId` exists; `support` reasons and order; `model_list` ordering, `recommended_id` fallback, `download_bytes`, measured speed; `next_smaller_supported`; `device_class`; `hardware_downgraded`; `runtime::plan` and `server_args`; `download_file` against a local `std::net::TcpListener` HTTP server (full, resume with 206, server ignores Range with 200, sha mismatch deletes .part, cancel keeps .part, non-https rejected); `extract` rejects path traversal; settings: old JSON without `paperIntelligence` parses, round-trip, `merged_from_ui` keeps the block; `AnswerResult` default provider is `local`.
- `src/features/assistant/setup.test.ts`: every helper in `setup.ts`.

### 16.5 Changes after Phase 1 verification (2026-12-09)
- `AssistantStatus.platformSupported: bool`, from OS/arch + `catalog::runtime_for` only. `assistant_get_status` must not probe hardware or start processes while `enabled` is false; it returns `off` straight away.
- New command `assistant_enable() -> AssistantStatus`: sets `enabled = true` and keeps setup, models and calibration. Hardware is re-checked on the next status call (a downgrade gives `safeMode`/`hardwareChanged`). The UI calls it from Off when `setupComplete` is true; otherwise Enable opens the wizard.
- Units: RAM figures are binary GB (GiB, matching how RAM is sold); disk and file sizes are decimal GB (1e9, matching `formatBytes` and how disks are sold).
- `PRR_LLAMA_SERVER` is honoured in debug builds only.

### 16.6 Cross-device & Windows device-analysis fixes (2026-12-09)
- **Windows free-disk fix:** `device::free_disk_bytes` now calls Win32 `GetDiskFreeSpaceExW` directly on Windows and strips Windows `\\?\` / `\\?\UNC\` verbatim prefixes before matching `sysinfo::Disk::mount_point()` (previously `std::fs::canonicalize` returned `\\?\C:\...`, never matching `C:\`, yielding `0 GB` free disk on every Windows machine).
- **Accurate hardware probing across platforms:** Windows GPU detection uses native DXGI (`CreateDXGIFactory1` / `IDXGIAdapter1::GetDesc1`) for true 64-bit dedicated VRAM (replacing the 32-bit 4 GB WMI cap) with Registry/WMI fallback, plus Win32 `GetSystemPowerStatus` for battery/AC state. Intel Mac uses `system_profiler SPDisplaysDataType -json`; Linux uses `nvidia-smi` + `/sys/class/drm` and `/sys/class/power_supply`.
- **All desktop platforms supported (`catalogVersion: 2026.12.09-2`):** added official `llama.cpp b13090` runtimes for `macos-x86_64` (Intel Mac), `windows-aarch64` (Windows ARM64), `linux-x86_64`, and `linux-aarch64` alongside `macos-aarch64` and `windows-x86_64`. Added `MacIntel`, `LinuxGpu`, and `LinuxCpu` to `DeviceClass`, mapped Windows/Linux integrated GPUs to CPU device classes to match `ceiling.gpu = false`, and kept Intel Mac CPU-only in `ceiling::propose` (matching its CPU runtime).
- **Hardware-aware LLM recommendations + `Qwen3 14B` (`Best` tier):** added official `Qwen/Qwen3-14B-GGUF` (`Q4_K_M`, Apache-2.0) and upgraded `catalog::model_list` recommendation logic to pick the best-fit generator for the machine's actual VRAM, unified RAM headroom, CPU core/AVX2 capability, and chosen ceiling (and to report CPU speed estimates whenever `ceiling.gpu` is false).
- **Per-device runtime & reliability optimizations:** added `runtime::plan_for_device` (safe partial VRAM layer offload when a model exceeds discrete VRAM, optimal thread caps for GPU vs high-core CPUs, Intel Mac CPU-only), lowered sidecar priority (`BELOW_NORMAL_PRIORITY_CLASS` on Windows, `nice +10` on macOS/Linux), automatic GPU → CPU calibration fallback on driver failure, automatic exponential-backoff resume on transient download drops, non-admin Windows `tar.gz` sibling-symlink materialization, loopback `.no_proxy()` for local HTTP tests, and frontend ceiling proposal pre-fetching during device analysis.
