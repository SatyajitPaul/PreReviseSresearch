import clsx from "clsx";
import { ArrowDown, ArrowUp, FileText, Library, PenLine } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { EmptyState } from "@/components/ui";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { authorShort, relativeDate } from "@/lib/format";
import { useRefreshLibrary } from "@/lib/queries";
import type { Item, ItemUsageSummary } from "@/lib/types";
import {
  findCollectionDropTarget,
  formatDragLabel,
  hasExceededDragThreshold,
  resolveDraggedIds,
  useInternalDrag,
} from "./internalDrag";
import { useLibraryUi } from "./store";

type SortKey = "title" | "authors" | "year" | "venue" | "addedAt";

const STATUS_DOT: Record<Item["readStatus"], string> = {
  unread: "bg-accent",
  reading: "bg-warn",
  read: "bg-transparent",
};

function SortHeader({
  k,
  label,
  className,
  sort,
  onSort,
}: {
  k: SortKey;
  label: string;
  className?: string;
  sort: { key: SortKey; asc: boolean };
  onSort: (k: SortKey) => void;
}) {
  return (
    <div
      className={clsx("flex cursor-default items-center gap-1 hover:text-ink", className)}
      onClick={() => onSort(k)}
    >
      {label}
      {sort.key === k && (sort.asc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
    </div>
  );
}

export function ItemTable({
  items,
  usageMap,
  projectNames,
}: {
  items: Item[];
  usageMap?: Map<number, ItemUsageSummary>;
  projectNames?: Map<number, string>;
}) {
  const { selected, select, query } = useLibraryUi();
  const draggingIds = useInternalDrag((s) => s.draggingIds);
  const dragLabel = useInternalDrag((s) => s.label);
  const dragX = useInternalDrag((s) => s.x);
  const dragY = useInternalDrag((s) => s.y);
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: "addedAt", asc: false });
  const anchor = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const cleanupDragRef = useRef<(() => void) | null>(null);
  const refresh = useRefreshLibrary();
  const bodyRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    return () => {
      cleanupDragRef.current?.();
    };
  }, []);

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const draggingSet = useMemo(() => new Set(draggingIds), [draggingIds]);
  const toggleSort = (k: SortKey) =>
    setSort((s) => ({ key: k, asc: s.key === k ? !s.asc : k !== "addedAt" }));

  const sorted = useMemo(() => {
    const val = (it: Item): string | number => {
      switch (sort.key) {
        case "title":
          return it.title.toLowerCase();
        case "authors":
          return (it.authors[0]?.family ?? "").toLowerCase();
        case "year":
          return it.year ?? 0;
        case "venue":
          return it.venue.toLowerCase();
        case "addedAt":
          return it.addedAt;
      }
    };
    return [...items].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = x < y ? -1 : x > y ? 1 : 0;
      return sort.asc ? c : -c;
    });
  }, [items, sort]);

  function onRowClick(e: React.MouseEvent, index: number) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    const id = sorted[index].id;
    if (e.shiftKey && anchor.current != null) {
      const a = sorted.findIndex((i) => i.id === anchor.current);
      const [lo, hi] = a < index ? [a, index] : [index, a];
      select(sorted.slice(lo, hi + 1).map((i) => i.id));
    } else if (e.metaKey || e.ctrlKey) {
      select(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
      anchor.current = id;
    } else {
      select([id]);
      anchor.current = id;
    }
  }

  function onRowPointerDown(e: React.PointerEvent, item: Item) {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, textarea, select, [role='button']")) return;

    cleanupDragRef.current?.();

    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const ids = resolveDraggedIds(item.id, selected);
    const label = formatDragLabel(ids, item.title);
    let started = false;
    let prevUserSelect: string | null = null;

    const cleanup = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("keydown", onKeyDown);
      if (prevUserSelect !== null) {
        document.body.style.userSelect = prevUserSelect;
        prevUserSelect = null;
      }
      if (started) {
        useInternalDrag.getState().clear();
      }
      if (cleanupDragRef.current === cleanup) {
        cleanupDragRef.current = null;
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!started) {
        if (!hasExceededDragThreshold(startX, startY, ev.clientX, ev.clientY)) return;
        started = true;
        prevUserSelect = document.body.style.userSelect;
        document.body.style.userSelect = "none";
        window.getSelection()?.removeAllRanges();
        const over = findCollectionDropTarget(
          document.elementFromPoint(ev.clientX, ev.clientY),
        );
        useInternalDrag.getState().start(ids, label, ev.clientX, ev.clientY);
        if (over != null) {
          useInternalDrag.getState().move(ev.clientX, ev.clientY, over);
        }
        return;
      }
      const over = findCollectionDropTarget(
        document.elementFromPoint(ev.clientX, ev.clientY),
      );
      useInternalDrag.getState().move(ev.clientX, ev.clientY, over);
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const wasStarted = started;
      const over = wasStarted
        ? findCollectionDropTarget(document.elementFromPoint(ev.clientX, ev.clientY))
        : null;
      cleanup();
      if (!wasStarted) return;

      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);

      if (over != null) {
        void (async () => {
          try {
            await api.addToCollection(over, ids);
            await refresh();
            toast.success(`Added ${ids.length} item${ids.length > 1 ? "s" : ""} to collection`);
          } catch (err) {
            toast.error(errorMessage(err));
          }
        })();
      }
    };

    const onPointerCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        if (started) ev.preventDefault();
        cleanup();
      }
    };

    cleanupDragRef.current = cleanup;
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onKeyDown);
  }

  function openPdf(item: Item) {
    if (!item.pdfPath) return toast.info("No PDF attached. Use the details panel to attach one");
    navigate(`/read/${item.id}`);
  }

  // Keyboard: arrows move selection, Delete removes, Enter opens, Cmd+A selects all.
  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable)
        return;
      const idx = sorted.findIndex((i) => i.id === selected[selected.length - 1]);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const next = Math.max(
          0,
          Math.min(sorted.length - 1, idx + (e.key === "ArrowDown" ? 1 : -1)),
        );
        if (sorted[next]) {
          select([sorted[next].id]);
          anchor.current = sorted[next].id;
          bodyRef.current
            ?.querySelector(`[data-id="${sorted[next].id}"]`)
            ?.scrollIntoView({ block: "nearest" });
        }
      } else if ((e.key === "Backspace" || e.key === "Delete") && selected.length) {
        e.preventDefault();
        const n = selected.length;
        if (
          !window.confirm(
            `Delete ${n} item${n > 1 ? "s" : ""} and attached PDF${n > 1 ? "s" : ""}? This cannot be undone.`,
          )
        )
          return;
        try {
          await api.deleteItems(selected);
          select([]);
          await refresh();
        } catch (err) {
          toast.error(errorMessage(err));
        }
      } else if (e.key === "Enter" && selected.length === 1) {
        const it = sorted.find((i) => i.id === selected[0]);
        if (it) openPdf(it);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        select(sorted.map((i) => i.id));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted, selected, select, refresh, navigate]);

  if (items.length === 0) {
    return query ? (
      <EmptyState icon={<Library size={32} />} title="No matches">
        Nothing in this view matches “{query}”.
      </EmptyState>
    ) : (
      <EmptyState icon={<Library size={32} />} title="Nothing here yet">
        Click <b>Add</b> to paste a DOI or arXiv link, or drag PDFs into this window. Metadata is
        filled in for you.
      </EmptyState>
    );
  }

  const cols =
    "grid grid-cols-[14px_minmax(0,2.8fr)_minmax(0,1.2fr)_50px_minmax(0,1.1fr)_96px_20px_76px] gap-2.5";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className={clsx(
          cols,
          "border-b border-line px-3 py-1.5 text-[11px] font-medium uppercase tracking-wide text-muted",
        )}
      >
        <span />
        <SortHeader k="title" label="Title" sort={sort} onSort={toggleSort} />
        <SortHeader k="authors" label="Authors" sort={sort} onSort={toggleSort} />
        <SortHeader k="year" label="Year" sort={sort} onSort={toggleSort} />
        <SortHeader k="venue" label="Venue" sort={sort} onSort={toggleSort} />
        <span>Used in</span>
        <span />
        <SortHeader k="addedAt" label="Added" sort={sort} onSort={toggleSort} />
      </div>
      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto" role="listbox" aria-multiselectable>
        {sorted.map((it, i) => {
          const isSel = selectedSet.has(it.id);
          const use = usageMap?.get(it.id);
          const usedTitles = (use?.projectIds ?? [])
            .map((pid) => projectNames?.get(pid))
            .filter(Boolean)
            .join(", ");
          return (
            <div
              key={it.id}
              data-id={it.id}
              role="option"
              aria-selected={isSel}
              onPointerDown={(e) => onRowPointerDown(e, it)}
              onClick={(e) => onRowClick(e, i)}
              onDoubleClick={() => openPdf(it)}
              className={clsx(
                cols,
                "h-9 cursor-default items-center border-b border-line/50 px-3 text-[13px]",
                isSel ? "bg-accent-soft" : "hover:bg-sunken/70",
                draggingSet.has(it.id) && "opacity-60",
              )}
            >
              <span
                className={clsx("h-1.5 w-1.5 rounded-full", STATUS_DOT[it.readStatus])}
                title={it.readStatus}
              />
              <span className="truncate font-medium" title={it.title}>
                {it.title || <span className="italic text-muted">Untitled</span>}
              </span>
              <span className="truncate text-muted">{authorShort(it.authors)}</span>
              <span className="text-muted tabular-nums">{it.year ?? ""}</span>
              <span className="truncate text-muted" title={it.venue}>
                {it.venue}
              </span>
              <span className="truncate">
                {use && use.projectCount > 0 ? (
                  <span
                    title={usedTitles || `Used in ${use.projectCount} paper(s)`}
                    className="inline-flex max-w-full items-center gap-1 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent"
                  >
                    <PenLine size={10} className="shrink-0" />
                    <span className="truncate">
                      {use.projectCount === 1
                        ? projectNames?.get(use.projectIds[0]) || "1 paper"
                        : `${use.projectCount} papers`}
                    </span>
                  </span>
                ) : (
                  <span className="text-[11px] text-muted/40">—</span>
                )}
              </span>
              <span className="text-muted">
                {it.pdfPath && <FileText size={13} aria-label="PDF attached" />}
              </span>
              <span className="truncate text-[12px] text-muted">{relativeDate(it.addedAt)}</span>
            </div>
          );
        })}
      </div>
      {draggingIds.length > 0 && (
        <div
          aria-hidden="true"
          style={{ left: dragX + 12, top: dragY + 12 }}
          className="pointer-events-none fixed z-50 flex max-w-xs items-center gap-1.5 rounded-md border border-accent bg-panel px-2.5 py-1.5 text-[12px] font-medium text-ink shadow-lg"
        >
          <FileText size={13} className="shrink-0 text-accent" />
          <span className="truncate">{dragLabel}</span>
        </div>
      )}
    </div>
  );
}
