import clsx from "clsx";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Info,
  Loader2,
  Lock,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui";
import { toast } from "@/components/toast";
import type { AiFlaggedSpan, AiReport } from "@/lib/types";

export function aiScoreTone(score: number | null | undefined): {
  bg: string;
  text: string;
  label: string;
} {
  if (score == null) {
    return { bg: "bg-sunken", text: "text-muted", label: "Unscanned" };
  }
  if (score >= 56) {
    return { bg: "bg-danger/15", text: "text-danger", label: "High AI signal" };
  }
  if (score >= 26) {
    return { bg: "bg-warn/15", text: "text-warn", label: "Moderate AI signal" };
  }
  return { bg: "bg-ok/15", text: "text-ok", label: "Low AI signal" };
}

export function AiScoreBadge({
  score,
  flaggedCount,
  scanning = false,
  active = false,
  compact = false,
  onClick,
  title,
}: {
  score: number | null | undefined;
  flaggedCount?: number;
  scanning?: boolean;
  active?: boolean;
  compact?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  title?: string;
}) {
  const tone = aiScoreTone(score);
  const label = scanning
    ? "Scanning…"
    : score == null
      ? compact
        ? "AI"
        : "AI Check"
      : flaggedCount != null && !compact
        ? `AI ${score}% · ${flaggedCount} flagged`
        : `AI ${score}%`;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={scanning}
      title={
        title ??
        (score == null
          ? "Run offline AI writing detector (100% local, works on low-spec hardware)"
          : `Offline AI estimate: ${score}% (${tone.label})${flaggedCount != null ? ` · ${flaggedCount} flagged passage${flaggedCount === 1 ? "" : "s"}` : ""}. Click to inspect & humanize passages.`)
      }
      className={clsx(
        "inline-flex items-center gap-1 rounded-md border px-2 font-medium transition",
        compact ? "h-5 text-[10px]" : "h-7 text-[12px]",
        active
          ? "border-accent bg-accent-soft text-accent"
          : clsx("border-transparent", tone.bg, tone.text, onClick && "hover:border-line"),
      )}
    >
      {scanning ? (
        <Loader2 size={compact ? 10 : 12} className="animate-spin" />
      ) : (
        <Cpu size={compact ? 10 : 12} />
      )}
      <span>{label}</span>
    </button>
  );
}

export function HumanizeComingSoonButton({ compact = false }: { compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        toast.info(
          "Humanize text is coming soon in PreReviseResearch Pro. For now, use the flagged reasons to revise passages naturally.",
        );
      }}
      title="Pro feature — coming soon"
      className={clsx(
        "inline-flex items-center gap-1 rounded-md border border-dashed border-line bg-sunken/70 text-muted transition hover:border-accent/50 hover:text-ink",
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-1 text-[11px]",
      )}
    >
      <Sparkles size={compact ? 10 : 11} className="text-accent" />
      <span>Humanize</span>
      <span className="inline-flex items-center gap-0.5 rounded bg-accent-soft px-1 py-px text-[9px] font-semibold uppercase tracking-wide text-accent">
        <Lock size={8} /> Pro · Soon
      </span>
    </button>
  );
}

