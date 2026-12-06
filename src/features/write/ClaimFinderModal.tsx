import { BookMarked, FileSearch, FileText, Loader2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui";
import { authorShort } from "@/lib/format";
import { api } from "@/lib/ipc";
import type { Item } from "@/lib/types";
import {
  buildFtsClaimQuery,
  extractClaimKeywords,
  rankClaimMatches,
} from "./claimFinder";

export function ClaimFinderModal({
  open,
  initialClaim,
  allItems,
  citedItemIds,
  onClose,
  onInsertCite,
  onOpenReferencePdf,
}: {
  open: boolean;
  initialClaim: string;
  allItems: Item[];
  citedItemIds: Set<number>;
  onClose: () => void;
  onInsertCite: (citekey: string) => void;
  onOpenReferencePdf: (itemId: number) => void;
}) {
  const [claim, setClaim] = useState(initialClaim);
  const [ftsHitIds, setFtsHitIds] = useState<Set<number>>(new Set());
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (open) {
      setClaim(initialClaim);
    }
  }, [open, initialClaim]);

  const keywords = useMemo(() => extractClaimKeywords(claim, 8), [claim]);
  const ftsQuery = useMemo(() => buildFtsClaimQuery(keywords), [keywords]);

  // Query local SQLite FTS5 (covers full PDF text, highlights & notes too!) with a short debounce.
  useEffect(() => {
    if (!open || !ftsQuery) {
      setFtsHitIds(new Set());
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const hits = await api.listItems({ query: ftsQuery });
        if (!cancelled) setFtsHitIds(new Set(hits.map((h) => h.id)));
      } catch {
        if (!cancelled) setFtsHitIds(new Set());
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, ftsQuery]);

  const matches = useMemo(
    () => rankClaimMatches(claim, allItems, ftsHitIds, citedItemIds, 12),
    [claim, allItems, ftsHitIds, citedItemIds],
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-[10vh] p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Library-Grounded Claim Citation Finder"
        className="flex max-h-[78vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="flex items-center gap-2">
            <FileSearch size={16} className="text-accent" />
            <h2 className="text-[14px] font-semibold">Claim Citation Finder (Local Library)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted hover:bg-sunken hover:text-ink"
          >
            <X size={15} />
          </button>
        </div>

        <div className="border-b border-line p-3.5 space-y-2">
          <textarea
            autoFocus
            rows={2}
            value={claim}
            onChange={(e) => setClaim(e.target.value)}
            placeholder="Paste or highlight a claim sentence from your draft to find supporting papers in your Library…"
            className="block w-full resize-none rounded-lg border border-line bg-sunken/60 px-2.5 py-2 text-[12.5px] text-ink placeholder:text-muted/70 focus:border-accent focus:bg-panel focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
            <span>Keywords:</span>
            {keywords.length === 0 ? (
              <span className="italic">Type or select a claim to extract terms</span>
            ) : (
              keywords.map((k) => (
                <span
                  key={k}
                  className="rounded bg-sunken px-1.5 py-0.5 font-mono text-[10.5px] text-ink"
                >
                  {k}
                </span>
              ))
            )}
            {searching && <Loader2 size={11} className="ml-auto animate-spin text-accent" />}
          </div>
        </div>

        <div className="min-h-0 flex-1 divide-y divide-line/60 overflow-y-auto">
          {matches.length === 0 ? (
            <div className="px-4 py-10 text-center text-[12.5px] text-muted">
              {keywords.length === 0
                ? "Highlight a sentence in the editor before clicking Claim Cite, or type a claim above."
                : "No matching papers found in your local Library."}
            </div>
          ) : (
            matches.map((m) => (
              <div key={m.item.id} className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-sunken/40">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-serif text-[13.5px] font-semibold text-ink">
                      {m.item.title || "Untitled"}
                    </span>
                    {m.alreadyCited && (
                      <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[9.5px] font-semibold text-accent">
                        Already cited
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-muted">
                    {authorShort(m.item.authors)}
                    {m.item.year ? ` (${m.item.year})` : ""}
                    {m.item.venue ? ` · ${m.item.venue}` : ""} ·{" "}
                    <span className="font-mono text-accent">{m.item.citekey}</span>
                  </div>
                  {m.item.abstract && (
                    <p className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-ink/80">
                      {m.item.abstract}
                    </p>
                  )}
                  {m.matchedTerms.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {m.matchedTerms.map((t) => (
                        <span
                          key={t}
                          className="rounded bg-ok/15 px-1.5 py-px text-[10px] font-medium text-ok"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 flex-col gap-1">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      onInsertCite(m.item.citekey);
                      onClose();
                    }}
                  >
                    <BookMarked size={11} /> Insert \cite
                  </Button>
                  {m.item.pdfPath && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        onOpenReferencePdf(m.item.id);
                        onClose();
                      }}
                    >
                      <FileText size={11} /> Split PDF
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
