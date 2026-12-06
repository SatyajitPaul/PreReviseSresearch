import { BookMarked, ExternalLink } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { authorShort } from "@/lib/format";
import { api } from "@/lib/ipc";
import type { Item, ProjectPaperLink } from "@/lib/types";
import { PdfPreview } from "./PdfPreview";

export function ReferencePdfPane({
  items,
  linkedPapers,
  selectedItemId,
  onSelectItemId,
  onInsertCite,
}: {
  items: Item[];
  linkedPapers: ProjectPaperLink[];
  selectedItemId: number | null;
  onSelectItemId: (id: number | null) => void;
  onInsertCite: (citekey: string) => void;
}) {
  const navigate = useNavigate();
  const [absPath, setAbsPath] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const linkedIds = useMemo(
    () => new Set(linkedPapers.map((p) => p.item.id)),
    [linkedPapers],
  );

  const pdfItems = useMemo(() => {
    const withPdf = items.filter((i) => !!i.pdfPath);
    return withPdf.sort((a, b) => {
      const aLinked = linkedIds.has(a.id) ? 0 : 1;
      const bLinked = linkedIds.has(b.id) ? 0 : 1;
      if (aLinked !== bLinked) return aLinked - bLinked;
      return (a.title || a.citekey).localeCompare(b.title || b.citekey);
    });
  }, [items, linkedIds]);

  const activeItem = useMemo(
    () => pdfItems.find((i) => i.id === selectedItemId) ?? pdfItems[0] ?? null,
    [pdfItems, selectedItemId],
  );

  useEffect(() => {
    if (!activeItem) {
      setAbsPath(null);
      return;
    }
    if (activeItem.id !== selectedItemId) {
      onSelectItemId(activeItem.id);
    }
    let cancelled = false;
    api
      .pdfAbsPath(activeItem.id)
      .then((p) => {
        if (!cancelled) {
          setAbsPath(p);
          setVersion((v) => v + 1);
        }
      })
      .catch(() => !cancelled && setAbsPath(null));
    return () => {
      cancelled = true;
    };
  }, [activeItem, selectedItemId, onSelectItemId]);

  const linkedList = pdfItems.filter((i) => linkedIds.has(i.id));
  const otherList = pdfItems.filter((i) => !linkedIds.has(i.id));

  return (
    <div className="flex h-full min-w-0 flex-col bg-sunken">
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-line bg-panel px-2 text-[12px]">
        <select
          aria-label="Reference PDF"
          value={activeItem?.id ?? ""}
          onChange={(e) => onSelectItemId(e.target.value ? Number(e.target.value) : null)}
          className="h-6 min-w-0 flex-1 truncate rounded border border-line bg-sunken px-1.5 text-[11.5px] text-ink focus:border-accent focus:outline-none"
        >
          {pdfItems.length === 0 && <option value="">No PDFs in Library</option>}
          {linkedList.length > 0 && (
            <optgroup label="Cited / Linked to this paper">
              {linkedList.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.citekey} — {it.title || authorShort(it.authors)}
                </option>
              ))}
            </optgroup>
          )}
          {otherList.length > 0 && (
            <optgroup label="All Library PDFs">
              {otherList.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.citekey} — {it.title || authorShort(it.authors)}
                </option>
              ))}
            </optgroup>
          )}
        </select>

        {activeItem && (
          <>
            {activeItem.citekey && (
              <button
                type="button"
                onClick={() => onInsertCite(activeItem.citekey)}
                title={`Insert \\cite{${activeItem.citekey}} at cursor`}
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-line bg-sunken px-1.5 text-[11px] font-medium text-accent hover:border-accent"
              >
                <BookMarked size={11} /> \cite
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate(`/read/${activeItem.id}`)}
              title="Open in full PDF Reader (highlights & notes)"
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[11px] text-muted hover:bg-sunken hover:text-ink"
            >
              <ExternalLink size={11} /> Reader
            </button>
          </>
        )}
      </div>
      <div className="min-h-0 flex-1">
        <PdfPreview
          pdfPath={absPath}
          version={version}
          emptyTitle="Select a Reference PDF"
        />
      </div>
    </div>
  );
}
