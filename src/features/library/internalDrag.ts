import { create } from "zustand";

export interface InternalDragState {
  draggingIds: number[];
  label: string;
  x: number;
  y: number;
  overCollectionId: number | null;
  start: (ids: number[], label: string, x: number, y: number) => void;
  move: (x: number, y: number, overCollectionId: number | null) => void;
  clear: () => void;
}

const MAX_SINGLE_LABEL_LENGTH = 42;

export const useInternalDrag = create<InternalDragState>((set) => ({
  draggingIds: [],
  label: "",
  x: 0,
  y: 0,
  overCollectionId: null,
  start: (ids, label, x, y) =>
    set({
      draggingIds: [...ids],
      label,
      x,
      y,
      overCollectionId: null,
    }),
  move: (x, y, overCollectionId) => set({ x, y, overCollectionId }),
  clear: () =>
    set({
      draggingIds: [],
      label: "",
      x: 0,
      y: 0,
      overCollectionId: null,
    }),
}));

export function hasExceededDragThreshold(
  startX: number,
  startY: number,
  curX: number,
  curY: number,
  threshold = 6,
): boolean {
  return Math.hypot(curX - startX, curY - startY) >= threshold;
}

export function resolveDraggedIds(rowId: number, selected: number[]): number[] {
  return selected.includes(rowId) ? [...selected] : [rowId];
}

export function formatDragLabel(ids: number[], singleTitle?: string): string {
  if (ids.length === 0) return "";
  if (ids.length > 1) return `${ids.length} papers`;
  const trimmed = singleTitle?.trim() ?? "";
  if (!trimmed) return "1 paper";
  if (trimmed.length > MAX_SINGLE_LABEL_LENGTH) {
    return `${trimmed.slice(0, MAX_SINGLE_LABEL_LENGTH - 1).trimEnd()}…`;
  }
  return trimmed;
}

export function findCollectionDropTarget(el: Element | null): number | null {
  if (!el || typeof el.closest !== "function") return null;
  const target = el.closest("[data-collection-drop]");
  if (!target) return null;
  const raw = target.getAttribute("data-collection-drop")?.trim() ?? "";
  if (!/^\d+$/.test(raw)) return null;
  const id = Number.parseInt(raw, 10);
  return Number.isSafeInteger(id) ? id : null;
}
