import { save } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import clsx from "clsx";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/toast";
import { Button, Dialog } from "@/components/ui";
import { api, errorMessage } from "@/lib/ipc";
import type {
  SubmissionExportOptions,
  SubmissionExportResult,
  SubmissionLeak,
  SubmissionScanReport,
} from "@/lib/types";

interface Props {
  open: boolean;
  projectId: number;
  projectSlug: string;
  projectTitle: string;
  onClose: () => void;
  onJumpToFile?: (file: string, line: number) => void;
}

const KIND_LABELS: Record<SubmissionLeak["kind"], string> = {
  author: "Author",
  affiliation: "Affiliation",
  acknowledgment: "Acknowledgment",
  email: "Email",
  url: "URL",
  path: "Local Path",
};

function formatKb(bytes: number): string {
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function SubmissionExporterModal({
  open,
  projectId,
  projectSlug,
  projectTitle,
  onClose,
  onJumpToFile,
}: Props) {
  const [scanning, setScanning] = useState(false);
  const [report, setReport] = useState<SubmissionScanReport | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [lastExport, setLastExport] = useState<SubmissionExportResult | null>(null);
  const [options, setOptions] = useState<SubmissionExportOptions>({
    stripComments: true,
    anonymizeAuthors: true,
    scrubPdfMetadata: true,
    includePdf: true,
  });
  const reqIdRef = useRef(0);

  const runScan = useCallback(async () => {
    const id = ++reqIdRef.current;
    setScanning(true);
    setScanError(null);
    try {
      const res = await api.scanSubmissionPackage(projectId);
      if (reqIdRef.current !== id) return;
      setReport(res);
    } catch (e) {
      if (reqIdRef.current !== id) return;
      setReport(null);
      setScanError(errorMessage(e));
    } finally {
      if (reqIdRef.current === id) {
        setScanning(false);
      }
    }
  }, [projectId]);

  useEffect(() => {
    if (!open) return;
    setLastExport(null);
    runScan();
    return () => {
      reqIdRef.current += 1;
    };
  }, [open, runScan]);

  const handleExport = async () => {
    const safeSlug = (projectSlug || "paper").replace(/[^a-zA-Z0-9._-]+/g, "-");
    const dest = await save({
      defaultPath: `submission-${safeSlug}.zip`,
      filters: [{ name: "ZIP archive", extensions: ["zip"] }],
    });
    if (!dest) return;

    const effectiveOptions: SubmissionExportOptions = {
      ...options,
      includePdf: options.includePdf && Boolean(report?.hasCompiledPdf),
    };

    setExporting(true);
    try {
      const res = await api.exportSubmissionPackage(projectId, dest, effectiveOptions);
      setLastExport(res);
      toast.success(
        `Exported ${res.filesIncluded} file${res.filesIncluded === 1 ? "" : "s"} (${formatKb(res.bytesWritten)})`,
      );
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  const handleRevealZip = async (zipPath: string) => {
    try {
      await revealItemInDir(zipPath);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const aiScore = report?.aiScore ?? null;
  const aiPercent = aiScore !== null ? Math.round(aiScore) : null;
  const aiTone =
    aiPercent === null
      ? "neutral"
      : aiPercent < 30
        ? "ok"
        : aiPercent < 60
          ? "warn"
          : "danger";

  const highLeakCount = report?.leaks.filter((l) => l.severity === "high").length ?? 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Double-Blind Submission Exporter"
      width={680}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {lastExport && (
            <Button
              variant="secondary"
              onClick={() => handleRevealZip(lastExport.zipPath)}
              title={lastExport.zipPath}
            >
              <FolderOpen size={13} />
              Reveal ZIP
            </Button>
          )}
          <Button
            variant="primary"
            onClick={handleExport}
            disabled={scanning || exporting || !report}
          >
            {exporting ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Archive size={13} />
            )}
            Export Submission .zip
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2 text-[12px] text-muted">
          <div className="truncate">
            Pre-submission audit for <span className="font-medium text-ink">{projectTitle}</span>
            {report && (
              <span className="ml-1.5">
                · {report.texFileCount} LaTeX file{report.texFileCount === 1 ? "" : "s"} scanned
              </span>
            )}
          </div>
          <Button size="sm" variant="ghost" onClick={runScan} disabled={scanning}>
            <RefreshCw size={12} className={scanning ? "animate-spin" : undefined} />
            Re-scan
          </Button>
        </div>

        {scanning && !report ? (
          <div className="flex items-center justify-center gap-2 rounded-lg border border-line bg-sunken/50 py-10 text-[13px] text-muted">
            <Loader2 size={16} className="animate-spin text-accent" />
            Scanning manuscript for identity leaks and AI-detector risk…
          </div>
        ) : scanError ? (
          <div className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-[12.5px] text-danger">
            <div className="flex items-center gap-1.5 font-medium">
              <AlertTriangle size={14} />
              Could not scan submission package
            </div>
            <div className="mt-1 text-[12px]">{scanError}</div>
          </div>
        ) : report ? (
          <>
            {/* Universal AI Pre-Submission Warning Card */}
            <div
              className={clsx(
                "rounded-lg border p-3.5",
                aiTone === "ok" && "border-ok/35 bg-ok/5",
                aiTone === "warn" && "border-warn/40 bg-warn/5",
                aiTone === "danger" && "border-danger/40 bg-danger/5",
                aiTone === "neutral" && "border-line bg-sunken/50",
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Sparkles
                    size={16}
                    className={clsx(
                      "mt-0.5 shrink-0",
                      aiTone === "ok" && "text-ok",
                      aiTone === "warn" && "text-warn",
                      aiTone === "danger" && "text-danger",
                      aiTone === "neutral" && "text-muted",
                    )}
                  />
                  <div>
                    <div className="text-[13px] font-semibold text-ink">
                      Pre-Submission AI Detector Check
                    </div>
                    <p className="mt-0.5 text-[12px] text-muted">
                      {aiPercent === null
                        ? "Not enough prose text to estimate standard AI-detector risk."
                        : aiPercent < 30
                          ? "Low risk — standard AI detectors are unlikely to flag this manuscript."
                          : aiPercent < 60
                            ? "Moderate risk — some passages match patterns that standard AI detectors may flag. Review highlighted passages before submitting."
                            : "High risk — standard AI detectors are likely to flag multiple passages in this manuscript. Consider revising flagged sections before submission."}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <div
                    className={clsx(
                      "font-mono text-lg font-semibold leading-none tabular-nums",
                      aiTone === "ok" && "text-ok",
                      aiTone === "warn" && "text-warn",
                      aiTone === "danger" && "text-danger",
                      aiTone === "neutral" && "text-muted",
                    )}
                  >
                    {aiPercent !== null ? `${aiPercent}%` : "—"}
                  </div>
                  <div className="mt-1 text-[11px] text-muted tabular-nums">
                    {report.aiHighSpans} high-risk span{report.aiHighSpans === 1 ? "" : "s"}
                  </div>
                </div>
              </div>
            </div>

            {/* Double-Blind Leak Scanner List */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted">
                  {report.leaks.length === 0 ? (
                    <ShieldCheck size={14} className="text-ok" />
                  ) : (
                    <ShieldAlert size={14} className={highLeakCount > 0 ? "text-danger" : "text-warn"} />
                  )}
                  Double-Blind Leak Scanner
                </div>
                {report.leaks.length > 0 && (
                  <span className="text-[11.5px] text-muted tabular-nums">
                    {report.leaks.length} potential leak{report.leaks.length === 1 ? "" : "s"}
                    {highLeakCount > 0 ? ` (${highLeakCount} high)` : ""}
                  </span>
                )}
              </div>

              {report.leaks.length === 0 ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-ok/35 bg-ok/5 px-3.5 py-3 text-[12.5px]">
                  <CheckCircle2 size={16} className="shrink-0 text-ok" />
                  <div>
                    <div className="font-medium text-ink">All clear — no double-blind leaks found</div>
                    <div className="text-[11.5px] text-muted">
                      No identifying authors, affiliations, acknowledgments, emails, URLs, or local
                      file paths were detected.
                    </div>
                  </div>
                </div>
              ) : (
                <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-line bg-sunken/40 p-2">
                  {report.leaks.map((leak, idx) => {
                    const clickable = Boolean(onJumpToFile);
                    return (
                      <button
                        key={`${leak.file}-${leak.line}-${leak.kind}-${idx}`}
                        type="button"
                        disabled={!clickable}
                        onClick={() => {
                          if (!onJumpToFile) return;
                          onJumpToFile(leak.file, leak.line);
                          onClose();
                        }}
                        className={clsx(
                          "w-full rounded-md border border-line bg-panel p-2.5 text-left transition-colors",
                          clickable
                            ? "cursor-pointer hover:border-accent/60 hover:bg-sunken/40"
                            : "cursor-default",
                        )}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={clsx(
                              "rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                              leak.severity === "high"
                                ? "bg-danger/15 text-danger"
                                : "bg-warn/15 text-warn",
                            )}
                          >
                            {leak.severity}
                          </span>
                          <span className="rounded bg-sunken px-1.5 py-0.5 text-[10.5px] font-medium text-muted">
                            {KIND_LABELS[leak.kind]}
                          </span>
                          <span className="font-mono text-[11px] text-accent">
                            {leak.file}:{leak.line}
                          </span>
                          <div className="flex-1" />
                          {clickable && (
                            <span className="inline-flex items-center gap-0.5 text-[10.5px] text-muted">
                              Jump <ExternalLink size={10} />
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[12px] text-ink">{leak.message}</div>
                        {leak.snippet && (
                          <pre className="mt-1.5 overflow-x-auto rounded bg-sunken px-2 py-1 font-mono text-[11px] text-muted">
                            {leak.snippet}
                          </pre>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Export Options */}
            <div className="rounded-lg border border-line bg-sunken/40 p-3.5">
              <div className="mb-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted">
                Export Sanitization Options
              </div>
              <div className="space-y-2">
                <OptionCheck
                  checked={options.stripComments}
                  onChange={(v) => setOptions((o) => ({ ...o, stripComments: v }))}
                  label="Strip % LaTeX comments"
                  hint="Removes draft comments while preserving escaped \\% and %!TEX directives."
                />
                <OptionCheck
                  checked={options.anonymizeAuthors}
                  onChange={(v) => setOptions((o) => ({ ...o, anonymizeAuthors: v }))}
                  label="Anonymize \\author{…}, \\thanks{…}, affiliations & emails"
                  hint="Replaces identifying author blocks in the exported copy without altering your working files."
                />
                <OptionCheck
                  checked={options.scrubPdfMetadata}
                  onChange={(v) => setOptions((o) => ({ ...o, scrubPdfMetadata: v }))}
                  label="Scrub PDF author, creator & producer metadata"
                  hint="Removes identifying metadata fields from the packaged PDF."
                />
                <OptionCheck
                  checked={options.includePdf && report.hasCompiledPdf}
                  disabled={!report.hasCompiledPdf}
                  onChange={(v) => setOptions((o) => ({ ...o, includePdf: v }))}
                  label="Include compiled PDF in package"
                  hint={
                    report.hasCompiledPdf
                      ? "Includes the latest compiled PDF alongside sanitized LaTeX sources."
                      : "No compiled PDF found yet — compile your manuscript first to include it."
                  }
                />
              </div>
            </div>

            {/* Export Success Summary */}
            {lastExport && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ok/35 bg-ok/5 px-3.5 py-2.5 text-[12px]">
                <div className="flex items-center gap-2 text-ink">
                  <CheckCircle2 size={15} className="shrink-0 text-ok" />
                  <span>
                    Saved <b>{lastExport.filesIncluded}</b> file
                    {lastExport.filesIncluded === 1 ? "" : "s"} ({formatKb(lastExport.bytesWritten)})
                    {lastExport.commentsStripped > 0 &&
                      ` · ${lastExport.commentsStripped} comment${lastExport.commentsStripped === 1 ? "" : "s"} stripped`}
                    {lastExport.pdfScrubbed && " · PDF metadata scrubbed"}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => handleRevealZip(lastExport.zipPath)}
                >
                  <FolderOpen size={12} />
                  Reveal ZIP
                </Button>
              </div>
            )}
          </>
        ) : null}
      </div>
    </Dialog>
  );
}

function OptionCheck({
  checked,
  disabled,
  label,
  hint,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  hint: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <label
      className={clsx(
        "flex items-start gap-2.5 text-[12.5px]",
        disabled ? "cursor-not-allowed opacity-55" : "cursor-pointer",
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 accent-[var(--color-accent)]"
      />
      <span className="leading-snug">
        <span className="block font-medium text-ink">{label}</span>
        <span className="block text-[11.5px] text-muted">{hint}</span>
      </span>
    </label>
  );
}
