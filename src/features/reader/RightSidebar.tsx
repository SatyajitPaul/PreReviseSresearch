import clsx from "clsx";
import {
  Copy,
  Download,
  FilePlus2,
  Highlighter,
  PenLine,
  Send,
  Sparkles,
  SquareDashed,
  StickyNote,
  Trash2,
} from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { BEFORE_UPDATE_EVENT } from "@/lib/updater";
import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { extractPdfUnitsFromDoc } from "@/lib/pdf";
import { useQueryClient } from "@tanstack/react-query";
import { keys, useItemNote, useProjects, useSaveItemNote } from "@/lib/queries";
import {
  ANNOTATION_COLORS,
  type Annotation,
  type AnnotationColor,
  type Item,
  type ItemNote,
  type Project,
  type ResolvedCitation,
} from "@/lib/types";
import { AskPanel } from "@/features/assistant/AskPanel";
import { writeText } from "@/features/library/clipboard";
import {
  formatLatexQuote,
  formatNoteQuote,
  useQuoteBridge,
} from "@/features/write/quoteBridge";
import { hlColor, useReaderUi } from "./store";
import { TabBtn } from "./LeftSidebar";

export type RightSidebarTab = "annotations" | "notes" | "ask";

export function RightSidebar({
  item,
  pdfDoc,
  annotations,
  requestedTab,
  onJump,
  onJumpToCitation,
  onRecolor,
  onComment,
  onDelete,
}: {
  item: Item;
  pdfDoc: PDFDocumentProxy | null;
  annotations: Annotation[];
  requestedTab?: { tab: RightSidebarTab; nonce: number } | null;
  onJump: (a: Annotation) => void;
  onJumpToCitation: (c: ResolvedCitation) => void;
  onRecolor: (id: number, color: AnnotationColor) => void;
  onComment: (id: number, comment: string) => void;
  onDelete: (id: number) => void;
}) {
  const [tab, setTab] = useState<RightSidebarTab>("annotations");
  const [exportingPdf, setExportingPdf] = useState(false);
  const [indexingPdf, setIndexingPdf] = useState(false);
  const [indexProgress, setIndexProgress] = useState<{ done: number; total: number } | null>(null);
  const qc = useQueryClient();
  const indexingRef = useRef(false);
  const scope = useMemo(() => ({ kind: "paper" as const, itemId: item.id }), [item.id]);

  useEffect(() => {
    if (requestedTab) setTab(requestedTab.tab);
  }, [requestedTab]);

  const ensurePdfIndexed = useCallback(
    async (force = false) => {
      if (indexingRef.current) return;
      const status = await api.assistantIndexStatus(scope).catch(() => null);
      if (!force && status?.indexed && !status.stale) return;
      if (!pdfDoc) return;
      indexingRef.current = true;
      setIndexingPdf(true);
      setIndexProgress({ done: 0, total: pdfDoc.numPages });
      try {
        const units = await extractPdfUnitsFromDoc(pdfDoc, (done, total) => {
          setIndexProgress({ done, total });
        });
        await api.assistantIndexPaper(item.id, units);
        await qc.invalidateQueries({ queryKey: keys.assistantIndexStatus(scope) });
      } finally {
        indexingRef.current = false;
        setIndexingPdf(false);
        setIndexProgress(null);
      }
    },
    [item.id, pdfDoc, qc, scope],
  );

  // When the user opens the Ask tab on a PDF, index & extract once (cached by content hash).
  useEffect(() => {
    if (tab !== "ask" || !pdfDoc) return;
    void ensurePdfIndexed(false).catch((e) => toast.error(errorMessage(e)));
  }, [tab, pdfDoc, ensurePdfIndexed]);

  async function exportAnnotatedPdf() {
    if (!item.pdfPath) return toast.info("No PDF attached to export.");
    const path = await save({
      defaultPath: `${item.citekey || "paper"}-annotated.pdf`,
      filters: [{ name: "PDF Document", extensions: ["pdf"] }],
    }).catch(() => null);
    if (!path) return;
    setExportingPdf(true);
    try {
      const res = await api.exportAnnotatedPdf(item.id, path);
      toast.success(
        `Exported annotated PDF (${res.annotationsWritten} annotation${res.annotationsWritten === 1 ? "" : "s"} on ${res.pagesUpdated} page${res.pagesUpdated === 1 ? "" : "s"})`,
      );
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExportingPdf(false);
    }
  }

  async function exportNotes() {
    let md: string;
    try {
      md = await api.exportAnnotationsMarkdown(item.id);
    } catch (e) {
      return toast.error(errorMessage(e));
    }
    const path = await save({
      defaultPath: `${item.citekey || "notes"}-notes.md`,
      filters: [{ name: "Markdown", extensions: ["md"] }],
    }).catch(() => null);
    if (!path) return;
    try {
      await writeTextFile(path, md);
      toast.success("Notes exported");
    } catch (e) {
      // Real write failure (disk, permissions): don't lose the export.
      await writeText(md);
      toast.error(`Couldn't save the file (${errorMessage(e)}). The Markdown was copied to the clipboard`);
    }
  }

  return (
    <aside className="flex w-[320px] shrink-0 flex-col border-l border-line bg-panel">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line px-2 text-[12px]">
        <TabBtn active={tab === "annotations"} onClick={() => setTab("annotations")}>
          Annotations{annotations.length ? ` (${annotations.length})` : ""}
        </TabBtn>
        <TabBtn active={tab === "notes"} onClick={() => setTab("notes")}>
          Notes
        </TabBtn>
        <TabBtn active={tab === "ask"} onClick={() => setTab("ask")}>
          <span className="inline-flex items-center gap-1">
            <Sparkles size={11} /> Ask
          </span>
        </TabBtn>
        <div className="flex-1" />
        <button
          title="Save a copy of this PDF with all highlights, notes, and areas embedded inside"
          disabled={exportingPdf || !item.pdfPath}
          onClick={() => void exportAnnotatedPdf()}
          className="flex h-6 items-center gap-1 rounded px-1.5 text-muted hover:bg-sunken hover:text-ink disabled:opacity-40"
        >
          <Download size={12} /> {exportingPdf ? "Saving…" : "PDF"}
        </button>
        <button
          title="Export notes and highlights as Markdown"
          onClick={exportNotes}
          className="flex h-6 items-center gap-1 rounded px-1.5 text-muted hover:bg-sunken hover:text-ink"
        >
          <Download size={12} /> MD
        </button>
      </div>
      {tab === "annotations" ? (
        <AnnotationList
          item={item}
          annotations={annotations}
          onJump={onJump}
          onRecolor={onRecolor}
          onComment={onComment}
          onDelete={onDelete}
        />
      ) : tab === "notes" ? (
        <NotesEditor key={item.id} itemId={item.id} />
      ) : (
        <AskPanel
          key={item.id}
          scope={scope}
          title={item.title || "Untitled paper"}
          indexing={indexingPdf}
          indexProgress={indexProgress}
          onEnsureIndexed={ensurePdfIndexed}
          onJumpToCitation={onJumpToCitation}
        />
      )}
    </aside>
  );
}

