import clsx from "clsx";
import { Image as ImageIcon, Table2 } from "lucide-react";
import type { OutlineEntry } from "./latex/analysis";

export function Outline({
  entries,
  cursorLine,
  onJump,
}: {
  entries: OutlineEntry[];
  cursorLine: number;
  onJump: (line: number) => void;
}) {
  // The section containing the cursor.
  const current = [...entries].reverse().find((e) => e.kind === "heading" && e.line <= cursorLine);
  const minLevel = Math.min(...entries.filter((e) => e.kind === "heading").map((e) => e.level), 6);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-8 shrink-0 items-center px-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
        Outline
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-2">
        {entries.length === 0 && (
          <p className="px-2 text-[12px] text-muted">Sections, figures and tables of this file show up here.</p>
        )}
        {entries.map((e, i) => (
          <button
            key={i}
            onClick={() => onJump(e.line)}
            className={clsx(
              "flex w-full items-center gap-1.5 truncate rounded py-0.5 pr-1 text-left text-[12.5px]",
              e === current ? "bg-accent-soft text-accent" : "hover:bg-line/40",
              e.kind !== "heading" && "text-muted",
              e.level <= 2 && e.kind === "heading" && "font-medium",
            )}
            style={{ paddingLeft: 8 + (e.kind === "heading" ? e.level - minLevel : 3) * 12 }}
            title={e.title}
          >
            {e.kind === "figure" && <ImageIcon size={11} className="shrink-0" />}
            {e.kind === "table" && <Table2 size={11} className="shrink-0" />}
            <span className="truncate">{e.title || "(untitled)"}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
