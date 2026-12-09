import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Copy,
  CornerDownLeft,
  FileSearch,
  Loader2,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/components/toast";
import { writeText } from "@/features/library/clipboard";
import { api, errorMessage } from "@/lib/ipc";
import {
  keys,
  useAssistantChat,
  useAssistantIndexStatus,
  useAssistantStatus,
} from "@/lib/queries";
import type { AskScope, ChatMessage, ResolvedCitation } from "@/lib/types";
import { AskCloudComingSoonButton } from "./CloudComingSoon";
import { formatCitationLocation } from "./citations";

const PAPER_STARTERS = [
  "Summarize the main contribution of this paper.",
  "What datasets, metrics, and main results are reported?",
  "What limitations or assumptions do the authors note?",
];

const PROJECT_STARTERS = [
  "Summarize the main contribution stated in this draft.",
  "What experiments, datasets, or metrics are described in this draft?",
  "Where are limitations or future work discussed?",
];

export interface AskPanelProps {
  scope: AskScope;
  title: string;
  /** External indexing state (used by PDF Reader while pdf.js extracts pages on first visit). */
  indexing?: boolean;
  indexProgress?: { done: number; total: number } | null;
  /** Optional dirty-file indicator from the LaTeX editor (unsaved changes in buffer). */
  hasUnsavedEdits?: boolean;
  /** Called before reindexing or asking (e.g. saveAll in Editor, or extractPdfUnits in Reader). */
  onEnsureIndexed?: (force?: boolean) => Promise<void>;
  /** Called when the user clicks any citation pill or related passage to jump directly there. */
  onJumpToCitation: (citation: ResolvedCitation) => void;
  /** Optional copy/insert quote action (e.g. insert into LaTeX editor). */
  onInsertCitationQuote?: (citation: ResolvedCitation) => void;
}

