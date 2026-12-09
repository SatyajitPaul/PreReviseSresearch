import { describe, expect, it } from "vitest";
import type { AssistantStatus, Calibration, Ceiling, CeilingMode, CeilingProposal, QualityEstimate } from "@/lib/types";
import {
  INITIAL_WIZARD,
  ceilingSummary,
  formatBytes,
  formatEta,
  formatGb,
  formatTps,
  modeAllowed,
  progressPercent,
  qualityText,
  wizardStepFor,
  type WizardLocal,
} from "./setup";

const GEN = "qwen3-4b-q4km";

function ceiling(over: Partial<Ceiling> = {}): Ceiling {
  return { ramGb: 6, threads: 4, gpu: true, diskGb: 8, mode: "balanced", ...over };
}

function calibration(modelId = GEN): Calibration {
  return {
    modelId,
    tokensPerSecond: 25,
    promptTokensPerSecond: 300,
    peakRamGb: 3,
    plan: { ctxSize: 4096, threads: 4, gpuLayers: 999, batchSize: 512, parallel: 1 },
    measuredAt: "2026-12-09T00:00:00Z",
  };
}

function status(over: Partial<AssistantStatus> = {}): AssistantStatus {
  return {
    enabled: false,
    setupComplete: false,
    state: "off",
    safeModeReason: null,
    mode: "balanced",
    ceiling: null,
    setupCeiling: null,
    generatorModelId: null,
    embedderModelId: null,
    runtimeInstalled: false,
    installedModelIds: [],
    calibration: null,
    activeJob: null,
    catalogVersion: "2026.12.09-1",
    policyVersion: "pi-policy-1",
    diskUsedBytes: 0,
    platformSupported: true,
    ...over,
  };
}

function local(over: Partial<WizardLocal> = {}): WizardLocal {
  return { ...INITIAL_WIZARD, ...over };
}

/** Enabled, setup ceiling chosen, generator installed and calibrated. */
function readyStatus(over: Partial<AssistantStatus> = {}): AssistantStatus {
  return status({
    enabled: true,
    setupComplete: true,
    state: "ready",
    ceiling: ceiling(),
    setupCeiling: ceiling(),
    generatorModelId: GEN,
    embedderModelId: "nomic-embed-text-v1.5-q8",
    runtimeInstalled: true,
    installedModelIds: [GEN, "nomic-embed-text-v1.5-q8"],
    calibration: calibration(),
    ...over,
  });
}

describe("INITIAL_WIZARD", () => {
  it("starts closed with nothing done", () => {
    expect(INITIAL_WIZARD).toEqual({ open: false, analyzed: false, ceilingSet: false, justFinished: false });
  });
});

