// Unified diff lines → side-by-side rows (contract: docs/contracts/m7-tracker.md).
import type { DiffLine } from "@/lib/types";

export interface SideCell {
  line: number | null;
  text: string;
  kind: "context" | "add" | "del" | "empty";
}

export interface SideRow {
  left: SideCell;
  right: SideCell;
  hunk?: string;
}

const empty = (): SideCell => ({ line: null, text: "", kind: "empty" });

export function toSideBySide(lines: DiffLine[]): SideRow[] {
  const rows: SideRow[] = [];
  let dels: DiffLine[] = [];
  let adds: DiffLine[] = [];

  const flush = () => {
    const n = Math.max(dels.length, adds.length);
    for (let i = 0; i < n; i++) {
      const d = dels[i];
      const a = adds[i];
      rows.push({
        left: d ? { line: d.oldLine, text: d.text, kind: "del" } : empty(),
        right: a ? { line: a.newLine, text: a.text, kind: "add" } : empty(),
      });
    }
    dels = [];
    adds = [];
  };

  for (const l of lines) {
    switch (l.kind) {
      case "del":
        // A del after adds starts a new change block.
        if (adds.length) flush();
        dels.push(l);
        break;
      case "add":
        adds.push(l);
        break;
      case "hunk":
        flush();
        rows.push({ left: empty(), right: empty(), hunk: l.text });
        break;
      default:
        flush();
        rows.push({
          left: { line: l.oldLine, text: l.text, kind: "context" },
          right: { line: l.newLine, text: l.text, kind: "context" },
        });
    }
  }
  flush();
  return rows;
}
