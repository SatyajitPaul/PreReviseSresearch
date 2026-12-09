import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { api, errorMessage } from "@/lib/ipc";
import { loadPdf } from "@/lib/pdf";

export interface PdfDoc {
  doc: PDFDocumentProxy;
  absPath: string;
  numPages: number;
}

export type PageSize = { w: number; h: number };

const sizeOf = (p: PDFPageProxy): PageSize => {
  const vp = p.getViewport({ scale: 1 });
  return { w: vp.width, h: vp.height };
};

/**
 * Loads a library PDF on demand: page 1 and the restore page are fetched before the first
 * paint (page 1's size is the default for all others), and remaining pages are fetched only
 * when scrolled near the viewport or searched—keeping memory low on 4 GB RAM devices.
 */
export function usePdfDocument(itemId: number, restorePage: number) {
  const [pdf, setPdf] = useState<PdfDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pages, setPages] = useState<(PDFPageProxy | undefined)[]>([]);
  const [sizes, setSizes] = useState<PageSize[]>([]);

  const docRef = useRef<PDFDocumentProxy | null>(null);
  const requests = useRef(new Map<number, Promise<PDFPageProxy>>());
  const arrived = useRef(new Map<number, PDFPageProxy>());
  const flushRaf = useRef(0);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const flush = useCallback(() => {
    flushRaf.current = 0;
    const got = arrived.current;
    if (!got.size) return;
    arrived.current = new Map();
    setPages((prev) => {
      const next = prev.slice();
      for (const [i, p] of got) next[i] = p;
      return next;
    });
    setSizes((prev) => {
      let next: PageSize[] | null = null;
      for (const [i, p] of got) {
        const s = sizeOf(p);
        if (prev[i] && prev[i].w === s.w && prev[i].h === s.h) continue;
        next ??= prev.slice();
        next[i] = s;
      }
      return next ?? prev; // same reference when nothing changed -> no relayout
    });
  }, []);

  /** 0-based. Resolves the page proxy, fetching it once. */
  const getPage = useCallback(
    (i: number): Promise<PDFPageProxy> => {
      const have = pagesRef.current[i];
      if (have) return Promise.resolve(have);
      let req = requests.current.get(i);
      if (!req) {
        const doc = docRef.current;
        if (!doc) return Promise.reject(new Error("document not loaded"));
        req = doc
          .getPage(i + 1)
          .then((p) => {
            if (docRef.current === doc) {
              arrived.current.set(i, p);
              if (!flushRaf.current) flushRaf.current = requestAnimationFrame(flush);
            }
            return p;
          })
          .catch((err) => {
            requests.current.delete(i);
            throw err;
          });
        requests.current.set(i, req);
      }
      return req;
    },
    [flush],
  );

  useEffect(() => {
    let cancelled = false;
    let doc: PDFDocumentProxy | null = null;
    (async () => {
      const abs = await api.pdfAbsPath(itemId);
      if (!abs) throw new Error("The PDF file is missing from the library folder.");
      const d = await loadPdf(abs);
      if (cancelled) {
        d.destroy();
        return;
      }
      doc = d;
      docRef.current = d;
      const n = d.numPages;
      const restore = Math.min(n, Math.max(1, restorePage)) - 1;
      const [first, target] = await Promise.all([d.getPage(1), d.getPage(restore + 1)]);
      if (cancelled) return;
      const base = sizeOf(first);
      const initPages: (PDFPageProxy | undefined)[] = new Array(n);
      const initSizes: PageSize[] = Array.from({ length: n }, () => base);
      initPages[0] = first;
      initPages[restore] = target;
      initSizes[restore] = sizeOf(target);
      requests.current.set(0, Promise.resolve(first));
      requests.current.set(restore, Promise.resolve(target));
      pagesRef.current = initPages;
      setPages(initPages);
      setSizes(initSizes);
      setPdf({ doc: d, absPath: abs, numPages: n });
    })().catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
      cancelAnimationFrame(flushRaf.current);
      flushRaf.current = 0;
      docRef.current = null;
      requests.current = new Map();
      arrived.current = new Map();
      doc?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  return { pdf, error, pages, sizes, getPage };
}
