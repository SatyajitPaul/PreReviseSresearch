// Pure CSV/TSV/Excel parser and LaTeX booktabs table generator (100% offline).

export interface LatexTableOptions {
  hasHeader: boolean;
  booktabs: boolean;
  resizeToLinewidth: boolean;
  autoAlignNumeric: boolean;
  caption: string;
  label: string;
  /** Optional column indices containing raw LaTeX (e.g. \cite{...}) that should not be escaped. */
  rawColumns?: number[];
}

export const DEFAULT_TABLE_OPTIONS: LatexTableOptions = {
  hasHeader: true,
  booktabs: true,
  resizeToLinewidth: false,
  autoAlignNumeric: true,
  caption: "",
  label: "tab:results",
};

/** Escape plain text for safe inclusion in a LaTeX table cell. */
export function escapeLatexCell(value: string): string {
  return value
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([%&#_{}$])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}")
    .replace(/\r?\n/g, " ")
    .trim();
}

/**
 * Parse pasted spreadsheet text (Excel/Google Sheets TSV or RFC-4180 CSV) into a rectangular 2D grid.
 */
export function parseTabularText(input: string): string[][] {
  const trimmed = input.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return [];

  // Auto-detect delimiter: tabs (Excel/Sheets copy-paste) beat commas/semicolons.
  const firstLine = trimmed.split(/\r?\n/)[0] ?? "";
  const delimiter = firstLine.includes("\t")
    ? "\t"
    : firstLine.includes(",")
      ? ","
      : firstLine.includes(";")
        ? ";"
        : "\t";

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  rows.push(row);

  const nonEmpty = rows.filter((r) => r.some((c) => c.length > 0));
  if (nonEmpty.length === 0) return [];

  const maxCols = Math.max(...nonEmpty.map((r) => r.length));
  return nonEmpty.map((r) => {
    const padded = r.slice();
    while (padded.length < maxCols) padded.push("");
    return padded;
  });
}

const NUMERIC_CELL_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:%|\\?%|\s*±\s*\d+(?:\.\d+)?)?$/;

/** Generate clean publication-ready LaTeX table code from a 2D cell grid. */
export function generateLatexTable(
  grid: string[][],
  opts: Partial<LatexTableOptions> = {},
): string {
  const o: LatexTableOptions = { ...DEFAULT_TABLE_OPTIONS, ...opts };
  const cleanGrid = grid.filter((r) => r.length > 0);
  if (cleanGrid.length === 0) return "";

  const colCount = Math.max(...cleanGrid.map((r) => r.length));
  const rawSet = new Set(o.rawColumns ?? []);
  const dataRows = o.hasHeader && cleanGrid.length > 1 ? cleanGrid.slice(1) : cleanGrid;

  const colSpecs: string[] = [];
  for (let c = 0; c < colCount; c++) {
    if (o.autoAlignNumeric && dataRows.length > 0) {
      const nonBlank = dataRows.map((r) => (r[c] ?? "").trim()).filter(Boolean);
      const isNum = nonBlank.length > 0 && nonBlank.every((v) => NUMERIC_CELL_RE.test(v));
      colSpecs.push(isNum ? "r" : "l");
    } else {
      colSpecs.push("l");
    }
  }

  const formatRow = (r: string[], isHeader = false) => {
    const cells: string[] = [];
    for (let c = 0; c < colCount; c++) {
      const val = r[c] ?? "";
      const safe = rawSet.has(c) && !isHeader ? val.trim() : escapeLatexCell(val);
      cells.push(isHeader ? `\\textbf{${safe}}` : safe);
    }
    return `    ${cells.join(" & ")} \\\\`;
  };

  const lines: string[] = [
    "\\begin{table}[t]",
    "  \\centering",
  ];
  if (o.caption.trim()) {
    lines.push(`  \\caption{${escapeLatexCell(o.caption)}}`);
  }
  if (o.label.trim()) {
    lines.push(`  \\label{${o.label.trim()}}`);
  }
  if (o.resizeToLinewidth) {
    lines.push("  \\resizebox{\\linewidth}{!}{%");
  }
  lines.push(`  \\begin{tabular}{${colSpecs.join("")}}`);
  lines.push(o.booktabs ? "    \\toprule" : "    \\hline");

  if (o.hasHeader) {
    lines.push(formatRow(cleanGrid[0], true));
    lines.push(o.booktabs ? "    \\midrule" : "    \\hline");
    for (let r = 1; r < cleanGrid.length; r++) {
      lines.push(formatRow(cleanGrid[r], false));
    }
  } else {
    for (const r of cleanGrid) {
      lines.push(formatRow(r, false));
    }
  }

  lines.push(o.booktabs ? "    \\bottomrule" : "    \\hline");
  lines.push("  \\end{tabular}");
  if (o.resizeToLinewidth) {
    lines.push("  }");
  }
  lines.push("\\end{table}");
  return lines.join("\n");
}
