import clsx from "clsx";
import {
  AlertCircle,
  AlertTriangle,
  BookMarked,
  Copy,
  CornerDownRight,
  Info,
  Lightbulb,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "@/components/toast";
import { writeText } from "@/features/library/clipboard";
import type { CompileResponse, Problem } from "@/lib/types";
import type { StyleIssue, StyleIssueKind } from "./latex/styleAudit";

const STYLE_KIND_LABEL: Record<StyleIssueKind, string> = {
  acronym: "Acronym",
  spelling: "US/UK",
  reference: "Ref style",
  duplicate: "Duplicate",
  hyphenation: "Hyphenation",
};

/** Extract a `\usepackage{...}` snippet if the suggestion recommends a concrete package. */
export function extractSuggestedPackage(suggestion?: string | null): string | null {
  if (!suggestion) return null;
  const m = suggestion.match(/\\usepackage\{([a-zA-Z0-9_-]+)\}/);
  return m ? m[0] : null;
}

export type ProblemsTab = "problems" | "style" | "log";

export function ProblemsPanel({
  result,
  liveLog,
  error,
  mainFile,
  activeFile,
  styleIssues = [],
  requestedTab,
  onJump,
  onJumpStyle,
  onFixStyle,
  onOpenCite,
  onClose,
}: {
  result: CompileResponse | null;
  liveLog: string[];
  error: string | null;
  mainFile?: string;
  activeFile?: string | null;
  styleIssues?: StyleIssue[];
  requestedTab?: { tab: ProblemsTab; nonce: number } | null;
  onJump: (p: Problem) => void;
  onJumpStyle?: (issue: StyleIssue) => void;
  onFixStyle?: (issue: StyleIssue) => void;
  onOpenCite?: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ProblemsTab>("problems");
  const [showInfo, setShowInfo] = useState(false);

  useEffect(() => {
    if (requestedTab) setTab(requestedTab.tab);
  }, [requestedTab]);

  const problems = (result?.problems ?? []).filter((p) => showInfo || p.severity !== "info");
  const infoCount = (result?.problems ?? []).filter((p) => p.severity === "info").length;

  return (
    <div className="flex h-full flex-col border-t border-line bg-panel">
      <div className="flex h-8 shrink-0 items-center gap-3 border-b border-line px-3 text-[12px]">
        {(["problems", "style", "log"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={clsx(
              "inline-flex items-center gap-1 capitalize",
              tab === t ? "font-semibold text-ink" : "text-muted hover:text-ink",
            )}
          >
            {t === "problems"
              ? `Problems (${problems.length})`
              : t === "style"
                ? `Style Audit (${styleIssues.length})`
                : "Raw log"}
          </button>
        ))}
        {tab === "problems" && infoCount > 0 && (
          <label className="flex items-center gap-1 text-muted">
            <input
              type="checkbox"
              checked={showInfo}
              onChange={(e) => setShowInfo(e.target.checked)}
            />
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
              {result ? "No problems. Nice." : "Compile to see errors, warnings and fix suggestions here."}
            </div>
          ) : (
            problems.map((p, i) => {
              const targetFile = p.file ?? mainFile ?? null;
              const pkgSnippet = extractSuggestedPackage(p.suggestion);
              return (
                <div
                  key={i}
                  role="button"
                  tabIndex={0}
                  onClick={() => targetFile && onJump({ ...p, file: targetFile })}
                  onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === " ") && targetFile) {
                      e.preventDefault();
                      onJump({ ...p, file: targetFile });
                    }
                  }}
                  className={clsx(
                    "group border-b border-line/50 px-3 py-2 text-left text-[12px] transition",
                    targetFile ? "cursor-pointer hover:bg-sunken/70" : "cursor-default",
                  )}
                >
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 shrink-0">
                      {p.severity === "error" ? (
                        <AlertCircle size={13} className="text-danger" />
                      ) : p.severity === "warning" ? (
                        <AlertTriangle size={13} className="text-warn" />
                      ) : (
                        <Info size={13} className="text-muted" />
                      )}
                    </span>
                    <span className="flex-1 select-text font-medium text-ink">{p.message}</span>
                    {targetFile && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded bg-sunken px-1.5 py-0.5 font-mono text-[11px] text-muted group-hover:text-accent">
                        <CornerDownRight size={10} />
                        {targetFile}
                        {p.line ? `:${p.line}` : ""}
                      </span>
                    )}
                  </div>

                  {p.suggestion && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-5 text-[11px] text-muted">
                      <span className="inline-flex items-start gap-1.5">
                        <Lightbulb size={12} className="mt-0.5 shrink-0 text-accent" />
                        <span>{p.suggestion}</span>
                      </span>
                      <div className="ml-auto flex items-center gap-1.5">
                        {pkgSnippet && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void writeText(pkgSnippet).then(() =>
                                toast.success(`Copied ${pkgSnippet}`),
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[10px] text-ink hover:border-accent"
                          >
                            <Copy size={10} /> Copy {pkgSnippet}
                          </button>
                        )}
                        {p.code === "undef_cite" && onOpenCite && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenCite();
                            }}
                            className="inline-flex items-center gap-1 rounded border border-line bg-panel px-1.5 py-0.5 text-[10px] font-medium text-accent hover:border-accent"
                          >
                            <BookMarked size={10} /> Pick citation
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )
        ) : tab === "style" ? (
          styleIssues.length === 0 ? (
            <div className="flex items-center gap-2 px-3 py-3 text-[12px] text-muted">
              <Sparkles size={13} className="text-ok" />
              No acronym, spelling, reference, duplicate-word, or hyphenation issues in{" "}
              <span className="font-mono">{activeFile ?? "this file"}</span>.
            </div>
          ) : (
            styleIssues.map((issue) => (
              <div
                key={issue.id}
                role="button"
                tabIndex={0}
                onClick={() => onJumpStyle?.(issue)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onJumpStyle?.(issue);
                  }
                }}
                className="group cursor-pointer border-b border-line/50 px-3 py-2 text-left text-[12px] transition hover:bg-sunken/70"
              >
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 shrink-0">
                    {issue.severity === "warning" ? (
                      <AlertTriangle size={13} className="text-warn" />
                    ) : (
                      <Info size={13} className="text-accent" />
                    )}
                  </span>
                  <span className="shrink-0 rounded bg-sunken px-1.5 py-0.5 text-[10px] font-medium text-muted">
                    {STYLE_KIND_LABEL[issue.kind]}
                  </span>
                  <span className="flex-1 select-text font-medium text-ink">{issue.message}</span>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded bg-sunken px-1.5 py-0.5 font-mono text-[11px] text-muted group-hover:text-accent">
                    <CornerDownRight size={10} />
                    {activeFile ?? mainFile}:{issue.line}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-5 text-[11px] text-muted">
                  <span className="inline-flex items-start gap-1.5">
                    <Lightbulb size={12} className="mt-0.5 shrink-0 text-accent" />
                    <span>{issue.suggestion}</span>
                  </span>
                  {issue.fix && onFixStyle && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onFixStyle(issue);
                      }}
                      className="ml-auto inline-flex items-center gap-1 rounded border border-accent/40 bg-accent-soft px-2 py-0.5 text-[10.5px] font-medium text-accent hover:bg-accent hover:text-white"
                    >
                      <Wrench size={10} /> {issue.fix.label}
                    </button>
                  )}
                </div>
              </div>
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
