import clsx from "clsx";
import { AlertCircle, AlertTriangle, Info, X } from "lucide-react";
import { useState } from "react";
import type { CompileResponse, Problem } from "@/lib/types";

export function ProblemsPanel({
  result,
  liveLog,
  error,
  onJump,
  onClose,
}: {
  result: CompileResponse | null;
  liveLog: string[];
  error: string | null;
  onJump: (p: Problem) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"problems" | "log">("problems");
  const [showInfo, setShowInfo] = useState(false);
  const problems = (result?.problems ?? []).filter((p) => showInfo || p.severity !== "info");
  const infoCount = (result?.problems ?? []).filter((p) => p.severity === "info").length;

  return (
    <div className="flex h-full flex-col border-t border-line bg-panel">
      <div className="flex h-8 shrink-0 items-center gap-3 border-b border-line px-3 text-[12px]">
        {(["problems", "log"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={clsx("capitalize", tab === t ? "font-semibold text-ink" : "text-muted hover:text-ink")}
          >
            {t === "problems" ? `Problems (${problems.length})` : "Raw log"}
          </button>
        ))}
        {tab === "problems" && infoCount > 0 && (
          <label className="flex items-center gap-1 text-muted">
            <input type="checkbox" checked={showInfo} onChange={(e) => setShowInfo(e.target.checked)} />
            Show {infoCount} layout notice{infoCount > 1 ? "s" : ""}
          </label>
        )}
        <div className="flex-1" />
        {result && (
          <span className="text-muted">Compiled in {(result.durationMs / 1000).toFixed(1)} s</span>
        )}
        <button onClick={onClose} className="text-muted hover:text-ink" aria-label="Close panel">
          <X size={14} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && <div className="px-3 py-2 text-[12px] text-danger">{error}</div>}
        {tab === "problems" ? (
          problems.length === 0 ? (
            <div className="px-3 py-2 text-[12px] text-muted">
              {result ? "No problems. Nice." : "Compile to see errors and warnings here."}
            </div>
          ) : (
            problems.map((p, i) => (
              <button
                key={i}
                onClick={() => onJump(p)}
                disabled={!p.file}
                className="flex w-full items-start gap-2 border-b border-line/50 px-3 py-1.5 text-left text-[12px] hover:bg-sunken disabled:cursor-default"
              >
                <span className="mt-0.5 shrink-0">
                  {p.severity === "error" ? (
                    <AlertCircle size={13} className="text-danger" />
                  ) : p.severity === "warning" ? (
                    <AlertTriangle size={13} className="text-warn" />
                  ) : (
                    <Info size={13} className="text-muted" />
                  )}
                </span>
                <span className="flex-1 select-text">{p.message}</span>
                {p.file && (
                  <span className="shrink-0 font-mono text-[11px] text-muted">
                    {p.file}
                    {p.line ? `:${p.line}` : ""}
                  </span>
                )}
              </button>
            ))
          )
        ) : (
          <pre className="select-text whitespace-pre-wrap px-3 py-2 font-mono text-[11px] leading-relaxed text-muted">
            {result?.output || liveLog.join("\n") || "No output yet."}
          </pre>
        )}
      </div>
    </div>
  );
}
