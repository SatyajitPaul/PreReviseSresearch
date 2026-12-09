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
  BookOpen,
  Camera,
  CheckCircle2,
  FileSearch,
  FileText,
  Flame,
  Gauge,
  ListTree,
  Loader2,
  Maximize2,
  Minimize2,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
  SpellCheck,
  Table2,
  Target,
  Users,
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
  useProjectPapers,
  useSettings,
  useSnapshotNow,
} from "@/lib/queries";
import type { AiFlaggedSpan, AiReport, Item, Problem, ResolvedCitation } from "@/lib/types";
import { AskPanel } from "@/features/assistant/AskPanel";
import { isEditorCitationStale } from "@/features/assistant/citations";
import { CitePicker } from "./CitePicker";
import { ClaimFinderModal } from "./ClaimFinderModal";
import { Editor, type EditorHandle, type FlashKind } from "./Editor";
import { FileTree } from "./FileTree";
import { FindReplaceBar } from "./FindReplaceBar";
import { Outline } from "./Outline";
import { PdfPreview } from "./PdfPreview";
import { ProblemsPanel, type ProblemsTab } from "./ProblemsPanel";
import { ReferencePdfPane } from "./ReferencePdfPane";
import { LiveCollabBar } from "@/features/collab/LiveCollabBar";
import { SharePaperModal } from "@/features/collab/SharePaperModal";
import {
  formatLeaveLiveToast,
  formatSnapshotToast,
  syncSnapshotToGitHubIfConnected,
} from "@/features/collab/githubAutoSync";
import type { CollabSession } from "@/features/collab/collabSession";
import type { CollabConnectionState, CollabPeerInfo } from "@/features/collab/webrtcProvider";
import { getCollabSignalingUrl } from "@/lib/entitlements";
import { SubmissionExporterModal } from "./SubmissionExporterModal";
import { TableBuilderModal } from "./TableBuilderModal";
import type { TextMatch } from "./findReplace";
import { labels as findLabels, outline, wordCount } from "./latex/analysis";
import { auditLatexStyle, type StyleIssue } from "./latex/styleAudit";
import {
  evaluatePageBudget,
  loadPageBudget,
  savePageBudget,
  VENUE_PRESETS,
  type PageBudgetConfig,
  type PdfPageStats,
} from "./pageBudget";
import { useQuoteBridge } from "./quoteBridge";
import { useWorkspace } from "./store";
import {
  computeWritingStreak,
  loadWritingGoals,
  recordWordCountSample,
  saveWritingGoals,
  todayKey,
  type WritingGoalsState,
} from "./writingGoals";

const TEXT_EXT = /\.(tex|bib|sty|cls|bst|txt|md|csv|dat|bbx|cbx|ltx|def|cfg)$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp)$/i;