export function AiDetectorPanel({
  report,
  scanning,
  highlightsOn,
  onToggleHighlights,
  onRescan,
  onSelectSpan,
  onClose,
}: {
  report: AiReport | null;
  scanning: boolean;
  highlightsOn?: boolean;
  onToggleHighlights?: () => void;
  onRescan: () => void;
  onSelectSpan: (span: AiFlaggedSpan) => void;
  onClose?: () => void;
}) {
  const tone = aiScoreTone(report?.overallScore);

  return (
    <div className="flex h-full flex-col bg-panel">
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
        <Cpu size={14} className="text-accent" />
        <span className="text-[12px] font-semibold">Offline AI Detector</span>
        <span className="rounded bg-sunken px-1.5 py-0.5 text-[10px] text-muted">Local CPU</span>
        <div className="flex-1" />
        <button
          type="button"
          onClick={onRescan}
          disabled={scanning}
          className="rounded p-1 text-muted hover:bg-sunken hover:text-ink disabled:opacity-50"
          title="Re-scan paper"
        >
          <RefreshCw size={13} className={scanning ? "animate-spin" : ""} />
        </button>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted hover:bg-sunken hover:text-ink"
            aria-label="Close AI Detector"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-3">
        {scanning && !report ? (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-[12px] text-muted">
            <Loader2 size={18} className="animate-spin text-accent" />
            Analyzing TF-IDF n-grams &amp; 8 stylometric signals offline…
          </div>
        ) : !report ? (
          <div className="rounded-lg border border-line bg-sunken/50 p-4 text-center">
            <div className="text-[13px] font-medium">Run offline AI detection</div>
            <p className="mt-1 text-[12px] text-muted">
              Uses a fast hybrid TF-IDF (word + character n-grams) and 8-family stylometric model
              entirely on your CPU.
            </p>
            <div className="mt-3">
              <Button size="sm" variant="primary" onClick={onRescan} disabled={scanning}>
                <Cpu size={13} /> Scan paper now
              </Button>
            </div>
          </div>
        ) : report.band === "insufficient" ? (
          <div className="rounded-lg border border-line bg-sunken/50 p-3 text-[12px] text-muted">
            <div className="flex items-center gap-1.5 font-medium text-ink">
              <Info size={14} className="text-accent" /> Not enough prose text yet
            </div>
            <p className="mt-1">
              Found {report.wordCount} prose words (minimum 80 words needed after stripping LaTeX
              commands, equations, and references).
            </p>
          </div>
        ) : (
          <>
            {/* Score Summary */}
            <div className="rounded-xl border border-line bg-sunken/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] uppercase tracking-wide text-muted">
                    Estimated AI usage
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-2">
                    <span className={clsx("text-2xl font-bold tabular-nums", tone.text)}>
                      {report.overallScore}%
                    </span>
                    <span className={clsx("rounded px-1.5 py-0.5 text-[11px] font-medium", tone.bg, tone.text)}>
                      {tone.label}
                    </span>
                  </div>
                </div>
                <div className="text-right text-[11px] text-muted">
                  <div>{report.wordCount.toLocaleString()} prose words</div>
                  <div>{report.spans.length} flagged passage{report.spans.length === 1 ? "" : "s"}</div>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {onToggleHighlights && (
                  <Button
                    size="sm"
                    variant={highlightsOn ? "primary" : undefined}
                    onClick={onToggleHighlights}
                  >
                    {highlightsOn ? "Highlights on" : "Show highlights"}
                  </Button>
                )}
                <HumanizeComingSoonButton />
              </div>

              <p className="mt-2 text-[11px] leading-snug text-muted">{report.disclaimer}</p>
            </div>

            {/* Flagged Passages */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-muted">
                <span>Flagged passages ({report.spans.length})</span>
                <span className="font-normal normal-case">Click to highlight in paper</span>
              </div>
              {report.spans.length === 0 ? (
                <div className="flex items-center gap-2 rounded-lg border border-line bg-sunken/30 px-3 py-2.5 text-[12px] text-ok">
                  <CheckCircle2 size={14} /> No strongly AI-patterned passages detected.
                </div>
              ) : (
                <div className="space-y-2">
                  {report.spans.map((span, idx) => (
                    <div
                      key={`${span.file ?? "pdf"}-${span.startOffset}-${idx}`}
                      onClick={() => onSelectSpan(span)}
                      className="cursor-pointer rounded-lg border border-line bg-panel p-2.5 transition hover:border-accent hover:bg-sunken/40"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={clsx(
                            "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold",
                            span.confidence === "high"
                              ? "bg-danger/15 text-danger"
                              : "bg-warn/15 text-warn",
                          )}
                        >
                          <AlertTriangle size={10} /> {span.score}%{" "}
                          {span.confidence === "high" ? "High" : "Moderate"}
                        </span>
                        {span.file && (
                          <span className="truncate font-mono text-[10px] text-muted">
                            {span.file}
                            {span.startLine ? `:${span.startLine}` : ""}
                            {span.endLine && span.endLine !== span.startLine
                              ? `–${span.endLine}`
                              : ""}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 line-clamp-3 text-[12px] leading-relaxed text-ink">
                        “{span.excerpt}”
                      </p>
                      <ul className="mt-1.5 space-y-0.5 text-[11px] text-muted">
                        {span.reasons.map((r, ri) => (
                          <li key={ri}>• {r}</li>
                        ))}
                      </ul>
                      <div className="mt-2 flex items-center justify-end">
                        <HumanizeComingSoonButton compact />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 8-Family Feature Breakdown */}
            {report.signals.length > 0 && (
              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  Hybrid signal breakdown
                </div>
                <div className="space-y-2 rounded-lg border border-line bg-sunken/30 p-2.5">
                  {report.signals.map((sig) => (
                    <div key={sig.key}>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-ink">{sig.label}</span>
                        <span className="tabular-nums text-muted">{sig.score}%</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-sunken">
                        <div
                          className={clsx(
                            "h-full rounded-full transition-all",
                            sig.score >= 60
                              ? "bg-danger"
                              : sig.score >= 35
                                ? "bg-warn"
                                : "bg-ok",
                          )}
                          style={{ width: `${Math.max(4, Math.min(100, sig.score))}%` }}
                        />
                      </div>
                      <div className="mt-0.5 text-[10px] text-muted">{sig.detail}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Top TF-IDF N-gram triggers */}
            {report.topNgrams.length > 0 && (
              <div>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                  Top AI-leaning n-grams
                </div>
                <div className="flex flex-wrap gap-1">
                  {report.topNgrams.map((ng) => (
                    <span
                      key={ng.term}
                      className="rounded border border-line bg-sunken px-1.5 py-0.5 font-mono text-[10px] text-ink"
                      title={`Logistic contribution +${ng.weight}`}
                    >
                      {ng.term}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
