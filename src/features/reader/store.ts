import { create } from "zustand";
import type { AnnotationColor, Rect } from "@/lib/types";

export type Tool = "select" | "highlight" | "note" | "area";

export interface FindHit {
  page: number;
  rects: Rect[];
}

export interface PendingNote {
  page: number;
  /** CSS px relative to the page's top-left. */
  x: number;
  y: number;
}

/**
 * Transient reader UI state. Pages subscribe with narrow selectors (e.g. "is the
 * find hit on my page?"), so scrolling or changing one page doesn't re-render all.
 */
interface ReaderUi {
  tool: Tool;
  color: AnnotationColor;
  selectedId: number | null;
  flash: { id: number; nonce: number } | null;
  findHit: FindHit | null;
  pendingNote: PendingNote | null;
  setTool: (t: Tool) => void;
  setColor: (c: AnnotationColor) => void;
  select: (id: number | null) => void;
  flashAnnotation: (id: number) => void;
  setFindHit: (h: FindHit | null) => void;
  setPendingNote: (n: PendingNote | null) => void;
  reset: () => void;
}

export const useReaderUi = create<ReaderUi>((set) => ({
  tool: "select",
  color: "yellow",
  selectedId: null,
  flash: null,
  findHit: null,
  pendingNote: null,
  setTool: (tool) => set({ tool, pendingNote: null }),
  setColor: (color) => set({ color }),
  select: (selectedId) => set({ selectedId }),
  flashAnnotation: (id) => set({ selectedId: id, flash: { id, nonce: Date.now() } }),
  setFindHit: (findHit) => set({ findHit }),
  setPendingNote: (pendingNote) => set({ pendingNote }),
  reset: () => set({ selectedId: null, flash: null, findHit: null, pendingNote: null }),
}));

/** CSS colour for an annotation colour token (defined in index.css, light + dark). */
export const hlColor = (c: AnnotationColor) => `var(--color-hl-${c})`;
