import clsx from "clsx";
import { ArrowDown, ArrowUp, FileText, Library, PenLine } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AiScoreBadge } from "@/components/AiDetectorPanel";
import { EmptyState } from "@/components/ui";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { authorShort, relativeDate } from "@/lib/format";
import { useRefreshLibrary } from "@/lib/queries";
import type { Item, ItemUsageSummary } from "@/lib/types";
import { useLibraryUi } from "./store";

type SortKey = "title" | "authors" | "year" | "venue" | "addedAt";

const STATUS_DOT: Record<Item["readStatus"], string> = {
  unread: "bg-accent",
  reading: "bg-warn",
  read: "bg-transparent",
};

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
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: "addedAt", asc: false });
  const anchor = useRef<number | null>(null);
  const refresh = useRefreshLibrary();
  const bodyRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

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

  function openPdf(item: Item) {
    if (!item.pdfPath) return toast.info("No PDF attached. Use the details panel to attach one");
    navigate(`/read/${item.id}`);
  }

  // Keyboard: arrows move selection, Delete removes, Enter opens, Cmd+A selects all.
  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement).isContentEditable)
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

  const Th = ({ k, label, className }: { k: SortKey; label: string; className?: string }) => (
    <div
      className={clsx("flex cursor-default items-center gap-1 hover:text-ink", className)}
      onClick={() => setSort((s) => ({ key: k, asc: s.key === k ? !s.asc : k !== "addedAt" }))}
    >
      {label}
      {sort.key === k && (sort.asc ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
    </div>
  );

  const cols =
    "grid grid-cols-[14px_minmax(0,2.8fr)_minmax(0,1.2fr)_50px_minmax(0,1.1fr)_96px_64px_20px_76px] gap-2.5";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className={clsx(
          cols,
          "border-b border-line px-3 py-1.5 text-[11px] font-medium uppercase tracking-wide text-muted",
        )}
      >
        <span />
        <Th k="title" label="Title" />
        <Th k="authors" label="Authors" />
        <Th k="year" label="Year" />
        <Th k="venue" label="Venue" />
        <span>Used in</span>
        <span>AI</span>
        <span />
        <Th k="addedAt" label="Added" />
      </div>
      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto" role="listbox" aria-multiselectable>
        {sorted.map((it, i) => {
          const isSel = selected.includes(it.id);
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
              draggable
              onDragStart={(e) => {
                const ids = isSel ? selected : [it.id];
                e.dataTransfer.setData("application/x-prr-items", JSON.stringify(ids));
                e.dataTransfer.effectAllowed = "copy";
              }}
              onClick={(e) => onRowClick(e, i)}
              onDoubleClick={() => openPdf(it)}
              className={clsx(
                cols,
                "h-9 cursor-default items-center border-b border-line/50 px-3 text-[13px]",
                isSel ? "bg-accent-soft" : "hover:bg-sunken/70",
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
              <span>
                {it.pdfPath ? (
                  <AiScoreBadge
                    score={it.aiScore}
                    compact
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/read/${it.id}?ai=1`);
                    }}
                  />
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
    </div>
  );
}
