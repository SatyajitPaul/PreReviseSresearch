import { create } from "zustand";
import type { ItemFilter, ReadStatus } from "@/lib/types";

export type View =
  | { kind: "all" }
  | { kind: "unfiled" }
  | { kind: "used" }
  | { kind: "project"; id: number }
  | { kind: "collection"; id: number }
  | { kind: "tag"; name: string }
  | { kind: "status"; status: ReadStatus };

interface LibraryUi {
  view: View;
  query: string;
  selected: number[];
  setView: (v: View) => void;
  setQuery: (q: string) => void;
  select: (ids: number[]) => void;
}

export const useLibraryUi = create<LibraryUi>((set) => ({
  view: { kind: "all" },
  query: "",
  selected: [],
  setView: (view) => set({ view, selected: [] }),
  setQuery: (query) => set({ query }),
  select: (selected) => set({ selected }),
}));

export function viewToFilter(view: View, query: string): ItemFilter {
  const f: ItemFilter = { query: query.trim() || null };
  switch (view.kind) {
    case "unfiled":
      f.unfiled = true;
      break;
    case "collection":
      f.collectionId = view.id;
      break;
    case "tag":
      f.tag = view.name;
      break;
    case "status":
      f.readStatus = view.status;
      break;
  }
  return f;
}
