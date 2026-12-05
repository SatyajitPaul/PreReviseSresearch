import clsx from "clsx";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { BookText, Braces, CheckCircle2, Database, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Dialog, Input } from "@/components/ui";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { useRefreshLibrary } from "@/lib/queries";
import type { ImportSummary } from "@/lib/types";

type Kind = "bibtex" | "csl" | "zotero";

const SOURCES: { kind: Kind; title: string; text: string; icon: React.ReactNode }[] = [
  {
    kind: "zotero",
    title: "Zotero library",
    text: "Reads zotero.sqlite directly: collections, tags, PDFs and Zotero's full-text index. Zotero can stay open.",
    icon: <Database size={18} />,
  },
  {
    kind: "bibtex",
    title: "BibTeX / BibLaTeX",
    text: "A .bib file from Overleaf, JabRef, Mendeley, Google Scholar… Linked PDFs in the file field are copied in.",
    icon: <BookText size={18} />,
  },
  {
    kind: "csl",
    title: "CSL-JSON",
    text: "Exported from Zotero, Mendeley, Paperpile or citation.js.",
    icon: <Braces size={18} />,
  },
];

export function ImportDialog({ open: isOpen, onClose }: { open: boolean; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>("zotero");
  const [path, setPath] = useState("");
  const [intoCollection, setIntoCollection] = useState(true);
  const [collectionName, setCollectionName] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const refresh = useRefreshLibrary();

  useEffect(() => {
    if (!isOpen) return;
    setSummary(null);
    setProgress(null);
    setPath("");
  }, [isOpen]);

  // Suggest the default Zotero database location.
  useEffect(() => {
    if (isOpen && kind === "zotero" && !path) {
      api.defaultZoteroPath().then((p) => p && setPath(p));
    }
  }, [isOpen, kind, path]);

  useEffect(() => {
    const un = listen<{ done: number; total: number }>("import-progress", (e) => setProgress(e.payload));
    return () => {
      un.then((f) => f());
    };
  }, []);

  async function browse() {
    const filters =
      kind === "zotero"
        ? [{ name: "Zotero database", extensions: ["sqlite"] }]
        : kind === "bibtex"
          ? [{ name: "BibTeX", extensions: ["bib", "bibtex", "txt"] }]
          : [{ name: "CSL-JSON", extensions: ["json"] }];
    const picked = await open({ filters, title: "Choose a file to import" });
    if (typeof picked === "string") {
      setPath(picked);
      const stem = picked.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, "");
      setCollectionName(stem);
    }
  }

  async function run() {
    if (!path) return;
    setBusy(true);
    setProgress(null);
    try {
      const s = await api.importReferences(
        kind,
        path,
        kind !== "zotero" && intoCollection ? collectionName || "Imported" : null,
      );
      setSummary(s);
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={isOpen}
      onClose={busy ? () => {} : onClose}
      title="Import references"
      width={600}
      footer={
        summary ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={run} disabled={busy || !path}>
              {busy && <Loader2 size={14} className="animate-spin" />} Import
            </Button>
          </>
        )
      }
    >
      {summary ? (
        <div className="py-2">
          <div className="mb-4 flex items-center gap-2 text-[15px] font-semibold">
            <CheckCircle2 size={18} className="text-ok" /> Import finished
          </div>
          <div className="grid grid-cols-4 gap-3">
            <Stat label="Added" value={summary.added} />
            <Stat label="Already had" value={summary.duplicates} />
            <Stat label="PDFs" value={summary.pdfsAttached} />
            <Stat label="Collections" value={summary.collectionsCreated} />
          </div>
          {summary.errors.length > 0 && (
            <details className="mt-4 text-[12px]">
              <summary className="cursor-default text-warn">
                {summary.errors.length} entr{summary.errors.length > 1 ? "ies" : "y"} had problems
              </summary>
              <ul className="mt-2 max-h-40 list-disc overflow-y-auto pl-5 font-mono text-[11px] text-muted">
                {summary.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            {SOURCES.map((s) => (
              <button
                key={s.kind}
                onClick={() => {
                  setKind(s.kind);
                  setPath("");
                }}
                className={clsx(
                  "rounded-lg border p-3 text-left transition",
                  kind === s.kind ? "border-accent bg-accent-soft" : "border-line hover:border-muted",
                )}
              >
                <div className="mb-1.5 text-accent">{s.icon}</div>
                <div className="text-[13px] font-semibold">{s.title}</div>
                <div className="mt-1 text-[11px] leading-snug text-muted">{s.text}</div>
              </button>
            ))}
          </div>

          <div className="mt-4 flex gap-2">
            <Input
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder={kind === "zotero" ? "…/Zotero/zotero.sqlite" : "Choose a file"}
              className="font-mono text-[12px]"
            />
            <Button onClick={browse}>Browse…</Button>
          </div>

          {kind !== "zotero" && (
            <label className="mt-3 flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={intoCollection} onChange={(e) => setIntoCollection(e.target.checked)} />
              Put imported items in a new collection
              {intoCollection && (
                <Input
                  value={collectionName}
                  onChange={(e) => setCollectionName(e.target.value)}
                  placeholder="Imported"
                  className="ml-1 h-7 w-48"
                />
              )}
            </label>
          )}

          {busy && (
            <div className="mt-4">
              <div className="h-1.5 overflow-hidden rounded-full bg-sunken">
                <div
                  className="h-full bg-accent transition-all"
                  style={{ width: progress ? `${(progress.done / Math.max(1, progress.total)) * 100}%` : "15%" }}
                />
              </div>
              <div className="mt-1 text-[11px] text-muted">
                {progress ? `${progress.done} / ${progress.total}` : "Reading…"}
              </div>
            </div>
          )}
          <p className="mt-4 text-[11px] text-muted">
            Duplicates are matched by DOI, arXiv ID and title, and are skipped. Citation keys from your
            source are kept.
          </p>
        </>
      )}
    </Dialog>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-line bg-sunken/50 p-3 text-center">
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      <div className="text-[11px] text-muted">{label}</div>
    </div>
  );
}