export function Workspace() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const { data: project } = useProject(id);
  const { data: files = [] } = useProjectFiles(id);
  const { data: projectPapersReport } = useProjectPapers(id);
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
  const [requestedProblemsTab, setRequestedProblemsTab] = useState<{
    tab: ProblemsTab;
    nonce: number;
  } | null>(null);
  const [citing, setCiting] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  // Phase 2: Google Docs-style Real-Time P2P CRDT Collaboration state (lazy-loaded).
  const collabRef = useRef<CollabSession | null>(null);
  const [collabActive, setCollabActive] = useState(false);
  const [collabStatus, setCollabStatus] = useState<CollabConnectionState>("disconnected");
  const [collabPeers, setCollabPeers] = useState<CollabPeerInfo[]>([]);
  const [savingCheckpoint, setSavingCheckpoint] = useState(false);
  const [claimFinderOpen, setClaimFinderOpen] = useState(false);
  const [claimSeed, setClaimSeed] = useState("");
  const [rightPaneMode, setRightPaneMode] = useState<"compiled" | "reference" | "ask">("compiled");
  const [refPdfItemId, setRefPdfItemId] = useState<number | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [activeText, setActiveText] = useState("");
  const [styleText, setStyleText] = useState("");
  const [cursorLine, setCursorLine] = useState(1);
  const [pdfWidth, setPdfWidth] = useState(() => Number(localStorage.getItem("prr.pdfWidth")) || 46);
  const [zenShowPdf, setZenShowPdf] = useState(false);

  // Venue Page-Limit & Budget Meter state.
  const [pageBudget, setPageBudget] = useState<PageBudgetConfig>(() => loadPageBudget(id));
  const [pdfStats, setPdfStats] = useState<PdfPageStats | null>(null);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [customLimitDraft, setCustomLimitDraft] = useState("");

  // Daily Word Goal & Writing Streak state.
  const [writingGoals, setWritingGoals] = useState<WritingGoalsState>(() => loadWritingGoals());
  const [goalOpen, setGoalOpen] = useState(false);
  const [goalDraft, setGoalDraft] = useState(() => String(loadWritingGoals().dailyTarget));

  const pendingQuote = useQuoteBridge((s) => s.pending);

  // M9: Snapshot popover, Smart Find & Replace, and Offline AI Detector state.
  const [snapOpen, setSnapOpen] = useState(false);
  const [snapMsg, setSnapMsg] = useState("");
  const [syncingSnap, setSyncingSnap] = useState(false);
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
  const analysisTimer = useRef<number | null>(null);
  const styleTimer = useRef<number | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);
  const findOpenRef = useRef(false);
  findOpenRef.current = findOpen;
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
        setStyleText(text);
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
    useQuoteBridge.getState().setLastProjectId(project.id);
    setPageBudget(loadPageBudget(project.id));
    setPdfStats(null);
    useWorkspace.getState().reset(project.id, project.mainFile);
    labelsByFile.current.clear();
    // Open the main file first (so it has a tab), then any deep-linked file on top.
    const file = jumpFile;
    const line = jumpLine;
    jumpedFor.current = jumpKey;
    openFile(project.mainFile).then(() => (file ? openFile(file, line) : undefined));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, openFile]);

  // Consume any queued quote insertion sent from the PDF Reader.
  useEffect(() => {
    if (!project || !pendingQuote || pendingQuote.projectId !== project.id) return;
    if (!ws.active || !editor.current?.has(ws.active)) return;
    const consumed = useQuoteBridge.getState().consumePending(project.id);
    if (!consumed) return;
    editor.current.insert(consumed.snippet);
    editor.current.focus();
    toast.success(`Inserted quote from ${consumed.label}`);
  }, [project, pendingQuote, ws.active]);

  // Zen Writing Mode keyboard shortcut: ⌘⇧Z / Ctrl+Shift+Z (and Escape to exit).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        const st = useWorkspace.getState();
        st.setZenMode(!st.zenMode);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      // Always restore normal layout when leaving the workspace.
      useWorkspace.getState().setZenMode(false);
    };
  }, []);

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
      let content = editor.current?.content(path) ?? null;
      if (content == null && collabRef.current?.getSyncedFilePaths().includes(path)) {
        content = collabRef.current.getFileContent(path);
      }
      if (content == null) return;
      await api.writeProjectFile(id, path, content);
      // Only clear dirty if the user hasn't typed newer changes while the write was in flight.
      const latestContent = editor.current?.content(path);
      if (latestContent == null || latestContent === content) {
        useWorkspace.getState().setDirty(path, false);
      }
    },
    [id],
  );

  const saveAll = useCallback(async () => {
    const dirty = Object.entries(useWorkspace.getState().dirty)
      .filter(([, d]) => d)
      .map(([p]) => p);
    await Promise.all(dirty.map(saveNow));
  }, [saveNow]);

  const projectScope = useMemo(() => ({ kind: "project" as const, projectId: id }), [id]);
  const hasUnsavedEdits = useMemo(() => Object.values(ws.dirty).some(Boolean), [ws.dirty]);

  // Save-first project indexing (contract §8): flushes dirty buffers WITHOUT triggering compile.
  const ensureProjectIndexed = useCallback(async () => {
    await saveAll();
    await api.assistantReindexProject(id);
    await qc.invalidateQueries({ queryKey: keys.assistantIndexStatus(projectScope) });
  }, [id, projectScope, qc, saveAll]);

  // Stale-proof jump to a cited file & line in the LaTeX editor (contract §8).
  const jumpToProjectCitation = useCallback(
    async (c: ResolvedCitation) => {
      if (!c.file) return;
      const line = c.startLine ?? 1;
      const currentText =
        editor.current?.content(c.file) ??
        (await api.readProjectFile(id, c.file).catch(() => null));
      if (isEditorCitationStale(c, currentText)) {
        toast.info("Draft changed since indexing — click Reindex to refresh citations");
        return;
      }
      await openFile(c.file, line, "sync");
    },
    [id, openFile],
  );

  // Auto-index once when opening the Ask pane on an unindexed draft.
  useEffect(() => {
    if (rightPaneMode !== "ask" || !project) return;
    api
      .assistantIndexStatus(projectScope)
      .then((st) => {
        if (!st.indexed) return ensureProjectIndexed();
      })
      .catch(() => {});
  }, [rightPaneMode, project, projectScope, ensureProjectIndexed]);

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
      if (queued && mountedRef.current) compile(queued === "quick");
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
      if (path === st.active) {
        if (findOpenRef.current) {
          setActiveText(content);
        } else {
          if (analysisTimer.current) clearTimeout(analysisTimer.current);
          analysisTimer.current = window.setTimeout(() => {
            setActiveText(content);
            if (path.endsWith(".tex")) labelsByFile.current.set(path, findLabels(content));
          }, 350);
        }
        if (styleTimer.current) clearTimeout(styleTimer.current);
        styleTimer.current = window.setTimeout(() => {
          setStyleText(content);
        }, 800);
      } else if (path.endsWith(".tex")) {
        labelsByFile.current.set(path, findLabels(content));
      }
      const prev = saveTimers.current.get(path);
      if (prev) clearTimeout(prev);
      saveTimers.current.set(
        path,
        window.setTimeout(async () => {
          try {
            await saveNow(path);
            if (mountedRef.current && settingsRef.current?.compileOnSave) scheduleCompile();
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

  // Flush pending saves and cancel timers/listeners when leaving the workspace.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const t of saveTimers.current.values()) clearTimeout(t);
      saveTimers.current.clear();
      if (compileTimer.current) clearTimeout(compileTimer.current);
      if (analysisTimer.current) clearTimeout(analysisTimer.current);
      if (styleTimer.current) clearTimeout(styleTimer.current);
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
      void saveAll();
    };
  }, [saveAll]);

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
    let disposed = false;
    let un: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent(async (ev) => {
        if (disposed || ev.payload.type !== "drop") return;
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
      .then((f) => {
        if (disposed) f();
        else un = f;
      });
    return () => {
      disposed = true;
      un?.();
    };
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
  const styleIssues = useMemo(
    () => (ws.active?.endsWith(".tex") ? auditLatexStyle(styleText) : []),
    [styleText, ws.active],
  );
  const pageEval = useMemo(
    () => evaluatePageBudget(pdfStats, pageBudget),
    [pdfStats, pageBudget],
  );
  const todayWords = writingGoals.history[todayKey()] ?? 0;
  const writingStreak = useMemo(() => computeWritingStreak(writingGoals), [writingGoals]);
  const linkedPapers = useMemo(
    () => projectPapersReport?.papers ?? [],
    [projectPapersReport],
  );
  const citedItemIds = useMemo(
    () => new Set(linkedPapers.filter((p) => p.citedCount > 0).map((p) => p.item.id)),
    [linkedPapers],
  );

  // Update daily word goal progress whenever word count changes for the active .tex file.
  useEffect(() => {
    if (!project || !ws.active?.endsWith(".tex")) return;
    const sampleKey = `${project.id}:${ws.active}`;
    setWritingGoals((prev) => {
      const next = recordWordCountSample(prev, sampleKey, words);
      if (next !== prev) saveWritingGoals(next);
      return next;
    });
  }, [project, ws.active, words]);

  const updatePageBudget = useCallback(
    (next: PageBudgetConfig) => {
      setPageBudget(next);
      savePageBudget(id, next);
    },
    [id],
  );

  const updateDailyTarget = useCallback((target: number) => {
    const clean = Math.max(50, Math.min(50000, Math.floor(target)));
    setWritingGoals((prev) => {
      const next = { ...prev, dailyTarget: clean };
      saveWritingGoals(next);
      return next;
    });
    setGoalDraft(String(clean));
  }, []);

  const openPanelTab = useCallback((tab: ProblemsTab) => {
    setShowProblems(true);
    setRequestedProblemsTab({ tab, nonce: Date.now() });
  }, []);

  const handleFixStyleIssue = useCallback((issue: StyleIssue) => {
    if (!issue.fix || !editor.current) return;
    editor.current.replaceRange(issue.fix.from, issue.fix.to, issue.fix.replacement);
    toast.success(`Applied fix: ${issue.fix.label}`);
  }, []);

  // ---------- Phase 2: Live P2P CRDT Collaboration ----------
  const stopLiveCollab = useCallback(async () => {
    const sess = collabRef.current;
    if (!sess) return;
    const active = useWorkspace.getState().active;
    const editorText = active ? editor.current?.content(active) ?? null : null;
    const crdtText = active ? sess.getFileContent(active) : null;
    const trailers = sess.getCoAuthorTrailers();

    // Never allow an unhydrated/empty CRDT Y.Text to wipe non-empty editor or disk content.
    let safeText: string | null = editorText;
    if (safeText == null || (safeText.length === 0 && crdtText && crdtText.length > 0)) {
      safeText = crdtText && crdtText.length > 0 ? crdtText : safeText;
    }
    if (active && (safeText == null || safeText.length === 0)) {
      try {
        const diskText = await api.readProjectFile(id, active);
        if (diskText.length > 0) safeText = diskText;
      } catch {
        // Keep whatever text we already have.
      }
    }

    // Flush all dirty edits + any files updated via CRDT to disk before tearing down.
    try {
      await saveAll();
      for (const syncedPath of sess.getSyncedFilePaths()) {
        if (syncedPath === active) continue;
        const syncedText = editor.current?.content(syncedPath) ?? sess.getFileContent(syncedPath);
        if (syncedText.length > 0) {
          await api.writeProjectFile(id, syncedPath, syncedText);
          useWorkspace.getState().setDirty(syncedPath, false);
        }
      }
      if (active && safeText != null) {
        await api.writeProjectFile(id, active, safeText);
        useWorkspace.getState().setDirty(active, false);
      }
    } catch {
      // Proceed cleanly with teardown even if disk flush warned.
    }

    sess.destroy();
    collabRef.current = null;
    setCollabActive(false);
    setCollabStatus("disconnected");
    setCollabPeers([]);

    if (active && safeText != null) {
      editor.current?.rebind(active, safeText);
      setActiveText(safeText);
    }

    if (project && project.githubOwner && project.githubRepo) {
      const outcome = await syncSnapshotToGitHubIfConnected(
        project,
        "Live co-authoring session",
        trailers,
      );
      qc.invalidateQueries({ queryKey: keys.project(id) });
      qc.invalidateQueries({ queryKey: keys.projects });
      qc.invalidateQueries({ queryKey: keys.snapshots(id) });
      qc.invalidateQueries({ queryKey: ["githubCommits", id] });
      if (outcome.kind === "synced" && outcome.filesUpdated.length > 0) {
        qc.invalidateQueries({ queryKey: keys.projectFiles(id) });
        if (active && outcome.filesUpdated.includes(active)) {
          api
            .readProjectFile(id, active)
            .then((fresh) => {
              editor.current?.rebind(active, fresh);
              setActiveText(fresh);
            })
            .catch(() => {});
        }
      }
      const notice = formatLeaveLiveToast(outcome);
      if (notice.kind === "success") toast.success(notice.text);
      else toast.info(notice.text);
      return;
    }

    toast.info("Left live editing");
  }, [id, project, qc, saveAll]);

  useEffect(() => {
    return () => {
      collabRef.current?.destroy();
      collabRef.current = null;
    };
  }, [id]);

  // Publish active file path to peers whenever switching tabs while live.
  useEffect(() => {
    if (collabActive && collabRef.current) {
      collabRef.current.setActiveFile(ws.active);
    }
  }, [collabActive, ws.active]);

  const startLiveCollab = useCallback(async () => {
    if (!project) return;
    if (!project.githubOwner || !project.githubRepo) {
      toast.info("Share this paper on GitHub first so you and your co-authors can edit live together.");
      setShareOpen(true);
      return;
    }
    const signalingUrl = getCollabSignalingUrl() || "local";
    try {
      await saveAll();
      const auth = await api.githubAuthStatus();

      // Quietly pull any latest co-author updates from GitHub before entering Live mode
      // so everyone starts from the same shared baseline (offline errors are ignored).
      const active = useWorkspace.getState().active;
      if (auth.signedIn) {
        try {
          const synced = await api.githubSyncProject(id, "", [], []);
          if (synced.status !== "conflict" && synced.filesUpdated.length > 0) {
            qc.invalidateQueries({ queryKey: keys.project(id) });
            qc.invalidateQueries({ queryKey: keys.projectFiles(id) });
            qc.invalidateQueries({ queryKey: ["githubCommits", id] });
            if (active && synced.filesUpdated.includes(active)) {
              const fresh = await api.readProjectFile(id, active);
              editor.current?.forget(active);
              editor.current?.show(active, fresh);
              setActiveText(fresh);
            }
          }
        } catch {
          // Offline or unreachable GitHub should never block live editing.
        }
      }

      const { CollabSession: SessionCtor, deriveRoomId } = await import(
        "@/features/collab/collabSession"
      );
      const roomId = deriveRoomId(
        project.githubOwner,
        project.githubRepo,
        project.githubBranch || "main",
      );
      const selfName = auth.user?.name || auth.user?.login || "Author";
      const selfLogin = auth.user?.login || "local-author";

      const sess = new SessionCtor({
        roomId,
        signalingUrl,
        repo: `${project.githubOwner}/${project.githubRepo}`,
        self: {
          name: selfName,
          login: selfLogin,
          activeFile: active ?? undefined,
        },
        onStatus: (s) => setCollabStatus(s),
        onPeersChange: (peers) => setCollabPeers(peers),
        onError: (msg) => toast.error(msg),
      });

      // Keep local disk files updated when remote peers edit so local Tectonic compile stays live.
      // Active file edits are already delivered via CodeMirror's updateListener.
      sess.onFileUpdate((filePath, content) => {
        if (filePath !== useWorkspace.getState().active) {
          onChange(filePath, content);
        }
      });

      const curText = active
        ? (editor.current?.content(active) ??
          (await api.readProjectFile(id, active).catch(() => "")))
        : "";

      collabRef.current = sess;
      setCollabActive(true);
      setCollabStatus(sess.getStatus());
      setCollabPeers(sess.getOnlinePeers());

      if (active) {
        editor.current?.rebind(active, curText);
        setActiveText(editor.current?.content(active) ?? curText);
      }

      toast.success(
        "Live editing is on — co-authors on this paper can now edit with you in real time.",
      );
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }, [id, project, qc, saveAll, onChange]);

  const toggleLiveCollab = useCallback(() => {
    if (collabActive) void stopLiveCollab();
    else void startLiveCollab();
  }, [collabActive, stopLiveCollab, startLiveCollab]);

  const saveSharedCheckpoint = useCallback(async () => {
    if (!project) return;
    setSavingCheckpoint(true);
    try {
      await saveAll();
      const msg = "Live co-authoring checkpoint";
      const snap = await snapshotMut.mutateAsync(msg);
      const trailers = collabRef.current?.getCoAuthorTrailers() ?? [];
      const outcome = await syncSnapshotToGitHubIfConnected(project, msg, trailers);
      qc.invalidateQueries({ queryKey: keys.project(id) });
      qc.invalidateQueries({ queryKey: keys.projects });
      qc.invalidateQueries({ queryKey: keys.snapshots(id) });
      qc.invalidateQueries({ queryKey: ["githubCommits", id] });
      const active = useWorkspace.getState().active;
      if (outcome.kind === "synced" && outcome.filesUpdated.length > 0) {
        qc.invalidateQueries({ queryKey: keys.projectFiles(id) });
        if (active && outcome.filesUpdated.includes(active) && !collabRef.current) {
          api
            .readProjectFile(id, active)
            .then((fresh) => {
              editor.current?.rebind(active, fresh);
              setActiveText(fresh);
            })
            .catch(() => {});
        }
      }
      const notice = formatSnapshotToast(snap.shortId, outcome);
      if (notice.kind === "success") toast.success(notice.text);
      else toast.info(notice.text);
      if (outcome.kind === "conflict") setShareOpen(true);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSavingCheckpoint(false);
    }
  }, [project, saveAll, snapshotMut, id, qc]);

  const getCollabExtension = useCallback((path: string, initialDoc: string) => {
    const sess = collabRef.current;
    if (!sess) return null;
    const yText = sess.hydrateFile(path, initialDoc);
    return {
      doc: yText.toString(),
      extension: sess.extensionForFile(path),
    };
  }, []);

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
    setSyncingSnap(true);
    try {
      await saveAll();
      const msg = snapMsg.trim() || "Editor snapshot";
      const snap = await snapshotMut.mutateAsync(msg);
      setSnapOpen(false);
      setSnapMsg("");

      if (project && project.githubOwner && project.githubRepo) {
        const trailers = collabRef.current?.getCoAuthorTrailers() ?? [];
        const outcome = await syncSnapshotToGitHubIfConnected(project, msg, trailers);
        qc.invalidateQueries({ queryKey: keys.project(id) });
        qc.invalidateQueries({ queryKey: keys.projects });
        qc.invalidateQueries({ queryKey: keys.snapshots(id) });
        qc.invalidateQueries({ queryKey: ["githubCommits", id] });
        const active = useWorkspace.getState().active;
        if (outcome.kind === "synced" && outcome.filesUpdated.length > 0) {
          qc.invalidateQueries({ queryKey: keys.projectFiles(id) });
          if (active && outcome.filesUpdated.includes(active) && !collabRef.current) {
            api
              .readProjectFile(id, active)
              .then((fresh) => {
                editor.current?.rebind(active, fresh);
                setActiveText(fresh);
              })
              .catch(() => {});
          }
        }
        const notice = formatSnapshotToast(snap.shortId, outcome);
        if (notice.kind === "success") toast.success(notice.text);
        else toast.info(notice.text);
        if (outcome.kind === "conflict") setShareOpen(true);
      } else {
        toast.success(`Snapshot ${snap.shortId} saved (“${snap.message}”)`);
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSyncingSnap(false);
    }
  }, [id, project, qc, saveAll, snapMsg, snapshotMut]);

  const openFindBar = useCallback((withReplace: boolean) => {
    const active = useWorkspace.getState().active;
    if (active) {
      const latest = editor.current?.content(active);
      if (latest != null) setActiveText(latest);
    }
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
    dragCleanupRef.current?.();
    const container = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    let latest = pdfWidth;
    const move = (ev: MouseEvent) => {
      const pct = ((container.right - ev.clientX) / container.width) * 100;
      latest = Math.min(75, Math.max(20, pct));
      setPdfWidth(latest);
    };
    const cleanup = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };
    const up = () => {
      cleanup();
      localStorage.setItem("prr.pdfWidth", String(latest));
    };
    dragCleanupRef.current = cleanup;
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
              <div className="mb-1 text-[12px] font-semibold">
                {project.githubOwner && project.githubRepo ? "Save & sync version" : "Create snapshot"}
              </div>
              {project.githubOwner && project.githubRepo && (
                <p className="mb-2 text-[11px] text-muted">
                  Saves locally and backs up to GitHub automatically.
                </p>
              )}
              <Input
                autoFocus
                value={snapMsg}
                onChange={(e) => setSnapMsg(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCreateSnapshot()}
                placeholder="What did you change? (e.g. Revised intro)"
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
                    disabled={snapshotMut.isPending || syncingSnap}
                    onClick={handleCreateSnapshot}
                  >
                    {snapshotMut.isPending || syncingSnap ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : null}
                    {project.githubOwner && project.githubRepo ? "Save & Sync" : "Save"}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
        <Button size="sm" variant="ghost" onClick={() => openFindBar(false)} title="Smart Find & Replace (⌘F / ⌘H)">
          <Search size={13} /> Find
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setTableOpen(true)} title="Visual Table Builder (CSV / Excel → LaTeX)">
          <Table2 size={13} /> Table
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setClaimSeed(editor.current?.selectedText() ?? "");
            setClaimFinderOpen(true);
          }}
          title="Find supporting papers in Library for a highlighted claim"
        >
          <FileSearch size={13} /> Claim
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setCiting(true)} title="Insert citation (⌘⇧C)">
          <BookMarked size={13} /> Cite
        </Button>
        <Button size="sm" variant="ghost" onClick={syncToPdf} title="Show this line in the PDF (⌘J)">
          <ArrowRightToLine size={13} /> PDF
        </Button>
        <LiveCollabBar
          project={project}
          activeFile={ws.active}
          active={collabActive}
          status={collabStatus}
          peers={collabPeers}
          savingCheckpoint={savingCheckpoint}
          onToggleLive={toggleLiveCollab}
          onSaveCheckpoint={() => void saveSharedCheckpoint()}
          onOpenShare={() => setShareOpen(true)}
        />
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setShareOpen(true)}
          title={
            project.githubOwner && project.githubRepo
              ? `Share & Sync with GitHub (${project.githubOwner}/${project.githubRepo})`
              : "Publish as Private GitHub Paper & Invite Co-authors"
          }
        >
          <Users size={13} className={project.githubRepo ? "text-ok" : undefined} />
          {project.githubRepo ? "Share · Sync" : "Share"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setSubmitOpen(true)}
          title="Double-Blind Anonymizer, AI Pre-Check & Submission ZIP Exporter"
        >
          <ShieldCheck size={13} /> Submit
        </Button>
        <AiScoreBadge
          score={aiReport?.overallScore ?? project.aiScore}
          flaggedCount={aiReport?.spans.length}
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
          onClick={() => openPanelTab("style")}
          className={clsx(
            "flex h-7 items-center gap-1 rounded-md px-2 text-[12px] hover:bg-sunken",
            styleIssues.length > 0 ? "text-warn" : "text-muted hover:text-ink",
          )}
          title="Academic Style Auditor (acronyms, US/UK spelling, Fig./Figure, duplicates, hyphenation)"
        >
          <SpellCheck size={13} />
          {styleIssues.length > 0 && <span className="tabular-nums">{styleIssues.length}</span>}
        </button>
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
        <Button
          size="sm"
          variant={ws.zenMode ? "primary" : "ghost"}
          onClick={() => ws.setZenMode(!ws.zenMode)}
          title={ws.zenMode ? "Exit Zen Mode (⌘⇧Z)" : "Zen Writing Mode (⌘⇧Z)"}
        >
          {ws.zenMode ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          {ws.zenMode ? "Exit Zen" : "Zen"}
        </Button>
        {ws.zenMode && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setZenShowPdf((v) => !v)}
            title="Toggle PDF preview in Zen Mode"
          >
            {zenShowPdf ? "Hide PDF" : "Show PDF"}
          </Button>
        )}
        <Button size="sm" variant="primary" onClick={() => compile()} title="Full compile (⌘↵)">
          {ws.compileStatus === "running" ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
          Compile
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Sidebar */}
        {!ws.zenMode && (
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
                    const affected = useWorkspace
                      .getState()
                      .tabs.filter((t) => t === path || t.startsWith(path + "/"));
                    for (const t of affected) {
                      const timer = saveTimers.current.get(t);
                      if (timer) clearTimeout(timer);
                      saveTimers.current.delete(t);
                      useWorkspace.getState().setDirty(t, false);
                      editor.current?.forget(t);
                      useWorkspace.getState().close(t);
                    }
                    await api.deleteProjectEntry(id, path);
                    labelsByFile.current.delete(path);
                    const next = useWorkspace.getState().active;
                    if (next) void openFile(next);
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
        )}

        {/* Editor + PDF */}
        <div className="flex min-w-0 flex-1">
          <div
            className={clsx(
              "flex min-w-0 flex-col",
              ws.zenMode && !zenShowPdf ? "mx-auto w-full max-w-4xl border-x border-line/50" : "",
            )}
            style={
              ws.zenMode && !zenShowPdf
                ? undefined
                : { width: `${100 - pdfWidth}%` }
            }
          >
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
                getCollabExtension={getCollabExtension}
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
                  activeFile={ws.active}
                  styleIssues={styleIssues}
                  requestedTab={requestedProblemsTab}
                  onJump={(p: Problem) => {
                    const target = p.file ?? project.mainFile;
                    const kind: FlashKind = p.severity === "error" ? "error" : "warn";
                    void openFile(target, p.line ?? 1, kind);
                  }}
                  onJumpStyle={(issue: StyleIssue) => {
                    if (!ws.active) return;
                    const kind: FlashKind = issue.severity === "warning" ? "warn" : "sync";
                    void openFile(ws.active, issue.line, kind);
                  }}
                  onFixStyle={handleFixStyleIssue}
                  onOpenCite={() => setCiting(true)}
                  onClose={() => setShowProblems(false)}
                />
              </div>
            )}
            <div className="relative flex h-7 shrink-0 items-center gap-3 border-t border-line bg-sunken/60 px-3 text-[11px] text-muted">
              <span className="truncate">{ws.active}</span>
              <span className="shrink-0 tabular-nums">Ln {cursorLine}</span>

              {/* Daily Word Goal & Streak */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setGoalOpen((v) => !v);
                    setBudgetOpen(false);
                  }}
                  title="Daily writing goal & streak"
                  className={clsx(
                    "inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 transition hover:bg-panel hover:text-ink",
                    todayWords >= writingGoals.dailyTarget && "text-ok",
                  )}
                >
                  <Target size={11} />
                  <span className="tabular-nums">
                    {todayWords.toLocaleString()} / {writingGoals.dailyTarget.toLocaleString()} today
                  </span>
                  <span className="inline-block h-1.5 w-10 overflow-hidden rounded-full bg-line">
                    <span
                      className={clsx(
                        "block h-full rounded-full transition-all",
                        todayWords >= writingGoals.dailyTarget ? "bg-ok" : "bg-accent",
                      )}
                      style={{
                        width: `${Math.min(100, Math.round((todayWords / Math.max(1, writingGoals.dailyTarget)) * 100))}%`,
                      }}
                    />
                  </span>
                  {writingStreak > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-warn" title={`${writingStreak}-day streak`}>
                      <Flame size={11} />
                      {writingStreak}d
                    </span>
                  )}
                </button>
                {goalOpen && (
                  <div className="absolute bottom-8 left-0 z-40 w-64 rounded-xl border border-line bg-panel p-3 text-[12px] text-ink shadow-lg">
                    <div className="mb-1.5 flex items-center justify-between font-semibold">
                      <span>Daily word goal</span>
                      <button
                        type="button"
                        onClick={() => setGoalOpen(false)}
                        className="text-muted hover:text-ink"
                      >
                        <X size={13} />
                      </button>
                    </div>
                    <div className="mb-2 flex flex-wrap gap-1">
                      {[250, 500, 1000, 1500].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => updateDailyTarget(preset)}
                          className={clsx(
                            "rounded border px-2 py-0.5 text-[11px]",
                            writingGoals.dailyTarget === preset
                              ? "border-accent bg-accent-soft text-accent"
                              : "border-line hover:border-accent/50",
                          )}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        min={50}
                        max={50000}
                        value={goalDraft}
                        onChange={(e) => setGoalDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            const n = Number(goalDraft);
                            if (Number.isFinite(n) && n >= 50) updateDailyTarget(n);
                            setGoalOpen(false);
                          }
                        }}
                      />
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          const n = Number(goalDraft);
                          if (Number.isFinite(n) && n >= 50) updateDailyTarget(n);
                          setGoalOpen(false);
                        }}
                      >
                        Set
                      </Button>
                    </div>
                    <div className="mt-2 text-[11px] text-muted">
                      Today: <b>{todayWords.toLocaleString()}</b> words added · Streak:{" "}
                      <b>{writingStreak} day{writingStreak === 1 ? "" : "s"}</b>
                    </div>
                  </div>
                )}
              </div>

              {/* Venue Page-Limit & Budget Meter */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setCustomLimitDraft(pageBudget.limit > 0 ? String(pageBudget.limit) : "");
                    setBudgetOpen((v) => !v);
                    setGoalOpen(false);
                  }}
                  title="Venue page limit & budget meter"
                  className={clsx(
                    "inline-flex items-center gap-1 rounded px-1.5 py-0.5 tabular-nums transition hover:bg-panel hover:text-ink",
                    pageEval.status === "over" && "bg-danger/10 font-semibold text-danger",
                    pageEval.status === "tight" && "text-warn",
                    pageEval.status === "ok" && "text-ok",
                  )}
                >
                  <Gauge size={11} />
                  {pdfStats ? (
                    pageBudget.limit > 0 ? (
                      <span>
                        {pageEval.counted} / {pageBudget.limit}p
                        {pageBudget.bodyOnly && pdfStats.referencesStartPage != null
                          ? ` body (+${pageEval.refPages} ref)`
                          : ""}
                      </span>
                    ) : (
                      <span>
                        {pdfStats.totalPages}p
                        {pdfStats.referencesStartPage != null
                          ? ` (${pdfStats.bodyPages} body)`
                          : ""}{" "}
                        · Set limit
                      </span>
                    )
                  ) : pageBudget.limit > 0 ? (
                    <span>Limit: {pageBudget.limit}p</span>
                  ) : (
                    <span>Page limit</span>
                  )}
                </button>
                {budgetOpen && (
                  <div className="absolute bottom-8 left-0 z-40 w-72 rounded-xl border border-line bg-panel p-3 text-[12px] text-ink shadow-lg">
                    <div className="mb-1.5 flex items-center justify-between font-semibold">
                      <span>Venue page limit</span>
                      <button
                        type="button"
                        onClick={() => setBudgetOpen(false)}
                        className="text-muted hover:text-ink"
                      >
                        <X size={13} />
                      </button>
                    </div>
                    <div className="mb-2 flex flex-col gap-1">
                      {VENUE_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            updatePageBudget({ limit: p.pages, bodyOnly: p.bodyOnly });
                            setBudgetOpen(false);
                          }}
                          className={clsx(
                            "flex items-center justify-between rounded-md border px-2 py-1 text-left text-[11.5px]",
                            pageBudget.limit === p.pages && pageBudget.bodyOnly === p.bodyOnly
                              ? "border-accent bg-accent-soft text-accent"
                              : "border-line hover:border-accent/50",
                          )}
                        >
                          <span>{p.label}</span>
                        </button>
                      ))}
                    </div>
                    <label className="mb-2 flex items-center gap-1.5 text-[11px] text-muted">
                      <input
                        type="checkbox"
                        checked={pageBudget.bodyOnly}
                        onChange={(e) =>
                          updatePageBudget({ ...pageBudget, bodyOnly: e.target.checked })
                        }
                      />
                      Count body pages only (exclude References)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        min={1}
                        max={500}
                        placeholder="Custom pages"
                        value={customLimitDraft}
                        onChange={(e) => setCustomLimitDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            const n = Number(customLimitDraft);
                            if (Number.isFinite(n) && n > 0) {
                              updatePageBudget({ ...pageBudget, limit: n });
                            }
                            setBudgetOpen(false);
                          }
                        }}
                      />
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          const n = Number(customLimitDraft);
                          if (Number.isFinite(n) && n > 0) {
                            updatePageBudget({ ...pageBudget, limit: n });
                          }
                          setBudgetOpen(false);
                        }}
                      >
                        Set
                      </Button>
                      {pageBudget.limit > 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            updatePageBudget({ limit: 0, bodyOnly: pageBudget.bodyOnly });
                            setBudgetOpen(false);
                          }}
                        >
                          Off
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex-1" />
              <span className="hidden xl:inline">
                <Kbd>⌘S</Kbd> save & compile · <Kbd>⌘P</Kbd> palette · <Kbd>⌘⇧Z</Kbd> zen · <Kbd>⌘J</Kbd> PDF
              </span>
            </div>
          </div>
          {showAiPanel && !ws.zenMode && (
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
          {(!ws.zenMode || zenShowPdf) && (
            <>
              <div
                onMouseDown={dragSplit}
                className="w-1 shrink-0 cursor-col-resize bg-line/60 hover:bg-accent"
                role="separator"
                aria-orientation="vertical"
              />
              <div className="flex min-w-0 flex-col" style={{ width: `${pdfWidth}%` }}>
                <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line bg-sunken/70 px-2 text-[11.5px]">
                  <button
                    type="button"
                    onClick={() => setRightPaneMode("compiled")}
                    className={clsx(
                      "inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition",
                      rightPaneMode === "compiled"
                        ? "bg-panel text-ink shadow-sm"
                        : "text-muted hover:text-ink",
                    )}
                  >
                    <FileText size={11} /> Compiled PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPaneMode("reference")}
                    className={clsx(
                      "inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition",
                      rightPaneMode === "reference"
                        ? "bg-panel text-ink shadow-sm"
                        : "text-muted hover:text-ink",
                    )}
                    title="Read any Library PDF side-by-side with your LaTeX source"
                  >
                    <BookOpen size={11} /> Reference PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPaneMode("ask")}
                    className={clsx(
                      "inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition",
                      rightPaneMode === "ask"
                        ? "bg-panel text-accent shadow-sm"
                        : "text-muted hover:text-ink",
                    )}
                    title="Ask Paper Intelligence grounded questions about this draft"
                  >
                    <Sparkles size={11} /> Ask
                  </button>
                </div>
                <div className="flex min-h-0 flex-1 flex-col">
                  {rightPaneMode === "compiled" ? (
                    <PdfPreview
                      pdfPath={ws.result?.pdfPath ?? null}
                      version={ws.pdfVersion}
                      syncTarget={ws.syncTarget}
                      onInverse={onInverse}
                      compiling={ws.compileStatus === "running"}
                      onPageStats={setPdfStats}
                    />
                  ) : rightPaneMode === "reference" ? (
                    <ReferencePdfPane
                      items={items}
                      linkedPapers={linkedPapers}
                      selectedItemId={refPdfItemId}
                      onSelectItemId={setRefPdfItemId}
                      onInsertCite={(key) => {
                        editor.current?.insert(`\\cite{${key}}`);
                        editor.current?.focus();
                      }}
                    />
                  ) : (
                    <AskPanel
                      key={project.id}
                      scope={projectScope}
                      title={project.title}
                      hasUnsavedEdits={hasUnsavedEdits}
                      onEnsureIndexed={ensureProjectIndexed}
                      onJumpToCitation={(c) => void jumpToProjectCitation(c)}
                      onInsertCitationQuote={(c) => {
                        editor.current?.insert(c.text);
                        editor.current?.focus();
                        toast.success("Inserted passage into editor");
                      }}
                    />
                  )}
                </div>
              </div>
            </>
          )}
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

      <TableBuilderModal
        open={tableOpen}
        onClose={() => {
          setTableOpen(false);
          setTimeout(() => editor.current?.focus(), 0);
        }}
        onInsert={(latex) => {
          editor.current?.insert(latex);
          toast.success("Inserted LaTeX table");
        }}
      />

      <ClaimFinderModal
        open={claimFinderOpen}
        initialClaim={claimSeed}
        allItems={items}
        citedItemIds={citedItemIds}
        onClose={() => {
          setClaimFinderOpen(false);
          setTimeout(() => editor.current?.focus(), 0);
        }}
        onInsertCite={(key) => {
          editor.current?.insert(`\\cite{${key}}`);
          toast.success(`Inserted \\cite{${key}}`);
        }}
        onOpenReferencePdf={(itemId) => {
          setRefPdfItemId(itemId);
          setRightPaneMode("reference");
          if (ws.zenMode) setZenShowPdf(true);
        }}
      />
      <SubmissionExporterModal
        open={submitOpen}
        projectId={id}
        projectSlug={project.slug}
        projectTitle={project.title}
        onClose={() => setSubmitOpen(false)}
        onJumpToFile={(file, line) => {
          setSubmitOpen(false);
          void openFile(file, line, "warn");
        }}
      />
      <SharePaperModal
        open={shareOpen}
        project={project}
        onClose={() => setShareOpen(false)}
        onProjectUpdated={() => {
          qc.invalidateQueries({ queryKey: keys.project(id) });
          qc.invalidateQueries({ queryKey: keys.projects });
          qc.invalidateQueries({ queryKey: keys.projectFiles(id) });
          qc.invalidateQueries({ queryKey: keys.snapshots(id) });
          qc.invalidateQueries({ queryKey: ["githubCommits", id] });
          if (ws.active && !collabRef.current) {
            api
              .readProjectFile(id, ws.active)
              .then((text) => {
                editor.current?.rebind(ws.active!, text);
                setActiveText(text);
              })
              .catch(() => {});
          }
        }}
      />
    </div>
  );
}
