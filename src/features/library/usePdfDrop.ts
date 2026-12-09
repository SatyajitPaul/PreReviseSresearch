import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useState } from "react";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { fileStem } from "@/lib/format";
import { useRefreshLibrary } from "@/lib/queries";
import { useLibraryUi } from "./store";

/** Import one PDF from disk: extract text, detect identifier, fetch metadata, copy file. */
export async function importPdfFile(path: string) {
  let extracted = { firstPagesText: "", fulltext: "", title: "" };
  try {
    const { extractPdfText } = await import("@/lib/pdf");
    extracted = await extractPdfText(path);
  } catch {
    // Unreadable/encrypted PDF: still import it with the filename as title.
  }
  return api.importPdf({
    path,
    firstPagesText: extracted.firstPagesText,
    fulltext: extracted.fulltext,
    fallbackTitle: extracted.title || fileStem(path),
  });
}

export function usePdfDrop() {
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(0);
  const refresh = useRefreshLibrary();
  const select = useLibraryUi((s) => s.select);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent(async (event) => {
        if (disposed) return;
        const p = event.payload;
        if (p.type === "enter" || p.type === "over") setDragging(true);
        else if (p.type === "leave") setDragging(false);
        else if (p.type === "drop") {
          setDragging(false);
          const pdfs = p.paths.filter((f) => f.toLowerCase().endsWith(".pdf"));
          if (pdfs.length === 0) {
            toast.info("Only PDF files can be dropped here");
            return;
          }
          setImporting((n) => n + pdfs.length);
          const ids: number[] = [];
          let unmatched = 0;
          let dups = 0;
          for (const path of pdfs) {
            try {
              const res = await importPdfFile(path);
              ids.push(res.item.id);
              if (res.duplicate) dups++;
              if (res.matchedBy === "none" && !res.duplicate) unmatched++;
            } catch (e) {
              toast.error(`${fileStem(path)}: ${errorMessage(e)}`);
            } finally {
              setImporting((n) => n - 1);
            }
          }
          await refresh();
          if (ids.length) select(ids.slice(-1));
          const added = ids.length - dups;
          if (added) toast.success(`Added ${added} PDF${added > 1 ? "s" : ""}`);
          if (dups) toast.info(`${dups} already in your library`);
          if (unmatched)
            toast.info(
              `${unmatched} PDF${unmatched > 1 ? "s" : ""} had no DOI/arXiv ID. Check the details panel`,
            );
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [refresh, select]);

  return { dragging, importing };
}
