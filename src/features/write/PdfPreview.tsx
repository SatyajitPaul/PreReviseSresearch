import { convertFileSrc } from "@tauri-apps/api/core";
import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, FileText, Minus, Plus, ScanLine } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { TextLayer, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import { pdfjs } from "@/lib/pdf";
import { EmptyState } from "@/components/ui";
import type { PdfLocation } from "@/lib/types";
import {
  buildPdfPageStats,
  detectReferencesStartPage,
  type PdfPageStats,
} from "./pageBudget";

interface Props {
  pdfPath: string | null;
  version: number;
  syncTarget?: (PdfLocation & { nonce: number }) | null;
  onInverse?: (page: number, x: number, y: number) => void;
  compiling?: boolean;
  onPageStats?: (stats: PdfPageStats) => void;
  emptyTitle?: string;
}

type Zoom = "fit" | number;

const MAX_CANVAS_PIXELS = 8_000_000;

function safeRenderScale(pageW: number, pageH: number, scale: number): number {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let eff = scale * dpr;
  const pixels = pageW * eff * (pageH * eff);
  if (pixels > MAX_CANVAS_PIXELS && pixels > 0) {
    eff *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);
  }
  return eff;
}

export const PdfPreview = memo(function PdfPreview({
  pdfPath,
  version,
  syncTarget = null,
  onInverse,
  compiling = false,
  onPageStats,
  emptyTitle,
}: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [sizes, setSizes] = useState<{ w: number; h: number }[]>([]);
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [width, setWidth] = useState(600);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<(PdfLocation & { nonce: number }) | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const scrollRatio = useRef(0);

  // Track container width for "fit width".
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // (Re)load the PDF whenever a compile produced a new one. Keep the old pages
  // on screen until the new document is ready, so the preview doesn't flash.
  useEffect(() => {
    if (!pdfPath) {
      setDoc(null);
      setSizes([]);
      setError(null);
      return;
    }
    let cancelled = false;
    const el = scroller.current;
    if (el && el.scrollHeight > 0) scrollRatio.current = el.scrollTop / el.scrollHeight;
    const task = pdfjs.getDocument({
      url: `${convertFileSrc(pdfPath)}?v=${version}`,
      isEvalSupported: false,
    });
    task.promise
      .then(async (d) => {
        const s: { w: number; h: number }[] = [];
        const pageTexts: string[] = [];
        const scanLimit = Math.min(d.numPages, 60);
        for (let i = 1; i <= d.numPages; i++) {
          if (cancelled) {
            void d.destroy();
            return;
          }
          const page = await d.getPage(i);
          const vp = page.getViewport({ scale: 1 });
          s.push({ w: vp.width, h: vp.height });
          if (onPageStats && i <= scanLimit) {
            try {
              const tc = await page.getTextContent();
              const lines: string[] = [];
              let cur = "";
              for (const item of tc.items) {
                if ("str" in item) {
                  cur += item.str;
                  if ("hasEOL" in item && item.hasEOL) {
                    lines.push(cur);
                    cur = "";
                  } else {
                    cur += " ";
                  }
                }
              }
              if (cur.trim()) lines.push(cur);
              pageTexts.push(lines.join("\n"));
            } catch {
              pageTexts.push("");
            }
          }
          page.cleanup();
        }
        if (cancelled) {
          void d.destroy();
          return;
        }
        setDoc(d); // the previous document is destroyed by the effect below
        setSizes(s);
        setError(null);
        if (onPageStats) {
          const refStart = detectReferencesStartPage(pageTexts);
          onPageStats(buildPdfPageStats(d.numPages, refStart));
        }
      })
      .catch((e) => !cancelled && setError(String(e?.message ?? e)));
    return () => {
      cancelled = true;
      void task.destroy().catch(() => {});
    };
  }, [pdfPath, version, onPageStats]);

  useEffect(
    () => () => {
      doc?.destroy();
    },
    [doc],
  );

  const maxW = Math.max(1, ...sizes.map((s) => s.w));
  const scale = zoom === "fit" ? Math.max(0.3, (width - 32) / maxW) : zoom;
  const effectiveZoom = Math.round(scale * 100);

  // Restore scroll position after a reload / zoom change.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && scrollRatio.current > 0) {
      el.scrollTop = scrollRatio.current * el.scrollHeight;
    }
  }, [sizes, scale]);

  // Forward search: scroll to the location and flash a highlight.
  useEffect(() => {
    if (!syncTarget || !sizes.length || !scroller.current) return;
    const pageEl = scroller.current.querySelector<HTMLElement>(`[data-page="${syncTarget.page}"]`);
    if (!pageEl) return;
    scroller.current.scrollTo({
      top: pageEl.offsetTop + syncTarget.y * scale - scroller.current.clientHeight / 3,
      behavior: "smooth",
    });
    setFlash(syncTarget);
    const t = setTimeout(() => setFlash(null), 1800);
    return () => clearTimeout(t);
  }, [syncTarget, sizes.length, scale]);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    scrollRatio.current = el.scrollTop / Math.max(1, el.scrollHeight);
    const pages = el.querySelectorAll<HTMLElement>("[data-page]");
    const mid = el.scrollTop + el.clientHeight / 3;
    for (const p of pages) {
      if (p.offsetTop + p.offsetHeight > mid) {
        setCurrentPage(Number(p.dataset.page));
        break;
      }
    }
  }, []);

  const step = (dir: 1 | -1) => {
    const levels = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
    const cur = scale;
    const next = dir > 0 ? levels.find((l) => l > cur + 0.01) : [...levels].reverse().find((l) => l < cur - 0.01);
    setZoom(next ?? cur);
  };

  return (
    <div className="flex h-full min-w-0 flex-col bg-sunken">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line bg-panel px-2 text-[12px] text-muted">
        <span className="tabular-nums">
          {doc ? `Page ${currentPage} / ${doc.numPages}` : "Preview"}
        </span>
        {compiling && <span className="ml-2 animate-pulse text-accent">Compiling…</span>}
        <div className="flex-1" />
        <IconBtn title="Zoom out" onClick={() => step(-1)}>
          <Minus size={13} />
        </IconBtn>
        <button
          className="w-11 rounded px-1 tabular-nums hover:bg-sunken"
          title="Fit width"
          onClick={() => setZoom("fit")}
        >
          {effectiveZoom}%
        </button>
        <IconBtn title="Zoom in" onClick={() => step(1)}>
          <Plus size={13} />
        </IconBtn>
        <IconBtn title="Fit width" onClick={() => setZoom("fit")}>
          <ScanLine size={13} />
        </IconBtn>
        {pdfPath && (
          <IconBtn title="Open in system PDF viewer" onClick={() => openPath(pdfPath)}>
            <ExternalLink size={13} />
          </IconBtn>
        )}
      </div>

      <div ref={scroller} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-auto">
        {!pdfPath || !doc ? (
          error ? (
            <EmptyState icon={<FileText size={28} />} title="Couldn't show the PDF">
              {error}
            </EmptyState>
          ) : (
            <EmptyState
              icon={<FileText size={28} />}
              title={compiling ? "Compiling…" : (emptyTitle ?? "No PDF yet")}
            >
              {compiling ? (
                "The first compile downloads the LaTeX packages it needs, which can take a minute."
              ) : emptyTitle ? (
                "Choose a linked or library paper above to view its PDF beside your manuscript."
              ) : (
                <>
                  Press <b>⌘/Ctrl + Enter</b> or <b>Compile</b> to build your paper.
                </>
              )}
            </EmptyState>
          )
        ) : (
          <div className="flex flex-col items-center gap-4 py-4">
            {sizes.map((s, i) => (
              <PdfPage
                key={i}
                doc={doc}
                pageNumber={i + 1}
                width={s.w * scale}
                height={s.h * scale}
                scale={scale}
                onDoubleClick={
                  onInverse ? (x, y) => onInverse(i + 1, x / scale, y / scale) : undefined
                }
                flash={flash && flash.page === i + 1 ? flash : null}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
});

function IconBtn(props: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      title={props.title}
      onClick={props.onClick}
      className="flex h-6 w-6 items-center justify-center rounded hover:bg-sunken hover:text-ink"
    >
      {props.children}
    </button>
  );
}

const PdfPage = memo(function PdfPage({
  doc,
  pageNumber,
  width,
  height,
  scale,
  onDoubleClick,
  flash,
}: {
  doc: PDFDocumentProxy;
  pageNumber: number;
  width: number;
  height: number;
  scale: number;
  onDoubleClick?: (x: number, y: number) => void;
  flash: (PdfLocation & { nonce: number }) | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = box.current!;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), {
      rootMargin: "600px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const host = textLayerRef.current;
    if (!visible) {
      host?.replaceChildren();
      const c = canvas.current;
      if (c) {
        c.width = 0;
        c.height = 0;
      }
      return;
    }
    let task: RenderTask | null = null;
    let tl: TextLayer | null = null;
    let cancelled = false;
    doc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled || !canvas.current) return;
        const baseVp = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: safeRenderScale(baseVp.width, baseVp.height, scale) });
        // Render into an offscreen canvas, then swap, to avoid a blank frame.
        const off = document.createElement("canvas");
        off.width = Math.max(1, Math.floor(vp.width));
        off.height = Math.max(1, Math.floor(vp.height));
        task = page.render({ canvasContext: off.getContext("2d")!, viewport: vp });
        task.promise
          .then(() => {
            const c = canvas.current;
            if (cancelled || !c) return;
            c.width = off.width;
            c.height = off.height;
            c.getContext("2d")!.drawImage(off, 0, 0);
          })
          .catch(() => {})
          .finally(() => {
            off.width = 0;
            off.height = 0;
          });

        // Render selectable text layer aligned with CSS viewport.
        if (host) {
          host.replaceChildren();
          const cssVp = page.getViewport({ scale });
          page
            .getTextContent()
            .then((textContentSource) => {
              if (cancelled || !textLayerRef.current) return;
              tl = new TextLayer({
                textContentSource,
                container: textLayerRef.current,
                viewport: cssVp,
              });
              tl.render().catch(() => {});
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      task?.cancel();
      tl?.cancel();
    };
  }, [doc, pageNumber, scale, visible]);

  return (
    <div
      ref={box}
      data-page={pageNumber}
      className="relative shrink-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.12),0_4px_16px_rgba(0,0,0,0.06)]"
      style={{ width, height, ["--scale-factor" as string]: scale }}
      onDoubleClick={
        onDoubleClick
          ? (e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onDoubleClick(e.clientX - r.left, e.clientY - r.top);
            }
          : undefined
      }
      title={onDoubleClick ? "Select text or double-click to jump to source" : undefined}
    >
      <canvas ref={canvas} style={{ width, height }} className="block" />
      <div ref={textLayerRef} className="textLayer" />
      {flash && (
        <div
          key={flash.nonce}
          className="pointer-events-none absolute rounded-sm bg-[#f5c542]/40 ring-1 ring-[#e0a800]/60 animate-[fadeout_1.8s_ease-out_forwards]"
          style={{
            left: Math.max(0, flash.x * scale - 4),
            top: flash.y * scale - 2,
            width: Math.max(40, flash.width * scale + 8),
            height: flash.height * scale + 4,
          }}
        />
      )}
    </div>
  );
});
