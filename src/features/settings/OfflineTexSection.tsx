import { openPath } from "@tauri-apps/plugin-opener";
import clsx from "clsx";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FolderOpen,
  HardDrive,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/toast";
import { Button } from "@/components/ui";
import { api, errorMessage } from "@/lib/ipc";
import type { TexCacheStatus, TexCacheWarmResult } from "@/lib/types";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function OfflineTexSection() {
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<TexCacheStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [warming, setWarming] = useState(false);
  const [warmResult, setWarmResult] = useState<TexCacheWarmResult | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const s = await api.getTexCacheStatus();
      setStatus(s);
    } catch (e) {
      setLoadError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleWarm = async () => {
    setWarming(true);
    setWarmResult(null);
    try {
      const res = await api.warmOfflineTexCache();
      setWarmResult(res);
      if (res.success) {
        toast.success(
          `Warmed ${res.packagesWarmed} LaTeX package${res.packagesWarmed === 1 ? "" : "s"} in ${formatDuration(res.durationMs)}`,
        );
      } else {
        toast.error("TeX cache warm-up encountered errors");
      }
      await loadStatus();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setWarming(false);
    }
  };

  const handleOpenCacheDir = async (dir: string) => {
    try {
      await openPath(dir);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <section className="mb-8">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[13px] font-semibold">Offline LaTeX package cache</h2>
        <Button
          size="sm"
          variant="ghost"
          onClick={loadStatus}
          disabled={loading || warming}
          title="Refresh cache status"
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : undefined} />
          Refresh
        </Button>
      </div>

      <div className="rounded-lg border border-line bg-sunken/50 p-3.5 text-[12.5px]">
        {loading && !status ? (
          <div className="flex items-center gap-2 py-2 text-muted">
            <Loader2 size={14} className="animate-spin" />
            Checking local Tectonic cache…
          </div>
        ) : loadError ? (
          <div className="flex items-center gap-2 text-danger">
            <AlertTriangle size={14} />
            {loadError}
          </div>
        ) : status ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <HardDrive size={15} className="text-muted" />
                <span className="font-medium text-ink">Tectonic Engine</span>
                <span
                  className={clsx(
                    "rounded px-1.5 py-0.5 text-[11px] font-medium",
                    status.tectonicAvailable
                      ? "bg-ok/15 text-ok"
                      : "bg-danger/15 text-danger",
                  )}
                >
                  {status.tectonicAvailable ? "Available" : "Not found"}
                </span>
              </div>

              <div className="text-[12px] text-muted tabular-nums">
                {formatBytes(status.cacheSizeBytes)} · {status.fileCount.toLocaleString()} cached
                file{status.fileCount === 1 ? "" : "s"}
              </div>
            </div>

            {status.cacheDir && (
              <div
                className="mt-2 truncate font-mono text-[11.5px] text-muted"
                title={status.cacheDir}
              >
                {status.cacheDir}
              </div>
            )}

            <p className="mt-2 text-[12px] text-muted">
              Pre-download common academic LaTeX packages (
              <span className="font-mono text-[11px]">
                amsmath, booktabs, graphicx, hyperref, xcolor, ulem, natbib, microtype
              </span>
              , and more) so first-time compilation works cleanly offline on flights or restricted
              networks.
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                onClick={handleWarm}
                disabled={warming || !status.tectonicAvailable}
              >
                {warming ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Download size={13} />
                )}
                {warming ? "Warming TeX Cache…" : "Warm Offline TeX Cache"}
              </Button>

              {status.cacheDir && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => handleOpenCacheDir(status.cacheDir!)}
                >
                  <FolderOpen size={13} />
                  Open cache folder
                </Button>
              )}
            </div>

            {warming && (
              <div className="mt-2.5 text-[11.5px] text-muted" role="status" aria-live="polite">
                Compiling a warm-up bundle to fetch standard packages into your local cache. This
                may take up to a minute the first time.
              </div>
            )}

            {warmResult && (
              <div
                className={clsx(
                  "mt-3 rounded-md border px-3 py-2 text-[12px]",
                  warmResult.success
                    ? "border-ok/35 bg-ok/5 text-ink"
                    : "border-danger/35 bg-danger/5 text-danger",
                )}
                role="status"
                aria-live="polite"
              >
                <div className="flex items-center gap-1.5 font-medium">
                  {warmResult.success ? (
                    <CheckCircle2 size={14} className="shrink-0 text-ok" />
                  ) : (
                    <AlertTriangle size={14} className="shrink-0 text-danger" />
                  )}
                  {warmResult.success
                    ? `Offline cache ready — ${warmResult.packagesWarmed} package${warmResult.packagesWarmed === 1 ? "" : "s"} warmed in ${formatDuration(warmResult.durationMs)}`
                    : `Warm-up failed after ${formatDuration(warmResult.durationMs)}`}
                </div>
                {!warmResult.success && warmResult.output && (
                  <pre className="mt-2 max-h-36 overflow-y-auto whitespace-pre-wrap break-words rounded border border-danger/20 bg-panel p-2 font-mono text-[11px] text-muted">
                    {warmResult.output}
                  </pre>
                )}
              </div>
            )}
          </>
        ) : null}
      </div>
    </section>
  );
}
