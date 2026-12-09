import type { PDFPageProxy } from "pdfjs-dist";
import type { TextContent, TextItem } from "pdfjs-dist/types/src/display/api";
import type { Rect } from "@/lib/types";

const textCache = new WeakMap<PDFPageProxy, Promise<TextContent>>();

/** Cached `getTextContent`, shared by the text layer and find. */
export function pageText(page: PDFPageProxy): Promise<TextContent> {
  let p = textCache.get(page);
  if (!p) {
    p = page.getTextContent().catch((err) => {
      textCache.delete(page);
      throw err;
    });
    textCache.set(page, p);
  }
  return p;
}

interface IndexedPage {
  text: string; // lower-cased
  items: { start: number; item: TextItem }[];
}

const indexCache = new WeakMap<PDFPageProxy, Promise<IndexedPage>>();

function indexPage(page: PDFPageProxy): Promise<IndexedPage> {
  let p = indexCache.get(page);
  if (!p) {
    p = pageText(page)
      .then((tc) => {
        let text = "";
        const items: IndexedPage["items"] = [];
        for (const it of tc.items) {
          if (!("str" in it)) continue;
          items.push({ start: text.length, item: it });
          text += it.str;
          if (it.hasEOL) text += " ";
        }
        return { text: text.toLowerCase(), items };
      })
      .catch((err) => {
        indexCache.delete(page);
        throw err;
      });
    indexCache.set(page, p);
  }
  return p;
}

export interface Hit {
  page: number;
  rects: Rect[];
}

/** Approximate PDF-space boxes for chars [s, e) of the page string. */
function rectsFor(idx: IndexedPage, s: number, e: number): Rect[] {
  const out: Rect[] = [];
  for (const { start, item } of idx.items) {
    const len = item.str.length;
    if (!len) continue;
    const a = Math.max(s, start);
    const b = Math.min(e, start + len);
    if (a >= b) continue;
    const [, , , , x, y] = item.transform;
    const h = item.height || Math.hypot(item.transform[2], item.transform[3]) || 10;
    const x1 = x + (item.width * (a - start)) / len;
    const x2 = x + (item.width * (b - start)) / len;
    out.push({ x1, y1: y - h * 0.22, x2, y2: y + h * 0.88 });
  }
  return out;
}

/** Search every page; `onProgress` streams hits as pages are indexed. */
export async function findInPdf(
  numPages: number,
  getPage: (index: number) => Promise<PDFPageProxy>,
  query: string,
  isCancelled: () => boolean,
  onProgress: (hits: Hit[]) => void,
): Promise<Hit[]> {
  const q = query.replace(/\s+/g, " ").trim().toLowerCase();
  const hits: Hit[] = [];
  if (!q) return hits;
  for (let i = 0; i < numPages; i++) {
    const page = await getPage(i).catch(() => null);
    if (isCancelled()) return hits;
    if (!page) continue;
    const idx = await indexPage(page);
    if (isCancelled()) return hits;
    for (let pos = idx.text.indexOf(q); pos >= 0; pos = idx.text.indexOf(q, pos + q.length)) {
      hits.push({ page: i + 1, rects: rectsFor(idx, pos, pos + q.length) });
    }
    if (i % 20 === 19) onProgress([...hits]);
  }
  return hits;
}
