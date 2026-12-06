import { create } from "zustand";
import type { Annotation, Item } from "@/lib/types";

export interface PendingQuoteInsert {
  projectId: number;
  snippet: string;
  label: string;
  nonce: number;
}

/** Format a PDF highlight or note as a clean LaTeX snippet with citation. */
export function formatLatexQuote(
  item: Pick<Item, "citekey" | "title">,
  ann: Pick<Annotation, "quote" | "comment" | "page" | "kind">,
): string {
  const cite = item.citekey ? `~\\cite{${item.citekey}}` : "";
  const cleanQuote = ann.quote.replace(/\s+/g, " ").trim();
  const cleanComment = ann.comment.replace(/\s+/g, " ").trim();

  if (cleanQuote) {
    // Use LaTeX double quotes ``...'' and escape bare % or & if needed.
    const escaped = cleanQuote.replace(/(?<!\\)([%&#_])/g, "\\$1");
    const commentSuffix = cleanComment ? ` % ${cleanComment}` : "";
    return `\`\`${escaped}''${cite}${commentSuffix}`;
  }
  if (cleanComment) {
    const escaped = cleanComment.replace(/(?<!\\)([%&#_])/g, "\\$1");
    return `${escaped}${cite}`;
  }
  return item.citekey ? `\\cite{${item.citekey}}` : `% From ${item.title} (p. ${ann.page})`;
}

/** Format a PDF highlight or note as Markdown to append into a project's Research Hub Quick Notes. */
export function formatNoteQuote(
  item: Pick<Item, "citekey" | "title">,
  ann: Pick<Annotation, "quote" | "comment" | "page" | "kind">,
): string {
  const ref = item.citekey ? `\\cite{${item.citekey}}` : item.title;
  const cleanQuote = ann.quote.replace(/\s+/g, " ").trim();
  const cleanComment = ann.comment.replace(/\s+/g, " ").trim();
  const lines: string[] = [];
  if (cleanQuote) {
    lines.push(`> "${cleanQuote}" — ${ref} (p. ${ann.page})`);
  } else {
    lines.push(`- **${ann.kind === "area" ? "Area" : "Note"}** from ${ref} (p. ${ann.page})`);
  }
  if (cleanComment) {
    lines.push(`  - Note: ${cleanComment}`);
  }
  return lines.join("\n");
}

interface QuoteBridgeState {
  lastProjectId: number | null;
  pending: PendingQuoteInsert | null;
  setLastProjectId: (projectId: number) => void;
  queueInsert: (projectId: number, snippet: string, label: string) => void;
  consumePending: (projectId: number) => PendingQuoteInsert | null;
}

export const useQuoteBridge = create<QuoteBridgeState>((set, get) => ({
  lastProjectId: null,
  pending: null,
  setLastProjectId: (projectId) => set({ lastProjectId: projectId }),
  queueInsert: (projectId, snippet, label) =>
    set({
      lastProjectId: projectId,
      pending: { projectId, snippet, label, nonce: Date.now() },
    }),
  consumePending: (projectId) => {
    const cur = get().pending;
    if (!cur || cur.projectId !== projectId) return null;
    set({ pending: null });
    return cur;
  },
}));
