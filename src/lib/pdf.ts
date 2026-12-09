import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { TextItem } from "pdfjs-dist/types/src/display/api";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { EvidenceRect, PdfUnitInput } from "./types";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export { pdfjs };

/** Load a PDF from an absolute local path via Tauri's asset protocol. */
export function loadPdf(absPath: string) {
  return pdfjs.getDocument({ url: convertFileSrc(absPath), isEvalSupported: false }).promise;
}

export interface ExtractedPdf {
  firstPagesText: string;
  fulltext: string;
  title: string;
  pageCount: number;
}

/** Pull text out of a PDF for identifier detection and full-text search. */
export async function extractPdfText(absPath: string, maxPages = 60): Promise<ExtractedPdf> {
  const doc = await loadPdf(absPath);
  try {
    const pages: string[] = [];
    const n = Math.min(doc.numPages, maxPages);
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      pages.push(
        content.items.map((it) => ("str" in it ? it.str : "")).join(" ").replace(/\s+/g, " "),
      );
      page.cleanup();
    }
    const meta = await doc.getMetadata().catch(() => null);
    const infoTitle = ((meta?.info as Record<string, unknown> | undefined)?.Title as string) ?? "";
    return {
      firstPagesText: pages.slice(0, 2).join("\n"),
      fulltext: pages.join("\n"),
      title: infoTitle.trim(),
      pageCount: doc.numPages,
    };
  } finally {
    await doc.destroy();
  }
}

// Lives in format.ts so callers needn't load pdf.js; re-exported for existing imports.
export { fileStem } from "./format";

interface VisualLine {
  y: number;
  h: number;
  text: string;
  rect: EvidenceRect;
}

const HEADING_PATTERN =
  /^(?:abstract|introduction|background|related work|methodology|methods?|approach|experiments?|experimental setup|evaluation|results?|discussion|limitations?|conclusion|conclusions|future work|acknowledg(?:e)?ments?|references|appendix|\d+(?:\.\d+)*\.?\s+[A-Z][\w\s:-]{2,70})$/i;

function isLikelyHeading(line: VisualLine, medianH: number): boolean {
  const t = line.text.trim();
  if (t.length < 3 || t.length > 95) return false;
  if (/[.;?!]$/.test(t) && t.length > 40) return false;
  if (HEADING_PATTERN.test(t)) return true;
  if (medianH > 0 && line.h >= medianH * 1.18 && /^[A-Z0-9]/.test(t) && t.split(/\s+/).length <= 12) {
    return true;
  }
  return false;
}

function groupPageLines(items: TextItem[]): { lines: VisualLine[]; medianH: number } {
  interface Span {
    x: number;
    y: number;
    w: number;
    h: number;
    str: string;
  }
  const spans: Span[] = [];
  const heights: number[] = [];

  for (const it of items) {
    const text = it.str;
    if (!text || !text.trim()) continue;
    const [, , , , x, y] = it.transform;
    const h = Math.abs(it.height || Math.hypot(it.transform[2], it.transform[3]) || 10);
    const w = Math.max(1, Math.abs(it.width || text.length * h * 0.45));
    spans.push({ x, y, w, h, str: text });
    heights.push(h);
  }
  if (!spans.length) return { lines: [], medianH: 10 };

  heights.sort((a, b) => a - b);
  const medianH = heights[Math.floor(heights.length / 2)] || 10;

  // Group spans sharing the same baseline y (PDF coordinates have y increasing upwards).
  const rawLines: Span[][] = [];
  for (const sp of spans) {
    const tol = Math.max(2.5, Math.min(sp.h, medianH) * 0.48);
    let target: Span[] | undefined;
    for (let i = rawLines.length - 1; i >= Math.max(0, rawLines.length - 6); i--) {
      if (Math.abs(rawLines[i][0].y - sp.y) <= tol) {
        target = rawLines[i];
        break;
      }
    }
    if (target) target.push(sp);
    else rawLines.push([sp]);
  }

  const lines: VisualLine[] = [];
  for (const grp of rawLines) {
    grp.sort((a, b) => a.x - b.x);
    let text = "";
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let maxH = 0;
    let prevRight: number | null = null;

    for (const sp of grp) {
      if (prevRight != null && sp.x - prevRight > sp.h * 0.16 && !text.endsWith(" ")) {
        text += " ";
      }
      text += sp.str;
      prevRight = sp.x + sp.w;
      minX = Math.min(minX, sp.x);
      maxX = Math.max(maxX, sp.x + sp.w);
      minY = Math.min(minY, sp.y - sp.h * 0.22);
      maxY = Math.max(maxY, sp.y + sp.h * 0.88);
      maxH = Math.max(maxH, sp.h);
    }

    const cleaned = text.replace(/\s+/g, " ").trim();
    if (!cleaned) continue;
    lines.push({
      y: grp[0].y,
      h: maxH || medianH,
      text: cleaned,
      rect: {
        x: Math.round(minX * 10) / 10,
        y: Math.round(minY * 10) / 10,
        w: Math.round(Math.max(1, maxX - minX) * 10) / 10,
        h: Math.round(Math.max(1, maxY - minY) * 10) / 10,
      },
    });
  }

  return { lines, medianH };
}

