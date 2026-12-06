import clsx from "clsx";
import { useQueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRightToLine,
  BookMarked,
  Camera,
  CheckCircle2,
  ListTree,
  Loader2,
  Play,
  Search,
  X,
  FolderTree,
  KanbanSquare,
  PanelBottom,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BEFORE_UPDATE_EVENT } from "@/lib/updater";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { AiDetectorPanel, AiScoreBadge } from "@/components/AiDetectorPanel";
import { Button, Input, Kbd } from "@/components/ui";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import {
  keys,
  useAnalyzeProjectAi,
  useItems,
  useProject,
  useProjectFiles,
  useSettings,
  useSnapshotNow,
} from "@/lib/queries";
import type { AiFlaggedSpan, AiReport, Item, Problem } from "@/lib/types";
import { CitePicker } from "./CitePicker";
import { Editor, type EditorHandle, type FlashKind } from "./Editor";
import { FileTree } from "./FileTree";
import { FindReplaceBar } from "./FindReplaceBar";
import { Outline } from "./Outline";
import { PdfPreview } from "./PdfPreview";
import { ProblemsPanel } from "./ProblemsPanel";
import type { TextMatch } from "./findReplace";
import { labels as findLabels, outline, wordCount } from "./latex/analysis";
import { useWorkspace } from "./store";

const TEXT_EXT = /\.(tex|bib|sty|cls|bst|txt|md|csv|dat|bbx|cbx|ltx|def|cfg)$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp)$/i;

