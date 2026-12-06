import clsx from "clsx";
import { open } from "@tauri-apps/plugin-dialog";
import { openPath, openUrl } from "@tauri-apps/plugin-opener";
import { writeText } from "./clipboard";
import {
  Copy,
  ExternalLink,
  FileText,
  FolderPlus,
  KanbanSquare,
  Link2,
  Paperclip,
  PenLine,
  Pencil,
  Star,
  Tag as TagIcon,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AiScoreBadge } from "@/components/AiDetectorPanel";
import { Button, Select } from "@/components/ui";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { itemLink } from "@/lib/format";
import {
  useAnalyzeItemAi,
  useCollections,
  useItem,
  useItemProjects,
  useLinkProjectItem,
  useProjects,
  useRefreshLibrary,
  useTags,
  useUnlinkProjectItem,
} from "@/lib/queries";
import { ITEM_TYPES, type Item, type ItemInput, type PaperRole, type ReadStatus } from "@/lib/types";
import { STAGE_LABEL } from "@/features/tracker/stages";
import { ItemForm } from "./ItemForm";
import { copyBib, exportBib } from "./exportActions";
import { useLibraryUi } from "./store";

export function ItemDetail({ id, count }: { id: number | null; count: number }) {
  if (count > 1) return <BulkPanel />;
  return (
    <aside className="flex w-[360px] shrink-0 flex-col border-l border-line bg-panel">
      {id == null ? (
        <div className="flex h-full items-center justify-center p-6 text-center text-[13px] text-muted">
          Select an item to see its details.
        </div>
      ) : (
        <DetailInner id={id} />
      )}
    </aside>
  );
}

function toInput(it: Item): ItemInput {
  const {
    id: _id,
    pdfPath: _p,
    lastPage: _lp,
    readStatus: _r,
    rating: _ra,
    addedAt: _a,
    modifiedAt: _m,
    tags: _t,
    collectionIds: _c,
    aiScore: _as,
    aiScannedAt: _at,
    ...rest
  } = it;
  return rest;
}

