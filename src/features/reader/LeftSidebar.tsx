import clsx from "clsx";
import { ChevronDown, ChevronRight } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";

const THUMB_W = 120;

type OutlineNode = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>[number];

type Size = { w: number; h: number };

export function LeftSidebar({
  doc,
  pages,
  sizes,
  getPage,
  currentPage,
  onGoto,
}: {
  doc: PDFDocumentProxy;
  pages: (PDFPageProxy | undefined)[];
  sizes: Size[];
  getPage: (index: number) => Promise<PDFPageProxy>;
  currentPage: number;
  onGoto: (page: number, pdfY?: number) => void;
}) {
  const [tab, setTab] = useState<"thumbs" | "outline">("thumbs");
  return (
    <aside className="flex w-[180px] shrink-0 flex-col border-r border-line bg-panel">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line px-2 text-[12px]">
        <TabBtn active={tab === "thumbs"} onClick={() => setTab("thumbs")}>
          Pages
        </TabBtn>
        <TabBtn active={tab === "outline"} onClick={() => setTab("outline")}>
          Outline
        </TabBtn>
      </div>
      {tab === "thumbs" ? (
        <Thumbnails
          pages={pages}
          sizes={sizes}
          getPage={getPage}
          currentPage={currentPage}
          onGoto={onGoto}
        />
      ) : (
        <Outline doc={doc} onGoto={onGoto} />
      )}
    </aside>
  );
}

export function TabBtn(props: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={props.onClick}
      className={clsx(
        "rounded px-2 py-0.5 font-medium",
        props.active ? "bg-accent-soft text-accent" : "text-muted hover:text-ink",
      )}
    >
      {props.children}
    </button>
  );
}

function Thumbnails({
  pages,
  sizes,
  getPage,
  currentPage,
  onGoto,
}: {
  pages: (PDFPageProxy | undefined)[];
  sizes: Size[];
  getPage: (index: number) => Promise<PDFPageProxy>;
  currentPage: number;
  onGoto: (page: number) => void;
}) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    root
      ?.querySelector(`[data-thumb="${currentPage}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [currentPage, root]);

  return (
    <div ref={setRoot} className="min-h-0 flex-1 overflow-y-auto py-3">
      {root &&
        sizes.map((size, i) => (
          <Thumb
            key={i}
            page={pages[i]}
            size={size}
            getPage={getPage}
            pageNumber={i + 1}
            active={currentPage === i + 1}
            root={root}
            onGoto={onGoto}
          />
        ))}
    </div>
  );
}

const Thumb = memo(function Thumb({
  page,
  size,
  getPage,
  pageNumber,
  active,
  root,
  onGoto,
}: {
  page: PDFPageProxy | undefined;
  size: Size;
  getPage: (index: number) => Promise<PDFPageProxy>;
  pageNumber: number;
  active: boolean;
  root: HTMLElement;
  onGoto: (page: number) => void;
}) {
  const box = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const [visible, setVisible] = useState(false);
  const scale = THUMB_W / size.w;
  const h = size.h * scale;

  // Fetch the page proxy once the thumbnail comes near the viewport.
  useEffect(() => {
    if (visible && !page) getPage(pageNumber - 1).catch(() => {});
  }, [visible, page, getPage, pageNumber]);

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), {
      root,
      rootMargin: "400px 0px",
    });
    io.observe(box.current!);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !page) return;
    if (!visible) {
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
      c.width = 0;
      c.height = 0;
      return;
    }
    let cancelled = false;
    const prev = renderTaskRef.current;
    prev?.cancel();
    (prev ? prev.promise.catch(() => {}) : Promise.resolve()).then(() => {
      if (cancelled || !canvas.current) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = page.getViewport({ scale: scale * dpr });
      canvas.current.width = Math.max(1, Math.floor(vp.width));
      canvas.current.height = Math.max(1, Math.floor(vp.height));
      const task: RenderTask = page.render({
        canvasContext: canvas.current.getContext("2d")!,
        viewport: vp,
      });
      renderTaskRef.current = task;
      task.promise
        .catch(() => {})
        .finally(() => {
          if (renderTaskRef.current === task) renderTaskRef.current = null;
        });
    });
    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
    };
  }, [page, scale, visible]);

  return (
    <button
      ref={box}
      data-thumb={pageNumber}
      onClick={() => onGoto(pageNumber)}
      className="mx-auto mb-3 flex flex-col items-center gap-1"
      title={`Page ${pageNumber}`}
    >
      <span
        className={clsx(
          "block bg-white shadow-sm ring-offset-2 ring-offset-panel",
          active ? "ring-2 ring-accent" : "ring-1 ring-line",
        )}
        style={{ width: THUMB_W, height: h }}
      >
        <canvas ref={canvas} style={{ width: THUMB_W, height: h }} className="block" />
      </span>
      <span className={clsx("text-[11px] tabular-nums", active ? "text-accent" : "text-muted")}>
        {pageNumber}
      </span>
    </button>
  );
});

function Outline({
  doc,
  onGoto,
}: {
  doc: PDFDocumentProxy;
  onGoto: (page: number, pdfY?: number) => void;
}) {
  const [outline, setOutline] = useState<OutlineNode[] | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    doc
      .getOutline()
      .then((o) => !cancelled && setOutline(o))
      .catch(() => !cancelled && setOutline(null));
    return () => {
      cancelled = true;
    };
  }, [doc]);

  async function go(node: OutlineNode) {
    try {
      const dest = typeof node.dest === "string" ? await doc.getDestination(node.dest) : node.dest;
      if (!Array.isArray(dest) || !dest.length) return;
      const ref = dest[0];
      const index = typeof ref === "number" ? ref : await doc.getPageIndex(ref);
      // [ref, {name: "XYZ"}, left, top, zoom]: honour `top` when present.
      const top = dest[1]?.name === "XYZ" && typeof dest[3] === "number" ? dest[3] : undefined;
      onGoto(index + 1, top);
    } catch {
      /* broken destination: ignore */
    }
  }

  if (outline === undefined) return <div className="p-3 text-[12px] text-muted">Loading…</div>;
  if (!outline?.length)
    return <div className="p-3 text-[12px] text-muted">This PDF has no outline.</div>;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto py-1.5 text-[12px]">
      {outline.map((n, i) => (
        <OutlineItem key={i} node={n} depth={0} onGo={go} />
      ))}
    </div>
  );
}

function OutlineItem({
  node,
  depth,
  onGo,
}: {
  node: OutlineNode;
  depth: number;
  onGo: (n: OutlineNode) => void;
}) {
  const [open, setOpen] = useState(depth === 0 && node.items.length < 12);
  const has = node.items.length > 0;
  return (
    <div>
      <div
        className="flex items-start gap-0.5 py-0.5 pr-2 hover:bg-sunken"
        style={{ paddingLeft: 4 + depth * 12 }}
      >
        <button
          className={clsx("mt-0.5 shrink-0 text-muted", !has && "invisible")}
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? "Collapse" : "Expand"}
        >
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>
        <button className="min-w-0 flex-1 text-left leading-snug" onClick={() => onGo(node)}>
          {node.title}
        </button>
      </div>
      {open &&
        node.items.map((c, i) => <OutlineItem key={i} node={c} depth={depth + 1} onGo={onGo} />)}
    </div>
  );
}
