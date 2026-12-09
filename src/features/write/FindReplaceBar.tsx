import clsx from "clsx";
import {
  CaseSensitive,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileSearch,
  MessageSquareOff,
  Regex,
  Replace,
  ReplaceAll,
  Search,
  TextSelect,
  WholeWord,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  applyPreserveCase,
  findMatchesInText,
  searchProjectFiles,
  type ProjectSearchHit,
  type TextMatch,
} from "./findReplace";

export interface FindReplaceBarProps {
  open: boolean;
  initialQuery: string;
  showReplaceInitial: boolean;
  docText: string;
  selection: { from: number; to: number } | null;
  onMatchesChange: (matches: TextMatch[], activeIndex: number) => void;
  onSelectMatch: (m: TextMatch) => void;
  onReplaceOne: (m: TextMatch, replacement: string) => void;
  onReplaceAll: (edits: { from: number; to: number; insert: string }[]) => void;
  onLoadAllTexFiles: () => Promise<{ path: string; content: string }[]>;
  onJumpToFile: (file: string, line: number) => void;
  onClose: () => void;
}

const EMPTY_MATCH_RES = { matches: [] as TextMatch[], error: null as string | null };
const EMPTY_PROJECT_RES = { hits: [] as ProjectSearchHit[], error: null as string | null };

