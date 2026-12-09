import type { EvidenceRect, Rect, ResolvedCitation } from "@/lib/types";

/** Convert M10 Evidence rects `{ x, y, w, h }` to Reader PDF-space `{ x1, y1, x2, y2 }` rects. */
export function evidenceRectsToPdfRects(rects: EvidenceRect[]): Rect[] {
  return rects
    .filter((r) => r.w > 0 && r.h > 0)
    .map((r) => ({
      x1: r.x,
      y1: r.y,
      x2: r.x + r.w,
      y2: r.y + r.h,
    }));
}

/** Compact human-readable location label for a citation pill (page or file:line). */
export function formatCitationLocation(c: ResolvedCitation): string {
  if (c.page != null) {
    return `p. ${c.page}`;
  }
  if (c.file) {
    const base = c.file.split("/").pop() || c.file;
    if (c.startLine != null) {
      return c.endLine && c.endLine > c.startLine
        ? `${base}:${c.startLine}-${c.endLine}`
        : `${base}:${c.startLine}`;
    }
    return base;
  }
  return "excerpt";
}

function tokenizeForStaleCheck(text: string): Set<string> {
  const cleaned = text
    .replace(/\\[a-zA-Z]+\*?/g, " ")
    .replace(/[{}$\\[\]%]/g, " ")
    .toLowerCase();
  const tokens = cleaned.match(/[a-z0-9]{3,}/g) ?? [];
  return new Set(tokens);
}

/**
 * Stale-citation check for LaTeX drafts (M10 contract §8):
 * Before jumping to a cited line in the editor, confirm that the cited passage still matches
 * the current file content around `startLine..endLine`. Returns `true` if the user edited
 * that region since indexing so the UI can warn them to reindex instead of jumping to a wrong line.
 */
export function isEditorCitationStale(
  citation: ResolvedCitation,
  currentFileContent: string | null | undefined,
): boolean {
  if (!citation.file || citation.startLine == null || currentFileContent == null) {
    return false;
  }
  const lines = currentFileContent.split(/\r?\n/);
  if (citation.startLine < 1 || citation.startLine > lines.length) {
    return true;
  }
  const startIdx = Math.max(0, citation.startLine - 3);
  const endIdx = Math.min(lines.length, (citation.endLine ?? citation.startLine) + 2);
  const windowText = lines.slice(startIdx, endIdx).join(" ");

  const citedTokens = tokenizeForStaleCheck(citation.text);
  if (citedTokens.size === 0) return false;
  const windowTokens = tokenizeForStaleCheck(windowText);

  let matched = 0;
  for (const tok of citedTokens) {
    if (windowTokens.has(tok)) matched++;
  }
  const ratio = matched / citedTokens.size;
  return ratio < 0.35;
}