function DetailInner({ id }: { id: number }) {
  const { data: item } = useItem(id);
  const navigate = useNavigate();
  const { data: collections = [] } = useCollections();
  const { data: usedIn = [] } = useItemProjects(id);
  const { data: allProjects = [] } = useProjects();
  const linkProject = useLinkProjectItem();
  const unlinkProject = useUnlinkProjectItem();
  const analyzeAi = useAnalyzeItemAi(id);
  const refresh = useRefreshLibrary();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ItemInput | null>(null);
  const [linking, setLinking] = useState(false);
  const [pickProjectId, setPickProjectId] = useState<string>("");
  const [pickRole, setPickRole] = useState<PaperRole>("related");

  useEffect(() => {
    setEditing(false);
  }, [id]);

  if (!item) return null;

  async function save() {
    try {
      await api.updateItem(item!.id, draft!);
      await refresh();
      setEditing(false);
      toast.success("Saved");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function setStatus(readStatus: ReadStatus, rating = item!.rating) {
    await api.setItemStatus(item!.id, readStatus, rating);
    await refresh();
  }

  async function attach() {
    const file = await open({ filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (typeof file !== "string") return;
    try {
      const { extractPdfText } = await import("@/lib/pdf"); // keeps pdf.js out of the main chunk
      const text = await extractPdfText(file).catch(() => ({ fulltext: "" }));
      await api.attachPdf(item!.id, file, text.fulltext);
      await refresh();
      toast.success("PDF attached");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function openExternal() {
    const abs = await api.pdfAbsPath(item!.id);
    if (abs) openPath(abs).catch((e) => toast.error(errorMessage(e)));
  }

  const link = itemLink(item);
  const typeLabel = ITEM_TYPES.find((t) => t.value === item.itemType)?.label ?? item.itemType;

  if (editing && draft) {
    return (
      <>
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <span className="text-[13px] font-semibold">Edit details</span>
          <div className="flex gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={save}>
              Save
            </Button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <ItemForm value={draft} onChange={setDraft} showCitekey compact />
        </div>
      </>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="border-b border-line p-4">
        <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted">
          {typeLabel}
          {item.year ? ` · ${item.year}` : ""}
        </div>
        <h2 className="font-serif text-[17px] font-semibold leading-snug select-text">
          {item.title || "Untitled"}
        </h2>
        <p className="mt-1.5 text-[13px] leading-snug text-muted select-text">
          {item.authors.map((a) => [a.given, a.family].filter(Boolean).join(" ")).join(", ")}
        </p>
        {item.venue && (
          <p className="mt-1 text-[13px] italic select-text">
            {item.venue}
            {item.volume && `, ${item.volume}`}
            {item.issue && `(${item.issue})`}
            {item.pages && `, ${item.pages.replace("--", "–")}`}
          </p>
        )}

        <div className="mt-3 flex flex-wrap gap-1.5">
          {item.pdfPath ? (
            <>
              <Button size="sm" variant="primary" onClick={() => navigate(`/read/${item.id}`)}>
                <FileText size={13} /> Open PDF
              </Button>
              <Button size="sm" title="Open in system viewer" onClick={openExternal}>
                <ExternalLink size={13} /> System viewer
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={attach}>
              <Paperclip size={13} /> Attach PDF
            </Button>
          )}
          {link && (
            <Button size="sm" onClick={() => openUrl(link)}>
              <ExternalLink size={13} /> {item.doi ? "DOI" : item.arxivId ? "arXiv" : "Link"}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setDraft(toInput(item));
              setEditing(true);
            }}
          >
            <Pencil size={13} /> Edit
          </Button>
          <Button size="sm" variant="ghost" onClick={() => copyBib([item.id])} title="Copy BibTeX entry">
            <Copy size={13} /> BibTeX
          </Button>
        </div>
      </div>

      <div className="space-y-4 p-4">
        <div className="flex items-center justify-between">
          <div className="flex rounded-md border border-line p-0.5">
            {(["unread", "reading", "read"] as const).map((s) => (
              <button
                key={s}
                onClick={() => setStatus(s)}
                className={clsx(
                  "rounded px-2 py-0.5 text-[12px] capitalize",
                  item.readStatus === s ? "bg-accent-soft font-medium text-accent" : "text-muted",
                )}
              >
                {s === "unread" ? "To read" : s}
              </button>
            ))}
          </div>
          <div className="flex" aria-label="Rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                onClick={() => setStatus(item.readStatus, item.rating === n ? 0 : n)}
                className={n <= item.rating ? "text-warn" : "text-line hover:text-muted"}
                aria-label={`${n} star${n > 1 ? "s" : ""}`}
              >
                <Star size={14} fill={n <= item.rating ? "currentColor" : "none"} />
              </button>
            ))}
          </div>
        </div>

        <div>
          <Label>Citation key</Label>
          <button
            className="group flex items-center gap-1.5 font-mono text-[12px] text-accent"
            onClick={async () => {
              await writeText(`\\cite{${item.citekey}}`);
              toast.success(`Copied \\cite{${item.citekey}}`);
            }}
            title="Copy \cite{…}"
          >
            {item.citekey}
            <Copy size={11} className="opacity-0 group-hover:opacity-100" />
          </button>
        </div>

        <TagEditor item={item} />

        {/* M9: Offline AI Detector score on PDF */}
        {item.pdfPath && (
          <div className="rounded-lg border border-line bg-sunken/40 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <Label>Offline AI detector</Label>
              <AiScoreBadge
                score={item.aiScore}
                scanning={analyzeAi.isPending}
                onClick={async () => {
                  if (item.aiScore != null) {
                    navigate(`/read/${item.id}?ai=1`);
                  } else {
                    try {
                      await analyzeAi.mutateAsync();
                      navigate(`/read/${item.id}?ai=1`);
                    } catch (e) {
                      toast.error(errorMessage(e));
                    }
                  }
                }}
              />
            </div>
            <p className="mt-1 text-[11px] text-muted">
              {item.aiScore != null
                ? "Click the score to open the PDF and highlight suspected AI-written passages."
                : "Runs locally on CPU (TF-IDF + stylometry) with zero internet required."}
            </p>
          </div>
        )}

        {/* M9: Bidirectional Paper <-> Written Manuscript relations */}
        <div>
          <div className="mb-1 flex items-center justify-between">
            <Label>Used in written papers ({usedIn.length})</Label>
            {allProjects.length > 0 && (
              <button
                type="button"
                onClick={() => setLinking((v) => !v)}
                className="inline-flex items-center gap-0.5 text-[11px] text-accent hover:underline"
              >
                <Link2 size={11} /> {linking ? "Done" : "Link paper"}
              </button>
            )}
          </div>
          {linking && (
            <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-line bg-sunken/50 p-2">
              <Select
                value={pickProjectId}
                onChange={(e) => setPickProjectId(e.target.value)}
                className="h-7 flex-1 text-[11px]"
              >
                <option value="">Choose manuscript…</option>
                {allProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </Select>
              <Select
                value={pickRole}
                onChange={(e) => setPickRole(e.target.value as PaperRole)}
                className="h-7 w-24 text-[11px]"
              >
                <option value="related">Related</option>
                <option value="baseline">Baseline</option>
                <option value="methodology">Method</option>
                <option value="background">Background</option>
                <option value="dataset">Dataset</option>
                <option value="compare">Compare</option>
              </Select>
              <Button
                size="sm"
                variant="primary"
                disabled={!pickProjectId || linkProject.isPending}
                onClick={() => {
                  const pid = Number(pickProjectId);
                  if (!pid) return;
                  linkProject.mutate(
                    { projectId: pid, itemId: item.id, role: pickRole },
                    {
                      onSuccess: () => {
                        setPickProjectId("");
                        setLinking(false);
                        toast.success("Linked to manuscript");
                      },
                      onError: (e) => toast.error(errorMessage(e)),
                    },
                  );
                }}
              >
                Add
              </Button>
            </div>
          )}
          {usedIn.length === 0 ? (
            <p className="text-[12px] text-muted">
              Not cited or linked in any written paper yet.
            </p>
          ) : (
            <div className="space-y-1.5">
              {usedIn.map((u) => (
                <div
                  key={u.projectId}
                  className="rounded-lg border border-line bg-sunken/40 p-2 text-[12px]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-ink" title={u.projectTitle}>
                        {u.projectTitle}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted">
                        <span className="rounded bg-panel px-1.5 py-0.5">
                          {STAGE_LABEL[u.stage] ?? u.stage}
                        </span>
                        {u.citedCount > 0 && (
                          <span className="rounded bg-accent-soft px-1.5 py-0.5 font-medium text-accent">
                            Cited {u.citedCount}×
                          </span>
                        )}
                        {u.manualRole && (
                          <span className="rounded bg-panel px-1.5 py-0.5 capitalize">
                            {u.manualRole}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const first = u.occurrences[0];
                          navigate(
                            first
                              ? `/write/${u.projectId}?file=${encodeURIComponent(first.file)}&line=${first.line}`
                              : `/write/${u.projectId}`,
                          );
                        }}
                        title="Open in LaTeX editor"
                        className="rounded p-1 text-muted hover:bg-panel hover:text-accent"
                      >
                        <PenLine size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate(`/tracker/${u.projectId}?tab=papers`)}
                        title="Open in Research Hub"
                        className="rounded p-1 text-muted hover:bg-panel hover:text-accent"
                      >
                        <KanbanSquare size={12} />
                      </button>
                      {u.manualRole && (
                        <button
                          type="button"
                          onClick={() =>
                            unlinkProject.mutate({ projectId: u.projectId, itemId: item.id })
                          }
                          title="Remove manual link"
                          className="rounded p-1 text-muted hover:bg-panel hover:text-danger"
                        >
                          <X size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <Label>Collections</Label>
          <div className="flex flex-wrap gap-1.5">
            {item.collectionIds.map((cid) => {
              const c = collections.find((x) => x.id === cid);
              if (!c) return null;
              return (
                <span
                  key={cid}
                  className="inline-flex items-center gap-1 rounded-md bg-sunken px-1.5 py-0.5 text-[12px]"
                >
                  {c.name}
                  <button
                    onClick={async () => {
                      await api.removeFromCollection(cid, [item.id]);
                      await refresh();
                    }}
                    className="text-muted hover:text-ink"
                    aria-label={`Remove from ${c.name}`}
                  >
                    <X size={11} />
                  </button>
                </span>
              );
            })}
            <AddToCollection itemIds={[item.id]} exclude={item.collectionIds} />
          </div>
        </div>

        {(item.doi || item.arxivId) && (
          <div className="grid grid-cols-2 gap-3">
            {item.doi && (
              <div>
                <Label>DOI</Label>
                <div className="break-all font-mono text-[12px] select-text">{item.doi}</div>
              </div>
            )}
            {item.arxivId && (
              <div>
                <Label>arXiv</Label>
                <div className="font-mono text-[12px] select-text">{item.arxivId}</div>
              </div>
            )}
          </div>
        )}

        {item.abstract && (
          <div>
            <Label>Abstract</Label>
            <p className="font-serif text-[13px] leading-relaxed select-text">{item.abstract}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted">
      {children}
    </div>
  );
}

function TagEditor({ item }: { item: Item }) {
  const [value, setValue] = useState("");
  const { data: allTags = [] } = useTags();
  const refresh = useRefreshLibrary();

  async function save(tags: string[]) {
    await api.setItemTags(item.id, tags);
    await refresh();
  }

  const suggestions = value
    ? allTags
        .map((t) => t.name)
        .filter((t) => t.toLowerCase().startsWith(value.toLowerCase()) && !item.tags.includes(t))
        .slice(0, 5)
    : [];

  return (
    <div>
      <Label>Tags</Label>
      <div className="flex flex-wrap items-center gap-1.5">
        {item.tags.map((t) => (
          <span
            key={t}
            className="inline-flex items-center gap-1 rounded-md bg-accent-soft px-1.5 py-0.5 text-[12px] text-accent"
          >
            <TagIcon size={10} />
            {t}
            <button
              onClick={() => save(item.tags.filter((x) => x !== t))}
              aria-label={`Remove tag ${t}`}
            >
              <X size={11} />
            </button>
          </span>
        ))}
        <div className="relative">
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if ((e.key === "Enter" || e.key === ",") && value.trim()) {
                e.preventDefault();
                save([...item.tags, value.trim()]);
                setValue("");
              }
            }}
            placeholder="Add tag…"
            className="h-6 w-24 rounded bg-transparent px-1 text-[12px] outline-none placeholder:text-muted/70 focus:bg-sunken"
          />
          {suggestions.length > 0 && (
            <div className="absolute left-0 top-7 z-10 w-40 rounded-md border border-line bg-panel py-1 shadow-lg">
              {suggestions.map((s) => (
                <button
                  key={s}
                  className="block w-full px-2 py-1 text-left text-[12px] hover:bg-sunken"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    save([...item.tags, s]);
                    setValue("");
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AddToCollection({ itemIds, exclude = [] }: { itemIds: number[]; exclude?: number[] }) {
  const { data: collections = [] } = useCollections();
  const refresh = useRefreshLibrary();
  const options = collections.filter((c) => !exclude.includes(c.id));
  if (!options.length) return null;
  return (
    <Select
      value=""
      className="h-6 w-auto py-0 text-[12px]"
      onChange={async (e) => {
        const cid = Number(e.target.value);
        if (!cid) return;
        await api.addToCollection(cid, itemIds);
        await refresh();
        toast.success("Added to collection");
      }}
    >
      <option value="">+ Add to…</option>
      {options.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </Select>
  );
}

function BulkPanel() {
  const { selected, select } = useLibraryUi();
  const refresh = useRefreshLibrary();
  const [tag, setTag] = useState("");

  return (
    <aside className="flex w-[360px] shrink-0 flex-col gap-5 border-l border-line bg-panel p-4">
      <div className="text-[15px] font-semibold">{selected.length} items selected</div>
      <div>
        <Label>Add tag to all</Label>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!tag.trim()) return;
            await api.addTagToItems(selected, tag);
            setTag("");
            await refresh();
            toast.success(`Tagged ${selected.length} items`);
          }}
        >
          <input
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            placeholder="Tag name"
            className="h-8 flex-1 rounded-md border border-line bg-panel px-2 text-[13px] focus:border-accent focus:outline-none"
          />
          <Button type="submit">
            <TagIcon size={13} /> Tag
          </Button>
        </form>
      </div>
      <div>
        <Label>Collections</Label>
        <div className="flex items-center gap-2">
          <FolderPlus size={14} className="text-muted" />
          <AddToCollection itemIds={selected} />
        </div>
      </div>
      <div>
        <Label>BibTeX</Label>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => copyBib(selected)}>
            <Copy size={13} /> Copy
          </Button>
          <Button size="sm" onClick={() => exportBib(selected)}>
            Export .bib…
          </Button>
        </div>
      </div>
      <div className="flex-1" />
      <Button
        variant="danger"
        onClick={async () => {
          if (!window.confirm(`Delete ${selected.length} items and their PDFs?`)) return;
          await api.deleteItems(selected);
          select([]);
          await refresh();
        }}
      >
        <Trash2 size={13} /> Delete {selected.length} items
      </Button>
    </aside>
  );
}
