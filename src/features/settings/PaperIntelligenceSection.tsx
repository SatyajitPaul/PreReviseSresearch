// M10 Paper Intelligence — Settings section: off state, first-run wizard, ready controls and
// safe mode (contract §3, §4, §5, §16.3). Free and local-only: no plan checks, no network code
// here (downloads happen in Rust).
import { useQueryClient } from "@tanstack/react-query";
import { openUrl } from "@tauri-apps/plugin-opener";
import clsx from "clsx";
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Cpu,
  ExternalLink,
  KeyRound,
  Loader2,
  Pause,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "@/components/toast";
import { Button, Dialog, Input } from "@/components/ui";
import { CeilingPicker, modeLabel } from "@/features/assistant/CeilingPicker";
import { CloudAnswersComingSoonRow } from "@/features/assistant/CloudComingSoon";
import { initialModelId, ModelPicker } from "@/features/assistant/ModelPicker";
import {
  ceilingSummary,
  formatBytes,
  formatEta,
  formatGb,
  formatTps,
  INITIAL_WIZARD,
  modeAllowed,
  progressPercent,
  wizardStepFor,
  type WizardLocal,
  type WizardStep,
} from "@/features/assistant/setup";
import { useAssistantEvents } from "@/features/assistant/useAssistantEvents";
import { api, errorMessage } from "@/lib/ipc";
import {
  keys,
  useAssistantModels,
  useAssistantStatus,
  useCeilingProposals,
  useDeviceProfile,
  useHfAuthStatus,
} from "@/lib/queries";
import type {
  AssistantStatus,
  CalibrationResult,
  CeilingMode,
  CeilingProposal,
  DeviceProfile,
  GpuKind,
  HfAuthStatus,
  JobProgress,
  ModelList,
  SafeModeReason,
} from "@/lib/types";

const UNSUPPORTED_TEXT = "Not available on this platform yet.";
const ABOVE_MAX_TEXT = "Above the maximum chosen at setup — re-run setup to raise it";

const WIZARD_STEPS: { step: WizardStep; label: string }[] = [
  { step: "analyze", label: "Analyze device" },
  { step: "ceiling", label: "Resource ceiling" },
  { step: "model", label: "Choose a model" },
  { step: "download", label: "Download" },
  { step: "calibrate", label: "Calibrate" },
  { step: "done", label: "Done" },
];

interface WizardRun {
  /** Opened by Enable from the Off state (Cancel may switch it back off). */
  openedFromOff: boolean;
  /** A re-run already called start_setup, replacing the previous setup. */
  replacedSetup: boolean;
}
const NO_RUN: WizardRun = { openedFromOff: false, replacedSetup: false };

const SAFE_MODE_TEXT: Record<SafeModeReason, string> = {
  deviceBelowMinimum:
    "This computer is below the minimum for local answers. Safe mode keeps search and exact quotes available, without generated answers.",
  hardwareChanged:
    "This computer has fewer resources than when you set up Paper Intelligence. Re-run setup.",
  modelExceedsCeiling:
    "The installed model no longer fits your ceiling. Choose a smaller model or raise the ceiling up to your setup maximum.",
  unsupportedPlatform: UNSUPPORTED_TEXT,
  repeatedFailures:
    "Paper Intelligence stopped after repeated failures, likely from running out of memory. Reset to safe defaults or choose a smaller model.",
};

const GPU_LABEL: Record<GpuKind, string> = {
  appleMetal: "Apple GPU (Metal)",
  discrete: "Dedicated GPU",
  integrated: "Integrated GPU",
  none: "No GPU",
  unknown: "Unknown GPU",
};

