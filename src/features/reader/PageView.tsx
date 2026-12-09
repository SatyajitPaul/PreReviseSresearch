import clsx from "clsx";
import { StickyNote } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { TextLayer, type PDFPageProxy, type RenderTask } from "pdfjs-dist";
import type { Annotation, AnnotationKind, Rect } from "@/lib/types";
import { clientRectsToPdfRects, pdfRectsToCss, type CssRect } from "./geometry";
import { pageText } from "./find";
import { hlColor, useReaderUi } from "./store";

export interface NewAnnotation {
  page: number;
  kind: AnnotationKind;
  rects: Rect[];
  comment: string;
}

interface Props {
  page: PDFPageProxy;
  pageNumber: number;
  scale: number;
  root: HTMLElement | null;
  /** Stable per page: only changes when this page's annotations change. */
  annotations: Annotation[];
  onCreate: (a: NewAnnotation) => void;
  onAnnotationClick: (id: number) => void;
}

const NOTE_SIZE = 20;
const MAX_CANVAS_PIXELS = 8_000_000;

export const PageView = memo(function PageView({
  page,
  pageNumber,
  scale,
  root,
  annotations,
  onCreate,
  onAnnotationClick,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const vp = useMemo(() => page.getViewport({ scale }), [page, scale]);

  // Narrow store subscriptions: only this page re-renders when its state changes.
  const drawTool = useReaderUi((s) => (s.tool === "note" || s.tool === "area" ? s.tool : null));
  const findHit = useReaderUi((s) => (s.findHit?.page === pageNumber ? s.findHit : null));
  const pendingNote = useReaderUi((s) => (s.pendingNote?.page === pageNumber ? s.pendingNote : null));
  const flash = useReaderUi((s) =>
    s.flash && annotations.some((a) => a.id === s.flash!.id) ? s.flash : null,
  );
  const selectedId = useReaderUi((s) =>
    s.selectedId != null && annotations.some((a) => a.id === s.selectedId) ? s.selectedId : null,
  );

  useEffect(() => {
    const el = box.current;
    if (!el || !root) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), {
      root,
      rootMargin: "700px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  // Canvas: render offscreen then swap (no blank frame). Released when far off-screen.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    if (!visible) {
      c.width = 0;
      c.height = 0;
      page.cleanup();
      return;
    }
    let cancelled = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let renderScale = scale * dpr;
    const baseVp = page.getViewport({ scale: 1 });
    const pixels = baseVp.width * renderScale * (baseVp.height * renderScale);
    if (pixels > MAX_CANVAS_PIXELS && pixels > 0) {
      renderScale *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);
    }
    const rvp = page.getViewport({ scale: renderScale });
    const off = document.createElement("canvas");
    off.width = Math.max(1, Math.floor(rvp.width));
    off.height = Math.max(1, Math.floor(rvp.height));
    const task: RenderTask = page.render({ canvasContext: off.getContext("2d")!, viewport: rvp });
    task.promise
      .then(() => {
        if (cancelled || !canvas.current) return;
        const cc = canvas.current;
        cc.width = off.width;
        cc.height = off.height;
        cc.getContext("2d")!.drawImage(off, 0, 0);
      })
      .catch(() => {})
      .finally(() => {
        off.width = 0;
        off.height = 0;
      });
    return () => {
      cancelled = true;
      task.cancel();
    };
  }, [page, scale, visible]);

  // Text layer for selection.
  useEffect(() => {
    const host = layer.current;
    if (!host) return;
    host.replaceChildren();
    if (!visible) return;
    let tl: TextLayer | null = null;
    let cancelled = false;
    pageText(page).then((textContentSource) => {
      if (cancelled) return;
      tl = new TextLayer({ textContentSource, container: host, viewport: vp });
      tl.render().catch(() => {});
    });
    return () => {
      cancelled = true;
      tl?.cancel();
    };
  }, [page, vp, visible]);

  const css = useMemo(
    () => annotations.map((a) => ({ a, rects: pdfRectsToCss(a.rects, vp) })),
    [annotations, vp],
  );

  const toPdf = (r: CssRect) => clientRectsToPdfRects([r], { left: 0, top: 0 }, vp);

  // Select/highlight mode: clicking on an existing highlight or area selects it.
  function onClick(e: React.MouseEvent) {
    if (drawTool) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    for (let i = css.length - 1; i >= 0; i--) {
      const { a, rects } = css[i];
      if (a.kind === "note") continue;
      if (rects.some((q) => x >= q.left && x <= q.left + q.width && y >= q.top && y <= q.top + q.height)) {
        onAnnotationClick(a.id);
        return;
      }
    }
  }

  return (
    <div
      ref={box}
      data-page={pageNumber}
      onClick={onClick}
      className="relative shrink-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.12),0_4px_16px_rgba(0,0,0,0.06)]"
      style={{ width: vp.width, height: vp.height, ["--scale-factor" as string]: vp.scale }}
    >
      <canvas ref={canvas} style={{ width: vp.width, height: vp.height }} className="block" />

      {/* Highlights & areas sit under the text layer so text stays selectable. */}
      <div className="pointer-events-none absolute inset-0 z-[1]">
        {css.map(({ a, rects }) =>
          a.kind === "note" ? null : (
            <div
              // A new key per flash restarts the CSS animation.
              key={flash?.id === a.id ? `${a.id}-${flash.nonce}` : a.id}
            >
              {a.kind === "highlight"
                ? rects.map((q, i) => (
                    <div
                      key={i}
                      className={clsx("reader-hl", flash?.id === a.id && "reader-flash")}
                      style={{
                        ...pos(q),
                        background: hlColor(a.color),
                        outline: selectedId === a.id ? `1.5px solid ${hlColor(a.color)}` : undefined,
                      }}
                    />
                  ))
                : rects.map((q, i) => (
                    <div
                      key={i}
                      className={clsx(
                        "absolute rounded-sm",
                        selectedId === a.id ? "border-[3px]" : "border-2",
                        flash?.id === a.id && "reader-flash",
                      )}
                      style={{
                        ...pos(q),
                        borderColor: hlColor(a.color),
                        background: `color-mix(in srgb, ${hlColor(a.color)} 10%, transparent)`,
                      }}
                    />
                  ))}
            </div>
          ),
        )}
        {findHit?.rects.map((r, i) => {
          const [q] = pdfRectsToCss([r], vp);
          return (
            <div
              key={i}
              className="absolute rounded-sm bg-warn/30 ring-2 ring-warn"
              style={pos(q)}
            />
          );
        })}
      </div>

      <div ref={layer} className="textLayer" />

      {/* Sticky notes float above the text layer and are clickable. */}
      {css.map(({ a, rects }) =>
        a.kind === "note" && rects[0] ? (
          <button
            key={flash?.id === a.id ? `${a.id}-${flash.nonce}` : a.id}
            title={a.comment || "Note"}
            onClick={(e) => {
              e.stopPropagation();
              onAnnotationClick(a.id);
            }}
            className={clsx(
              "absolute z-[3] flex items-center justify-center rounded-md text-[#1f2328] shadow-md",
              selectedId === a.id && "ring-2 ring-accent",
              flash?.id === a.id && "reader-flash",
            )}
            style={{
              left: rects[0].left,
              top: rects[0].top,
              width: NOTE_SIZE,
              height: NOTE_SIZE,
              background: hlColor(a.color),
            }}
          >
            <StickyNote size={13} />
          </button>
        ) : null,
      )}

      {drawTool && (
        <DrawOverlay
          tool={drawTool}
          onArea={(r) => onCreate({ page: pageNumber, kind: "area", rects: toPdf(r), comment: "" })}
          onNote={(x, y) => useReaderUi.getState().setPendingNote({ page: pageNumber, x, y })}
        />
      )}

      {pendingNote && (
        <NoteComposer
          x={pendingNote.x}
          y={pendingNote.y}
          pageWidth={vp.width}
          onCancel={() => useReaderUi.getState().setPendingNote(null)}
          onSave={(comment) => {
            const { x, y } = pendingNote;
            useReaderUi.getState().setPendingNote(null);
            onCreate({
              page: pageNumber,
              kind: "note",
              rects: toPdf({ left: x, top: y, width: NOTE_SIZE, height: NOTE_SIZE }),
              comment,
            });
          }}
        />
      )}
    </div>
  );
});