describe("wizardStepFor", () => {
  it("unsupported device wins over everything", () => {
    expect(wizardStepFor(readyStatus(), local({ open: true }), "unsupported")).toBe("unsupported");
    expect(wizardStepFor(status({ state: "downloading", enabled: true }), local(), "unsupported")).toBe("unsupported");
  });

  it("off when disabled and the wizard is closed (device class unknown or supported)", () => {
    expect(wizardStepFor(status(), local(), null)).toBe("off");
    expect(wizardStepFor(status(), local(), "appleSilicon")).toBe("off");
  });

  it("disabled + open: analyze first, then ceiling", () => {
    expect(wizardStepFor(status(), local({ open: true }), "appleSilicon")).toBe("analyze");
    expect(wizardStepFor(status(), local({ open: true }), "macIntel")).toBe("analyze");
    expect(wizardStepFor(status(), local({ open: true }), "linuxGpu")).toBe("analyze");
    expect(wizardStepFor(status(), local({ open: true, analyzed: true }), "windowsCpu")).toBe("ceiling");
    expect(wizardStepFor(status(), local({ open: true, analyzed: true }), "linuxCpu")).toBe("ceiling");
  });

  it("downloading / calibrating states take priority over local flags", () => {
    const s = status({ enabled: true, state: "downloading" });
    expect(wizardStepFor(s, local(), "appleSilicon")).toBe("download");
    expect(wizardStepFor(s, local({ justFinished: true }), "appleSilicon")).toBe("download");
    const c = status({ enabled: true, state: "calibrating" });
    expect(wizardStepFor(c, local({ open: true }), "windowsGpu")).toBe("calibrate");
  });

  it("justFinished shows done until dismissed, even if not enabled", () => {
    expect(wizardStepFor(readyStatus(), local({ open: true, justFinished: true }), "appleSilicon")).toBe("done");
    expect(wizardStepFor(status(), local({ justFinished: true }), "appleSilicon")).toBe("done");
  });

  it("closed + enabled: safeMode, then ready", () => {
    expect(
      wizardStepFor(readyStatus({ state: "safeMode", safeModeReason: "hardwareChanged" }), local(), "appleSilicon"),
    ).toBe("safeMode");
    expect(wizardStepFor(readyStatus(), local(), "appleSilicon")).toBe("ready");
  });

  it("safeMode beats setupComplete=false when closed", () => {
    expect(
      wizardStepFor(status({ enabled: true, state: "safeMode", safeModeReason: "deviceBelowMinimum" }), local(), null),
    ).toBe("safeMode");
  });

  describe("interrupted setup (enabled, wizard closed, app restarted)", () => {
    it("no setup ceiling yet → ceiling", () => {
      expect(wizardStepFor(status({ enabled: true, state: "needsSetup" }), local(), "appleSilicon")).toBe("ceiling");
    });
    it("ceiling chosen, no generator → model", () => {
      const s = status({ enabled: true, state: "needsSetup", setupCeiling: ceiling(), ceiling: ceiling() });
      expect(wizardStepFor(s, local(), "appleSilicon")).toBe("model");
    });
    it("generator chosen but not installed → model", () => {
      const s = status({
        enabled: true,
        state: "needsSetup",
        setupCeiling: ceiling(),
        generatorModelId: GEN,
        installedModelIds: ["nomic-embed-text-v1.5-q8"],
      });
      expect(wizardStepFor(s, local(), "appleSilicon")).toBe("model");
    });
    it("generator installed, not calibrated → calibrate", () => {
      const s = status({
        enabled: true,
        state: "needsSetup",
        setupCeiling: ceiling(),
        generatorModelId: GEN,
        installedModelIds: [GEN],
      });
      expect(wizardStepFor(s, local(), "appleSilicon")).toBe("calibrate");
    });
    it("calibration for a different model → calibrate", () => {
      const s = status({
        enabled: true,
        state: "needsSetup",
        setupCeiling: ceiling(),
        generatorModelId: GEN,
        installedModelIds: [GEN],
        calibration: calibration("qwen3-1.7b-q8"),
      });
      expect(wizardStepFor(s, local(), "appleSilicon")).toBe("calibrate");
    });
    it("calibrated but setupComplete false → calibrate", () => {
      const s = status({
        enabled: true,
        state: "needsSetup",
        setupCeiling: ceiling(),
        generatorModelId: GEN,
        installedModelIds: [GEN],
        calibration: calibration(),
      });
      expect(wizardStepFor(s, local(), "appleSilicon")).toBe("calibrate");
    });
  });

  describe("re-run setup (enabled, wizard open)", () => {
    it("starts at analyze even when ready", () => {
      expect(wizardStepFor(readyStatus(), local({ open: true }), "appleSilicon")).toBe("analyze");
    });
    it("analyzed → ceiling even though a setup ceiling exists", () => {
      expect(wizardStepFor(readyStatus(), local({ open: true, analyzed: true }), "appleSilicon")).toBe("ceiling");
    });
    it("open wizard ignores safeMode and shows its own steps", () => {
      const s = readyStatus({ state: "safeMode", safeModeReason: "hardwareChanged" });
      expect(wizardStepFor(s, local({ open: true }), "appleSilicon")).toBe("analyze");
    });
    it("ceiling set and everything installed + calibrated → done", () => {
      expect(
        wizardStepFor(readyStatus(), local({ open: true, analyzed: true, ceilingSet: true }), "appleSilicon"),
      ).toBe("done");
    });
    it("ceiling set, no generator → model", () => {
      const s = status({ enabled: true, state: "needsSetup", setupCeiling: ceiling() });
      expect(wizardStepFor(s, local({ open: true, analyzed: true, ceilingSet: true }), "windowsGpu")).toBe("model");
    });
    it("ceiling set, installed, needs calibration → calibrate", () => {
      const s = readyStatus({ setupComplete: false, state: "needsSetup", calibration: null });
      expect(wizardStepFor(s, local({ open: true, analyzed: true, ceilingSet: true }), "windowsCpu")).toBe(
        "calibrate",
      );
    });
  });
});

describe("formatGb", () => {
  it.each([
    [0.5, "0.5 GB"],
    [6, "6 GB"],
    [3.25, "3.3 GB"],
    [3.04, "3 GB"],
    [5.96, "6 GB"],
    [12.5, "12.5 GB"],
    [1024, "1024 GB"],
  ])("%s → %s", (n, s) => {
    expect(formatGb(n)).toBe(s);
  });
  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])("%s → 0 GB", (n) => {
    expect(formatGb(n)).toBe("0 GB");
  });
});