export function PaperIntelligenceSection() {
  const qc = useQueryClient();
  const statusQ = useAssistantStatus();
  const status = statusQ.data;
  const hfAuthQ = useHfAuthStatus();
  const hfAuth = hfAuthQ.data;
  const { progress, bytesPerSec, clearProgress } = useAssistantEvents();

  const [local, setLocal] = useState<WizardLocal>(INITIAL_WIZARD);
  /** How the current wizard run started; decides what Cancel may do (never disable a re-run). */
  const [wizardRun, setWizardRun] = useState<WizardRun>(NO_RUN);
  /** Forces the model picker (choose a different/smaller model) even when one is installed. */
  const [forceModel, setForceModel] = useState(false);
  const [preferredModel, setPreferredModel] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [calResult, setCalResult] = useState<CalibrationResult | null>(null);
  const [calError, setCalError] = useState<string | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  /** Model id of the download started in this session (guards calibration against stale status). */
  const downloadTarget = useRef<string | null>(null);
  const autoCalibrated = useRef<string | null>(null);

  const profileWanted = local.open || (!!status?.enabled && !status.setupComplete);
  const profileQ = useDeviceProfile(profileWanted);
  const profile = profileQ.data;

  // Cheap platform check first (no hardware probe); the profile's deviceClass stays a
  // secondary signal inside the wizard.
  const baseStep: WizardStep | null = status
    ? !status.platformSupported && !status.enabled
      ? "unsupported"
      : wizardStepFor(status, local, profile?.deviceClass ?? null)
    : null;
  const step: WizardStep | null =
    forceModel &&
    (baseStep === "calibrate" || baseStep === "ready" || baseStep === "safeMode")
      ? "model"
      : baseStep;

  const modelsQ = useAssistantModels(
    !!status && (step === "model" || step === "ready" || step === "safeMode" || step === "done"),
  );
  const proposalsWanted =
    (step === "analyze" && !!profile) ||
    step === "ceiling" ||
    step === "ready" ||
    (step === "safeMode" && status?.safeModeReason === "modelExceedsCeiling");
  const { proposals, error: proposalsError } = useCeilingProposals(proposalsWanted);

  const setStatus = useCallback(
    (s: AssistantStatus) => {
      qc.setQueryData(keys.assistantStatus, s);
      qc.invalidateQueries({ queryKey: keys.assistantModels });
    },
    [qc],
  );

  const run = useCallback(
    async (tag: string, fn: () => Promise<void>) => {
      setBusy(tag);
      try {
        await fn();
      } catch (e) {
        toast.error(errorMessage(e));
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  // A finished download leaves the forced model picker so calibration can start.
  useEffect(() => {
    if (progress?.kind === "download" && progress.phase === "done") setForceModel(false);
  }, [progress]);

  const calibrate = useCallback(
    async (modelId: string) => {
      setCalResult(null);
      setCalError(null);
      setBusy("calibrate");
      try {
        const res = await api.assistantCalibrate(modelId);
        setCalResult(res);
        await qc.invalidateQueries({ queryKey: keys.assistantStatus });
        qc.invalidateQueries({ queryKey: keys.assistantModels });
        if (res.supported) {
          downloadTarget.current = null;
          setPreferredModel(null);
          setForceModel(false);
          setLocal((l) => ({ ...l, justFinished: true }));
        }
      } catch (e) {
        setCalError(errorMessage(e));
      } finally {
        setBusy(null);
      }
    },
    [qc],
  );

  // Auto-start calibration inside the wizard once the chosen model is installed.
  const gen = status?.generatorModelId ?? null;
  useEffect(() => {
    if (step !== "calibrate" || !local.open || !gen || busy) return;
    if (status?.state === "calibrating") return;
    if (downloadTarget.current && downloadTarget.current !== gen) return;
    if (autoCalibrated.current === gen) return;
    autoCalibrated.current = gen;
    void calibrate(gen);
  }, [step, local.open, gen, busy, status?.state, calibrate]);

  // ---- actions ------------------------------------------------------------
  const closeWizard = () => {
    setLocal(INITIAL_WIZARD);
    setWizardRun(NO_RUN);
    setForceModel(false);
    setCalResult(null);
    setCalError(null);
  };

  const enable = () => {
    clearProgress();
    if (status?.setupComplete) {
      // Setup is still on disk: just switch back on (hardware is re-checked by the backend).
      void run("enable", async () => {
        setStatus(await api.assistantEnable());
        toast.success("Paper Intelligence is on");
      });
      return;
    }
    setWizardRun({ openedFromOff: true, replacedSetup: false });
    setLocal({ open: true, analyzed: false, ceilingSet: false, justFinished: false });
  };

  const rerunSetup = () => {
    qc.invalidateQueries({ queryKey: keys.deviceProfile });
    qc.invalidateQueries({ queryKey: ["ceilingProposal"] });
    autoCalibrated.current = null;
    clearProgress();
    setCalResult(null);
    setCalError(null);
    setForceModel(false);
    setWizardRun({ openedFromOff: false, replacedSetup: false });
    setLocal({ open: true, analyzed: false, ceilingSet: false, justFinished: false });
  };

  const cancelWizard = () => {
    if (wizardRun.openedFromOff) {
      // First-time setup: undo the enable that start_setup did, back to Off.
      void run("cancel", async () => {
        const wasEnabled = !!status?.enabled;
        closeWizard();
        if (wasEnabled) setStatus(await api.assistantDisable());
      });
      return;
    }
    // Re-run setup / choose a smaller model: never disable. start_setup only runs when the
    // user confirms the new ceiling; after that the old setup is gone, so say so.
    if (
      wizardRun.replacedSetup &&
      !window.confirm(
        "The new ceiling has already replaced your previous setup. If you cancel now, Paper Intelligence stays unfinished until you choose a model and calibrate it. Cancel anyway?",
      )
    ) {
      return;
    }
    closeWizard();
  };

  const startSetup = (proposal: CeilingProposal | undefined) =>
    run("setup", async () => {
      if (!proposal) throw new Error("The ceiling is still being calculated.");
      setStatus(await api.assistantStartSetup(proposal.ceiling));
      setLocal((l) => ({ ...l, ceilingSet: true }));
      setWizardRun((r) => ({ ...r, replacedSetup: !r.openedFromOff }));
      // Always offer the model choice next, even when a model is already installed.
      setForceModel(true);
    });

  const download = (modelId: string) =>
    run("download", async () => {
      downloadTarget.current = modelId;
      autoCalibrated.current = null;
      setCalResult(null);
      setCalError(null);
      await api.assistantDownloadModel(modelId);
      await qc.invalidateQueries({ queryKey: keys.assistantStatus });
    });

  const pause = (jobId: string | undefined) =>
    run("pause", async () => {
      if (!jobId) throw new Error("No download is running.");
      await api.assistantCancelJob(jobId);
    });

  const saveHfToken = async (token: string, restartActive?: { jobId: string; modelId: string | null }) => {
    const updated = await api.assistantSetHfToken(token);
    qc.setQueryData(keys.hfAuthStatus, updated);
    toast.success(
      updated.username
        ? `Connected Hugging Face (${updated.username})`
        : "Hugging Face token saved",
    );
    if (restartActive) {
      const targetId = restartActive.modelId ?? downloadTarget.current ?? status?.generatorModelId ?? null;
      await api.assistantCancelJob(restartActive.jobId);
      // Wait briefly for the cancelled job to flush its completed chunks before resuming.
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 150));
        const st = await api.assistantGetStatus().catch(() => null);
        if (st && !st.activeJob) break;
      }
      if (targetId) {
        await download(targetId);
      }
    }
  };

  const clearHfToken = async () => {
    const updated = await api.assistantClearHfToken();
    qc.setQueryData(keys.hfAuthStatus, updated);
    toast.info("Saved Hugging Face token removed");
  };

  const setCeiling = (proposal: CeilingProposal) =>
    run("ceiling", async () => {
      const s = await api.assistantSetCeiling(proposal.ceiling);
      setStatus(s);
      toast.success(`Ceiling set to ${modeLabel(proposal.ceiling.mode)}`);
    });

  const resetSafe = () =>
    run("reset", async () => {
      setStatus(await api.assistantResetSafeDefaults());
      toast.success("Ceiling reset to safe defaults");
    });

  const disable = () =>
    run("disable", async () => {
      setStatus(await api.assistantDisable());
      closeWizard();
      clearProgress();
      toast.info("Paper Intelligence is off. Downloaded files are kept.");
    });

  const removeData = (scope: "models" | "all") =>
    run("remove", async () => {
      setStatus(await api.assistantRemoveData(scope));
      setRemoveOpen(false);
      closeWizard();
      clearProgress();
      autoCalibrated.current = null;
      toast.success(scope === "all" ? "Paper Intelligence data removed" : "Downloaded models removed");
    });

  const chooseSmallerModel = () => {
    setWizardRun({ openedFromOff: false, replacedSetup: false });
    setLocal({ open: true, analyzed: true, ceilingSet: true, justFinished: false });
    setForceModel(true);
  };

  // ---- render -------------------------------------------------------------
  let body: ReactNode;
  if (statusQ.isLoading) {
    body = (
      <div className="flex items-center gap-2 py-2 text-muted">
        <Loader2 size={14} className="animate-spin" /> Checking Paper Intelligence…
      </div>
    );
  } else if (statusQ.error || !status || !step) {
    body = (
      <div className="flex items-center gap-2 text-danger">
        <AlertTriangle size={14} />
        {statusQ.error ? errorMessage(statusQ.error) : "Status unavailable"}
      </div>
    );
  } else if (step === "off") {
    body = <OffView onEnable={enable} />;
  } else if (step === "unsupported") {
    body = (
      <div className="space-y-3">
        <Note icon={<ShieldAlert size={14} className="text-muted" />}>{UNSUPPORTED_TEXT}</Note>
        {status.enabled && (
          <Button size="sm" variant="ghost" onClick={disable} disabled={!!busy}>
            <Power size={13} /> Disable
          </Button>
        )}
      </div>
    );
  } else if (step === "ready") {
    body = (
      <ReadyView
        status={status}
        modelName={modelsQ.data?.models.find((m) => m.id === status.generatorModelId)?.name}
        proposals={proposals}
        proposalsError={proposalsError}
        hfAuth={hfAuth}
        busy={busy}
        onSetCeiling={setCeiling}
        onReset={resetSafe}
        onRerun={rerunSetup}
        onDisable={disable}
        onRemove={() => setRemoveOpen(true)}
        onSaveHfToken={(t) => saveHfToken(t)}
        onClearHfToken={clearHfToken}
      />
    );
  } else if (step === "safeMode") {
    const reason = status.safeModeReason;
    body = (
      <div className="space-y-3">
        <Note icon={<ShieldAlert size={14} className="text-warn" />}>
          <span className="font-medium text-ink">Safe mode. </span>
          {reason ? SAFE_MODE_TEXT[reason] : "Paper Intelligence can't generate answers right now."}
        </Note>
        {reason === "modelExceedsCeiling" && status.ceiling && (
          <CeilingPicker
            proposals={proposals}
            value={status.ceiling.mode}
            busy={!!busy}
            onChange={(_, p) => setCeiling(p)}
            disabledReason={(m) =>
              modeAllowed(m, proposals, status.setupCeiling) ? null : ABOVE_MAX_TEXT
            }
          />
        )}
        <div className="flex flex-wrap gap-2">
          {(reason === "hardwareChanged" || reason === "deviceBelowMinimum") && (
            <Button size="sm" variant="primary" onClick={rerunSetup} disabled={!!busy}>
              <RefreshCw size={13} /> Re-run setup
            </Button>
          )}
          {(reason === "modelExceedsCeiling" || reason === "repeatedFailures") && (
            <Button size="sm" variant="primary" onClick={chooseSmallerModel} disabled={!!busy}>
              <Cpu size={13} /> Choose a smaller model
            </Button>
          )}
          {reason === "repeatedFailures" && (
            <Button size="sm" onClick={resetSafe} disabled={!!busy}>
              <RotateCcw size={13} /> Reset to safe defaults
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={disable} disabled={!!busy}>
            <Power size={13} /> Disable
          </Button>
          {status.diskUsedBytes > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setRemoveOpen(true)} disabled={!!busy}>
              <Trash2 size={13} /> Remove downloaded data
            </Button>
          )}
        </div>
      </div>
    );
  } else {
    body = (
      <WizardFrame
        step={step}
        onCancel={step === "done" || !local.open ? undefined : cancelWizard}
        onDisable={!local.open && step !== "done" ? disable : undefined}
        busy={!!busy}
      >
        {step === "analyze" && (
          <AnalyzeStep
            profile={profile}
            loading={profileQ.isLoading}
            error={profileQ.error ? errorMessage(profileQ.error) : null}
            onRetry={() => profileQ.refetch()}
            onContinue={() => setLocal((l) => ({ ...l, analyzed: true }))}
          />
        )}
        {step === "ceiling" && (
          <CeilingStep
            proposals={proposals}
            error={proposalsError ? errorMessage(proposalsError) : null}
            busy={busy === "setup"}
            onContinue={startSetup}
          />
        )}
        {step === "model" && (
          <ModelStep
            status={status}
            list={modelsQ.data}
            loading={modelsQ.isLoading}
            error={modelsQ.error ? errorMessage(modelsQ.error) : null}
            preferred={preferredModel ?? status.generatorModelId}
            progress={progress}
            hfAuth={hfAuth}
            busy={busy === "download"}
            onDownload={download}
            onSaveHfToken={(t) => saveHfToken(t)}
            onClearHfToken={clearHfToken}
          />
        )}
        {step === "download" && (
          <DownloadStep
            progress={progress?.kind === "download" ? progress : status.activeJob}
            bytesPerSec={bytesPerSec}
            hfAuth={hfAuth}
            resumeModelId={downloadTarget.current ?? status.generatorModelId}
            busy={busy === "pause"}
            onPause={pause}
            onSaveAndResume={(token, jobId, modelId) =>
              saveHfToken(token, { jobId, modelId })
            }
            onClearHfToken={clearHfToken}
          />
        )}
        {step === "calibrate" && (
          <CalibrateStep
            running={busy === "calibrate" || status.state === "calibrating"}
            result={calResult}
            error={calError}
            canStart={!!gen}
            onCalibrate={() => gen && calibrate(gen)}
            onPickSuggestion={(id) => {
              setPreferredModel(id);
              setCalResult(null);
              setForceModel(true);
            }}
            suggestionName={(id) => modelsQ.data?.models.find((m) => m.id === id)?.name ?? id}
          />
        )}
        {step === "done" && (
          <DoneStep
            tps={calResult?.calibration.tokensPerSecond ?? status.calibration?.tokensPerSecond ?? 0}
            onClose={() => {
              setLocal((l) => ({ ...l, justFinished: false, open: false }));
              setWizardRun(NO_RUN);
              setForceModel(false);
              clearProgress();
            }}
          />
        )}
      </WizardFrame>
    );
  }

  return (
    <section className="mb-8">
      <div className="mb-3 flex items-center gap-2">
        <BrainCircuit size={15} className="text-accent" />
        <h2 className="text-[13px] font-semibold">Paper Intelligence</h2>
        <span className="rounded bg-sunken px-1.5 py-px text-[10px] font-medium text-muted">
          Local · Free
        </span>
      </div>
      <div className="rounded-lg border border-line bg-sunken/50 p-3.5 text-[12.5px]">{body}</div>

      {status && (
        <Dialog
          open={removeOpen}
          onClose={() => setRemoveOpen(false)}
          title="Remove downloaded data?"
          width={440}
          footer={
            <>
              <Button size="sm" variant="ghost" onClick={() => setRemoveOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={() => removeData("models")} disabled={!!busy}>
                Remove models only
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => removeData("all")}
                disabled={!!busy}
              >
                {busy === "remove" ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                Remove everything
              </Button>
            </>
          }
        >
          <div className="space-y-2 text-[12.5px]">
            <p className="text-ink">
              This frees {formatBytes(status.diskUsedBytes)} on this computer.
            </p>
            <p className="text-muted">
              <span className="font-medium text-ink">Remove models only</span> deletes the
              downloaded models and runtime; your ceiling stays and setup will ask for a model
              again. <span className="font-medium text-ink">Remove everything</span> also resets
              Paper Intelligence to its first-run state. Your papers and drafts are not touched.
            </p>
          </div>
        </Dialog>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

function Note({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-[12.5px] text-muted">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <p>{children}</p>
    </div>
  );
}

function ErrorRow({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-md border border-danger/35 bg-danger/5 px-3 py-2 text-[12px] text-danger"
      role="alert"
    >
      <AlertTriangle size={14} className="shrink-0" />
      <span className="min-w-0 flex-1 break-words">{message}</span>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          <RefreshCw size={12} /> Retry
        </Button>
      )}
    </div>
  );
}

function OffView({ onEnable }: { onEnable: () => void }) {
  return (
    <div className="space-y-3">
      <p className="text-muted">
        Ask questions about a paper or your draft and get answers with exact quotes, or no answer
        when it isn't sure. Runs entirely on this computer; nothing is sent anywhere. Needs a
        one-time download (typically 1.5–9 GB depending on the model).
      </p>
      <Button size="sm" variant="primary" onClick={onEnable}>
        <Power size={13} /> Enable
      </Button>
    </div>
  );
}

function WizardFrame({
  step,
  onCancel,
  onDisable,
  busy,
  children,
}: {
  step: WizardStep;
  onCancel?: () => void;
  /** Interrupted setup (e.g. after a restart or a cancelled re-run): offer Disable instead of Cancel. */
  onDisable?: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  const idx = WIZARD_STEPS.findIndex((s) => s.step === step);
  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <ol className="flex flex-1 flex-wrap items-center gap-1" aria-label="Setup steps">
          {WIZARD_STEPS.map((s, i) => (
            <li
              key={s.step}
              aria-current={i === idx ? "step" : undefined}
              className={clsx(
                "rounded px-1.5 py-0.5 text-[10.5px]",
                i === idx
                  ? "bg-accent-soft font-semibold text-accent"
                  : i < idx
                    ? "text-ink/70"
                    : "text-muted/70",
              )}
            >
              {i + 1}. {s.label}
            </li>
          ))}
        </ol>
        {onCancel && (
          <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy} title="Cancel setup">
            <X size={12} /> Cancel
          </Button>
        )}
        {onDisable && (
          <Button size="sm" variant="ghost" onClick={onDisable} disabled={busy} title="Turn Paper Intelligence off">
            <Power size={12} /> Disable
          </Button>
        )}
      </div>
      {onDisable && (
        <p className="mb-3 text-[12px] text-muted">
          Setup isn't finished yet. Continue below to finish it, or disable Paper Intelligence.
        </p>
      )}
      {children}
    </div>
  );
}

function Spec({ label, value }: { label: string; value: ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="tabular-nums text-ink">{value}</dd>
    </>
  );
}

function AnalyzeStep({
  profile,
  loading,
  error,
  onRetry,
  onContinue,
}: {
  profile: DeviceProfile | undefined;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onContinue: () => void;
}) {
  if (loading || (!profile && !error)) {
    return (
      <div className="flex items-center gap-2 py-2 text-muted" role="status">
        <Loader2 size={14} className="animate-spin" /> Analyzing this computer…
      </div>
    );
  }
  if (error || !profile) return <ErrorRow message={error ?? "Analysis failed"} onRetry={onRetry} />;
  const gpu = profile.gpu;
  return (
    <div className="space-y-3">
      <p className="text-muted">
        Paper Intelligence sizes itself to this computer so it never overloads it.
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[12px]">
        <Spec
          label="Memory"
          value={`${formatGb(profile.totalRamGb)} total · ${formatGb(profile.availableRamGb)} available`}
        />
        <Spec
          label="Processor"
          value={`${profile.cpuBrand} · ${profile.physicalCores} cores (${profile.logicalCores} threads)${
            profile.arch === "x86_64" || profile.arch === "x86-64"
              ? profile.avx2
                ? " · AVX2"
                : " · no AVX2"
              : profile.arch === "aarch64"
                ? " · ARM64"
                : ""
          }`}
        />
        <Spec
          label="Graphics"
          value={`${GPU_LABEL[gpu.kind]}${gpu.name ? ` · ${gpu.name}` : ""}${
            gpu.vramGb != null ? ` · ${formatGb(gpu.vramGb)} VRAM` : ""
          }`}
        />
        <Spec label="Free disk" value={formatGb(profile.freeDiskGb)} />
        <Spec
          label="Power"
          value={
            profile.onBattery == null ? "No battery" : profile.onBattery ? "On battery" : "Plugged in"
          }
        />
      </dl>
      {profile.onBattery === true && (
        <p className="text-[11.5px] text-muted">
          Running on battery. Plugging in is recommended during downloads and speed calibration.
        </p>
      )}
      <Button size="sm" variant="primary" onClick={onContinue} autoFocus>
        Continue
      </Button>
    </div>
  );
}

function CeilingStep({
  proposals,
  error,
  busy,
  onContinue,
}: {
  proposals: Partial<Record<CeilingMode, CeilingProposal>>;
  error: string | null;
  busy: boolean;
  onContinue: (p: CeilingProposal | undefined) => void;
}) {
  const [mode, setMode] = useState<CeilingMode>("balanced");
  return (
    <div className="space-y-3">
      <p className="text-muted">
        Choose how much of this computer Paper Intelligence may use. This becomes the maximum; you
        can lower it later in Settings, but raising it needs a new setup.
      </p>
      {error ? (
        <ErrorRow message={error} />
      ) : (
        <CeilingPicker proposals={proposals} value={mode} onChange={(m) => setMode(m)} busy={busy} />
      )}
      <Button
        size="sm"
        variant="primary"
        disabled={busy || !proposals[mode]}
        onClick={() => onContinue(proposals[mode])}
      >
        {busy && <Loader2 size={13} className="animate-spin" />}
        Continue
      </Button>
    </div>
  );
}

function ModelStep({
  status,
  list,
  loading,
  error,
  preferred,
  progress,
  hfAuth,
  busy,
  onDownload,
  onSaveHfToken,
  onClearHfToken,
}: {
  status: AssistantStatus;
  list: ModelList | undefined;
  loading: boolean;
  error: string | null;
  preferred: string | null;
  progress: JobProgress | null;
  hfAuth: HfAuthStatus | undefined;
  busy: boolean;
  onDownload: (id: string) => void;
  onSaveHfToken: (token: string) => Promise<void>;
  onClearHfToken: () => Promise<void>;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  // Follow the preferred model when it changes; otherwise keep the user's pick across list
  // refreshes unless it disappeared or became unsupported.
  const lastPreferred = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!list) return;
    const stillOk = list.models.some(
      (m) => m.id === selected && m.role === "generator" && m.support.supported,
    );
    if (lastPreferred.current !== preferred || !stillOk) {
      lastPreferred.current = preferred;
      setSelected(initialModelId(list, preferred));
    }
  }, [list, preferred, selected]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-2 text-muted" role="status">
        <Loader2 size={14} className="animate-spin" /> Loading models…
      </div>
    );
  }
  if (error || !list) return <ErrorRow message={error ?? "Model list unavailable"} />;

  const gens = list.models.filter((m) => m.role === "generator");
  const anySupported = gens.some((m) => m.support.supported);
  // A paused/failed banner only makes sense while partial data can exist and the target
  // isn't installed yet (diskUsedBytes includes .part files).
  const interrupted =
    progress &&
    progress.kind === "download" &&
    (progress.phase === "cancelled" || progress.phase === "error") &&
    !status.activeJob &&
    (progress.phase === "error" || status.diskUsedBytes > 0) &&
    !(progress.targetId && status.installedModelIds.includes(progress.targetId))
      ? progress
      : null;
  const resumeId = interrupted?.targetId ?? selected;

  return (
    <div className="space-y-3">
      {interrupted && (
        interrupted.phase === "error" ? (
          <ErrorRow
            message={`Download failed: ${interrupted.error ?? "unknown error"}`}
            onRetry={resumeId ? () => onDownload(resumeId) : undefined}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-panel px-3 py-2 text-[12px]">
            <Pause size={13} className="text-muted" />
            <span className="flex-1 tabular-nums text-ink">
              Download paused at {formatBytes(interrupted.doneBytes)} of{" "}
              {formatBytes(interrupted.totalBytes)}.
            </span>
            <Button
              size="sm"
              variant="primary"
              disabled={busy || !resumeId}
              onClick={() => resumeId && onDownload(resumeId)}
            >
              <Play size={12} /> Resume
            </Button>
          </div>
        )
      )}

      {!anySupported ? (
        <Note icon={<ShieldAlert size={14} className="text-warn" />}>
          This computer is below the minimum for local answers with the current ceiling. Paper
          Intelligence can run in safe mode: search and exact quotes only, no generated answers.
          {status.setupCeiling && status.setupCeiling.mode !== "performance"
            ? " A higher ceiling (re-run setup) may make a model available."
            : ""}
        </Note>
      ) : (
        <p className="text-muted">
          Pick the model that answers your questions. Larger models answer better but need more
          memory and are slower. All figures are estimates until calibration measures this computer.
        </p>
      )}

      <ModelPicker
        list={list}
        selectedId={selected}
        onSelect={setSelected}
        onDownload={onDownload}
        busy={busy}
      />

      <HfTokenBar
        hfAuth={hfAuth}
        autoExpand={
          !!interrupted?.error &&
          (interrupted.error.toLowerCase().includes("429") ||
            interrupted.error.toLowerCase().includes("rate-limit") ||
            interrupted.error.toLowerCase().includes("token"))
        }
        onSave={onSaveHfToken}
        onClear={onClearHfToken}
      />
    </div>
  );
}