const pos = (q: CssRect) => ({ left: q.left, top: q.top, width: q.width, height: q.height });

function DrawOverlay({
  tool,
  onArea,
  onNote,
}: {
  tool: "note" | "area";
  onArea: (r: CssRect) => void;
  onNote: (x: number, y: number) => void;
}) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<CssRect | null>(null);

  const local = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  return (
    <div
      className="absolute inset-0 z-[4] cursor-crosshair"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const p = local(e);
        if (tool === "note") {
          onNote(Math.max(0, p.x - NOTE_SIZE / 2), Math.max(0, p.y - NOTE_SIZE / 2));
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = p;
        setDrag({ left: p.x, top: p.y, width: 0, height: 0 });
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s) return;
        const p = local(e);
        setDrag({
          left: Math.min(s.x, p.x),
          top: Math.min(s.y, p.y),
          width: Math.abs(p.x - s.x),
          height: Math.abs(p.y - s.y),
        });
      }}
      onPointerUp={(e) => {
        const s = start.current;
        start.current = null;
        setDrag(null);
        if (!s) return;
        const p = local(e);
        const d: CssRect = {
          left: Math.min(s.x, p.x),
          top: Math.min(s.y, p.y),
          width: Math.abs(p.x - s.x),
          height: Math.abs(p.y - s.y),
        };
        if (d.width > 6 && d.height > 6) onArea(d);
      }}
      onPointerCancel={() => {
        start.current = null;
        setDrag(null);
      }}
    >
      {drag && (
        <div
          className="absolute border-2 border-dashed"
          style={{ ...pos(drag), borderColor: hlColor(useReaderUi.getState().color) }}
        />
      )}
    </div>
  );
}

