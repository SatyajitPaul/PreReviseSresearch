import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Dialog, Input } from "@/components/ui";
import { authorShort } from "@/lib/format";
import { useItems } from "@/lib/queries";
import type { Item } from "@/lib/types";

/** Search the library and insert \cite{key1,key2}. */
export function CitePicker({
  open,
  onClose,
  onInsert,
}: {
  open: boolean;
  onClose: () => void;
  onInsert: (keys: string[]) => void;
}) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [cursor, setCursor] = useState(0);
  const { data: items = [] } = useItems({});

  useEffect(() => {
    if (open) {
      setQ("");
      setPicked([]);
      setCursor(0);
    }
  }, [open]);

  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return items
      .filter((it: Item) => {
        const hay = `${it.citekey} ${it.title} ${it.authors.map((a) => a.family).join(" ")} ${it.year ?? ""} ${it.venue}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 50);
  }, [items, q]);

  const toggle = (key: string) =>
    setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]));

  function finish(extra?: string) {
    const keys = extra && !picked.includes(extra) ? [...picked, extra] : picked;
    if (keys.length) onInsert(keys);
    onClose();
  }

  return (
    <Dialog open={open} onClose={onClose} title="Insert citation" width={600}>
      <div className="relative mb-3">
        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
        <Input
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setCursor(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setCursor((c) => Math.min(results.length - 1, c + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setCursor((c) => Math.max(0, c - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              const it = results[cursor];
              if (e.metaKey || e.ctrlKey || !it) finish();
              else if (e.shiftKey) toggle(it.citekey);
              else finish(it.citekey);
            }
          }}
          placeholder="Search by author, title, year or key…"
          className="pl-8"
        />
      </div>
      {picked.length > 0 && (
        <div className="mb-2 font-mono text-[12px] text-accent">\cite{"{"}{picked.join(",")}{"}"}</div>
      )}
      <div className="max-h-[46vh] overflow-y-auto rounded-md border border-line">
        {results.length === 0 && (
          <div className="p-4 text-center text-[13px] text-muted">
            No matches. Add papers in the Library first.
          </div>
        )}
        {results.map((it, i) => (
          <div
            key={it.id}
            onMouseEnter={() => setCursor(i)}
            onClick={(e) => (e.shiftKey || e.metaKey ? toggle(it.citekey) : finish(it.citekey))}
            className={`flex cursor-default items-start gap-2 border-b border-line/50 px-3 py-2 ${
              i === cursor ? "bg-accent-soft" : ""
            }`}
          >
            <input
              type="checkbox"
              checked={picked.includes(it.citekey)}
              onChange={() => toggle(it.citekey)}
              onClick={(e) => e.stopPropagation()}
              className="mt-1"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium">{it.title}</div>
              <div className="truncate text-[12px] text-muted">
                {authorShort(it.authors)} {it.year} · {it.venue}
              </div>
            </div>
            <span className="shrink-0 font-mono text-[11px] text-muted">{it.citekey}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-muted">
        Enter inserts one · Shift+Enter or Shift+click to pick several · ⌘/Ctrl+Enter inserts all picked
      </p>
    </Dialog>
  );
}
