import type { CssRect } from "./geometry";

export interface PageSelection {
  page: number;
  pageEl: HTMLElement;
  /** Client rects of the selected text on this page (unmerged). */
  rects: CssRect[];
  quote: string;
}

/** The part of `range` that lies inside `node`, or null. */
function clipRange(range: Range, node: Node): Range | null {
  if (!range.intersectsNode(node)) return null;
  const r = document.createRange();
  r.selectNodeContents(node);
  if (range.compareBoundaryPoints(Range.START_TO_START, r) > 0)
    r.setStart(range.startContainer, range.startOffset);
  if (range.compareBoundaryPoints(Range.END_TO_END, r) < 0)
    r.setEnd(range.endContainer, range.endOffset);
  return r.collapsed ? null : r;
}

/** Walk text nodes in `r`, collecting their client rects and a readable quote. */
function collect(r: Range, root: Node): { rects: CssRect[]; quote: string } {
  const rects: CssRect[] = [];
  let quote = "";
  let lineBreak = false;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!r.intersectsNode(n)) continue;
    if (n.nodeType === Node.ELEMENT_NODE) {
      if ((n as Element).tagName === "BR") lineBreak = true;
      continue;
    }
    const text = n as Text;
    const start = text === r.startContainer ? r.startOffset : 0;
    const end = text === r.endContainer ? r.endOffset : text.length;
    if (end <= start) continue;
    const piece = text.data.slice(start, end);
    const sub = document.createRange();
    sub.setStart(text, start);
    sub.setEnd(text, end);
    for (const cr of sub.getClientRects())
      rects.push({ left: cr.left, top: cr.top, width: cr.width, height: cr.height });
    if (quote && lineBreak) {
      // De-hyphenate words broken across lines ("exam-\nple"), else join with a space.
      if (/[a-z]-$/.test(quote) && /^[a-z]/.test(piece)) quote = quote.slice(0, -1);
      else if (!/\s$/.test(quote)) quote += " ";
    }
    quote += piece;
    lineBreak = false;
  }
  return { rects, quote: quote.replace(/\s+/g, " ").trim() };
}

/** Split the current DOM selection into per-page pieces (text layers only). */
export function selectionByPage(container: HTMLElement, range: Range): PageSelection[] {
  const out: PageSelection[] = [];
  for (const pageEl of container.querySelectorAll<HTMLElement>("[data-page]")) {
    const layer = pageEl.querySelector(".textLayer");
    if (!layer) continue;
    const r = clipRange(range, layer);
    if (!r) continue;
    const { rects, quote } = collect(r, layer);
    if (rects.length && quote) out.push({ page: Number(pageEl.dataset.page), pageEl, rects, quote });
  }
  return out;
}
