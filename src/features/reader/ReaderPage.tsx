import clsx from "clsx";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  Highlighter,
  Minus,
  MousePointer2,
  PanelLeft,
  PanelRight,
  Plus,
  Quote,
  ScanLine,
  Search,
  SquareDashed,
  StickyNote,
  X,
} from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { openPath } from "@tauri-apps/plugin-opener";
import type { PDFPageProxy } from "pdfjs-dist";
import { AiDetectorPanel, AiScoreBadge } from "@/components/AiDetectorPanel";
import { Button, EmptyState } from "@/components/ui";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { authorShort } from "@/lib/format";
import {
  useAnalyzeItemAi,
  useAnnotations,
  useCreateAnnotation,
  useDeleteAnnotation,
  useItem,
  useSetLastPage,
  useUpdateAnnotation,
} from "@/lib/queries";
import {
  ANNOTATION_COLORS,
  type AiFlaggedSpan,
  type AiReport,
  type Annotation,
  type AnnotationColor,
  type AnnotationInput,
  type Item,
} from "@/lib/types";
import { writeText } from "@/features/library/clipboard";
import { clientRectsToPdfRects, mergeLineRects, pdfRectsToCss } from "./geometry";
import { selectionByPage } from "./selection";
import { findInPdf, type Hit } from "./find";
import { PageView, type NewAnnotation } from "./PageView";
import { LeftSidebar } from "./LeftSidebar";
import { RightSidebar } from "./RightSidebar";
import { usePdfDocument } from "./usePdfDocument";
import { hlColor, useReaderUi, type Tool } from "./store";

type Zoom = "fit" | number;
const PAD = 16; // vertical padding above the first page and gap between pages
const ZOOM_LEVELS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const isMac = navigator.platform.toLowerCase().includes("mac");
const MOD = isMac ? "⌘" : "Ctrl+";

export default function ReaderPage() {
  const { itemId } = useParams();
  const id = Number(itemId);
  const { data: item, error } = useItem(Number.isFinite(id) ? id : null);
  const navigate = useNavigate();

  if (error)
    return (
      <EmptyState icon={<FileText size={28} />} title="Couldn't open this item">
        {errorMessage(error)}
      </EmptyState>
    );
  if (!item) return <div className="flex h-full items-center justify-center text-muted">Loading…</div>;
  if (!item.pdfPath)
    return (
      <EmptyState icon={<FileText size={28} />} title="No PDF attached">
        <p className="mb-3">Attach a PDF from the library's details panel to read it here.</p>
        <Button size="sm" onClick={() => navigate("/library")}>
          <ArrowLeft size={13} /> Back to library
        </Button>
      </EmptyState>
    );
  return <Reader key={item.id} item={item} />;
}

interface Popover {
  x: number;
  y: number;
  inputs: Omit<AnnotationInput, "color">[];
  quote: string;
}

