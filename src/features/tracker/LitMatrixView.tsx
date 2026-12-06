import {
  Code2,
  Copy,
  Download,
  PenLine,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Input } from "@/components/ui";
import { toast } from "@/components/toast";
import { writeText } from "@/features/library/clipboard";
import { useQuoteBridge } from "@/features/write/quoteBridge";
import { authorShort } from "@/lib/format";
import type { Project, ProjectPaperLink } from "@/lib/types";
import {
  defaultLitMatrix,
  exportMatrixToCsv,
  exportMatrixToLatex,
  loadLitMatrix,
  saveLitMatrix,
  type LitMatrixState,
} from "./litMatrix";

export function LitMatrixView({
  project,
  papers,
}: {
  project: Project;
  papers: ProjectPaperLink[];
}) {
  const navigate = useNavigate();
  const queueInsert = useQuoteBridge((s) => s.queueInsert);
  const [state, setState] = useState<LitMatrixState>(() => loadLitMatrix(project.id));
  const [newColName, setNewColName] = useState("");
  const [showLatex, setShowLatex] = useState(false);

  useEffect(() => {
    setState(loadLitMatrix(project.id));
  }, [project.id]);

  const update = (fn: (prev: LitMatrixState) => LitMatrixState) => {
    setState((prev) => {
      const next = fn(prev);
      saveLitMatrix(project.id, next);
      return next;
    });
  };

  const setCell = (itemId: number, colId: string, val: string) => {
    update((prev) => ({
      ...prev,
      cells: {
        ...prev.cells,
        [String(itemId)]: {
          ...(prev.cells[String(itemId)] ?? {}),
          [colId]: val,
        },
      },
    }));
  };

  const addColumn = () => {
    const label = newColName.trim();
    if (!label) return;
    const id = `col_${Date.now()}`;
    update((prev) => ({
      ...prev,
      columns: [...prev.columns, { id, label }],
    }));
    setNewColName("");
  };

  const removeColumn = (colId: string) => {
    if (state.columns.length <= 1) return;
    update((prev) => ({
      ...prev,
      columns: prev.columns.filter((c) => c.id !== colId),
    }));
  };

  const renameColumn = (colId: string, label: string) => {
    update((prev) => ({
      ...prev,
      columns: prev.columns.map((c) => (c.id === colId ? { ...c, label } : c)),
    }));
  };

  const latex = useMemo(() => exportMatrixToLatex(papers, state), [papers, state]);

  if (papers.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line py-12 text-center text-[13px] text-muted">
        Link or cite papers first to populate your Literature Comparison Matrix.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel p-3">
        <div className="flex items-center gap-1.5">
          <Input
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addColumn()}
            placeholder="New column (e.g. Backbone)…"
            className="h-7 w-48 text-[12px]"
          />
          <Button size="sm" onClick={addColumn} disabled={!newColName.trim()}>
            <Plus size={12} /> Add col
          </Button>
        </div>

        <div className="flex-1" />

        <Button
          size="sm"
          variant="ghost"
          onClick={() => setShowLatex((v) => !v)}
          title="Preview generated LaTeX booktabs table"
        >
          <Code2 size={12} /> {showLatex ? "Hide LaTeX" : "Preview LaTeX"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            void writeText(exportMatrixToCsv(papers, state)).then(() =>
              toast.success("Copied comparison matrix as CSV"),
            )
          }
          title="Copy matrix as CSV"
        >
          <Download size={12} /> Copy CSV
        </Button>
        <Button
          size="sm"
          onClick={() =>
            void writeText(latex).then(() =>
              toast.success("Copied booktabs LaTeX table"),
            )
          }
          title="Copy publication-ready booktabs LaTeX table"
        >
          <Copy size={12} /> Copy LaTeX
        </Button>
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            queueInsert(project.id, `${latex}\n`, "Literature Comparison Matrix");
            navigate(`/write/${project.id}`);
          }}
          title="Open manuscript and insert this booktabs table at cursor"
        >
          <PenLine size={12} /> Insert in Paper
        </Button>
      </div>

      {/* Editable Matrix Grid */}
      <div className="overflow-x-auto rounded-xl border border-line bg-panel">
        <table className="w-full border-collapse text-left text-[12px]">
          <thead>
            <tr className="border-b border-line bg-sunken/70">
              <th className="w-52 border-r border-line px-3 py-2 font-semibold text-ink">
                Paper (\cite)
              </th>
              {state.columns.map((col) => (
                <th key={col.id} className="min-w-[160px] border-r border-line px-2 py-1.5 last:border-r-0">
                  <div className="flex items-center gap-1">
                    <input
                      value={col.label}
                      onChange={(e) => renameColumn(col.id, e.target.value)}
                      className="min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 font-semibold text-ink focus:bg-panel focus:outline-none focus:ring-1 focus:ring-accent"
                    />
                    {state.columns.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeColumn(col.id)}
                        title={`Remove column "${col.label}"`}
                        className="rounded p-0.5 text-muted hover:bg-panel hover:text-danger"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {papers.map((p) => {
              const row = state.cells[String(p.item.id)] ?? {};
              return (
                <tr key={p.item.id} className="align-top hover:bg-sunken/30">
                  <td className="border-r border-line px-3 py-2">
                    <div className="font-medium text-ink line-clamp-2">
                      {p.item.title || "Untitled"}
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted">
                      {authorShort(p.item.authors)}
                      {p.item.year ? ` (${p.item.year})` : ""} ·{" "}
                      <span className="font-mono text-accent">{p.item.citekey}</span>
                    </div>
                  </td>
                  {state.columns.map((col) => (
                    <td key={col.id} className="border-r border-line p-1.5 last:border-r-0">
                      <textarea
                        rows={2}
                        value={row[col.id] ?? ""}
                        onChange={(e) => setCell(p.item.id, col.id, e.target.value)}
                        placeholder={`Add ${col.label.toLowerCase()}…`}
                        className="block w-full resize-y rounded border border-transparent bg-transparent px-1.5 py-1 text-[12px] text-ink placeholder:text-muted/50 hover:border-line focus:border-accent focus:bg-panel focus:outline-none"
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* LaTeX Export Options & Live Preview */}
      <div className="rounded-xl border border-line bg-panel p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-3 text-[12px]">
          <label className="flex items-center gap-1.5 text-muted">
            <span>Caption:</span>
            <Input
              value={state.caption}
              onChange={(e) => update((p) => ({ ...p, caption: e.target.value }))}
              className="h-7 w-64 text-[12px]"
            />
          </label>
          <label className="flex items-center gap-1.5 text-muted">
            <span>Label:</span>
            <Input
              value={state.label}
              onChange={(e) => update((p) => ({ ...p, label: e.target.value }))}
              className="h-7 w-40 font-mono text-[12px]"
            />
          </label>
          <label className="flex items-center gap-1.5 text-muted">
            <input
              type="checkbox"
              checked={state.resizeToLinewidth}
              onChange={(e) =>
                update((p) => ({ ...p, resizeToLinewidth: e.target.checked }))
              }
            />
            Fit to <code className="font-mono">\linewidth</code>
          </label>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => {
              if (window.confirm("Reset column headers to defaults? (Cell notes stay intact)")) {
                update((prev) => ({
                  ...prev,
                  columns: defaultLitMatrix().columns,
                }));
              }
            }}
            className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-ink"
          >
            <RotateCcw size={11} /> Default columns
          </button>
        </div>

        {showLatex && (
          <pre className="max-h-64 overflow-auto rounded-lg border border-line bg-sunken/70 p-3 font-mono text-[11px] leading-relaxed text-ink select-text">
            {latex}
          </pre>
        )}
      </div>
    </div>
  );
}