function AnnotationList({
  item,
  annotations,
  onJump,
  onRecolor,
  onComment,
  onDelete,
}: {
  item: Item;
  annotations: Annotation[];
  onJump: (a: Annotation) => void;
  onRecolor: (id: number, color: AnnotationColor) => void;
  onComment: (id: number, comment: string) => void;
  onDelete: (id: number) => void;
}) {
  const selectedId = useReaderUi((s) => s.selectedId);
  const { data: projects = [] } = useProjects();
  const lastProjectId = useQuoteBridge((s) => s.lastProjectId);
  const queueInsert = useQuoteBridge((s) => s.queueInsert);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [sendingId, setSendingId] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);

  const orderedProjects = useMemo(() => {
    if (lastProjectId == null) return projects;
    return [...projects].sort((a, b) =>
      a.id === lastProjectId ? -1 : b.id === lastProjectId ? 1 : 0,
    );
  }, [projects, lastProjectId]);

  const sendToEditor = (project: Project, ann: Annotation) => {
    const snippet = formatLatexQuote(item, ann);
    queueInsert(project.id, snippet, item.citekey || item.title);
    setSendingId(null);
    navigate(`/write/${project.id}`);
  };

  const appendToNotes = async (project: Project, ann: Annotation) => {
    setSendingId(null);
    try {
      const existing = await api.getProjectNote(project.id);
      const addition = formatNoteQuote(item, ann);
      const nextBody = existing?.body?.trim()
        ? `${existing.body.trimEnd()}\n\n${addition}\n`
        : `${addition}\n`;
      await api.saveProjectNote(project.id, nextBody);
      qc.invalidateQueries({ queryKey: keys.projectNote(project.id) });
      toast.success(`Added to “${project.title}” Quick Notes`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const groups = useMemo(() => {
    const m = new Map<number, Annotation[]>();
    for (const a of annotations) {
      const g = m.get(a.page);
      if (g) g.push(a);
      else m.set(a.page, [a]);
    }
    return [...m.entries()].sort((x, y) => x[0] - y[0]);
  }, [annotations]);

  useEffect(() => {
    if (selectedId == null) return;
    list.current?.querySelector(`[data-ann="${selectedId}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  if (!annotations.length)
    return (
      <div className="p-4 text-[12px] leading-relaxed text-muted">
        No annotations yet. Select text and pick a colour, or use the <b>Highlight (H)</b>,{" "}
        <b>Note (N)</b> and <b>Area (A)</b> tools.
      </div>
    );

  return (
    <div ref={list} className="min-h-0 flex-1 overflow-y-auto p-2">
      {groups.map(([page, items]) => (
        <section key={page} className="mb-2">
          <div className="px-1 py-1 text-[11px] font-medium uppercase tracking-wide text-muted">
            Page {page}
          </div>
          {items.map((a) => (
            <AnnotationCard
              key={a.id}
              item={item}
              a={a}
              selected={a.id === selectedId}
              projects={orderedProjects}
              lastProjectId={lastProjectId}
              sendOpen={sendingId === a.id}
              onToggleSend={() => setSendingId((cur) => (cur === a.id ? null : a.id))}
              onSendToEditor={(p) => sendToEditor(p, a)}
              onAppendToNotes={(p) => void appendToNotes(p, a)}
              onJump={onJump}
              onRecolor={onRecolor}
              onComment={onComment}
              onDelete={onDelete}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

const KIND_ICON = { highlight: Highlighter, note: StickyNote, area: SquareDashed };

const AnnotationCard = memo(function AnnotationCard({
  item,
  a,
  selected,
  projects,
  lastProjectId,
  sendOpen,
  onToggleSend,
  onSendToEditor,
  onAppendToNotes,
  onJump,
  onRecolor,
  onComment,
  onDelete,
}: {
  item: Item;
  a: Annotation;
  selected: boolean;
  projects: Project[];
  lastProjectId: number | null;
  sendOpen: boolean;
  onToggleSend: () => void;
  onSendToEditor: (p: Project) => void;
  onAppendToNotes: (p: Project) => void;
  onJump: (a: Annotation) => void;
  onRecolor: (id: number, color: AnnotationColor) => void;
  onComment: (id: number, comment: string) => void;
  onDelete: (id: number) => void;
}) {
  const [draft, setDraft] = useState(a.comment);
  useEffect(() => setDraft(a.comment), [a.comment]);
  const pending = a.id < 0; // optimistic placeholder, not saved yet
  const Icon = KIND_ICON[a.kind];

  return (
    <div
      data-ann={a.id}
      onClick={() => onJump(a)}
      className={clsx(
        "group relative mb-1.5 cursor-default rounded-lg border bg-panel p-2 text-[12.5px]",
        selected ? "border-accent" : "border-line hover:border-muted/40",
        pending && "opacity-60",
      )}
      style={{ borderLeft: `3px solid ${hlColor(a.color)}` }}
    >
      <div className="flex items-start gap-1.5">
        <Icon size={12} className="mt-0.5 shrink-0 text-muted" />
        {a.quote ? (
          <p className="line-clamp-4 min-w-0 flex-1 font-serif leading-snug select-text">
            “{a.quote}”
          </p>
        ) : (
          <p className="min-w-0 flex-1 italic text-muted">
            {a.kind === "area" ? "Area" : "Note"}
          </p>
        )}
      </div>
      <textarea
        value={draft}
        disabled={pending}
        rows={1}
        placeholder="Add a comment…"
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== a.comment && onComment(a.id, draft)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            setDraft(a.comment);
            e.currentTarget.blur();
          } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.blur();
        }}
        className="mt-1.5 field-sizing-content block max-h-40 min-h-[26px] w-full resize-none rounded border border-transparent bg-sunken/60 px-1.5 py-1 text-[12.5px] text-ink placeholder:text-muted/70 focus:border-accent focus:bg-panel focus:outline-none"
      />
      <div
        className={clsx(
          "mt-1.5 flex items-center gap-1",
          !selected && !sendOpen && "opacity-0 group-hover:opacity-100 focus-within:opacity-100",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {ANNOTATION_COLORS.map((c) => (
          <button
            key={c}
            disabled={pending}
            title={c}
            onClick={() => c !== a.color && onRecolor(a.id, c)}
            className={clsx(
              "h-3.5 w-3.5 rounded-full",
              c === a.color && "ring-2 ring-ink/50 ring-offset-1 ring-offset-panel",
            )}
            style={{ background: hlColor(c) }}
          />
        ))}
        <div className="flex-1" />
        <button
          type="button"
          disabled={pending}
          title="Send quote & citation to a manuscript or its Quick Notes"
          onClick={onToggleSend}
          className={clsx(
            "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px]",
            sendOpen
              ? "bg-accent-soft text-accent"
              : "text-muted hover:bg-sunken hover:text-ink",
          )}
        >
          <Send size={11} /> Paper
        </button>
        {a.quote && (
          <button
            title="Copy quote with \cite"
            onClick={() =>
              writeText(formatLatexQuote(item, a)).then(() =>
                toast.success("Quote & citation copied"),
              )
            }
            className="rounded p-1 text-muted hover:bg-sunken hover:text-ink"
          >
            <Copy size={12} />
          </button>
        )}
        <button
          title="Delete"
          disabled={pending}
          onClick={() => window.confirm("Delete this annotation?") && onDelete(a.id)}
          className="rounded p-1 text-muted hover:bg-sunken hover:text-danger"
        >
          <Trash2 size={12} />
        </button>
      </div>
      {sendOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="mt-2 rounded-lg border border-line bg-sunken/90 p-2 text-[11.5px]"
        >
          <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wide text-muted">
            <span>Send to manuscript</span>
            {item.citekey && <span className="font-mono lowercase">{`\\cite{${item.citekey}}`}</span>}
          </div>
          {projects.length === 0 ? (
            <div className="text-muted">Create a manuscript in Write first.</div>
          ) : (
            <div className="flex max-h-40 flex-col gap-1 overflow-y-auto">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-1 rounded-md border border-line/70 bg-panel px-2 py-1"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-ink">
                      {p.title}
                      {p.id === lastProjectId && (
                        <span className="ml-1 rounded bg-accent-soft px-1 py-px text-[9.5px] text-accent">
                          Recent
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    title="Open manuscript and insert quote at cursor"
                    onClick={() => onSendToEditor(p)}
                    className="inline-flex shrink-0 items-center gap-1 rounded bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-medium text-accent hover:bg-accent hover:text-white"
                  >
                    <PenLine size={10} /> Editor
                  </button>
                  <button
                    type="button"
                    title="Append quote to Research Hub Quick Notes"
                    onClick={() => onAppendToNotes(p)}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-line bg-sunken px-1.5 py-0.5 text-[10.5px] text-ink hover:border-accent"
                  >
                    <FilePlus2 size={10} /> Notes
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

function NotesEditor({ itemId }: { itemId: number }) {
  const { data: note, isLoading } = useItemNote(itemId);
  const saveNote = useSaveItemNote(itemId);
  const qc = useQueryClient();
  const [body, setBody] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "dirty" | "saving" | "saved">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef<string | null>(null);

  // Initialise from the server once.
  useEffect(() => {
    if (body === null && !isLoading) setBody(note?.body ?? "");
  }, [note, isLoading, body]);

  const flush = () => {
    clearTimeout(timer.current);
    const text = latest.current;
    if (text === null) return;
    latest.current = null;
    setStatus("saving");
    saveNote.mutate(text, {
      onSuccess: () => setStatus((s) => (s === "saving" ? "saved" : s)),
      onError: (e) => {
        latest.current ??= text;
        setStatus("dirty");
        toast.error(errorMessage(e));
      },
    });
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;

  // Save pending edits when leaving the tab or the reader.
  useEffect(() => () => flushRef.current(), []);

  // Save pending edits immediately before an app update installs and restarts.
  useEffect(() => {
    const onBeforeUpdate = () => flushRef.current();
    window.addEventListener(BEFORE_UPDATE_EVENT, onBeforeUpdate);
    return () => window.removeEventListener(BEFORE_UPDATE_EVENT, onBeforeUpdate);
  }, []);

  if (body === null) return <div className="p-4 text-[12px] text-muted">Loading…</div>;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <textarea
        value={body}
        placeholder="Your notes on this paper: summary, method, critique, ideas…"
        onChange={(e) => {
          const text = e.target.value;
          setBody(text);
          latest.current = text;
          // Keep the cache current so a quick tab switch remounts with this text, not stale data.
          qc.setQueryData<ItemNote | null>(keys.itemNote(itemId), (old) => ({
            id: old?.id ?? 0,
            itemId,
            modifiedAt: old?.modifiedAt ?? "",
            body: text,
          }));
          setStatus("dirty");
          clearTimeout(timer.current);
          timer.current = setTimeout(() => flushRef.current(), 800);
        }}
        onBlur={() => flushRef.current()}
        className="min-h-0 flex-1 resize-none bg-panel p-3 font-serif text-[14px] leading-relaxed text-ink placeholder:text-muted/70 focus:outline-none"
      />
      <div className="flex h-7 shrink-0 items-center border-t border-line px-3 text-[11px] text-muted">
        {status === "saving" ? "Saving…" : status === "dirty" ? "Edited" : status === "saved" ? "Saved" : note ? "Saved" : ""}
      </div>
    </div>
  );
}
