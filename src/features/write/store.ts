import { create } from "zustand";
import type { CompileResponse, PdfLocation } from "@/lib/types";

export type CompileStatus = "idle" | "running" | "done" | "failed";

interface WorkspaceState {
  projectId: number | null;
  tabs: string[];
  active: string | null;
  dirty: Record<string, boolean>;
  compileStatus: CompileStatus;
  result: CompileResponse | null;
  compileError: string | null;
  liveLog: string[];
  pdfVersion: number; // bump to make the preview reload
  syncTarget: (PdfLocation & { nonce: number }) | null;
  zenMode: boolean;

  reset: (projectId: number, mainFile: string) => void;
  open: (path: string) => void;
  close: (path: string) => void;
  setDirty: (path: string, dirty: boolean) => void;
  renamePath: (from: string, to: string) => void;
  startCompile: () => void;
  finishCompile: (r: CompileResponse) => void;
  failCompile: (e: string) => void;
  appendLog: (line: string) => void;
  showInPdf: (loc: PdfLocation) => void;
  setZenMode: (on: boolean) => void;
}

export const useWorkspace = create<WorkspaceState>((set) => ({
  projectId: null,
  tabs: [],
  active: null,
  dirty: {},
  compileStatus: "idle",
  result: null,
  compileError: null,
  liveLog: [],
  pdfVersion: 0,
  syncTarget: null,
  zenMode: false,

  reset: (projectId, mainFile) =>
    set({
      projectId,
      tabs: [mainFile],
      active: mainFile,
      dirty: {},
      compileStatus: "idle",
      result: null,
      compileError: null,
      liveLog: [],
      syncTarget: null,
      zenMode: false,
    }),
  open: (path) =>
    set((s) => ({ tabs: s.tabs.includes(path) ? s.tabs : [...s.tabs, path], active: path })),
  close: (path) =>
    set((s) => {
      const idx = s.tabs.indexOf(path);
      const tabs = s.tabs.filter((t) => t !== path);
      const active = s.active === path ? (tabs[Math.max(0, idx - 1)] ?? null) : s.active;
      return { tabs, active };
    }),
  setDirty: (path, dirty) => set((s) => ({ dirty: { ...s.dirty, [path]: dirty } })),
  renamePath: (from, to) =>
    set((s) => {
      const map = (p: string) => (p === from ? to : p.startsWith(from + "/") ? to + p.slice(from.length) : p);
      return { tabs: s.tabs.map(map), active: s.active ? map(s.active) : null };
    }),
  startCompile: () => set({ compileStatus: "running", liveLog: [], compileError: null }),
  finishCompile: (r) =>
    set((s) => ({
      compileStatus: "done",
      result: r,
      pdfVersion: r.pdfPath ? s.pdfVersion + 1 : s.pdfVersion,
    })),
  failCompile: (e) => set({ compileStatus: "failed", compileError: e }),
  appendLog: (line) => set((s) => ({ liveLog: [...s.liveLog.slice(-200), line] })),
  showInPdf: (loc) => set({ syncTarget: { ...loc, nonce: Date.now() } }),
  setZenMode: (on) => set({ zenMode: on }),
}));