/**
 * Extract structured, coordinate-preserving passages from an open `PDFDocumentProxy`
 * so Paper Intelligence can index the PDF once (cached by SHA-256) and jump straight
 * to exact highlighted regions when a user clicks a citation.
 */
export async function extractPdfUnitsFromDoc(
  doc: PDFDocumentProxy,
  onProgress?: (donePages: number, totalPages: number) => void,
  maxPages = 300,
): Promise<PdfUnitInput[]> {
  const total = Math.min(doc.numPages, maxPages);
  const units: PdfUnitInput[] = [];
  let currentSection = "";
  let ord = 0;

  for (let pageNum = 1; pageNum <= total; pageNum++) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();
    const textItems = content.items.filter((it): it is TextItem => "str" in it);
    const { lines, medianH } = groupPageLines(textItems);

    let bufText = "";
    let bufRects: EvidenceRect[] = [];
    let prevLine: VisualLine | null = null;

    const flush = () => {
      const normalized = bufText.replace(/-\s+/g, "").replace(/\s+/g, " ").trim();
      if (normalized.length >= 12) {
        units.push({
          ord: ord++,
          section: currentSection,
          page: pageNum,
          text: normalized,
          rects: bufRects.slice(0, 12),
        });
      }
      bufText = "";
      bufRects = [];
    };

    for (const line of lines) {
      if (isLikelyHeading(line, medianH)) {
        flush();
        currentSection = line.text.trim().slice(0, 96);
        // Also index the title / major heading lines on page 1 so title queries match reliably.
        if (pageNum === 1 && line.text.length >= 12) {
          units.push({
            ord: ord++,
            section: currentSection,
            page: pageNum,
            text: line.text.trim(),
            rects: [line.rect],
          });
        }
        prevLine = line;
        continue;
      }

      const verticalGap = prevLine ? Math.abs(prevLine.y - line.y) : 0;
      const isParagraphBreak = prevLine != null && verticalGap > Math.max(line.h, medianH) * 1.75;
      if (isParagraphBreak && bufText.length >= 40) {
        flush();
      }

      if (bufText) {
        bufText = bufText.endsWith("-") ? `${bufText.slice(0, -1)}${line.text}` : `${bufText} ${line.text}`;
      } else {
        bufText = line.text;
      }
      bufRects.push(line.rect);
      prevLine = line;

      if (
        bufText.length >= 480 ||
        (bufText.length >= 260 && /[.!?]["”')\]]?$/.test(bufText.trim()))
      ) {
        flush();
      }
    }

    flush();
    onProgress?.(pageNum, total);

    // Yield periodically so the reader stays responsive even on 4 GB RAM devices.
    if (pageNum % 6 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  return units;
}

/** Convenience wrapper that opens a PDF by path, extracts all passages, and destroys the handle. */
export async function extractPdfUnits(
  absPath: string,
  onProgress?: (donePages: number, totalPages: number) => void,
  maxPages = 300,
): Promise<PdfUnitInput[]> {
  const doc = await loadPdf(absPath);
  try {
    return await extractPdfUnitsFromDoc(doc, onProgress, maxPages);
  } finally {
    await doc.destroy();
  }
}
