import clsx from "clsx";
import { FileDiff as FileDiffIcon } from "lucide-react";
import { memo, useEffect, useMemo, useState } from "react";
import { Button, EmptyState } from "@/components/ui";
import type { FileDiff } from "@/lib/types";
import { toSideBySide, type SideCell } from "./diff";

const STATUS: Record<FileDiff["status"], { letter: string; cls: string; label: string }> = {
  added: { letter: "A", cls: "text-ok", label: "Added" },
  deleted: { letter: "D", cls: "text-danger", label: "Deleted" },
  modified: { letter: "M", cls: "text-warn", label: "Modified" },
  renamed: { letter: "R", cls: "text-accent", label: "Renamed" },
};

/** Rows rendered before "Show all"; keeps huge diffs (e.g. a regenerated .bbl) responsive. */
const ROW_LIMIT = 1500;

const CELL_BG: Record<SideCell["kind"], string> = {
  context: "",
  add: "bg-ok/10",
  del: "bg-danger/10",
  empty: "bg-sunken/70",
};
const GUTTER_BG: Record<SideCell["kind"], string> = {
  context: "text-muted/70",
  add: "bg-ok/15 text-ok",
  del: "bg-danger/15 text-danger",
  empty: "bg-sunken/70",
};

export function DiffViewer({ files }: { files: FileDiff[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const current = files.find((f) => f.path === selected) ?? files[0] ?? null;

  useEffect(() => {
    if (selected && !files.some((f) => f.path === selected)) setSelected(null);
  }, [files, selected]);

  const stats = useMemo(
    () =>
      new Map(
        files.map((f) => {
          let add = 0;
          let del = 0;
          for (const l of f.lines) {
            if (l.kind === "add") add++;
            else if (l.kind === "del") del++;
          }
          return [f.path, { add, del }];
        }),
      ),
    [files],
  );

  if (!files.length) {
    return (
      <EmptyState icon={<FileDiffIcon size={28} />} title="No differences">
        These two versions have identical files.
      </EmptyState>
    );
  }

  const step = (dir: 1 | -1) => {
    const i = files.findIndex((f) => f.path === current?.path);
    const next = files[Math.min(files.length - 1, Math.max(0, i + dir))];
    if (next) setSelected(next.path);
  };

  return (
    <div className="flex h-full">
      <ul
        className="w-56 shrink-0 overflow-y-auto border-r border-line py-1 outline-none"
        tabIndex={0}
        aria-label="Changed files (↑↓ to switch)"
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "j") {
            e.preventDefault();
            step(1);
          } else if (e.key === "ArrowUp" || e.key === "k") {
            e.preventDefault();
            step(-1);
          }
        }}
      >
        {files.map((f) => {
          const s = STATUS[f.status];
          const st = stats.get(f.path)!;
          return (
            <li key={f.path}>
              <button
                tabIndex={-1}
                onClick={() => setSelected(f.path)}
                title={`${s.label}: ${f.path}`}
                className={clsx(
                  "flex w-full items-center gap-2 px-3 py-1 text-left text-[12px]",
                  current?.path === f.path ? "bg-accent-soft text-ink" : "hover:bg-sunken",
                )}
              >
                <span className={clsx("w-3 shrink-0 font-mono text-[11px] font-semibold", s.cls)}>{s.letter}</span>
                <span className="min-w-0 flex-1 truncate" dir="rtl">
                  {/* rtl keeps the file name visible when the path is long */}
                  <bdi>{f.path}</bdi>
                </span>
                {!f.binary && (
                  <span className="shrink-0 font-mono text-[10px] tabular-nums">
                    {st.add > 0 && <span className="text-ok">+{st.add}</span>}
                    {st.del > 0 && <span className="ml-1 text-danger">−{st.del}</span>}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="min-w-0 flex-1 overflow-auto bg-panel">
        {current && <FilePane key={current.path} file={current} />}
      </div>
    </div>
  );
}

const FilePane = memo(function FilePane({ file }: { file: FileDiff }) {
  const rows = useMemo(() => toSideBySide(file.lines), [file.lines]);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? rows : rows.slice(0, ROW_LIMIT);

  if (file.binary) {
    return (
      <EmptyState icon={<FileDiffIcon size={28} />} title={file.path}>
        Binary file {STATUS[file.status].label.toLowerCase()}. No line-by-line view.
      </EmptyState>
    );
  }

  return (
    <div className="min-w-[640px]">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-panel/95 px-3 py-1.5 text-[12px] backdrop-blur">
        <span className={clsx("font-mono font-semibold", STATUS[file.status].cls)}>{STATUS[file.status].letter}</span>
        <span className="truncate font-mono">{file.path}</span>
      </div>
      <table className="w-full table-fixed border-collapse font-mono text-[12px] leading-[1.55] select-text">
        <colgroup>
          <col className="w-12" />
          <col />
          <col className="w-12" />
          <col />
        </colgroup>
        <tbody>
          {shown.map((r, i) =>
            r.hunk != null ? (
              <tr key={i} className="bg-accent-soft/60 text-accent">
                <td colSpan={4} className="px-3 py-0.5 text-[11px]">
                  {r.hunk}
                </td>
              </tr>
            ) : (
              <tr key={i}>
                <Cell cell={r.left} />
                <Cell cell={r.right} divider />
              </tr>
            ),
          )}
        </tbody>
      </table>
      {rows.length > shown.length && (
        <div className="flex items-center justify-center gap-3 py-4 text-[12px] text-muted">
          {rows.length - shown.length} more lines
          <Button size="sm" onClick={() => setShowAll(true)}>
            Show all
          </Button>
        </div>
      )}
    </div>
  );
});

function Cell({ cell, divider }: { cell: SideCell; divider?: boolean }) {
  return (
    <>
      <td
        className={clsx(
          "select-none px-2 text-right align-top text-[11px] tabular-nums",
          GUTTER_BG[cell.kind],
          divider && "border-l border-line",
        )}
      >
        {cell.line ?? ""}
      </td>
      <td className={clsx("whitespace-pre-wrap break-all px-2 align-top", CELL_BG[cell.kind])}>
        {cell.kind === "del" || cell.kind === "add" ? (
          <span className="sr-only">{cell.kind === "add" ? "added: " : "removed: "}</span>
        ) : null}
        {cell.text}
      </td>
    </>
  );
}