export function Workspace() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const { data: project } = useProject(id);
  const { data: files = [] } = useProjectFiles(id);
  const { data: settings } = useSettings();
  const { data: items = [] } = useItems({});
  const ws = useWorkspace();
  const editor = useRef<EditorHandle>(null);
  // `?file=&line=` deep links (e.g. from a reviewer comment in the tracker).
  const [searchParams] = useSearchParams();
  const jumpFile = searchParams.get("file");
  const jumpLine = Number(searchParams.get("line")) || undefined;
  const jumpKey = jumpFile ? `${jumpFile}:${jumpLine ?? ""}` : null;
  const jumpedFor = useRef<string | null>(null);

  const [sidebar, setSidebar] = useState<"files" | "outline">("files");
  const [showProblems, setShowProblems] = useState(false);
  const [citing, setCiting] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [activeText, setActiveText] = useState("");
  const [cursorLine, setCursorLine] = useState(1);
  const [pdfWidth, setPdfWidth] = useState(() => Number(localStorage.getItem("prr.pdfWidth")) || 46);

  // M9: Snapshot popover, Smart Find & Replace, and Offline AI Detector state.
  const [snapOpen, setSnapOpen] = useState(false);
  const [snapMsg, setSnapMsg] = useState("");
  const snapshotMut = useSnapshotNow(id);

  const [findOpen, setFindOpen] = useState(false);
  const [findSeed, setFindSeed] = useState("");
  const [findWithReplace, setFindWithReplace] = useState(false);

  const analyzeAi = useAnalyzeProjectAi(id);
  const [aiReport, setAiReport] = useState<AiReport | null>(null);
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [showAiHighlights, setShowAiHighlights] = useState(false);
  const autoAiTriggered = useRef(false);

  // Refs used by long-lived callbacks (editor keymaps, completion sources, timers).
  const itemsRef = useRef<Item[]>([]);
  itemsRef.current = items;
  const labelsByFile = useRef(new Map<string, string[]>());
  const filesRef = useRef<string[]>([]);
  filesRef.current = files.filter((f) => !f.isDir).map((f) => f.path);
  const saveTimers = useRef(new Map<string, number>());
  const compileTimer = useRef<number | null>(null);
  const compiling = useRef(false);
  const compileQueued = useRef<null | "quick" | "full">(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // ---------- open / load ----------
  const openFile = useCallback(
    async (path: string, line?: number, flash: FlashKind = "sync") => {
      if (IMAGE_EXT.test(path)) {
        setImagePreview(path);
        return;
      }
      if (!TEXT_EXT.test(path)) {
        toast.info("This file type can't be edited here");
        return;
      }
      setImagePreview(null);
      try {
        const content = editor.current?.has(path) ? null : await api.readProjectFile(id, path);
        useWorkspace.getState().open(path);
        editor.current?.show(path, content, line, flash);
        const text = editor.current?.content(path) ?? "";
        setActiveText(text);
        if (path.endsWith(".tex")) labelsByFile.current.set(path, findLabels(text));
      } catch (e) {
        toast.error(errorMessage(e));
      }
    },
    [id],
  );

  // Reset the workspace when switching projects, then open the main file and index labels.
  const loadedFor = useRef<number | null>(null);
  useEffect(() => {
    if (!project || loadedFor.current === project.id) return;
    loadedFor.current = project.id;
    useWorkspace.getState().reset(project.id, project.mainFile);
    labelsByFile.current.clear();
    // Open the main file first (so it has a tab), then any deep-linked file on top.
    const file = jumpFile;
    const line = jumpLine;
    jumpedFor.current = jumpKey;
    openFile(project.mainFile).then(() => (file ? openFile(file, line) : undefined));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, openFile]);

  // Later changes of `?file=&line=` while the workspace stays mounted.
  useEffect(() => {
    if (!project || loadedFor.current !== project.id) return;
    if (!jumpFile || jumpKey === jumpedFor.current) return;
    jumpedFor.current = jumpKey;
    openFile(jumpFile, jumpLine);
  }, [project, jumpFile, jumpLine, jumpKey, openFile]);

  useEffect(() => {
    // Index \label{}s across all .tex files once the file list is known.
    files
      .filter((f) => f.path.endsWith(".tex") && !labelsByFile.current.has(f.path))
      .forEach((f) =>
        api
          .readProjectFile(id, f.path)
          .then((t) => labelsByFile.current.set(f.path, findLabels(t)))
          .catch(() => {}),
      );
  }, [files, id]);

  // ---------- saving & compiling ----------
  const saveNow = useCallback(
    async (path: string) => {
      const t = saveTimers.current.get(path);
      if (t) clearTimeout(t);
      saveTimers.current.delete(path);
      const content = editor.current?.content(path);
      if (content == null) return;
      await api.writeProjectFile(id, path, content);
      useWorkspace.getState().setDirty(path, false);
    },
    [id],
  );

  const saveAll = useCallback(async () => {
    const dirty = Object.entries(useWorkspace.getState().dirty)
      .filter(([, d]) => d)
      .map(([p]) => p);
    await Promise.all(dirty.map(saveNow));
  }, [saveNow]);

  // quick = single TeX pass for compile-on-save; full runs for Compile / ⌘S / opening.
  const compile = useCallback(async (quick = false) => {
    if (compileTimer.current) clearTimeout(compileTimer.current);
    if (compiling.current) {
      // A queued full compile wins over a queued quick one.
      if (compileQueued.current !== "full") compileQueued.current = quick ? "quick" : "full";
      return;
    }
    compiling.current = true;
    const st = useWorkspace.getState();
    try {
      await saveAll();
      st.startCompile();
      const r = await api.compileProject(id, quick);
      useWorkspace.getState().finishCompile(r);
      if (r.problems.some((p) => p.severity === "error")) setShowProblems(true);
      qc.invalidateQueries({ queryKey: keys.projectFiles(id) });
    } catch (e) {
      useWorkspace.getState().failCompile(errorMessage(e));
      setShowProblems(true);
    } finally {
      compiling.current = false;
      const queued = compileQueued.current;
      compileQueued.current = null;
      if (queued) compile(queued === "quick");
    }
  }, [id, saveAll, qc]);

  const scheduleCompile = useCallback(() => {
    if (compileTimer.current) clearTimeout(compileTimer.current);
    compileTimer.current = window.setTimeout(() => compile(true), 1200);
  }, [compile]);

  const onChange = useCallback(
    (path: string, content: string) => {
      const st = useWorkspace.getState();
      if (!st.dirty[path]) st.setDirty(path, true);
      if (path === st.active) setActiveText(content);
      if (path.endsWith(".tex")) labelsByFile.current.set(path, findLabels(content));
      const prev = saveTimers.current.get(path);
      if (prev) clearTimeout(prev);
      saveTimers.current.set(
        path,
        window.setTimeout(async () => {
          try {
            await saveNow(path);
            if (settingsRef.current?.compileOnSave) scheduleCompile();
          } catch (e) {
            toast.error(`Couldn't save ${path}: ${errorMessage(e)}`);
          }
        }, 700),
      );
    },
    [saveNow, scheduleCompile],
  );

  // Live compiler output.
  useEffect(() => {
    const un = listen<{ projectId: number; line: string }>("compile-output", (e) => {
      if (e.payload.projectId === id) useWorkspace.getState().appendLog(e.payload.line);
    });
    return () => {
      un.then((f) => f());
    };
  }, [id]);

  // Flush pending saves when leaving the workspace.
  useEffect(() => () => void saveAll(), [saveAll]);

  // Flush immediately before an app update installs and restarts.
  useEffect(() => {
    const onBeforeUpdate = () => void saveAll();
    window.addEventListener(BEFORE_UPDATE_EVENT, onBeforeUpdate);
    return () => window.removeEventListener(BEFORE_UPDATE_EVENT, onBeforeUpdate);
  }, [saveAll]);

  // First compile when opening a project.
  useEffect(() => {
    if (project) compile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  // ---------- SyncTeX ----------
  const syncToPdf = useCallback(async () => {
    const st = useWorkspace.getState();
    if (!st.active?.endsWith(".tex") || !editor.current) return;
    try {
      const loc = await api.synctexForward(id, st.active, editor.current.cursorLine());
      if (loc) st.showInPdf(loc);
      else toast.info("This line isn't in the PDF yet. Compile first");
    } catch (e) {
      toast.info(errorMessage(e));
    }
  }, [id]);

  const onInverse = useCallback(
    async (page: number, x: number, y: number) => {
      try {
        const hit = await api.synctexInverse(id, page, x, y);
        if (hit) openFile(hit.path, hit.line);
      } catch (e) {
        toast.info(errorMessage(e));
      }
    },
    [id, openFile],
  );

  // ---------- files ----------
  const refreshFiles = () => qc.invalidateQueries({ queryKey: keys.projectFiles(id) });

  async function importFiles(destDir: string) {
    const picked = await openDialog({ multiple: true, title: "Add files to the project" });
    const paths = Array.isArray(picked) ? picked : picked ? [picked] : [];
    for (const p of paths) {
      try {
        await api.importIntoProject(id, p, destDir);
      } catch (e) {
        toast.error(errorMessage(e));
      }
    }
    if (paths.length) refreshFiles();
  }

  // Drag images/files from Finder/Explorer: images go to figures/ and are inserted.
  useEffect(() => {
    let un: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent(async (ev) => {
        if (ev.payload.type !== "drop") return;
        const inserted: string[] = [];
        for (const p of ev.payload.paths) {
          const isImage = /\.(png|jpe?g|pdf|eps|svg)$/i.test(p);
          try {
            const rel = await api.importIntoProject(id, p, isImage ? "figures" : "");
            if (isImage) inserted.push(rel);
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }
        refreshFiles();
        const active = useWorkspace.getState().active;
        if (inserted.length && active?.endsWith(".tex")) {
          editor.current?.insert(
            inserted
              .map(
                (rel) =>
                  `\\begin{figure}[t]\n  \\centering\n  \\includegraphics[width=\\linewidth]{${rel}}\n  \\caption{}\n  \\label{fig:${rel.split("/").pop()!.replace(/\.[^.]+$/, "")}}\n\\end{figure}\n`,
              )
              .join("\n"),
          );
          toast.success(`Added ${inserted.length} figure${inserted.length > 1 ? "s" : ""}`);
        }
      })
      .then((f) => (un = f));
    return () => un?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function closeTab(path: string) {
    await saveNow(path).catch(() => {});
    editor.current?.forget(path);
    useWorkspace.getState().close(path);
    const next = useWorkspace.getState().active;
    if (next) openFile(next);
  }

  // ---------- derived ----------
  const problems = ws.result?.problems ?? [];
  const errors = problems.filter((p) => p.severity === "error").length;
  const warnings = problems.filter((p) => p.severity === "warning").length;
  const outlineEntries = useMemo(
    () => (ws.active?.endsWith(".tex") ? outline(activeText) : []),
    [activeText, ws.active],
  );
  const words = useMemo(() => (ws.active?.endsWith(".tex") ? wordCount(activeText) : 0), [activeText, ws.active]);

  const completionData = useMemo(
    () => ({
      items: () => itemsRef.current,
      labels: () => [...new Set([...labelsByFile.current.values()].flat())],
      files: () => filesRef.current,
    }),
    [],
  );

  const runAiScan = useCallback(
    async (openPanel = true) => {
      try {
        await saveAll();
        const rep = await analyzeAi.mutateAsync();
        setAiReport(rep);
        if (openPanel) {
          setShowAiPanel(true);
          setShowAiHighlights(true);
        }
      } catch (e) {
        toast.error(errorMessage(e));
      }
    },
    [saveAll, analyzeAi],
  );

  // `?ai=1` deep link (from Projects card or Tracker readiness).
  useEffect(() => {
    if (!project || searchParams.get("ai") !== "1" || autoAiTriggered.current) return;
    autoAiTriggered.current = true;
    void runAiScan(true);
  }, [project, searchParams, runAiScan]);

  const handleCreateSnapshot = useCallback(async () => {
    try {
      await saveAll();
      const msg = snapMsg.trim() || "Editor snapshot";
      const snap = await snapshotMut.mutateAsync(msg);
      setSnapOpen(false);
      setSnapMsg("");
      toast.success(`Snapshot ${snap.shortId} saved (“${snap.message}”)`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }, [saveAll, snapMsg, snapshotMut]);

  const openFindBar = useCallback((withReplace: boolean) => {
    setFindSeed(editor.current?.selectedText() ?? "");
    setFindWithReplace(withReplace);
    setFindOpen(true);
  }, []);

  const loadAllTexFiles = useCallback(async () => {
    const texEntries = filesRef.current.filter((p) => p.endsWith(".tex"));
    const results = await Promise.all(
      texEntries.map(async (p) => {
        const cached = editor.current?.content(p);
        if (cached != null) return { path: p, content: cached };
        try {
          return { path: p, content: await api.readProjectFile(id, p) };
        } catch {
          return null;
        }
      }),
    );
    return results.filter((x): x is { path: string; content: string } => x !== null);
  }, [id]);

  const handleMatchesChange = useCallback((matches: TextMatch[], idx: number) => {
    editor.current?.setSearchHighlights(matches, idx);
  }, []);

  const keysForEditor = useMemo(
    () => ({
      save: () => {
        saveAll().then(() => compile());
      },
      compile: () => compile(),
      syncToPdf: () => syncToPdf(),
      cite: () => setCiting(true),
      snapshot: () => setSnapOpen(true),
      find: () => openFindBar(false),
      replace: () => openFindBar(true),
    }),
    [saveAll, compile, syncToPdf, openFindBar],
  );

  // Splitter between editor and PDF.
  const dragSplit = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    let latest = pdfWidth;
    const move = (ev: MouseEvent) => {
      const pct = ((container.right - ev.clientX) / container.width) * 100;
      latest = Math.min(75, Math.max(20, pct));
      setPdfWidth(latest);
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      localStorage.setItem("prr.pdfWidth", String(latest));
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  if (!project) return null;

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-panel px-3">
        <Link to="/write" className="rounded p-1 text-muted hover:bg-sunken hover:text-ink" title="All papers">
          <ArrowLeft size={16} />
        </Link>
        <div className="min-w-0">
          <div className="truncate font-serif text-[14px] font-semibold leading-tight">{project.title}</div>
          <div className="text-[11px] leading-tight text-muted">
            {project.venue || "No venue yet"} · {words.toLocaleString()} words
          </div>
        </div>
        <div className="flex-1" />
        <Link
          to={`/tracker/${id}`}
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted hover:bg-sunken hover:text-ink"
          title="Notes, brainstorm, discussion, papers, reviews & snapshots"
        >
          <KanbanSquare size={13} /> Hub
        </Link>
        <div className="relative">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setSnapOpen((o) => !o)}
            title="Create project snapshot (⌘⇧S)"
          >
            <Camera size={13} /> Snapshot
          </Button>
          {snapOpen && (
            <div
              className="absolute right-0 top-9 z-40 w-72 rounded-xl border border-line bg-panel p-3 shadow-lg"
              onKeyDown={(e) => {
                if (e.key === "Escape") setSnapOpen(false);
              }}
            >
              <div className="mb-1.5 text-[12px] font-semibold">Create snapshot</div>
              <Input
                autoFocus
                value={snapMsg}
                onChange={(e) => setSnapMsg(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCreateSnapshot()}
                placeholder="Label (e.g. Before revision)"
              />
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <Link
                  to={`/tracker/${id}?tab=snapshots`}
                  className="text-[11px] text-accent hover:underline"
                >
                  View history
                </Link>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="ghost" onClick={() => setSnapOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={snapshotMut.isPending}
                    onClick={handleCreateSnapshot}
                  >
                    {snapshotMut.isPending ? <Loader2 size={12} className="animate-spin" /> : null}
                    Save
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
        <Button size="sm" variant="ghost" onClick={() => openFindBar(false)} title="Smart Find & Replace (⌘F / ⌘H)">
          <Search size={13} /> Find
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setCiting(true)} title="Insert citation (⌘⇧C)">
          <BookMarked size={13} /> Cite
        </Button>
        <Button size="sm" variant="ghost" onClick={syncToPdf} title="Show this line in the PDF (⌘J)">
          <ArrowRightToLine size={13} /> PDF
        </Button>
        <AiScoreBadge
          score={aiReport?.overallScore ?? project.aiScore}
          scanning={analyzeAi.isPending}
          active={showAiPanel}
          onClick={() => {
            if (!aiReport) {
              void runAiScan(true);
            } else {
              const next = !showAiPanel;
              setShowAiPanel(next);
              setShowAiHighlights(next);
            }
          }}
        />
        <button
          onClick={() => setShowProblems((s) => !s)}
          className="flex h-7 items-center gap-2 rounded-md px-2 text-[12px] hover:bg-sunken"
          title="Problems"
        >
          {ws.compileStatus === "failed" || errors > 0 ? (
            <span className="flex items-center gap-1 text-danger">
              <AlertCircle size={13} /> {errors || "!"}
            </span>
          ) : ws.result ? (
            <span className="flex items-center gap-1 text-ok">
              <CheckCircle2 size={13} />
            </span>
          ) : null}
          {warnings > 0 && (
            <span className="flex items-center gap-1 text-warn">
              <AlertTriangle size={13} /> {warnings}
            </span>
          )}
          <PanelBottom size={13} className="text-muted" />
        </button>
        <Button size="sm" variant="primary" onClick={() => compile()} title="Full compile (⌘↵)">
          {ws.compileStatus === "running" ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
          Compile
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Sidebar */}
        <aside className="flex w-56 shrink-0 flex-col border-r border-line bg-sunken/60">
          <div className="flex shrink-0 gap-1 p-1.5">
            {(
              [
                ["files", <FolderTree size={13} key="f" />, "Files"],
                ["outline", <ListTree size={13} key="o" />, "Outline"],
              ] as const
            ).map(([k, icon, label]) => (
              <button
                key={k}
                onClick={() => setSidebar(k)}
                className={clsx(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-md py-1 text-[12px]",
                  sidebar === k ? "bg-panel font-medium shadow-sm" : "text-muted hover:text-ink",
                )}
              >
                {icon} {label}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1">
            {sidebar === "files" ? (
              <FileTree
                entries={files}
                active={ws.active}
                mainFile={project.mainFile}
                dirty={ws.dirty}
                onOpen={(p) => openFile(p)}
                onCreate={async (path, isDir) => {
                  try {
                    await api.createProjectEntry(id, path, isDir);
                    await refreshFiles();
                    if (!isDir) openFile(path);
                  } catch (e) {
                    toast.error(errorMessage(e));
                  }
                }}
                onRename={async (from, to) => {
                  try {
                    await saveAll();
                    await api.renameProjectEntry(id, from, to);
                    editor.current?.rename(from, to);
                    useWorkspace.getState().renamePath(from, to);
                    await refreshFiles();
                  } catch (e) {
                    toast.error(errorMessage(e));
                  }
                }}
                onDelete={async (path, isDir) => {
                  if (!window.confirm(`Delete ${isDir ? "folder" : "file"} ${path}? This cannot be undone.`)) return;
                  try {
                    await api.deleteProjectEntry(id, path);
                    for (const t of useWorkspace.getState().tabs) {
                      if (t === path || t.startsWith(path + "/")) closeTab(t);
                    }
                    labelsByFile.current.delete(path);
                    await refreshFiles();
                  } catch (e) {
                    toast.error(errorMessage(e));
                  }
                }}
                onImport={importFiles}
                onImportBib={async (path) => {
                  try {
                    const s = await api.importProjectBib(id, path);
                    qc.invalidateQueries({ queryKey: ["items"] });
                    toast.success(
                      `Added ${s.added} entr${s.added === 1 ? "y" : "ies"} to your library` +
                        (s.duplicates ? ` (${s.duplicates} already there)` : ""),
                    );
                  } catch (e) {
                    toast.error(errorMessage(e));
                  }
                }}
                onSetMain={async (path) => {
                  await api.updateProject({ ...project, mainFile: path });
                  qc.invalidateQueries({ queryKey: keys.project(id) });
                  toast.success(`${path} is now the main file`);
                }}
              />
            ) : (
              <Outline
                entries={outlineEntries}
                cursorLine={cursorLine}
                onJump={(line) => ws.active && openFile(ws.active, line)}
              />
            )}
          </div>
        </aside>

        {/* Editor + PDF */}
        <div className="flex min-w-0 flex-1">
          <div className="flex min-w-0 flex-col" style={{ width: `${100 - pdfWidth}%` }}>
            <div className="flex h-9 shrink-0 items-end gap-px overflow-x-auto border-b border-line bg-sunken/60 px-1">
              {ws.tabs.map((t) => (
                <div
                  key={t}
                  onClick={() => openFile(t)}
                  className={clsx(
                    "group flex h-8 max-w-48 cursor-default items-center gap-1.5 rounded-t-md px-3 text-[12px]",
                    t === ws.active && !imagePreview
                      ? "border border-b-0 border-line bg-panel text-ink"
                      : "text-muted hover:text-ink",
                  )}
                  title={t}
                >
                  <span className="truncate">{t.split("/").pop()}</span>
                  {ws.dirty[t] ? (
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                  ) : (
                    <button
                      className="shrink-0 opacity-0 hover:text-ink group-hover:opacity-100"
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(t);
                      }}
                      aria-label={`Close ${t}`}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="relative min-h-0 flex-1">
              <Editor
                ref={editor}
                fontSize={settings?.editorFontSize ?? 14}
                vimMode={settings?.vimMode ?? false}
                problems={problems}
                aiSpans={aiReport?.spans}
                showAiHighlights={showAiHighlights}
                activePath={ws.active}
                completionData={completionData}
                onChange={onChange}
                onCursorLine={setCursorLine}
                keys={keysForEditor}
              />
              <FindReplaceBar
                open={findOpen}
                initialQuery={findSeed}
                showReplaceInitial={findWithReplace}
                docText={activeText}
                selection={editor.current?.selectionRange() ?? null}
                onMatchesChange={handleMatchesChange}
                onSelectMatch={(m) => editor.current?.selectRange(m.from, m.to)}
                onReplaceOne={(m, text) => editor.current?.replaceRange(m.from, m.to, text)}
                onReplaceAll={(edits) => editor.current?.replaceAllRanges(edits)}
                onLoadAllTexFiles={loadAllTexFiles}
                onJumpToFile={(file, line) => void openFile(file, line, "sync")}
                onClose={() => {
                  setFindOpen(false);
                  editor.current?.setSearchHighlights([], -1);
                  editor.current?.focus();
                }}
              />
              {imagePreview && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-panel p-6">
                  <img
                    src={convertFileSrc(`${project.dir}/${imagePreview}`)}
                    alt={imagePreview}
                    className="max-h-[80%] max-w-full rounded border border-line object-contain"
                  />
                  <div className="font-mono text-[12px] text-muted">{imagePreview}</div>
                  <Button size="sm" onClick={() => setImagePreview(null)}>
                    Back to editor
                  </Button>
                </div>
              )}
            </div>
            {showProblems && (
              <div className="h-56 shrink-0">
                <ProblemsPanel
                  result={ws.result}
                  liveLog={ws.liveLog}
                  error={ws.compileError}
                  mainFile={project.mainFile}
                  onJump={(p: Problem) => {
                    const target = p.file ?? project.mainFile;
                    const kind: FlashKind = p.severity === "error" ? "error" : "warn";
                    void openFile(target, p.line ?? 1, kind);
                  }}
                  onOpenCite={() => setCiting(true)}
                  onClose={() => setShowProblems(false)}
                />
              </div>
            )}
            <div className="flex h-6 shrink-0 items-center gap-3 border-t border-line bg-sunken/60 px-3 text-[11px] text-muted">
              <span>{ws.active}</span>
              <span>Ln {cursorLine}</span>
              <div className="flex-1" />
              <span>
                <Kbd>⌘S</Kbd> save & compile · <Kbd>⌘F</Kbd> find · <Kbd>⌘⇧S</Kbd> snapshot · <Kbd>⌘J</Kbd> PDF
              </span>
            </div>
          </div>
          {showAiPanel && (
            <div className="w-80 shrink-0 border-l border-line">
              <AiDetectorPanel
                report={aiReport}
                scanning={analyzeAi.isPending}
                highlightsOn={showAiHighlights}
                onToggleHighlights={() => setShowAiHighlights((v) => !v)}
                onRescan={() => void runAiScan(true)}
                onSelectSpan={(span: AiFlaggedSpan) => {
                  setShowAiHighlights(true);
                  const target = span.file ?? project.mainFile;
                  const kind: FlashKind = span.confidence === "high" ? "error" : "warn";
                  void openFile(target, span.startLine ?? 1, kind);
                }}
                onClose={() => {
                  setShowAiPanel(false);
                  setShowAiHighlights(false);
                }}
              />
            </div>
          )}
          <div
            onMouseDown={dragSplit}
            className="w-1 shrink-0 cursor-col-resize bg-line/60 hover:bg-accent"
            role="separator"
            aria-orientation="vertical"
          />
          <div className="min-w-0" style={{ width: `${pdfWidth}%` }}>
            <PdfPreview
              pdfPath={ws.result?.pdfPath ?? null}
              version={ws.pdfVersion}
              syncTarget={ws.syncTarget}
              onInverse={onInverse}
              compiling={ws.compileStatus === "running"}
            />
          </div>
        </div>
      </div>

      <CitePicker
        open={citing}
        onClose={() => {
          setCiting(false);
          setTimeout(() => editor.current?.focus(), 0);
        }}
        onInsert={(keysPicked) => editor.current?.insert(`\\cite{${keysPicked.join(",")}}`)}
      />
    </div>
  );
}