const SLOW_SPEED_THRESHOLD_BPS = 2_000_000; // < 2 MB/s

function DownloadStep({
  progress,
  bytesPerSec,
  hfAuth,
  resumeModelId,
  busy,
  onPause,
  onSaveAndResume,
  onClearHfToken,
}: {
  progress: JobProgress | null;
  bytesPerSec: number;
  hfAuth: HfAuthStatus | undefined;
  resumeModelId: string | null;
  busy: boolean;
  onPause: (jobId: string | undefined) => void;
  onSaveAndResume: (token: string, jobId: string, modelId: string | null) => Promise<void>;
  onClearHfToken: () => Promise<void>;
}) {
  const pct = progress ? progressPercent(progress) : 0;
  const eta = progress ? formatEta(progress.doneBytes, progress.totalBytes, bytesPerSec) : null;
  const [slowDetected, setSlowDetected] = useState(false);
  const slowSinceRef = useRef<number | null>(null);

  // Detect sustained slow unauthenticated downloads (< 2 MB/s for 5+ seconds) so we can
  // proactively offer the user's own Hugging Face token to bypass anonymous throttling.
  useEffect(() => {
    if (hfAuth?.connected || !(bytesPerSec > 0)) {
      slowSinceRef.current = null;
      return;
    }
    if (bytesPerSec < SLOW_SPEED_THRESHOLD_BPS) {
      const now = Date.now();
      if (slowSinceRef.current == null) slowSinceRef.current = now;
      else if (now - slowSinceRef.current >= 5000) setSlowDetected(true);
    } else {
      slowSinceRef.current = null;
    }
  }, [bytesPerSec, hfAuth?.connected]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <span className="min-w-0 truncate text-ink">
          {progress?.label || "Starting download…"}
        </span>
        <span className="shrink-0 tabular-nums text-muted">{pct}%</span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-line"
        role="progressbar"
        aria-label="Download progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] tabular-nums text-muted">
        <span>
          {progress
            ? `${formatBytes(progress.doneBytes)} / ${formatBytes(progress.totalBytes)}`
            : "Preparing…"}
          {bytesPerSec > 0 && ` · ${formatBytes(bytesPerSec)}/s`}
        </span>
        <span aria-live="polite">{eta ? `${eta} left` : ""}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => onPause(progress?.jobId)} disabled={busy || !progress}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Pause size={13} />}
          Pause
        </Button>
        <span className="text-[11px] text-muted">
          Multi-stream parallel download · verified with SHA-256 · safe to pause &amp; resume.
        </span>
      </div>
      <HfTokenBar
        hfAuth={hfAuth}
        slowHint={slowDetected && !hfAuth?.connected}
        autoExpand={slowDetected && !hfAuth?.connected}
        submitLabel={progress?.jobId ? "Save & resume faster" : "Save token"}
        onSave={async (token) => {
          if (progress?.jobId) {
            await onSaveAndResume(token, progress.jobId, resumeModelId ?? progress.targetId);
          }
        }}
        onClear={onClearHfToken}
      />
    </div>
  );
}