function Reader({ item }: { item: Item }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { pdf, error: loadError, pages, sizes, getPage } = usePdfDocument(item.id, item.lastPage || 1);
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [width, setWidth] = useState(800);
  const [currentPage, setCurrentPage] = useState(Math.max(1, item.lastPage || 1));
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [popover, setPopover] = useState<Popover | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const findInput = useRef<HTMLInputElement>(null);
  const [searchParams] = useSearchParams();
  const analyzeAi = useAnalyzeItemAi(item.id);
  const [aiReport, setAiReport] = useState<AiReport | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const autoAiDone = useRef(false);

  const tool = useReaderUi((s) => s.tool);
  const color = useReaderUi((s) => s.color);
  const setTool = useReaderUi((s) => s.setTool);
  const setColor = useReaderUi((s) => s.setColor);

  const { data: annotations = [] } = useAnnotations(item.id);
  const create = useCreateAnnotation(item.id);
  const update = useUpdateAnnotation(item.id);
  const remove = useDeleteAnnotation(item.id);
  const setLastPage = useSetLastPage(item.id);

  // Fresh transient state per document.
  useEffect(() => {
    useReaderUi.getState().reset();
    useReaderUi.getState().setTool("select");
  }, [item.id]);

  // Opening an unread paper marks it as "reading".
  useEffect(() => {
    if (item.readStatus !== "unread") return;
    api
      .setItemStatus(item.id, "reading", item.rating)
      .then(() => qc.invalidateQueries({ queryKey: ["items"] }))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  // ---------- layout ----------
  useLayoutEffect(() => {
    if (!scroller) return;
    const ro = new ResizeObserver(() => setWidth(scroller.clientWidth));
    ro.observe(scroller);
    setWidth(scroller.clientWidth);
    return () => ro.disconnect();
  }, [scroller]);

  const maxW = useMemo(() => sizes.reduce((m, s) => Math.max(m, s.w), 1), [sizes]);
  const scale = zoom === "fit" ? Math.max(0.25, (width - 2 * PAD) / maxW) : zoom;

  /** tops[i] = y of page i inside the scroll content; tops[n] = content height. */
  const tops = useMemo(() => {
    const t = [PAD];
    for (const s of sizes) t.push(t[t.length - 1] + s.h * scale + PAD);
    return t;
  }, [sizes, scale]);
  const layout = useRef({ tops, scale });
  layout.current = { tops, scale };

  /** The page (and fraction into it) at the top of the viewport, kept across zoom. */
  // Starts at the saved reading position. It is page-relative, so the view stays put
  // while real page sizes replace the defaults.
  const anchor = useRef({ index: Math.max(1, item.lastPage || 1) - 1, frac: 0 });

  const pageIndexAt = (y: number) => {
    const t = layout.current.tops;
    let lo = 0;
    let hi = t.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (t[mid] <= y) lo = mid;
      else hi = mid - 1;
    }
    return Math.max(0, lo);
  };

  useLayoutEffect(() => {
    if (!scroller || tops.length < 2) return;
    const { index, frac } = anchor.current;
    const i = Math.min(index, tops.length - 2);
    scroller.scrollTop = tops[i] - PAD / 2 + frac * (tops[i + 1] - tops[i]);
  }, [scroller, tops]);

  const raf = useRef(0);
  const onScroll = useCallback(() => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const el = scroller;
      const t = layout.current.tops;
      if (!el || t.length < 2) return;
      const top = el.scrollTop + PAD / 2;
      const i = pageIndexAt(top);
      anchor.current = { index: i, frac: (top - t[i]) / Math.max(1, t[i + 1] - t[i]) };
      setCurrentPage(pageIndexAt(el.scrollTop + el.clientHeight * 0.3) + 1);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scroller]);

  // Persist the reading position (debounced), flushing a pending save on unmount or
  // item change so a quick exit doesn't lose it.
  const firstPage = useRef(true);
  const pendingPage = useRef<number | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setLastPageRef = useRef(setLastPage);
  setLastPageRef.current = setLastPage;
  const flushLastPage = useCallback(() => {
    clearTimeout(saveTimer.current);
    const p = pendingPage.current;
    pendingPage.current = null;
    if (p != null) setLastPageRef.current(p).catch(() => {});
  }, []);
  useEffect(() => {
    if (!pdf) return;
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    pendingPage.current = currentPage;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flushLastPage, 1000);
  }, [currentPage, pdf, flushLastPage]);
  useEffect(() => () => flushLastPage(), [item.id, flushLastPage]);

  // ---------- navigation ----------
  const gotoPage = useCallback(
    async (page: number, pdfY?: number) => {
      if (!scroller || !pdf) return;
      const n = Math.min(pdf.numPages, Math.max(1, page));
      let dy = -PAD / 2;
      if (pdfY != null) {
        const p = await getPage(n - 1).catch(() => null);
        if (p) dy = p.getViewport({ scale: layout.current.scale }).convertToViewportPoint(0, pdfY)[1] - 24;
      }
      scroller.scrollTo({ top: layout.current.tops[n - 1] + dy });
    },
    [scroller, pdf, getPage],
  );

  const jumpToAnnotation = useCallback(
    async (a: Annotation) => {
      if (!scroller || !pdf) return;
      const page = await getPage(a.page - 1).catch(() => null);
      if (!page) return;
      const vp = page.getViewport({ scale: layout.current.scale });
      const [r] = pdfRectsToCss(a.rects.slice(0, 1), vp);
      const y = layout.current.tops[a.page - 1] + (r?.top ?? 0);
      scroller.scrollTo({ top: y - scroller.clientHeight / 3, behavior: "smooth" });
      useReaderUi.getState().flashAnnotation(a.id);
    },
    [scroller, pdf, getPage],
  );

  const onAnnotationClick = useCallback((id: number) => {
    useReaderUi.getState().select(id);
    setRightOpen(true);
  }, []);

  // ---------- annotations ----------
  /** Per-page arrays that keep their identity when that page's annotations didn't change. */
  const prevByPage = useRef(new Map<number, Annotation[]>());
  const byPage = useMemo(() => {
    const next = new Map<number, Annotation[]>();
    for (const a of annotations) {
      const g = next.get(a.page);
      if (g) g.push(a);
      else next.set(a.page, [a]);
    }
    for (const [p, list] of next) {
      const old = prevByPage.current.get(p);
      if (old && old.length === list.length && old.every((a, i) => a === list[i])) next.set(p, old);
    }
    prevByPage.current = next;
    return next;
  }, [annotations]);

  const createRef = useRef(create.mutate);
  createRef.current = create.mutate;
  const createAnnotation = useCallback(
    (input: AnnotationInput) =>
      createRef.current(input, { onError: (e) => toast.error(errorMessage(e)) }),
    [],
  );
  const onPageCreate = useCallback(
    (a: NewAnnotation) =>
      createAnnotation({
        itemId: item.id,
        page: a.page,
        kind: a.kind,
        color: useReaderUi.getState().color,
        rects: a.rects,
        quote: "",
        comment: a.comment,
      }),
    [createAnnotation, item.id],
  );

  /** Turn the current DOM selection into one highlight input per page. */
  function readSelection(): { inputs: Omit<AnnotationInput, "color">[]; quote: string; range: Range } | null {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !content.current || !pdf) return null;
    const range = sel.getRangeAt(0);
    const pieces = selectionByPage(content.current, range);
    if (!pieces.length) return null;
    const inputs = pieces
      .filter((p) => pages[p.page - 1]) // selections only exist on rendered pages
      .map((p) => {
        const vp = pages[p.page - 1]!.getViewport({ scale: layout.current.scale });
        const box = p.pageEl.getBoundingClientRect();
        const rects = clientRectsToPdfRects(mergeLineRects(p.rects), box, vp);
        return {
          itemId: item.id,
          page: p.page,
          kind: "highlight" as const,
          rects,
          quote: p.quote,
          comment: "",
        };
      })
      .filter((i) => i.rects.length);
    if (!inputs.length) return null;
    return { inputs, quote: inputs.map((i) => i.quote).join(" "), range };
  }

  function onMouseUp(e: React.MouseEvent) {
    if (e.button !== 0 || (tool !== "select" && tool !== "highlight")) return;
    if ((e.target as HTMLElement).closest("[data-popover]")) return;
    // Let the browser finalise the selection (double/triple click) first.
    setTimeout(() => {
      content.current?.querySelectorAll(".textLayer.selecting").forEach((l) => l.classList.remove("selecting"));
      const s = readSelection();
      if (!s) return;
      if (useReaderUi.getState().tool === "highlight") {
        const c = useReaderUi.getState().color;
        s.inputs.forEach((i) => createAnnotation({ ...i, color: c }));
        window.getSelection()?.removeAllRanges();
        return;
      }
      const r = s.range.getBoundingClientRect();
      const base = content.current!.getBoundingClientRect();
      setPopover({
        x: r.left + r.width / 2 - base.left,
        y: r.top - base.top,
        inputs: s.inputs,
        quote: s.quote,
      });
    }, 0);
  }

  function onMouseDown(e: React.MouseEvent) {
    if ((e.target as HTMLElement).closest("[data-popover]")) return;
    setPopover(null);
    // pdf.js trick: stretch .endOfContent while selecting so the selection doesn't jump.
    (e.target as HTMLElement).closest(".textLayer")?.classList.add("selecting");
  }

  function highlightFromPopover(c: AnnotationColor) {
    popover?.inputs.forEach((i) => createAnnotation({ ...i, color: c }));
    setPopover(null);
    window.getSelection()?.removeAllRanges();
  }

  const copyQuote = (cite: boolean) => {
    if (!popover) return;
    const text = cite ? `\`\`${popover.quote}'' \\cite{${item.citekey}}` : popover.quote;
    writeText(text).then(() => toast.success(cite ? "Quote with citation copied" : "Quote copied"));
    setPopover(null);
  };

  // ---------- zoom ----------
  const zoomStep = useCallback(
    (dir: 1 | -1) => {
      const cur = layout.current.scale;
      const next =
        dir > 0
          ? ZOOM_LEVELS.find((l) => l > cur + 0.01)
          : [...ZOOM_LEVELS].reverse().find((l) => l < cur - 0.01);
      setZoom(next ?? cur);
    },
    [],
  );

  // ---------- find ----------
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [hitIndex, setHitIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

  useEffect(() => {
    if (!pdf || !findOpen) return;
    let cancelled = false;
    const q = query.trim();
    if (!q) {
      setHits([]);
      useReaderUi.getState().setFindHit(null);
      return;
    }
    const t = setTimeout(async () => {
      setSearching(true);
      const all = await findInPdf(pdf.numPages, getPage, q, () => cancelled, (partial) => !cancelled && setHits(partial));
      if (cancelled) return;
      setSearching(false);
      setHits(all);
      // Start at the first hit at or after the current page.
      const first = all.findIndex((h) => h.page >= currentPageRef.current);
      setHitIndex(first < 0 ? 0 : first);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
      setSearching(false);
    };
  }, [query, pdf, findOpen, getPage]);

  useEffect(() => {
    const hit = findOpen ? hits[hitIndex] : undefined;
    useReaderUi.getState().setFindHit(hit ?? null);
    if (!hit || !scroller || !pdf) return;
    let cancelled = false;
    getPage(hit.page - 1)
      .then((page) => {
        if (cancelled) return;
        const vp = page.getViewport({ scale: layout.current.scale });
        const [r] = pdfRectsToCss(hit.rects.slice(0, 1), vp);
        const y = layout.current.tops[hit.page - 1] + (r?.top ?? 0);
        if (y < scroller.scrollTop + 40 || y > scroller.scrollTop + scroller.clientHeight - 60)
          scroller.scrollTo({ top: y - scroller.clientHeight / 3 });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hits, hitIndex, findOpen, scroller, pdf, getPage]);

  const stepHit = (dir: 1 | -1) =>
    hits.length && setHitIndex((i) => (i + dir + hits.length) % hits.length);

  const closeFind = () => {
    setFindOpen(false);
    useReaderUi.getState().setFindHit(null);
  };

  // ---------- M9: Offline AI Detector for PDF ----------
  const runAiScan = useCallback(async () => {
    setAiOpen(true);
    try {
      const rep = await analyzeAi.mutateAsync();
      setAiReport(rep);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }, [analyzeAi]);

  useEffect(() => {
    if (searchParams.get("ai") === "1" && !autoAiDone.current) {
      autoAiDone.current = true;
      void runAiScan();
    }
  }, [searchParams, runAiScan]);

  const highlightAiSpanInPdf = useCallback(
    async (span: AiFlaggedSpan) => {
      if (!pdf) return;
      const words = span.excerpt
        .replace(/[“…]/g, "")
        .split(/\s+/)
        .filter((w) => w.length > 1);
      const candidates = [
        words.slice(0, 7).join(" "),
        words.slice(2, 8).join(" "),
        words.slice(0, 4).join(" "),
      ].filter((s) => s.length >= 12);

      for (const q of candidates) {
        const found = await findInPdf(pdf.numPages, getPage, q, () => false, () => {});
        if (found.length > 0) {
          const hit = found[0];
          useReaderUi.getState().setFindHit(hit);
          if (scroller) {
            try {
              const page = await getPage(hit.page - 1);
              const vp = page.getViewport({ scale: layout.current.scale });
              const [r] = pdfRectsToCss(hit.rects.slice(0, 1), vp);
              const y = layout.current.tops[hit.page - 1] + (r?.top ?? 0);
              scroller.scrollTo({ top: Math.max(0, y - scroller.clientHeight / 3), behavior: "smooth" });
            } catch {
              gotoPage(hit.page);
            }
          }
          return;
        }
      }
      toast.info("Couldn't pinpoint exact PDF coordinates for this passage (scanned or hyphenated text).");
    },
    [pdf, getPage, scroller, gotoPage],
  );

  // ---------- keyboard ----------
  const keyState = useRef({ popover, findOpen, zoomStep });
  keyState.current = { popover, findOpen, zoomStep };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = isMac ? e.metaKey : e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === "f") {
        e.preventDefault();
        setFindOpen(true);
        setTimeout(() => findInput.current?.select(), 0);
        return;
      }
      if (mod && (k === "=" || k === "+")) return e.preventDefault(), keyState.current.zoomStep(1);
      if (mod && k === "-") return e.preventDefault(), keyState.current.zoomStep(-1);
      if (mod && k === "0") return e.preventDefault(), setZoom("fit");

      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable) return;
      if (mod || e.altKey) return;

      const ui = useReaderUi.getState();
      if (e.key === "Escape") {
        if (keyState.current.popover) setPopover(null);
        else if (ui.pendingNote) ui.setPendingNote(null);
        else if (keyState.current.findOpen) closeFind();
        else if (ui.tool !== "select") ui.setTool("select");
        else {
          ui.select(null);
          window.getSelection()?.removeAllRanges();
        }
        return;
      }
      const tools: Record<string, Tool> = { v: "select", h: "highlight", n: "note", a: "area" };
      if (tools[k]) {
        ui.setTool(ui.tool === tools[k] && k !== "v" ? "select" : tools[k]);
        setPopover(null);
        return;
      }
      if (/^[1-5]$/.test(e.key)) return ui.setColor(ANNOTATION_COLORS[Number(e.key) - 1]);
      if ((e.key === "Delete" || e.key === "Backspace") && ui.selectedId != null && ui.selectedId > 0) {
        e.preventDefault();
        const id = ui.selectedId;
        if (window.confirm("Delete this annotation?")) {
          ui.select(null);
          removeRef.current(id);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const removeRef = useRef((id: number) => remove.mutate(id, { onError: (e) => toast.error(errorMessage(e)) }));
  removeRef.current = (id: number) => remove.mutate(id, { onError: (e) => toast.error(errorMessage(e)) });

  const onRecolor = useCallback(
    (id: number, c: AnnotationColor) =>
      update.mutate({ id, color: c }, { onError: (e) => toast.error(errorMessage(e)) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const onComment = useCallback(
    (id: number, comment: string) =>
      update.mutate({ id, comment }, { onError: (e) => toast.error(errorMessage(e)) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const onDelete = useCallback((id: number) => removeRef.current(id), []);

  const openExternal = () =>
    pdf && openPath(pdf.absPath).catch((e) => toast.error(errorMessage(e)));

  const numPages = pdf?.numPages ?? 0;

  return (
    <div className="flex h-full flex-col bg-bg">
      {/* ---------- top bar ---------- */}
      <header className="flex h-10 shrink-0 items-center gap-1 border-b border-line bg-panel px-2 text-[12px] text-muted">
        <IconBtn title="Back to library" onClick={() => navigate("/library")}>
          <ArrowLeft size={15} />
        </IconBtn>
        <IconBtn title="Toggle pages & outline" active={leftOpen} onClick={() => setLeftOpen((o) => !o)}>
          <PanelLeft size={15} />
        </IconBtn>
        <div className="mx-1 min-w-0 flex-1 truncate" title={item.title}>
          <span className="font-medium text-ink">{item.title || "Untitled"}</span>
          <span className="ml-2">
            {authorShort(item.authors)}
            {item.year ? `, ${item.year}` : ""}
          </span>
        </div>

        <div className="flex items-center gap-0.5 rounded-md bg-sunken p-0.5">
          <ToolBtn t="select" cur={tool} onClick={setTool} title="Select (V)">
            <MousePointer2 size={14} />
          </ToolBtn>
          <ToolBtn t="highlight" cur={tool} onClick={setTool} title="Highlight (H)">
            <Highlighter size={14} />
          </ToolBtn>
          <ToolBtn t="note" cur={tool} onClick={setTool} title="Sticky note (N)">
            <StickyNote size={14} />
          </ToolBtn>
          <ToolBtn t="area" cur={tool} onClick={setTool} title="Area (A)">
            <SquareDashed size={14} />
          </ToolBtn>
        </div>
        <div className="ml-1 flex items-center gap-1 px-1">
          {ANNOTATION_COLORS.map((c, i) => (
            <button
              key={c}
              title={`${c} (${i + 1})`}
              onClick={() => setColor(c)}
              className={clsx(
                "h-4 w-4 rounded-full transition-transform",
                c === color ? "scale-110 ring-2 ring-ink/60 ring-offset-1 ring-offset-panel" : "hover:scale-110",
              )}
              style={{ background: hlColor(c) }}
            />
          ))}
        </div>

        <div className="mx-1 h-5 w-px bg-line" />
        <PageInput page={currentPage} total={numPages} onGo={gotoPage} />
        <div className="mx-1 h-5 w-px bg-line" />

        <IconBtn title={`Zoom out (${MOD}−)`} onClick={() => zoomStep(-1)}>
          <Minus size={14} />
        </IconBtn>
        <button
          className="w-11 rounded px-1 tabular-nums hover:bg-sunken"
          title={`Fit width (${MOD}0)`}
          onClick={() => setZoom("fit")}
        >
          {Math.round(scale * 100)}%
        </button>
        <IconBtn title={`Zoom in (${MOD}+)`} onClick={() => zoomStep(1)}>
          <Plus size={14} />
        </IconBtn>
        <IconBtn title={`Fit width (${MOD}0)`} active={zoom === "fit"} onClick={() => setZoom("fit")}>
          <ScanLine size={14} />
        </IconBtn>
        <IconBtn
          title={`Find (${MOD}F)`}
          active={findOpen}
          onClick={() => {
            setFindOpen(true);
            setTimeout(() => findInput.current?.select(), 0);
          }}
        >
          <Search size={14} />
        </IconBtn>
        <AiScoreBadge
          score={aiReport?.overallScore ?? item.aiScore}
          scanning={analyzeAi.isPending}
          active={aiOpen}
          compact
          onClick={() => {
            if (!aiReport) void runAiScan();
            else setAiOpen((o) => !o);
          }}
        />
        <IconBtn title="Open in system viewer" onClick={openExternal}>
          <ExternalLink size={14} />
        </IconBtn>
        <IconBtn title="Toggle annotations & notes" active={rightOpen} onClick={() => setRightOpen((o) => !o)}>
          <PanelRight size={15} />
        </IconBtn>
      </header>

      <div className="flex min-h-0 flex-1">
        {leftOpen && pdf && (
          <LeftSidebar
            doc={pdf.doc}
            pages={pages}
            sizes={sizes}
            getPage={getPage}
            currentPage={currentPage}
            onGoto={gotoPage}
          />
        )}

        <div className="relative min-w-0 flex-1 bg-sunken">
          {findOpen && (
            <div className="absolute right-4 top-2 z-20 flex items-center gap-1 rounded-lg border border-line bg-panel p-1 shadow-lg">
              <input
                ref={findInput}
                autoFocus
                value={query}
                placeholder="Find in PDF"
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    stepHit(e.shiftKey ? -1 : 1);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    closeFind();
                  }
                }}
                className="h-7 w-48 rounded-md border border-line bg-panel px-2 text-[13px] text-ink focus:border-accent focus:outline-none"
              />
              <span className="w-16 text-center text-[11px] tabular-nums text-muted">
                {query.trim()
                  ? hits.length
                    ? `${hitIndex + 1} / ${hits.length}${searching ? "…" : ""}`
                    : searching
                      ? "…"
                      : "No results"
                  : ""}
              </span>
              <IconBtn title="Previous (Shift+Enter)" onClick={() => stepHit(-1)}>
                <ChevronUp size={14} />
              </IconBtn>
              <IconBtn title="Next (Enter)" onClick={() => stepHit(1)}>
                <ChevronDown size={14} />
              </IconBtn>
              <IconBtn title="Close (Esc)" onClick={closeFind}>
                <X size={14} />
              </IconBtn>
            </div>
          )}

          <div
            ref={setScroller}
            onScroll={onScroll}
            onMouseUp={onMouseUp}
            onMouseDown={onMouseDown}
            className={clsx("h-full overflow-auto", (tool === "note" || tool === "area") && "reader-no-text")}
          >
            {loadError ? (
              <EmptyState icon={<FileText size={28} />} title="Couldn't open the PDF">
                {loadError}
              </EmptyState>
            ) : !pdf ? (
              <div className="flex h-full items-center justify-center text-muted">Opening PDF…</div>
            ) : (
              <div
                ref={content}
                className="relative mx-auto flex w-max min-w-full flex-col items-center px-4"
                style={{ gap: PAD, paddingTop: PAD, paddingBottom: PAD }}
              >
                {sizes.map((size, i) =>
                  pages[i] ? (
                    <PageView
                      key={i}
                      page={pages[i]!}
                      pageNumber={i + 1}
                      scale={scale}
                      root={scroller}
                      annotations={byPage.get(i + 1) ?? EMPTY}
                      onCreate={onPageCreate}
                      onAnnotationClick={onAnnotationClick}
                    />
                  ) : (
                    <PagePlaceholder
                      key={i}
                      index={i}
                      width={size.w * scale}
                      height={size.h * scale}
                      root={scroller}
                      getPage={getPage}
                    />
                  ),
                )}
                {popover && (
                  <SelectionPopover
                    popover={popover}
                    citekey={item.citekey}
                    onColor={highlightFromPopover}
                    onCopy={copyQuote}
                  />
                )}
              </div>
            )}
          </div>
        </div>

        {aiOpen && (
          <div className="w-80 shrink-0 border-l border-line">
            <AiDetectorPanel
              report={aiReport}
              scanning={analyzeAi.isPending}
              onRescan={() => void runAiScan()}
              onSelectSpan={(span) => void highlightAiSpanInPdf(span)}
              onClose={() => {
                setAiOpen(false);
                useReaderUi.getState().setFindHit(null);
              }}
            />
          </div>
        )}

        {rightOpen && (
          <RightSidebar
            item={item}
            annotations={annotations}
            onJump={jumpToAnnotation}
            onRecolor={onRecolor}
            onComment={onComment}
            onDelete={onDelete}
          />
        )}
      </div>
    </div>
  );
}

const EMPTY: Annotation[] = [];

/** A page whose proxy hasn't arrived yet: same footprint, fetched as soon as it nears the viewport. */
const PagePlaceholder = memo(function PagePlaceholder({
  index,
  width,
  height,
  root,
  getPage,
}: {
  index: number;
  width: number;
  height: number;
  root: HTMLElement | null;
  getPage: (i: number) => Promise<PDFPageProxy>;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || !root) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) getPage(index).catch(() => {});
      },
      { root, rootMargin: "1200px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [index, root, getPage]);
  return (
    <div
      ref={box}
      className="shrink-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.12),0_4px_16px_rgba(0,0,0,0.06)]"
      style={{ width, height }}
    />
  );
});

function SelectionPopover({
  popover,
  citekey,
  onColor,
  onCopy,
}: {
  popover: Popover;
  citekey: string;
  onColor: (c: AnnotationColor) => void;
  onCopy: (cite: boolean) => void;
}) {
  return (
    <div
      data-popover
      className="absolute z-30 flex -translate-x-1/2 -translate-y-full items-center gap-1 rounded-lg border border-line bg-panel p-1 text-[12px] shadow-xl"
      style={{ left: popover.x, top: popover.y - 8 }}
      onMouseDown={(e) => e.preventDefault()} // keep the text selection
    >
      {ANNOTATION_COLORS.map((c) => (
        <button
          key={c}
          title={`Highlight ${c}`}
          onClick={() => onColor(c)}
          className="h-5 w-5 rounded-full hover:scale-110"
          style={{ background: hlColor(c) }}
        />
      ))}
      <div className="mx-0.5 h-4 w-px bg-line" />
      <button
        onClick={() => onCopy(false)}
        className="flex items-center gap-1 rounded px-1.5 py-1 text-muted hover:bg-sunken hover:text-ink"
      >
        <Copy size={12} /> Copy quote
      </button>
      <button
        onClick={() => onCopy(true)}
        title={`Copy as \`\`quote'' \\cite{${citekey}}`}
        className="flex items-center gap-1 rounded px-1.5 py-1 text-muted hover:bg-sunken hover:text-ink"
      >
        <Quote size={12} /> Copy with \cite
      </button>
    </div>
  );
}

function PageInput({ page, total, onGo }: { page: number; total: number; onGo: (p: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-1 tabular-nums">
      <input
        value={draft ?? String(page)}
        aria-label="Page number"
        onFocus={(e) => {
          setDraft(String(page));
          e.target.select();
        }}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            const n = Number(draft);
            if (n) onGo(n);
            e.currentTarget.blur();
          } else if (e.key === "Escape") e.currentTarget.blur();
        }}
        className="h-6 w-10 rounded border border-line bg-panel px-1 text-center text-[12px] text-ink focus:border-accent focus:outline-none"
      />
      <span>/ {total || "–"}</span>
    </span>
  );
}

function IconBtn(props: {
  title: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      title={props.title}
      aria-label={props.title}
      onClick={props.onClick}
      className={clsx(
        "flex h-7 w-7 shrink-0 items-center justify-center rounded hover:bg-sunken hover:text-ink",
        props.active && "text-accent",
      )}
    >
      {props.children}
    </button>
  );
}

function ToolBtn(props: {
  t: Tool;
  cur: Tool;
  title: string;
  onClick: (t: Tool) => void;
  children: React.ReactNode;
}) {
  const active = props.t === props.cur;
  return (
    <button
      title={props.title}
      aria-label={props.title}
      aria-pressed={active}
      onClick={() => props.onClick(props.t)}
      className={clsx(
        "flex h-6 w-7 items-center justify-center rounded",
        active ? "bg-panel text-accent shadow-sm" : "text-muted hover:text-ink",
      )}
    >
      {props.children}
    </button>
  );
}