describe("formatBytes", () => {
  it("whole decimal MB below 1 GB", () => {
    expect(formatBytes(146_146_432)).toBe("146 MB");
    expect(formatBytes(17_239_878)).toBe("17 MB");
    expect(formatBytes(999_999_999)).toBe("1000 MB");
  });
  it("at least 1 MB for tiny positive values", () => {
    expect(formatBytes(1)).toBe("1 MB");
    expect(formatBytes(400_000)).toBe("1 MB");
  });
  it("GB at and above 1e9", () => {
    expect(formatBytes(1e9)).toBe("1 GB");
    expect(formatBytes(2_497_280_256)).toBe("2.5 GB");
    expect(formatBytes(5_027_783_488)).toBe("5 GB");
  });
  it("invalid → 0 MB", () => {
    expect(formatBytes(0)).toBe("0 MB");
    expect(formatBytes(-5)).toBe("0 MB");
    expect(formatBytes(Number.NaN)).toBe("0 MB");
  });
});

describe("formatTps", () => {
  it("rounds to integer at 10 and above", () => {
    expect(formatTps(23.456)).toBe("23 tok/s");
    expect(formatTps(10)).toBe("10 tok/s");
    expect(formatTps(99.5)).toBe("100 tok/s");
  });
  it("one decimal below 10", () => {
    expect(formatTps(4.5)).toBe("4.5 tok/s");
    expect(formatTps(2)).toBe("2.0 tok/s");
    expect(formatTps(9.94)).toBe("9.9 tok/s");
    expect(formatTps(0.04)).toBe("0.0 tok/s");
  });
  it("invalid → dash", () => {
    expect(formatTps(0)).toBe("–");
    expect(formatTps(-3)).toBe("–");
    expect(formatTps(Number.NaN)).toBe("–");
    expect(formatTps(Number.POSITIVE_INFINITY)).toBe("–");
  });
});

describe("formatEta", () => {
  it("null when speed or total unknown", () => {
    expect(formatEta(0, 100, 0)).toBeNull();
    expect(formatEta(0, 100, -1)).toBeNull();
    expect(formatEta(0, 100, Number.NaN)).toBeNull();
    expect(formatEta(0, 0, 10)).toBeNull();
    expect(formatEta(0, -1, 10)).toBeNull();
  });
  it("seconds below a minute (ceil)", () => {
    expect(formatEta(0, 45, 1)).toBe("about 45 s");
    expect(formatEta(0, 10, 3)).toBe("about 4 s");
    expect(formatEta(0, 59, 1)).toBe("about 59 s");
  });
  it("0 s when done (and done > total is clamped)", () => {
    expect(formatEta(100, 100, 5)).toBe("about 0 s");
    expect(formatEta(150, 100, 5)).toBe("about 0 s");
  });
  it("minutes", () => {
    expect(formatEta(0, 60, 1)).toBe("about 1 min");
    expect(formatEta(0, 180, 1)).toBe("about 3 min");
    expect(formatEta(0, 89, 1)).toBe("about 1 min");
    expect(formatEta(0, 90, 1)).toBe("about 2 min");
  });
  it("hours", () => {
    expect(formatEta(0, 3600, 1)).toBe("about 1 h");
    expect(formatEta(0, 3900, 1)).toBe("about 1 h 5 min");
    expect(formatEta(0, 3570, 1)).toBe("about 1 h"); // 59.5 min rounds to 60
    expect(formatEta(0, 7200 + 60 * 59, 1)).toBe("about 2 h 59 min");
  });
  it("uses remaining bytes, not total", () => {
    expect(formatEta(1_000_000_000, 1_000_000_000 + 30_000_000, 1_000_000)).toBe("about 30 s");
  });
});

describe("progressPercent", () => {
  it("0 when total is 0 or invalid", () => {
    expect(progressPercent({ doneBytes: 0, totalBytes: 0 })).toBe(0);
    expect(progressPercent({ doneBytes: 50, totalBytes: 0 })).toBe(0);
    expect(progressPercent({ doneBytes: 50, totalBytes: -10 })).toBe(0);
  });
  it("floors to an integer", () => {
    expect(progressPercent({ doneBytes: 1, totalBytes: 3 })).toBe(33);
    expect(progressPercent({ doneBytes: 999, totalBytes: 1000 })).toBe(99);
    expect(progressPercent({ doneBytes: 1000, totalBytes: 1000 })).toBe(100);
  });
  it("clamps to 0..100", () => {
    expect(progressPercent({ doneBytes: 2000, totalBytes: 1000 })).toBe(100);
    expect(progressPercent({ doneBytes: -5, totalBytes: 1000 })).toBe(0);
  });
  it("handles multi-GB byte counts", () => {
    expect(progressPercent({ doneBytes: 2_497_280_256, totalBytes: 5_027_783_488 })).toBe(49);
  });
});