function Toggle({
  active,
  onClick,
  title,
  children,
  disabled,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={clsx(
        "inline-flex h-6 w-6 items-center justify-center rounded border text-[11px] transition disabled:opacity-40",
        active
          ? "border-accent bg-accent-soft text-accent"
          : "border-transparent text-muted hover:bg-sunken hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

export function FindReplaceBar({
  open,
  initialQuery,
  showReplaceInitial,
  docText,
  selection,
  onMatchesChange,
  onSelectMatch,
  onReplaceOne,
  onReplaceAll,
  onLoadAllTexFiles,
  onJumpToFile,
  onClose,
}: FindReplaceBarProps) {
  const [scope, setScope] = useState<"file" | "project">("file");
  const [showReplace, setShowReplace] = useState(showReplaceInitial);
  const [query, setQuery] = useState(initialQuery);
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [regex, setRegex] = useState(false);
  const [preserveCase, setPreserveCase] = useState(false);
  const [skipLatexComments, setSkipLatexComments] = useState(false);
  const [inSelection, setInSelection] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [projectFiles, setProjectFiles] = useState<{ path: string; content: string }[]>([]);
  const [loadingProject, setLoadingProject] = useState(false);

  const findInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const frozenSelection = useRef<{ from: number; to: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    if (initialQuery) setQuery(initialQuery);
    setShowReplace(showReplaceInitial);
    frozenSelection.current = selection && selection.to > selection.from ? selection : null;
    setTimeout(() => {
      const target = showReplaceInitial ? replaceInputRef.current : findInputRef.current;
      target?.focus();
      target?.select();
    }, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialQuery, showReplaceInitial]);

  useEffect(() => {
    if (!open || scope !== "project") return;
    let cancelled = false;
    setLoadingProject(true);
    onLoadAllTexFiles()
      .then((list) => {
        if (!cancelled) setProjectFiles(list);
      })
      .finally(() => {
        if (!cancelled) setLoadingProject(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, scope, onLoadAllTexFiles]);

  const { matches, error } = useMemo(() => {
    if (!open || scope !== "file") return EMPTY_MATCH_RES;
    return findMatchesInText(docText, query, {
      caseSensitive,
      wholeWord,
      regex,
      skipLatexComments,
      inSelection: inSelection ? frozenSelection.current : null,
    });
  }, [open, scope, docText, query, caseSensitive, wholeWord, regex, skipLatexComments, inSelection]);

  const projectRes = useMemo(() => {
    if (!open || scope !== "project") return EMPTY_PROJECT_RES;
    return searchProjectFiles(projectFiles, query, {
      caseSensitive,
      wholeWord,
      regex,
      skipLatexComments,
    });
  }, [open, scope, projectFiles, query, caseSensitive, wholeWord, regex, skipLatexComments]);

  const clampedIdx = matches.length === 0 ? -1 : Math.min(activeIdx, matches.length - 1);

  useEffect(() => {
    if (!open || scope !== "file") {
      onMatchesChange([], -1);
      return;
    }
    onMatchesChange(matches, clampedIdx);
  }, [open, scope, matches, clampedIdx, onMatchesChange]);

  if (!open) return null;

  function step(delta: number) {
    if (matches.length === 0) return;
    const next = (clampedIdx + delta + matches.length) % matches.length;
    setActiveIdx(next);
    onSelectMatch(matches[next]);
  }

  function handleReplaceOne() {
    if (clampedIdx < 0 || !matches[clampedIdx]) return;
    const m = matches[clampedIdx];
    const insert = preserveCase ? applyPreserveCase(m.text, replacement) : replacement;
    if (inSelection && frozenSelection.current) {
      const delta = insert.length - (m.to - m.from);
      frozenSelection.current = {
        from: frozenSelection.current.from,
        to: Math.max(frozenSelection.current.from, frozenSelection.current.to + delta),
      };
    }
    onReplaceOne(m, insert);
  }

  function handleReplaceAll() {
    if (matches.length === 0) return;
    let totalDelta = 0;
    const edits = matches.map((m) => {
      const insert = preserveCase ? applyPreserveCase(m.text, replacement) : replacement;
      totalDelta += insert.length - (m.to - m.from);
      return { from: m.from, to: m.to, insert };
    });
    if (inSelection && frozenSelection.current) {
      frozenSelection.current = {
        from: frozenSelection.current.from,
        to: Math.max(frozenSelection.current.from, frozenSelection.current.to + totalDelta),
      };
    }
    onReplaceAll(edits);
  }

  const activeError = scope === "file" ? error : projectRes.error;

  return (
    <div
      className="absolute right-3 top-2 z-30 w-[420px] max-w-[calc(100%-24px)] rounded-xl border border-line bg-panel shadow-lg"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
    >
      {/* Top scope strip */}
      <div className="flex items-center gap-1 border-b border-line/70 px-2.5 py-1 text-[11px]">
        <button
          type="button"
          onClick={() => setScope("file")}
          className={clsx(
            "inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition",
            scope === "file" ? "bg-accent-soft text-accent" : "text-muted hover:text-ink",
          )}
        >
          <Search size={11} /> This file
        </button>
        <button
          type="button"
          onClick={() => setScope("project")}
          className={clsx(
            "inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition",
            scope === "project" ? "bg-accent-soft text-accent" : "text-muted hover:text-ink",
          )}
        >
          <FileSearch size={11} /> All .tex files
        </button>
        <div className="flex-1" />
        {scope === "file" && (
          <span className="tabular-nums text-muted">
            {query
              ? matches.length > 0
                ? `${clampedIdx + 1} / ${matches.length}`
                : "No matches"
              : ""}
          </span>
        )}
        {scope === "project" && query && (
          <span className="tabular-nums text-muted">
            {loadingProject ? "Searching…" : `${projectRes.hits.length} hit${projectRes.hits.length === 1 ? "" : "s"}`}
          </span>
        )}
        <button
          type="button"
          onClick={onClose}
          className="ml-1 rounded p-0.5 text-muted hover:bg-sunken hover:text-ink"
          aria-label="Close find and replace"
        >
          <X size={13} />
        </button>
      </div>

      {/* Find & Replace rows */}
      <div className="space-y-1.5 p-2">
        <div className="flex items-center gap-1">
          {scope === "file" && (
            <button
              type="button"
              onClick={() => setShowReplace((s) => !s)}
              className="rounded p-1 text-muted hover:bg-sunken hover:text-ink"
              title={showReplace ? "Hide replace" : "Show replace (Ctrl+H)"}
            >
              {showReplace ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
          )}
          <div className="relative flex flex-1 items-center">
            <input
              ref={findInputRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && scope === "file") {
                  e.preventDefault();
                  step(e.shiftKey ? -1 : 1);
                }
              }}
              placeholder="Find in LaTeX…"
              className={clsx(
                "h-7 w-full rounded-md border bg-sunken/60 px-2 text-[12px] text-ink placeholder:text-muted/70 focus:outline-none",
                activeError ? "border-danger" : "border-line focus:border-accent",
              )}
            />
          </div>
          {scope === "file" && (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => step(-1)}
                disabled={matches.length === 0}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-sunken hover:text-ink disabled:opacity-40"
                title="Previous match (Shift+Enter)"
              >
                <ChevronUp size={14} />
              </button>
              <button
                type="button"
                onClick={() => step(1)}
                disabled={matches.length === 0}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-sunken hover:text-ink disabled:opacity-40"
                title="Next match (Enter)"
              >
                <ChevronDown size={14} />
              </button>
            </div>
          )}
        </div>

        {/* Options bar */}
        <div className="flex flex-wrap items-center gap-1 pl-6">
          <Toggle
            active={caseSensitive}
            onClick={() => setCaseSensitive((v) => !v)}
            title="Match case (Aa)"
          >
            <CaseSensitive size={13} />
          </Toggle>
          <Toggle
            active={wholeWord}
            onClick={() => setWholeWord((v) => !v)}
            title="Match whole word"
          >
            <WholeWord size={13} />
          </Toggle>
          <Toggle active={regex} onClick={() => setRegex((v) => !v)} title="Regular expression">
            <Regex size={13} />
          </Toggle>
          <Toggle
            active={skipLatexComments}
            onClick={() => setSkipLatexComments((v) => !v)}
            title="Ignore LaTeX comments (% ...)"
          >
            <MessageSquareOff size={13} />
          </Toggle>
          {scope === "file" && (
            <Toggle
              active={inSelection}
              disabled={!frozenSelection.current}
              onClick={() => setInSelection((v) => !v)}
              title={
                frozenSelection.current
                  ? "Search only inside selected text"
                  : "Select text first to search within selection"
              }
            >
              <TextSelect size={13} />
            </Toggle>
          )}
          {scope === "file" && showReplace && (
            <button
              type="button"
              onClick={() => setPreserveCase((v) => !v)}
              title="Preserve original word casing on replace"
              className={clsx(
                "ml-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition",
                preserveCase
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-transparent text-muted hover:bg-sunken hover:text-ink",
              )}
            >
              Preserve case
            </button>
          )}
        </div>

        {activeError && <div className="pl-6 text-[11px] text-danger">{activeError}</div>}

        {/* Replace row */}
        {scope === "file" && showReplace && (
          <div className="flex items-center gap-1 pl-6">
            <input
              ref={replaceInputRef}
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleReplaceOne();
                }
              }}
              placeholder="Replace with…"
              className="h-7 flex-1 rounded-md border border-line bg-sunken/60 px-2 text-[12px] text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none"
            />
            <button
              type="button"
              onClick={handleReplaceOne}
              disabled={clampedIdx < 0}
              title="Replace current match"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-panel px-2 text-[11px] font-medium hover:bg-sunken disabled:opacity-40"
            >
              <Replace size={12} /> Replace
            </button>
            <button
              type="button"
              onClick={handleReplaceAll}
              disabled={matches.length === 0}
              title="Replace all matches"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-panel px-2 text-[11px] font-medium hover:bg-sunken disabled:opacity-40"
            >
              <ReplaceAll size={12} /> All
            </button>
          </div>
        )}

        {/* Project-wide results */}
        {scope === "project" && query && !activeError && (
          <div className="max-h-56 overflow-y-auto rounded-lg border border-line bg-sunken/40">
            {projectRes.hits.length === 0 ? (
              <div className="px-3 py-2 text-[11px] text-muted">
                {loadingProject ? "Scanning project files…" : "No matches across project .tex files."}
              </div>
            ) : (
              projectRes.hits.map((h, i) => (
                <button
                  key={`${h.file}:${h.line}:${h.col}:${i}`}
                  type="button"
                  onClick={() => onJumpToFile(h.file, h.line)}
                  className="flex w-full items-start gap-2 border-b border-line/50 px-2.5 py-1.5 text-left text-[11px] hover:bg-panel"
                >
                  <span className="shrink-0 font-mono text-[10px] text-accent">
                    {h.file}:{h.line}
                  </span>
                  <span className="truncate font-mono text-muted">{h.preview}</span>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
