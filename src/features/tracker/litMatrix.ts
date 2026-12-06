// Literature Comparison Matrix state & LaTeX/CSV export helpers (100% offline, per-project localStorage).
import { authorShort } from "@/lib/format";
import type { ProjectPaperLink } from "@/lib/types";
import { escapeLatexCell, generateLatexTable } from "@/features/write/latexTable";

export interface MatrixColumn {
  id: string;
  label: string;
}

export interface LitMatrixState {
  columns: MatrixColumn[];
  /** cells[itemId][columnId] = value */
  cells: Record<string, Record<string, string>>;
  caption: string;
  label: string;
  resizeToLinewidth: boolean;
}

export const DEFAULT_MATRIX_COLUMNS: MatrixColumn[] = [
  { id: "method", label: "Method" },
  { id: "dataset", label: "Dataset" },
  { id: "metric", label: "Metric / Result" },
  { id: "pros", label: "Strengths" },
  { id: "limitations", label: "Limitations" },
];

const STORAGE_PREFIX = "prr.litMatrix.v1.";

export function defaultLitMatrix(): LitMatrixState {
  return {
    columns: DEFAULT_MATRIX_COLUMNS.map((c) => ({ ...c })),
    cells: {},
    caption: "Comparison of related work.",
    label: "tab:related-work",
    resizeToLinewidth: true,
  };
}

export function loadLitMatrix(projectId: number): LitMatrixState {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${projectId}`);
    if (!raw) return defaultLitMatrix();
    const parsed = JSON.parse(raw) as Partial<LitMatrixState>;
    const columns =
      Array.isArray(parsed.columns) && parsed.columns.length > 0
        ? parsed.columns.filter(
            (c): c is MatrixColumn =>
              typeof c?.id === "string" && typeof c?.label === "string",
          )
        : defaultLitMatrix().columns;
    return {
      columns,
      cells: parsed.cells && typeof parsed.cells === "object" ? parsed.cells : {},
      caption: typeof parsed.caption === "string" ? parsed.caption : "Comparison of related work.",
      label: typeof parsed.label === "string" ? parsed.label : "tab:related-work",
      resizeToLinewidth: parsed.resizeToLinewidth !== false,
    };
  } catch {
    return defaultLitMatrix();
  }
}

export function saveLitMatrix(projectId: number, state: LitMatrixState): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${projectId}`, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

/** Export the Literature Comparison Matrix as a clean booktabs LaTeX table with \cite{...}. */
export function exportMatrixToLatex(
  papers: ProjectPaperLink[],
  state: LitMatrixState,
): string {
  const header = ["Work", ...state.columns.map((c) => c.label)];
  const rows: string[][] = [header];

  for (const p of papers) {
    const rowCells = state.cells[String(p.item.id)] ?? {};
    const shortAuth = escapeLatexCell(authorShort(p.item.authors) || p.item.title || "Paper");
    const yearPart = p.item.year ? ` (${p.item.year})` : "";
    const workCell = p.item.citekey
      ? `${shortAuth}${yearPart}~\\cite{${p.item.citekey}}`
      : `${shortAuth}${yearPart}`;
    rows.push([
      workCell,
      ...state.columns.map((col) => rowCells[col.id] ?? "—"),
    ]);
  }

  return generateLatexTable(rows, {
    hasHeader: true,
    booktabs: true,
    resizeToLinewidth: state.resizeToLinewidth,
    autoAlignNumeric: true,
    caption: state.caption,
    label: state.label,
    rawColumns: [0],
  });
}

/** Export the Literature Comparison Matrix as RFC-4180 CSV. */
export function exportMatrixToCsv(
  papers: ProjectPaperLink[],
  state: LitMatrixState,
): string {
  const esc = (v: string) =>
    /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  const header = ["Paper", "Citekey", "Year", ...state.columns.map((c) => c.label)];
  const lines = [header.map(esc).join(",")];
  for (const p of papers) {
    const rowCells = state.cells[String(p.item.id)] ?? {};
    lines.push(
      [
        p.item.title || "",
        p.item.citekey || "",
        p.item.year ? String(p.item.year) : "",
        ...state.columns.map((c) => rowCells[c.id] ?? ""),
      ]
        .map(esc)
        .join(","),
    );
  }
  return lines.join("\n");
}
