import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { convertFileSrc } from "@tauri-apps/api/core";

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

export function fileStem(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path;
  return base.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim();
}
