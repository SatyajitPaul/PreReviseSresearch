import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileDown, Plus, Search, Upload } from "lucide-react";
import { Button, Input, Kbd } from "@/components/ui";
import { useItems, useItemsUsageSummary, useProjects } from "@/lib/queries";
import { LibrarySidebar } from "./LibrarySidebar";
import { ItemTable } from "./ItemTable";
import { ItemDetail } from "./ItemDetail";
import { AddDialog } from "./AddDialog";
import { ImportDialog } from "./ImportDialog";
import { exportBib } from "./exportActions";
import { usePdfDrop } from "./usePdfDrop";
import { useLibraryUi, viewToFilter } from "./store";

export function LibraryPage() {
  const { view, query, setQuery, selected } = useLibraryUi();
  const [debounced, setDebounced] = useState(query);
  const [adding, setAdding] = useState(false);
  const [showImport, setImporting] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const { dragging, importing } = usePdfDrop();

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 180);
    return () => clearTimeout(t);
  }, [query]);

  const filter = useMemo(() => viewToFilter(view, debounced), [view, debounced]);
  const { data: rawItems = [], isFetching } = useItems(filter);
  const { data: usage = [] } = useItemsUsageSummary();
  const { data: projects = [] } = useProjects();

  const usageMap = useMemo(() => new Map(usage.map((u) => [u.itemId, u])), [usage]);
  const projectNames = useMemo(
    () => new Map(projects.map((p) => [p.id, p.title])),
    [projects],
  );

  const items = useMemo(() => {
    if (view.kind === "used") return rawItems.filter((it) => usageMap.has(it.id));
    if (view.kind === "project") {
      return rawItems.filter((it) => usageMap.get(it.id)?.projectIds.includes(view.id));
    }
    return rawItems;
  }, [rawItems, view, usageMap]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if ((mod && e.key.toLowerCase() === "f") || (!mod && !typing && e.key === "/")) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (mod && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setAdding(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const activeId = selected.length === 1 ? selected[0] : null;

  return (
    <div className="relative flex h-full">
      <LibrarySidebar />

      <section className="flex min-w-0 flex-1 flex-col bg-panel">
        <header className="flex items-center gap-2 border-b border-line px-3 py-2">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <Input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setQuery("")}
              placeholder="Search titles, authors, abstracts, full text, notes…"
              className="pl-8 pr-14"
            />
            <span className="absolute right-2 top-1/2 -translate-y-1/2">
              <Kbd>/</Kbd>
            </span>
          </div>
          <Button variant="ghost" onClick={() => setImporting(true)} title="Import from Zotero, BibTeX or CSL-JSON">
            <Upload size={14} /> Import
          </Button>
          <Button
            variant="ghost"
            onClick={() => exportBib(selected.length > 1 ? selected : items.map((i) => i.id))}
            title="Export the selected items (or this whole view) as BibTeX"
          >
            <Download size={14} /> Export
          </Button>
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus size={14} /> Add
          </Button>
        </header>

        <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-[11px] text-muted">
          <span>
            {items.length} {items.length === 1 ? "item" : "items"}
            {isFetching && " · searching…"}
            {importing > 0 && ` · importing ${importing} PDF${importing > 1 ? "s" : ""}…`}
          </span>
          <span>Drop PDFs anywhere to import</span>
        </div>

        <ItemTable items={items} usageMap={usageMap} projectNames={projectNames} />
      </section>

      <ItemDetail id={activeId} count={selected.length} />

      <AddDialog open={adding} onClose={() => setAdding(false)} />
      <ImportDialog open={showImport} onClose={() => setImporting(false)} />

      {dragging && (
        <div className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-accent bg-accent-soft/80">
          <div className="flex flex-col items-center gap-2 text-accent">
            <FileDown size={36} />
            <div className="text-sm font-semibold">Drop PDFs to add them to your library</div>
            <div className="text-[12px]">
              The DOI or arXiv ID is detected and metadata is filled in automatically
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
