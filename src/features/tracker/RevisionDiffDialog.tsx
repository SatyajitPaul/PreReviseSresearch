import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FileCode2,
  FolderOpen,
  GitCompare,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/toast";
import { Button } from "@/components/ui";
import { PdfPreview } from "@/features/write/PdfPreview";
import { api, errorMessage } from "@/lib/ipc";
import type { RevisionDiffResult } from "@/lib/types";

interface Props {
  open: boolean;
  projectId: number;
  source?: "local" | "github";
  fromCommit: string | null;
  fromLabel: string;
  toCommit: string | null;
  toLabel: string;
  onClose: () => void;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function RevisionDiffDialog({
  open,
  projectId,
  source = "local",
  fromCommit,
  fromLabel,
  toCommit,
  toLabel,
  onClose,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<RevisionDiffResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pdfVersion, setPdfVersion] = useState(1);
  const [showLog, setShowLog] = useState(false);
  const reqIdRef = useRef(0);

  const runDiff = useCallback(async () => {
    if (!fromCommit) {
      setResult(null);
      setErr("Select a starting snapshot to generate a marked-up revision PDF.");
      return;
    }
    const id = ++reqIdRef.current;
    setLoading(true);
    setErr(null);
    setShowLog(false);
    try {
      const res =
        source === "github"
          ? await api.githubGenerateRevisionDiffPdf(projectId, fromCommit, toCommit)
          : await api.generateRevisionDiffPdf(projectId, fromCommit, toCommit);
      if (reqIdRef.current !== id) return;
      setResult(res);
      if (res.pdfPath) {
        setPdfVersion((v) => v + 1);
      }
      if (!res.success) {
        setShowLog(true);
      }
    } catch (e) {
      if (reqIdRef.current !== id) return;
      setResult(null);
      setErr(errorMessage(e));
    } finally {
      if (reqIdRef.current === id) {
        setLoading(false);
      }
    }
  }, [projectId, source, fromCommit, toCommit]);

  useEffect(() => {
    if (!open) return;
    runDiff();
    return () => {
      reqIdRef.current += 1;
    };
  }, [open, runDiff]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const handleOpenPath = async (path: string) => {
    try {
      await openPath(path);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const handleRevealPath = async (path: string) => {
    try {
      await revealItemInDir(path);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Marked-Up Revision PDF"
        className="flex h-[88vh] w-[92vw] max-w-5xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <GitCompare size={16} className="shrink-0 text-accent" />
            <h2 className="shrink-0 text-sm font-semibold text-ink">Marked-Up Revision PDF</h2>
            <span className="hidden items-center gap-1.5 rounded-md border border-line bg-sunken px-2 py-0.5 text-[12px] text-muted sm:inline-flex">
              <span className="max-w-44 truncate font-medium text-ink" title={fromLabel}>
                {fromLabel}
              </span>
              <ArrowRight size={12} className="shrink-0 text-muted" />
              <span className="max-w-44 truncate font-medium text-ink" title={toLabel}>
                {toLabel}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={runDiff}
              disabled={loading || !fromCommit}
              title="Re-run revision diff and recompile PDF"
            >
              <RefreshCw size={12} className={loading ? "animate-spin" : undefined} />
              Re-run
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded p-1 text-muted hover:bg-sunken hover:text-ink"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Status & Actions Bar */}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-sunken/50 px-4 py-2 text-[12px]">
          <div className="flex items-center gap-1.5 sm:hidden">
            <span className="max-w-32 truncate font-medium text-ink">{fromLabel}</span>
            <ArrowRight size={11} className="text-muted" />
            <span className="max-w-32 truncate font-medium text-ink">{toLabel}</span>
          </div>

          {loading ? (
            <span className="inline-flex items-center gap-1.5 text-accent">
              <Loader2 size={13} className="animate-spin" />
              Generating diff and compiling marked-up PDF…
            </span>
          ) : err ? (
            <span className="inline-flex items-center gap-1.5 text-danger">
              <AlertTriangle size={13} />
              Failed to generate revision diff
            </span>
          ) : result ? (
            <>
              {result.success ? (
                <span className="inline-flex items-center gap-1 font-medium text-ok">
                  <CheckCircle2 size={13} />
                  Compiled
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-danger">
                  <AlertTriangle size={13} />
                  Compile errors
                </span>
              )}

              <span className="inline-flex items-center rounded-md bg-blue-500/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-blue-600 dark:text-blue-400">
                +{result.additions} additions
              </span>
              <span className="inline-flex items-center rounded-md bg-danger/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-danger">
                -{result.deletions} deletions
              </span>
              <span className="text-muted tabular-nums">
                {formatDuration(result.durationMs)}
              </span>
            </>
          ) : null}

          <div className="flex-1" />

          {result?.output && (
            <Button size="sm" variant="ghost" onClick={() => setShowLog((v) => !v)}>
              {showLog ? "Hide log" : "Compiler log"}
            </Button>
          )}
          {result?.texPath && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => handleOpenPath(result.texPath)}
              title={result.texPath}
            >
              <FileCode2 size={13} />
              Open .tex
            </Button>
          )}
          {result?.pdfPath && (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => handleRevealPath(result.pdfPath!)}
                title="Show PDF in folder"
              >
                <FolderOpen size={13} />
                Reveal
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => handleOpenPath(result.pdfPath!)}
                title={result.pdfPath}
              >
                <ExternalLink size={13} />
                Open PDF
              </Button>
            </>
          )}
        </div>

        {/* Error / Compile Output Banner */}
        {err && (
          <div className="shrink-0 border-b border-danger/30 bg-danger/5 px-4 py-3 text-[12.5px] text-danger">
            <div className="font-medium">Revision diff failed</div>
            <div className="mt-1 whitespace-pre-wrap font-mono text-[11.5px]">{err}</div>
          </div>
        )}

        {result && (!result.success || showLog) && (
          <div className="max-h-56 shrink-0 overflow-y-auto border-b border-line bg-sunken px-4 py-3 text-[12px]">
            {!result.success && result.problems.length > 0 && (
              <div className="mb-2.5 space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-danger">
                  LaTeX Problems ({result.problems.length})
                </div>
                {result.problems.slice(0, 12).map((p, idx) => (
                  <div
                    key={`${p.file}-${p.line}-${idx}`}
                    className="rounded border border-danger/20 bg-panel px-2.5 py-1.5 text-[11.5px]"
                  >
                    <span className="font-mono text-muted">
                      {p.file}
                      {p.line != null ? `:${p.line}` : ""}
                    </span>{" "}
                    <span className="text-ink">{p.message}</span>
                  </div>
                ))}
              </div>
            )}
            {result.output && (
              <div>
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  Compiler Output
                </div>
                <pre className="whitespace-pre-wrap break-words rounded border border-line bg-panel p-2.5 font-mono text-[11px] text-muted">
                  {result.output}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* PDF Preview Area */}
        <div className="min-h-0 flex-1">
          <PdfPreview
            pdfPath={result?.pdfPath ?? null}
            version={pdfVersion}
            compiling={loading}
            emptyTitle={
              err
                ? "Could not generate revision PDF"
                : result && !result.success
                  ? "Marked-up PDF did not compile"
                  : "Generating marked-up revision PDF…"
            }
          />
        </div>
      </div>
    </div>
  );
}
