import { Copy, Plus, Table2, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button, Input } from "@/components/ui";
import { toast } from "@/components/toast";
import { writeText } from "@/features/library/clipboard";
import {
  DEFAULT_TABLE_OPTIONS,
  generateLatexTable,
  parseTabularText,
  type LatexTableOptions,
} from "./latexTable";

const STARTER_GRID = [
  ["Model", "Accuracy (%)", "F1"],
  ["Baseline", "84.2", "0.83"],
  ["Ours", "89.7", "0.89"],
];

export function TableBuilderModal({
  open,
  onClose,
  onInsert,
}: {
  open: boolean;
  onClose: () => void;
  onInsert: (latex: string) => void;
}) {
  const [pasteText, setPasteText] = useState("");
  const [grid, setGrid] = useState<string[][]>(() => STARTER_GRID.map((r) => [...r]));
  const [opts, setOpts] = useState<LatexTableOptions>({
    ...DEFAULT_TABLE_OPTIONS,
    caption: "Main experimental results.",
  });

  useEffect(() => {
    if (!open) setPasteText("");
  }, [open]);

  const latex = useMemo(() => generateLatexTable(grid, opts), [grid, opts]);

  if (!open) return null;

  const applyPaste = (raw: string) => {
    setPasteText(raw);
    const parsed = parseTabularText(raw);
    if (parsed.length > 0) setGrid(parsed);
  };

  const setCell = (r: number, c: number, val: string) => {
    setGrid((prev) => prev.map((row, ri) => (ri === r ? row.map((v, ci) => (ci === c ? val : v)) : row)));
  };

  const addRow = () => {
    const cols = grid[0]?.length ?? 3;
    setGrid((prev) => [...prev, Array.from({ length: cols }, () => "")]);
  };

  const addCol = () => {
    setGrid((prev) => prev.map((row, i) => [...row, i === 0 ? `Col ${row.length + 1}` : ""]));
  };

  const removeRow = (r: number) => {
    if (grid.length <= 1) return;
    setGrid((prev) => prev.filter((_, i) => i !== r));
  };

  const removeCol = (c: number) => {
    if ((grid[0]?.length ?? 0) <= 1) return;
    setGrid((prev) => prev.map((row) => row.filter((_, i) => i !== c)));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Visual LaTeX Table Builder"
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="flex items-center gap-2">
            <Table2 size={16} className="text-accent" />
            <h2 className="text-[14px] font-semibold">Visual Table Builder (CSV / Excel → LaTeX)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted hover:bg-sunken hover:text-ink"
          >
            <X size={15} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {/* Paste from Excel / Sheets / CSV */}
          <div>
            <label className="mb-1 block text-[11.5px] font-medium text-muted">
              Paste from Excel, Google Sheets, CSV, or TSV (auto-detects columns):
            </label>
            <textarea
              rows={2}
              value={pasteText}
              onChange={(e) => applyPaste(e.target.value)}
              placeholder={"Model\tAccuracy\tF1\nBaseline\t84.2\t0.83\nOurs\t89.7\t0.89"}
              className="block w-full rounded-lg border border-line bg-sunken/50 px-2.5 py-1.5 font-mono text-[11.5px] text-ink placeholder:text-muted/60 focus:border-accent focus:bg-panel focus:outline-none"
            />
          </div>

          {/* Visual Editable Grid */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-medium text-muted">
                Edit cells ({grid.length} rows × {grid[0]?.length ?? 0} cols)
              </span>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="ghost" onClick={addRow}>
                  <Plus size={12} /> Row
                </Button>
                <Button size="sm" variant="ghost" onClick={addCol}>
                  <Plus size={12} /> Column
                </Button>
              </div>
            </div>
            <div className="max-h-52 overflow-auto rounded-lg border border-line">
              <table className="w-full border-collapse text-[12px]">
                <tbody>
                  {grid.map((row, ri) => (
                    <tr
                      key={ri}
                      className={
                        ri === 0 && opts.hasHeader
                          ? "border-b border-line bg-sunken/70 font-semibold"
                          : "border-b border-line/60 last:border-b-0"
                      }
                    >
                      {row.map((val, ci) => (
                        <td key={ci} className="border-r border-line/60 p-1 last:border-r-0">
                          <div className="flex items-center gap-0.5">
                            <input
                              value={val}
                              onChange={(e) => setCell(ri, ci, e.target.value)}
                              className="min-w-[80px] flex-1 rounded bg-transparent px-1.5 py-0.5 text-ink focus:bg-panel focus:outline-none focus:ring-1 focus:ring-accent"
                            />
                            {ri === 0 && row.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeCol(ci)}
                                title="Delete column"
                                className="rounded p-0.5 text-muted/60 hover:text-danger"
                              >
                                <Trash2 size={10} />
                              </button>
                            )}
                          </div>
                        </td>
                      ))}
                      <td className="w-7 px-1 text-center">
                        {grid.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeRow(ri)}
                            title="Delete row"
                            className="rounded p-0.5 text-muted/60 hover:text-danger"
                          >
                            <Trash2 size={11} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Options */}
          <div className="flex flex-wrap items-center gap-3 text-[12px]">
            <label className="flex items-center gap-1.5 text-muted">
              <input
                type="checkbox"
                checked={opts.hasHeader}
                onChange={(e) => setOpts((o) => ({ ...o, hasHeader: e.target.checked }))}
              />
              Header row
            </label>
            <label className="flex items-center gap-1.5 text-muted">
              <input
                type="checkbox"
                checked={opts.booktabs}
                onChange={(e) => setOpts((o) => ({ ...o, booktabs: e.target.checked }))}
              />
              booktabs
            </label>
            <label className="flex items-center gap-1.5 text-muted">
              <input
                type="checkbox"
                checked={opts.autoAlignNumeric}
                onChange={(e) => setOpts((o) => ({ ...o, autoAlignNumeric: e.target.checked }))}
              />
              Right-align numbers
            </label>
            <label className="flex items-center gap-1.5 text-muted">
              <input
                type="checkbox"
                checked={opts.resizeToLinewidth}
                onChange={(e) => setOpts((o) => ({ ...o, resizeToLinewidth: e.target.checked }))}
              />
              Fit to \linewidth
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <Input
              value={opts.caption}
              onChange={(e) => setOpts((o) => ({ ...o, caption: e.target.value }))}
              placeholder="Table caption…"
              className="flex-1 min-w-[200px]"
            />
            <Input
              value={opts.label}
              onChange={(e) => setOpts((o) => ({ ...o, label: e.target.value }))}
              placeholder="tab:results"
              className="w-44 font-mono"
            />
          </div>

          {/* Live LaTeX Preview */}
          <pre className="max-h-44 overflow-auto rounded-lg border border-line bg-sunken/70 p-3 font-mono text-[11px] leading-relaxed text-ink select-text">
            {latex}
          </pre>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line bg-sunken/40 px-4 py-2.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              void writeText(latex).then(() => toast.success("LaTeX table copied"))
            }
          >
            <Copy size={12} /> Copy LaTeX
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              onInsert(`${latex}\n`);
              onClose();
            }}
          >
            Insert into Editor
          </Button>
        </div>
      </div>
    </div>
  );
}
