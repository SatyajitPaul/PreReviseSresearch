// M10 Paper Intelligence — pure helpers for the setup wizard and Settings section (contract §16.3).
// No React, no IPC: everything here is unit-tested in setup.test.ts.
import type {
  AssistantStatus,
  Ceiling,
  CeilingMode,
  CeilingProposal,
  DeviceClass,
  JobProgress,
  QualityEstimate,
} from "@/lib/types";

export type WizardStep =
  | "unsupported" // platform has no runtime
  | "off" // not enabled, wizard closed
  | "analyze" // device analysis
  | "ceiling" // choose Eco / Balanced / Performance
  | "model" // model picker
  | "download"
  | "calibrate"
  | "done" // finished in this session
  | "ready" // setup complete, wizard closed
  | "safeMode";

/** UI-only wizard progress for the current run (reset by Enable / Re-run setup). */
export interface WizardLocal {
  /** User pressed Enable or Re-run setup. */
  open: boolean;
  /** Device analysis was shown and the user continued. */
  analyzed: boolean;
  /** assistant_start_setup succeeded in this run. */
  ceilingSet: boolean;
  /** Calibration succeeded in this run; show "done" until dismissed. */
  justFinished: boolean;
}

export const INITIAL_WIZARD: WizardLocal = {
  open: false,
  analyzed: false,
  ceilingSet: false,
  justFinished: false,
};

/** Which step to render. First matching rule wins. */
export function wizardStepFor(
  status: AssistantStatus,
  local: WizardLocal,
  deviceClass: DeviceClass | null,
): WizardStep {
  if (deviceClass === "unsupported") return "unsupported";
  if (status.state === "downloading") return "download";
  if (status.state === "calibrating") return "calibrate";
  if (local.justFinished) return "done";
  if (!status.enabled) {
    if (!local.open) return "off";
    return local.analyzed ? "ceiling" : "analyze";
  }
  if (!local.open) {
    if (status.state === "safeMode") return "safeMode";
    if (status.setupComplete) return "ready";
    // Enabled, setup interrupted (e.g. app restarted): continue where it stopped.
    if (!status.setupCeiling) return "ceiling";
  } else {
    if (!local.analyzed) return "analyze";
    if (!local.ceilingSet) return "ceiling";
  }
  const gen = status.generatorModelId;
  if (!gen || !status.installedModelIds.includes(gen)) return "model";
  if (!status.calibration || status.calibration.modelId !== gen || !status.setupComplete) return "calibrate";
  return local.open ? "done" : "ready";
}

/** 0.5 → "0.5 GB", 6 → "6 GB", 3.25 → "3.3 GB". Negative or NaN → "0 GB". */
export function formatGb(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 GB";
  const r = Math.round(n * 10) / 10;
  return `${Number.isInteger(r) ? r.toFixed(0) : r.toFixed(1)} GB`;
}

/** Bytes → "146 MB" below 1 GB (decimal units, whole MB), else formatGb(bytes / 1e9). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes < 1e9) return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
  return formatGb(bytes / 1e9);
}

/** 23.456 → "23 tok/s"; below 10 one decimal ("4.5 tok/s"); invalid → "–". */
export function formatTps(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "–";
  return n < 10 ? `${(Math.round(n * 10) / 10).toFixed(1)} tok/s` : `${Math.round(n)} tok/s`;
}

/** Remaining time as "about 3 min" / "about 45 s" / "about 1 h 5 min"; null when unknown (speed <= 0 or total <= 0). */
export function formatEta(doneBytes: number, totalBytes: number, bytesPerSec: number): string | null {
  if (!(bytesPerSec > 0) || !(totalBytes > 0)) return null;
  const secs = Math.max(0, Math.ceil((totalBytes - Math.min(doneBytes, totalBytes)) / bytesPerSec));
  if (secs < 60) return `about ${secs} s`;
  const mins = Math.round(secs / 60);
  if (mins < 60) return `about ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `about ${h} h` : `about ${h} h ${m} min`;
}

/** Integer 0..100; 0 when totalBytes is 0; clamped. */
export function progressPercent(p: Pick<JobProgress, "doneBytes" | "totalBytes">): number {
  if (!(p.totalBytes > 0)) return 0;
  return Math.max(0, Math.min(100, Math.floor((p.doneBytes / p.totalBytes) * 100)));
}

const LABELS: Record<QualityEstimate["label"], string> = {
  basic: "Basic",
  good: "Good",
  better: "Better",
  best: "Best",
};

/** "Good · estimate" for benchmark basis, "Good · estimate (size only)" for size-only. */
export function qualityText(q: QualityEstimate): string {
  return `${LABELS[q.label]} · estimate${q.basis === "sizeOnly" ? " (size only)" : ""}`;
}

/**
 * Whether a mode may be selected in Settings after setup (lower-only, contract §5):
 * true when the mode's proposed ceiling is within `setupCeiling` in every field
 * (ram, threads, disk numerically; gpu may only be true if setupCeiling.gpu).
 * Before setup (setupCeiling null) every mode with a proposal is allowed.
 */
export function modeAllowed(
  mode: CeilingMode,
  proposals: Partial<Record<CeilingMode, CeilingProposal>>,
  setupCeiling: Ceiling | null,
): boolean {
  const p = proposals[mode];
  if (!p) return false;
  if (!setupCeiling) return true;
  const c = p.ceiling;
  return (
    c.ramGb <= setupCeiling.ramGb &&
    c.threads <= setupCeiling.threads &&
    c.diskGb <= setupCeiling.diskGb &&
    (!c.gpu || setupCeiling.gpu)
  );
}

/** "6 GB RAM · 4 threads · GPU · 8 GB disk" (or "CPU only" when gpu is false). */
export function ceilingSummary(c: Ceiling): string {
  const threads = `${c.threads} thread${c.threads === 1 ? "" : "s"}`;
  return `${formatGb(c.ramGb)} RAM · ${threads} · ${c.gpu ? "GPU" : "CPU only"} · ${formatGb(c.diskGb)} disk`;
}
