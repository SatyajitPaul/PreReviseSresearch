import { open } from "@tauri-apps/plugin-dialog";
import { FileUp, Link2, Loader2, PencilLine } from "lucide-react";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { Button, Dialog, Input } from "@/components/ui";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { useRefreshLibrary } from "@/lib/queries";
import { emptyInput, type ItemInput } from "@/lib/types";
import { ItemForm } from "./ItemForm";
import { useLibraryUi } from "./store";
import { importPdfFile } from "./usePdfDrop";

type Tab = "id" | "pdf" | "manual";

export function AddDialog({ open: isOpen, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("id");
  const [identifiers, setIdentifiers] = useState("");
  const [manual, setManual] = useState<ItemInput>(emptyInput());
  const [busy, setBusy] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const refresh = useRefreshLibrary();
  const select = useLibraryUi((s) => s.select);

  useEffect(() => {
    if (isOpen) {
      setIdentifiers("");
      setManual(emptyInput());
      setFormKey((k) => k + 1);
    }
  }, [isOpen]);

  async function addIdentifiers() {
    const lines = identifiers
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lines.length) return;
    setBusy(true);
    const ids: number[] = [];
    let dups = 0;
    for (const line of lines) {
      try {
        const res = await api.addByIdentifier(line);
        ids.push(res.item.id);
        if (res.duplicate) dups++;
      } catch (e) {
        toast.error(`${line}: ${errorMessage(e)}`);
      }
    }
    setBusy(false);
    await refresh();
    if (ids.length) {
      select(ids.slice(-1));
      const added = ids.length - dups;
      if (added) toast.success(`Added ${added} item${added > 1 ? "s" : ""}`);
      if (dups) toast.info(`${dups} already in your library`);
      onClose();
    }
  }

  async function pickPdfs() {
    const files = await open({
      multiple: true,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
      title: "Choose PDFs to import",
    });
    const paths = Array.isArray(files) ? files : files ? [files] : [];
    if (!paths.length) return;
    setBusy(true);
    const ids: number[] = [];
    for (const p of paths) {
      try {
        ids.push((await importPdfFile(p)).item.id);
      } catch (e) {
        toast.error(errorMessage(e));
      }
    }
    setBusy(false);
    await refresh();
    if (ids.length) {
      select(ids.slice(-1));
      toast.success(`Imported ${ids.length} PDF${ids.length > 1 ? "s" : ""}`);
      onClose();
    }
  }

  async function addManual() {
    if (!manual.title.trim()) return toast.error("A title is required");
    setBusy(true);
    try {
      const res = await api.createItem(manual);
      await refresh();
      select([res.item.id]);
      toast[res.duplicate ? "info" : "success"](
        res.duplicate ? "Already in your library" : "Item added",
      );
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "id", label: "DOI / arXiv", icon: <Link2 size={14} /> },
    { id: "pdf", label: "PDF files", icon: <FileUp size={14} /> },
    { id: "manual", label: "Manual entry", icon: <PencilLine size={14} /> },
  ];

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title="Add to library"
      width={tab === "manual" ? 620 : 520}
      footer={
        tab !== "pdf" && (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={tab === "id" ? addIdentifiers : addManual}
            >
              {busy && <Loader2 size={14} className="animate-spin" />}
              {tab === "id" ? "Look up & add" : "Add item"}
            </Button>
          </>
        )
      }
    >
      <div className="mb-4 flex gap-1 rounded-lg bg-sunken p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={clsx(
              "flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-[12px] font-medium",
              tab === t.id ? "bg-panel shadow-sm" : "text-muted hover:text-ink",
            )}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {tab === "id" && (
        <div>
          <textarea
            autoFocus
            rows={4}
            value={identifiers}
            onChange={(e) => setIdentifiers(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) addIdentifiers();
            }}
            placeholder={"10.1038/nature14539\narXiv:1706.03762\nhttps://doi.org/10.1145/…"}
            className="w-full rounded-md border border-line bg-panel p-2.5 font-mono text-[12px] focus:border-accent focus:outline-none"
          />
          <p className="mt-2 text-[12px] text-muted">
            Paste one or more DOIs, arXiv IDs, or doi.org / arxiv.org links, one per line.
            Metadata comes from Crossref and arXiv.
          </p>
        </div>
      )}

      {tab === "pdf" && (
        <div className="flex flex-col items-center gap-3 rounded-lg border-2 border-dashed border-line py-10 text-center">
          <FileUp size={28} className="text-muted" />
          <div className="text-[13px]">
            Drag PDFs onto the window, or
            <Button className="ml-2" size="sm" onClick={pickPdfs} disabled={busy}>
              {busy && <Loader2 size={12} className="animate-spin" />} Choose files…
            </Button>
          </div>
          <p className="max-w-xs text-[12px] text-muted">
            We find the DOI or arXiv ID inside the PDF, fetch its metadata, and index the full text
            for search.
          </p>
        </div>
      )}

      {tab === "manual" && (
        <div>
          <ItemForm key={formKey} value={manual} onChange={setManual} />
          <QuickFill
            onFill={(v) => {
              setManual(v);
              setFormKey((k) => k + 1);
            }}
          />
        </div>
      )}
    </Dialog>
  );
}

/** Lets a manual entry start from a DOI lookup without saving immediately. */
function QuickFill({ onFill }: { onFill: (v: ItemInput) => void }) {
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-4 flex gap-2 border-t border-line pt-3">
      <Input
        value={id}
        onChange={(e) => setId(e.target.value)}
        placeholder="Prefill from DOI / arXiv…"
        className="font-mono text-[12px]"
      />
      <Button
        disabled={busy || !id.trim()}
        onClick={async () => {
          setBusy(true);
          try {
            onFill({ ...emptyInput(), ...(await api.lookupIdentifier(id)) });
          } catch (e) {
            toast.error(errorMessage(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        Prefill
      </Button>
    </div>
  );
}