export function AskPanel({
  scope,
  title,
  indexing = false,
  indexProgress = null,
  hasUnsavedEdits = false,
  onEnsureIndexed,
  onJumpToCitation,
  onInsertCitationQuote,
}: AskPanelProps) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: assistantStatus } = useAssistantStatus();
  const { data: indexStatus, isLoading: indexLoading } = useAssistantIndexStatus(scope);
  const { data: messages = [], isLoading: chatLoading } = useAssistantChat(scope);

  const [input, setInput] = useState("");
  const [asking, setAsking] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [expandedSources, setExpandedSources] = useState<Record<number, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  const scopeKey = scope.kind === "paper" ? `paper:${scope.itemId}` : `project:${scope.projectId}`;
  const isBusyIndexing = indexing || reindexing;
  const starters = scope.kind === "paper" ? PAPER_STARTERS : PROJECT_STARTERS;

  // Reset input & scroll to latest message whenever the document scope changes.
  useEffect(() => {
    setInput("");
    setExpandedSources({});
  }, [scopeKey]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, asking, scopeKey]);

  const modelLabel = useMemo(() => {
    if (!assistantStatus) return null;
    if (assistantStatus.state === "downloading") return "Downloading model…";
    if (assistantStatus.state === "calibrating") return "Calibrating…";
    if (assistantStatus.generatorModelId) {
      return assistantStatus.generatorModelId.replace(/-q4km$/i, "").replace(/-/g, " ");
    }
    if (assistantStatus.installedModelIds.length > 0) {
      return assistantStatus.installedModelIds[0].replace(/-q4km$/i, "").replace(/-/g, " ");
    }
    return null;
  }, [assistantStatus]);

  async function handleReindex() {
    if (isBusyIndexing || asking) return;
    setReindexing(true);
    try {
      if (onEnsureIndexed) {
        await onEnsureIndexed(true);
      } else if (scope.kind === "project") {
        await api.assistantReindexProject(scope.projectId);
      }
      await qc.invalidateQueries({ queryKey: keys.assistantIndexStatus(scope) });
      toast.success("Document index updated");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setReindexing(false);
    }
  }

  async function submitQuestion(rawQuestion: string) {
    const question = rawQuestion.trim();
    if (!question || asking || isBusyIndexing) return;
    setInput("");
    setAsking(true);
    try {
      // Ensure this document is indexed and up to date (save-first for Editor, hash-cached for PDF).
      if (onEnsureIndexed && (!indexStatus?.indexed || indexStatus.stale || hasUnsavedEdits)) {
        await onEnsureIndexed(false);
        await qc.invalidateQueries({ queryKey: keys.assistantIndexStatus(scope) });
      }
      await api.assistantAsk(scope, question);
      await qc.invalidateQueries({ queryKey: keys.assistantChat(scope) });
      await qc.invalidateQueries({ queryKey: keys.assistantIndexStatus(scope) });
    } catch (e) {
      toast.error(errorMessage(e));
      setInput(question);
    } finally {
      setAsking(false);
    }
  }

  async function handleClearChat() {
    if (messages.length === 0 || asking) return;
    if (!window.confirm("Clear this document's Paper Intelligence chat history?")) return;
    try {
      await api.assistantClearChat(scope);
      await qc.invalidateQueries({ queryKey: keys.assistantChat(scope) });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const staleCount = (indexStatus?.changedFiles ?? 0) + (hasUnsavedEdits ? 1 : 0);
  const showStaleChip =
    scope.kind === "project" && indexStatus?.indexed && (indexStatus.stale || hasUnsavedEdits);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-panel text-[12.5px]">
      {/* Scoped header & index status */}
      <div className="shrink-0 border-b border-line bg-sunken/40 px-2.5 py-2">
        <div className="flex items-center gap-1.5">
          <Sparkles size={13} className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate font-medium text-ink" title={title}>
            Ask this {scope.kind === "paper" ? "paper" : "draft"}
          </span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClearChat()}
              disabled={asking}
              title="Clear chat history for this document only"
              className="rounded p-1 text-muted hover:bg-sunken hover:text-danger disabled:opacity-40"
            >
              <Trash2 size={12} />
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate("/settings")}
            title="Paper Intelligence settings"
            className="rounded p-1 text-muted hover:bg-sunken hover:text-ink"
          >
            <Settings size={12} />
          </button>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
          {isBusyIndexing ? (
            <span className="inline-flex items-center gap-1 rounded bg-accent-soft px-1.5 py-0.5 text-accent">
              <Loader2 size={10} className="animate-spin" />
              {indexProgress
                ? `Indexing… ${indexProgress.done}/${indexProgress.total}p`
                : "Indexing…"}
            </span>
          ) : indexLoading ? (
            <span className="inline-flex items-center gap-1 text-muted">
              <Loader2 size={10} className="animate-spin" /> Checking index…
            </span>
          ) : showStaleChip ? (
            <button
              type="button"
              onClick={() => void handleReindex()}
              className="inline-flex items-center gap-1 rounded bg-warn/15 px-1.5 py-0.5 font-medium text-warn hover:bg-warn/25"
              title="Save and refresh this draft's index"
            >
              <RefreshCw size={10} />
              {staleCount > 0 ? `${staleCount} changed · Reindex` : "Draft edited · Reindex"}
            </button>
          ) : indexStatus?.indexed ? (
            <span
              className="inline-flex items-center gap-1 rounded bg-ok/10 px-1.5 py-0.5 text-ok"
              title="Cached locally — isolated to this document"
            >
              <ShieldCheck size={10} />
              Indexed · {indexStatus.unitCount} passages
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void handleReindex()}
              className="inline-flex items-center gap-1 rounded border border-line bg-panel px-1.5 py-0.5 text-ink hover:border-accent"
            >
              <FileSearch size={10} /> Index now
            </button>
          )}

          {modelLabel ? (
            <span className="truncate rounded bg-sunken px-1.5 py-0.5 text-[10.5px] text-muted">
              Local · {modelLabel}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => navigate("/settings")}
              className="rounded bg-sunken px-1.5 py-0.5 text-[10.5px] text-accent hover:underline"
            >
              Set up local model
            </button>
          )}
        </div>
      </div>

      {/* Chat transcript */}
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-2.5 py-3">
        {chatLoading ? (
          <div className="flex items-center gap-2 py-6 text-muted">
            <Loader2 size={14} className="animate-spin" /> Loading chat…
          </div>
        ) : messages.length === 0 ? (
          <div className="space-y-3 py-1">
            <div className="rounded-lg border border-line bg-sunken/40 p-2.5 text-[11.5px] leading-relaxed text-muted">
              <div className="mb-1 flex items-center gap-1.5 font-medium text-ink">
                <BookOpen size={12} className="text-accent" />
                Grounded only in this {scope.kind === "paper" ? "PDF" : "manuscript"}
              </div>
              Every answer cites exact passages from this document only — never mixed with other
              papers. Click any citation badge to jump directly to the exact{" "}
              {scope.kind === "paper" ? "page and highlight" : "file and line"}.
            </div>

            <div className="space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">
                Try asking
              </div>
              {starters.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={asking || isBusyIndexing}
                  onClick={() => void submitQuestion(q)}
                  className="block w-full rounded-lg border border-line bg-panel px-2.5 py-1.5 text-left text-[12px] text-ink transition hover:border-accent hover:bg-accent-soft/40 disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <ChatBubble
              key={msg.id}
              msg={msg}
              sourcesExpanded={!!expandedSources[msg.id]}
              onToggleSources={() =>
                setExpandedSources((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
              }
              onJumpToCitation={onJumpToCitation}
              onInsertCitationQuote={onInsertCitationQuote}
              onOpenSettings={() => navigate("/settings")}
            />
          ))
        )}

        {asking && (
          <div className="flex items-center gap-2 rounded-lg border border-line bg-sunken/60 px-3 py-2 text-[12px] text-muted">
            <Loader2 size={13} className="animate-spin text-accent" />
            Searching passages and verifying citations…
          </div>
        )}
      </div>

      {/* Input composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuestion(input);
        }}
        className="shrink-0 border-t border-line bg-panel p-2"
      >
        <div className="flex items-end gap-1.5 rounded-lg border border-line bg-sunken/50 px-2 py-1.5 focus-within:border-accent focus-within:bg-panel">
          <textarea
            value={input}
            rows={1}
            disabled={asking || isBusyIndexing}
            placeholder={
              isBusyIndexing
                ? "Indexing document…"
                : `Ask about this ${scope.kind === "paper" ? "paper" : "draft"}…`
            }
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void submitQuestion(input);
              }
            }}
            className="field-sizing-content max-h-28 min-h-[22px] flex-1 resize-none bg-transparent text-[12.5px] leading-snug text-ink placeholder:text-muted/70 focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!input.trim() || asking || isBusyIndexing}
            title="Ask (Enter)"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent text-white transition hover:brightness-110 disabled:opacity-40"
          >
            <CornerDownLeft size={12} />
          </button>
        </div>
        <div className="mt-1 flex items-center justify-between px-0.5 text-[10px] text-muted">
          <span>Verified against indexed text · zero outside facts</span>
          {scope.kind === "paper" && indexStatus?.indexed && (
            <button
              type="button"
              onClick={() => void handleReindex()}
              disabled={isBusyIndexing || asking}
              className="hover:text-ink disabled:opacity-40"
              title="Re-extract PDF passages"
            >
              Reindex
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

function ChatBubble({
  msg,
  sourcesExpanded,
  onToggleSources,
  onJumpToCitation,
  onInsertCitationQuote,
  onOpenSettings,
}: {
  msg: ChatMessage;
  sourcesExpanded: boolean;
  onToggleSources: () => void;
  onJumpToCitation: (citation: ResolvedCitation) => void;
  onInsertCitationQuote?: (citation: ResolvedCitation) => void;
  onOpenSettings: () => void;
}) {
  if (msg.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[90%] rounded-xl rounded-br-sm bg-accent px-2.5 py-1.5 text-[12.5px] leading-snug text-white shadow-xs">
          {msg.content}
        </div>
      </div>
    );
  }

  const answer = msg.answer;
  const citationsById = useMemo(() => {
    const m = new Map<string, ResolvedCitation>();
    if (answer) {
      for (const c of answer.citations) m.set(c.evidenceId, c);
    }
    return m;
  }, [answer]);

  if (!answer) {
    return (
      <div className="rounded-xl border border-line bg-sunken/50 p-2.5 leading-relaxed text-ink">
        {msg.content}
      </div>
    );
  }

  const isGrounded = answer.result.answerable && answer.result.claims.length > 0 && !answer.result.abstained;

  return (
    <div className="space-y-2 rounded-xl border border-line bg-sunken/40 p-2.5 text-ink">
      {isGrounded ? (
        <>
          <div className="space-y-1.5 leading-relaxed">
            {answer.result.claims.map((claim, idx) => {
              const resolved = claim.evidenceIds
                .map((eid) => citationsById.get(eid))
                .filter((c): c is ResolvedCitation => Boolean(c));
              return (
                <p key={idx} className="select-text">
                  <span>{claim.text}</span>
                  {resolved.length > 0 && (
                    <span className="ml-1 inline-flex flex-wrap items-center gap-1 align-baseline">
                      {resolved.map((cit) => (
                        <button
                          key={cit.evidenceId}
                          type="button"
                          onClick={() => onJumpToCitation(cit)}
                          title={`${formatCitationLocation(cit)}${cit.sectionPath ? ` · ${cit.sectionPath}` : ""}\n“${cit.text.slice(0, 180)}”`}
                          className="inline-flex items-center gap-0.5 rounded bg-accent-soft px-1.5 py-px font-mono text-[10.5px] font-medium text-accent transition hover:bg-accent hover:text-white"
                        >
                          [{cit.index} · {formatCitationLocation(cit)}]
                        </button>
                      ))}
                    </span>
                  )}
                </p>
              );
            })}
          </div>

          {answer.citations.length > 0 && (
            <div className="border-t border-line/80 pt-1.5">
              <button
                type="button"
                onClick={onToggleSources}
                className="flex w-full items-center justify-between text-[11px] font-medium text-muted hover:text-ink"
              >
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck size={11} className="text-ok" />
                  Verified sources ({answer.citations.length}) ·{" "}
                  {Math.round(answer.result.confidence * 100)}% grounded
                </span>
                {sourcesExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>

              {sourcesExpanded && (
                <div className="mt-1.5 space-y-1.5">
                  {answer.citations.map((cit) => (
                    <CitationCard
                      key={cit.evidenceId}
                      cit={cit}
                      onJump={() => onJumpToCitation(cit)}
                      onInsert={onInsertCitationQuote ? () => onInsertCitationQuote(cit) : undefined}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="space-y-2">
          <div className="flex items-start gap-1.5 text-[12px] leading-snug text-ink">
            <AlertTriangle size={13} className="mt-0.5 shrink-0 text-warn" />
            <div>
              {answer.retrievalOnly ? (
                <span>
                  Local model isn&apos;t ready yet — showing the closest matching passages from this
                  document.{" "}
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="font-medium text-accent hover:underline"
                  >
                    Open Paper Intelligence settings
                  </button>
                </span>
              ) : answer.result.abstainReason === "notInDocument" ? (
                <span>
                  I couldn&apos;t find this in the document. Paper Intelligence abstains rather than
                  guessing.
                </span>
              ) : (
                <span>
                  I wasn&apos;t confident enough to verify a direct answer from the retrieved
                  passages.
                </span>
              )}
            </div>
          </div>

          {answer.related.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">
                Related passages (click to jump)
              </div>
              {answer.related.map((cit) => (
                <CitationCard
                  key={cit.evidenceId}
                  cit={cit}
                  onJump={() => onJumpToCitation(cit)}
                  onInsert={onInsertCitationQuote ? () => onInsertCitationQuote(cit) : undefined}
                />
              ))}
            </div>
          )}

          <div className="flex items-center justify-between pt-0.5">
            <AskCloudComingSoonButton compact />
          </div>
        </div>
      )}
    </div>
  );
}

function CitationCard({
  cit,
  onJump,
  onInsert,
}: {
  cit: ResolvedCitation;
  onJump: () => void;
  onInsert?: () => void;
}) {
  return (
    <div
      onClick={onJump}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onJump();
        }
      }}
      className="group cursor-pointer rounded-lg border border-line bg-panel p-2 text-[11.5px] transition hover:border-accent"
    >
      <div className="mb-1 flex items-center gap-1.5 text-[10.5px]">
        <span className="rounded bg-accent-soft px-1.5 py-px font-mono font-semibold text-accent">
          [{cit.index}] {formatCitationLocation(cit)}
        </span>
        {cit.sectionPath && (
          <span className="min-w-0 flex-1 truncate text-muted" title={cit.sectionPath}>
            {cit.sectionPath}
          </span>
        )}
        <span className="inline-flex shrink-0 items-center gap-0.5 text-accent opacity-80 group-hover:opacity-100">
          Jump <ArrowUpRight size={10} />
        </span>
      </div>
      <p className="line-clamp-3 font-serif leading-snug text-ink/90">“{cit.text}”</p>
      <div
        className="mt-1 flex items-center justify-end gap-1 opacity-0 transition group-hover:opacity-100"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() =>
            writeText(cit.text).then(() => toast.success("Passage copied to clipboard"))
          }
          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted hover:bg-sunken hover:text-ink"
        >
          <Copy size={10} /> Copy
        </button>
        {onInsert && (
          <button
            type="button"
            onClick={onInsert}
            className="inline-flex items-center gap-0.5 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent hover:bg-accent hover:text-white"
          >
            Insert quote
          </button>
        )}
      </div>
    </div>
  );
}
