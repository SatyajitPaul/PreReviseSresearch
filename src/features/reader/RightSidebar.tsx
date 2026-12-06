import clsx from "clsx";
import { Copy, Download, Highlighter, SquareDashed, StickyNote, Trash2 } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { BEFORE_UPDATE_EVENT } from "@/lib/updater";
import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { useQueryClient } from "@tanstack/react-query";
import { keys, useItemNote, useSaveItemNote } from "@/lib/queries";
import {
  ANNOTATION_COLORS,
  type Annotation,
  type AnnotationColor,
  type Item,
  type ItemNote,
} from "@/lib/types";
import { writeText } from "@/features/library/clipboard";
import { hlColor, useReaderUi } from "./store";
import { TabBtn } from "./LeftSidebar";

export function RightSidebar({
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
  const [tab, setTab] = useState<"annotations" | "notes">("annotations");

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
        <div className="flex-1" />
        <button
          title="Export notes and highlights as Markdown"
          onClick={exportNotes}
          className="flex h-6 items-center gap-1 rounded px-1.5 text-muted hover:bg-sunken hover:text-ink"
        >
          <Download size={13} /> Export
        </button>
      </div>
      {tab === "annotations" ? (
        <AnnotationList
          annotations={annotations}
          onJump={onJump}
          onRecolor={onRecolor}
          onComment={onComment}
          onDelete={onDelete}
        />
      ) : (
        <NotesEditor key={item.id} itemId={item.id} />
      )}
    </aside>
  );
}

function AnnotationList({
  annotations,
  onJump,
  onRecolor,
  onComment,
  onDelete,
}: {
  annotations: Annotation[];
  onJump: (a: Annotation) => void;
  onRecolor: (id: number, color: AnnotationColor) => void;
  onComment: (id: number, comment: string) => void;
  onDelete: (id: number) => void;
}) {
  const selectedId = useReaderUi((s) => s.selectedId);
  const list = useRef<HTMLDivElement>(null);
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
              a={a}
              selected={a.id === selectedId}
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
  a,
  selected,
  onJump,
  onRecolor,
  onComment,
  onDelete,
}: {
  a: Annotation;
  selected: boolean;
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
        "group mb-1.5 cursor-default rounded-lg border bg-panel p-2 text-[12.5px]",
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
          !selected && "opacity-0 group-hover:opacity-100 focus-within:opacity-100",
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
        {a.quote && (
          <button
            title="Copy quote"
            onClick={() => writeText(a.quote).then(() => toast.success("Quote copied"))}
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