function HfTokenBar({
  hfAuth,
  slowHint = false,
  autoExpand = false,
  submitLabel = "Save token",
  onSave,
  onClear,
}: {
  hfAuth: HfAuthStatus | undefined;
  slowHint?: boolean;
  autoExpand?: boolean;
  submitLabel?: string;
  onSave: (token: string) => Promise<void>;
  onClear: () => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(autoExpand);
  const [token, setToken] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (autoExpand) setExpanded(true);
  }, [autoExpand]);

  const handleSave = async () => {
    if (!token.trim()) return;
    setSaving(true);
    try {
      await onSave(token);
      setToken("");
      setExpanded(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setSaving(true);
    try {
      await onClear();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (hfAuth?.connected && !expanded) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line/70 bg-panel/60 px-2.5 py-1.5 text-[11.5px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <Zap size={12} className="text-ok" />
          {hfAuth.source === "saved" ? (
            <>
              Hugging Face connected
              {hfAuth.username ? ` (${hfAuth.username})` : ""} · faster authenticated downloads
            </>
          ) : (
            <>Using your system Hugging Face login · faster authenticated downloads</>
          )}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="text-accent hover:underline"
            onClick={() => setExpanded(true)}
          >
            Change
          </button>
          {hfAuth.source === "saved" && (
            <button
              type="button"
              className="text-muted hover:text-danger"
              disabled={saving}
              onClick={() => void handleClear()}
            >
              Remove
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!expanded) {
    return (
      <div className="flex items-center justify-between gap-2 text-[11.5px] text-muted">
        <button
          type="button"
          className="inline-flex items-center gap-1 text-accent hover:underline"
          onClick={() => setExpanded(true)}
        >
          <KeyRound size={12} /> Speed up downloads with your own Hugging Face token (optional)
        </button>
      </div>
    );
  }

  return (
    <div
      className={clsx(
        "space-y-2 rounded-md border p-2.5 text-[12px]",
        slowHint ? "border-warn/40 bg-warn/5" : "border-line bg-panel/70",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 font-medium text-ink">
            <KeyRound size={13} className={slowHint ? "text-warn" : "text-accent"} />
            {slowHint
              ? "Download running slowly? Authenticate with your own Hugging Face token"
              : "Hugging Face Read token (optional)"}
          </div>
          <p className="text-[11px] text-muted">
            Hugging Face throttles anonymous downloads. Paste your own free Read token — stored
            privately on this computer only (or log in via <code className="font-mono">HF_TOKEN</code> /{" "}
            <code className="font-mono">huggingface-cli login</code>).
          </p>
        </div>
        <button
          type="button"
          className="rounded p-0.5 text-muted hover:text-ink"
          onClick={() => setExpanded(false)}
          aria-label="Close token input"
        >
          <X size={13} />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void handleSave();
            }
          }}
          placeholder="hf_…"
          className="h-7 min-w-[200px] flex-1 font-mono text-[12px]"
          disabled={saving}
        />
        <Button
          size="sm"
          variant="primary"
          disabled={saving || !token.trim()}
          onClick={() => void handleSave()}
        >
          {saving && <Loader2 size={12} className="animate-spin" />}
          {submitLabel}
        </Button>
        <button
          type="button"
          className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
          onClick={() => void openUrl("https://huggingface.co/settings/tokens")}
        >
          Get free token <ExternalLink size={11} />
        </button>
      </div>
    </div>
  );
}

function CalibrateStep({
  running,
  result,
  error,
  canStart,
  onCalibrate,
  onPickSuggestion,
  suggestionName,
}: {
  running: boolean;
  result: CalibrationResult | null;
  error: string | null;
  canStart: boolean;
  onCalibrate: () => void;
  onPickSuggestion: (id: string) => void;
  suggestionName: (id: string) => string;
}) {
  if (running) {
    return (
      <div className="flex items-center gap-2 py-2 text-muted" role="status" aria-live="polite">
        <Loader2 size={14} className="animate-spin" />
        Measuring speed on this computer… This takes up to a minute.
      </div>
    );
  }
  if (result && !result.supported) {
    return (
      <div className="space-y-3">
        <Note icon={<AlertTriangle size={14} className="text-warn" />}>
          {result.message}
          {result.calibration.tokensPerSecond > 0 &&
            ` (measured ${formatTps(result.calibration.tokensPerSecond)}, peak ${formatGb(result.calibration.peakRamGb)} RAM)`}
        </Note>
        <div className="flex flex-wrap gap-2">
          {result.suggestion && (
            <Button size="sm" variant="primary" onClick={() => onPickSuggestion(result.suggestion!)}>
              <Cpu size={13} /> Use {suggestionName(result.suggestion)} instead
            </Button>
          )}
          <Button size="sm" onClick={onCalibrate} disabled={!canStart}>
            <RefreshCw size={13} /> Calibrate again
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {error ? (
        <ErrorRow message={`Calibration failed: ${error}`} onRetry={canStart ? onCalibrate : undefined} />
      ) : (
        <>
          <p className="text-muted">
            A short test measures how fast the model answers within your ceiling.
          </p>
          <Button size="sm" variant="primary" onClick={onCalibrate} disabled={!canStart}>
            <Play size={13} /> Calibrate
          </Button>
        </>
      )}
    </div>
  );
}

function DoneStep({ tps, onClose }: { tps: number; onClose: () => void }) {
  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2">
        <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-ok" />
        <div>
          <div className="font-medium text-ink">
            Measured speed: <span className="tabular-nums">{formatTps(tps)}</span>
          </div>
          <p className="mt-0.5 text-muted">
            Paper Intelligence is ready. Open a paper and use the Ask tab (coming in the next
            update).
          </p>
        </div>
      </div>
      <Button size="sm" variant="primary" onClick={onClose} autoFocus>
        Close
      </Button>
    </div>
  );
}

function ReadyView({
  status,
  modelName,
  proposals,
  proposalsError,
  hfAuth,
  busy,
  onSetCeiling,
  onReset,
  onRerun,
  onDisable,
  onRemove,
  onSaveHfToken,
  onClearHfToken,
}: {
  status: AssistantStatus;
  modelName: string | undefined;
  proposals: Partial<Record<CeilingMode, CeilingProposal>>;
  proposalsError: unknown;
  hfAuth: HfAuthStatus | undefined;
  busy: string | null;
  onSetCeiling: (p: CeilingProposal) => void;
  onReset: () => void;
  onRerun: () => void;
  onDisable: () => void;
  onRemove: () => void;
  onSaveHfToken: (token: string) => Promise<void>;
  onClearHfToken: () => Promise<void>;
}) {
  const cal = status.calibration;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CheckCircle2 size={15} className="text-ok" />
          <span className="font-medium text-ink">
            {modelName ?? status.generatorModelId ?? "Local model"}
          </span>
          <span className="rounded bg-ok/15 px-1.5 py-0.5 text-[11px] font-medium text-ok">Ready</span>
        </div>
        {cal && (
          <span className="text-[12px] tabular-nums text-muted">
            Measured {formatTps(cal.tokensPerSecond)}
          </span>
        )}
      </div>

      <div>
        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted">
            Resource ceiling
          </span>
          {status.ceiling && (
            <span className="text-[11.5px] tabular-nums text-muted">
              {ceilingSummary(status.ceiling)}
            </span>
          )}
        </div>
        {proposalsError ? (
          <ErrorRow message={errorMessage(proposalsError)} />
        ) : (
          <CeilingPicker
            proposals={proposals}
            value={status.ceiling?.mode ?? status.mode}
            busy={!!busy}
            onChange={(_, p) => onSetCeiling(p)}
            disabledReason={(m) =>
              modeAllowed(m, proposals, status.setupCeiling) ? null : ABOVE_MAX_TEXT
            }
          />
        )}
        {status.setupCeiling && (
          <p className="mt-1.5 text-[11px] text-muted">
            Setup maximum: {ceilingSummary(status.setupCeiling)}. You can lower the ceiling here;
            raising it above the maximum needs a new setup.
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onReset} disabled={!!busy}>
          {busy === "reset" ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
          Reset to safe defaults
        </Button>
        <Button size="sm" onClick={onRerun} disabled={!!busy}>
          <RefreshCw size={13} /> Re-run setup
        </Button>
        <Button size="sm" variant="ghost" onClick={onDisable} disabled={!!busy}>
          <Power size={13} /> Disable
        </Button>
        <Button size="sm" variant="ghost" onClick={onRemove} disabled={!!busy}>
          <Trash2 size={13} /> Remove downloaded data
          {status.diskUsedBytes > 0 && (
            <span className="tabular-nums">({formatBytes(status.diskUsedBytes)})</span>
          )}
        </Button>
      </div>

      <HfTokenBar hfAuth={hfAuth} onSave={onSaveHfToken} onClear={onClearHfToken} />

      <CloudAnswersComingSoonRow />
    </div>
  );
}