describe("qualityText", () => {
  const q = (label: QualityEstimate["label"], basis: QualityEstimate["basis"]): QualityEstimate => ({
    label,
    basis,
    paramsB: 4,
    quant: "Q4_K_M",
    sources: [],
  });
  it("benchmark basis", () => {
    expect(qualityText(q("good", "benchmarks"))).toBe("Good · estimate");
    expect(qualityText(q("best", "benchmarks"))).toBe("Best · estimate");
  });
  it("size-only basis is marked", () => {
    expect(qualityText(q("basic", "sizeOnly"))).toBe("Basic · estimate (size only)");
    expect(qualityText(q("better", "sizeOnly"))).toBe("Better · estimate (size only)");
  });
});

describe("modeAllowed", () => {
  const prop = (c: Partial<Ceiling>): CeilingProposal => ({
    ceiling: ceiling(c),
    reserveGb: 4,
    isMaximum: c.mode === "performance",
    warning: null,
  });
  const proposals: Partial<Record<CeilingMode, CeilingProposal>> = {
    eco: prop({ ramGb: 4.5, threads: 2, gpu: false, diskGb: 4, mode: "eco" }),
    balanced: prop({ ramGb: 7.5, threads: 4, gpu: true, diskGb: 8, mode: "balanced" }),
    performance: prop({ ramGb: 12, threads: 7, gpu: true, diskGb: 20, mode: "performance" }),
  };

  it("before setup every mode with a proposal is allowed", () => {
    expect(modeAllowed("eco", proposals, null)).toBe(true);
    expect(modeAllowed("balanced", proposals, null)).toBe(true);
    expect(modeAllowed("performance", proposals, null)).toBe(true);
  });

  it("missing proposal → false (with or without setup ceiling)", () => {
    expect(modeAllowed("performance", { eco: proposals.eco }, null)).toBe(false);
    expect(modeAllowed("balanced", {}, ceiling())).toBe(false);
  });

  it("lower-only: modes above a Balanced setup maximum are disabled", () => {
    const max = proposals.balanced!.ceiling;
    expect(modeAllowed("eco", proposals, max)).toBe(true);
    expect(modeAllowed("balanced", proposals, max)).toBe(true); // equal is allowed
    expect(modeAllowed("performance", proposals, max)).toBe(false);
  });

  it("each field above the maximum blocks the mode", () => {
    const max = proposals.balanced!.ceiling;
    expect(modeAllowed("balanced", proposals, { ...max, ramGb: 7 })).toBe(false);
    expect(modeAllowed("balanced", proposals, { ...max, threads: 3 })).toBe(false);
    expect(modeAllowed("balanced", proposals, { ...max, diskGb: 7.5 })).toBe(false);
  });

  it("gpu: proposal gpu=true needs setup gpu=true; gpu=false is always fine", () => {
    const max = { ...proposals.balanced!.ceiling, gpu: false };
    expect(modeAllowed("balanced", proposals, max)).toBe(false);
    expect(modeAllowed("eco", proposals, max)).toBe(true);
  });

  it("all modes allowed under a Performance setup maximum", () => {
    const max = proposals.performance!.ceiling;
    for (const m of ["eco", "balanced", "performance"] as const) expect(modeAllowed(m, proposals, max)).toBe(true);
  });
});

describe("ceilingSummary", () => {
  it("GPU, plural threads", () => {
    expect(ceilingSummary(ceiling({ ramGb: 6, threads: 4, gpu: true, diskGb: 8 }))).toBe(
      "6 GB RAM · 4 threads · GPU · 8 GB disk",
    );
  });
  it("CPU only, singular thread, fractional GB", () => {
    expect(ceilingSummary(ceiling({ ramGb: 1.5, threads: 1, gpu: false, diskGb: 0.5 }))).toBe(
      "1.5 GB RAM · 1 thread · CPU only · 0.5 GB disk",
    );
  });
  it("zero disk reads 0 GB", () => {
    expect(ceilingSummary(ceiling({ ramGb: 0, threads: 2, gpu: false, diskGb: 0 }))).toBe(
      "0 GB RAM · 2 threads · CPU only · 0 GB disk",
    );
  });
});