function NoteComposer({
  x,
  y,
  pageWidth,
  onSave,
  onCancel,
}: {
  x: number;
  y: number;
  pageWidth: number;
  onSave: (comment: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const color = useReaderUi((s) => s.color);
  const W = 240;
  return (
    <>
      <div
        className="pointer-events-none absolute z-[5] rounded-md shadow-md"
        style={{ left: x, top: y, width: NOTE_SIZE, height: NOTE_SIZE, background: hlColor(color) }}
      />
      <div
        className="absolute z-[6] rounded-lg border border-line bg-panel p-2 shadow-xl"
        style={{ left: Math.max(4, Math.min(x, pageWidth - W - 4)), top: y + NOTE_SIZE + 6, width: W }}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <textarea
          autoFocus
          rows={3}
          value={text}
          placeholder="Write a note…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onCancel();
            } else if (e.key === "Enter" && !e.shiftKey && text.trim()) {
              e.preventDefault();
              onSave(text.trim());
            }
          }}
          className="w-full resize-none rounded-md border border-line bg-panel px-2 py-1.5 text-[13px] text-ink focus:border-accent focus:outline-none"
        />
        <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted">
          <span>Enter to save · Esc to cancel</span>
          <button
            className="rounded px-2 py-0.5 font-medium text-accent hover:bg-accent-soft disabled:opacity-40"
            disabled={!text.trim()}
            onClick={() => onSave(text.trim())}
          >
            Save
          </button>
        </div>
      </div>
    </>
  );
}
