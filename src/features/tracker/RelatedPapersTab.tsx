import clsx from "clsx";
import {
  AlertTriangle,
  BookOpen,
  Copy,
  CornerDownRight,
  FileText,
  LayoutList,
  Link2,
  Plus,
  Search,
  Table2,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AiScoreBadge } from "@/components/AiDetectorPanel";
import { Button, Input, Select } from "@/components/ui";
import { toast } from "@/components/toast";
import { writeText } from "@/features/library/clipboard";
import { authorShort } from "@/lib/format";
import { errorMessage } from "@/lib/ipc";
import {
  useItems,
  useLinkProjectItem,
  useProjectPapers,
  useUnlinkProjectItem,
} from "@/lib/queries";
import type { PaperRole, Project } from "@/lib/types";
import { LitMatrixView } from "./LitMatrixView";

const ROLES: { value: PaperRole; label: string }[] = [
  { value: "related", label: "Related Work" },
  { value: "baseline", label: "Baseline" },
  { value: "methodology", label: "Methodology" },
  { value: "background", label: "Background" },
  { value: "dataset", label: "Dataset" },
  { value: "compare", label: "Compare Against" },
];

export function RelatedPapersTab({ project }: { project: Project }) {
  const navigate = useNavigate();
  const { data: report } = useProjectPapers(project.id);
  const { data: allItems = [] } = useItems({});
  const linkItem = useLinkProjectItem(project.id);
  const unlinkItem = useUnlinkProjectItem(project.id);

  const [viewMode, setViewMode] = useState<"list" | "matrix">("list");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<PaperRole>("related");
  const [note, setNote] = useState("");

  const papers = report?.papers ?? [];
  const undefinedKeys = report?.undefinedCitekeys ?? [];
  const existingIds = useMemo(() => new Set(papers.map((p) => p.item.id)), [papers]);

  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems
      .filter((it) => !existingIds.has(it.id))
      .filter(
        (it) =>
          !q ||
          it.title.toLowerCase().includes(q) ||
          it.citekey.toLowerCase().includes(q) ||
          authorShort(it.authors).toLowerCase().includes(q),
      )
      .slice(0, 12);
  }, [allItems, existingIds, search]);

  const citedCount = papers.filter((p) => p.citedCount > 0).length;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-4 px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold">Related &amp; Cited Library Papers</h2>
            <p className="text-[12px] text-muted">
              Automatically tracks every Library paper cited via <code className="font-mono">\cite&#123;…&#125;</code>{" "}
              ({citedCount} cited), plus uncited background or baseline papers you link manually.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-line bg-sunken/70 p-0.5 text-[12px]">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={clsx(
                  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition",
                  viewMode === "list"
                    ? "bg-panel text-ink shadow-sm"
                    : "text-muted hover:text-ink",
                )}
              >
                <LayoutList size={12} /> List
              </button>
              <button
                type="button"
                onClick={() => setViewMode("matrix")}
                className={clsx(
                  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition",
                  viewMode === "matrix"
                    ? "bg-panel text-ink shadow-sm"
                    : "text-muted hover:text-ink",
                )}
              >
                <Table2 size={12} /> Comparison Matrix
              </button>
            </div>
            <Button size="sm" variant="primary" onClick={() => setPickerOpen((o) => !o)}>
              <Plus size={13} /> {pickerOpen ? "Close picker" : "Link library paper"}
            </Button>
          </div>
        </div>

        {/* Undefined citations warning */}
        {undefinedKeys.length > 0 && (
          <div className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-[12px]">
            <div className="flex items-center gap-1.5 font-semibold text-warn">
              <AlertTriangle size={14} /> {undefinedKeys.length} citation key
              {undefinedKeys.length === 1 ? "" : "s"} in your LaTeX not found in Library
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {undefinedKeys.map((k) => (
                <span
                  key={k}
                  className="rounded border border-warn/30 bg-panel px-2 py-0.5 font-mono text-[11px] text-ink"
                >
                  {k}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Link library paper picker */}
        {pickerOpen && (
          <div className="rounded-xl border border-line bg-panel p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
                <Input
                  autoFocus
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search Library by title, author, or citekey…"
                  className="pl-8"
                />
              </div>
              <Select
                value={role}
                onChange={(e) => setRole(e.target.value as PaperRole)}
                className="h-8 w-40 text-[12px]"
              >
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Why it matters (optional)…"
                className="w-60"
              />
            </div>

            <div className="max-h-56 divide-y divide-line/50 overflow-y-auto rounded-lg border border-line bg-sunken/30">
              {candidates.length === 0 ? (
                <div className="px-3 py-3 text-[12px] text-muted">
                  No matching unlinked Library papers found.
                </div>
              ) : (
                candidates.map((it) => (
                  <div
                    key={it.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-[12px] hover:bg-panel"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-ink">{it.title || "Untitled"}</div>
                      <div className="truncate text-[11px] text-muted">
                        {authorShort(it.authors)}
                        {it.year ? ` (${it.year})` : ""} ·{" "}
                        <span className="font-mono">{it.citekey}</span>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() =>
                        linkItem.mutate(
                          { projectId: project.id, itemId: it.id, role, note },
                          {
                            onSuccess: () => {
                              setNote("");
                              toast.success(`Linked “${it.citekey}”`);
                            },
                            onError: (e) => toast.error(errorMessage(e)),
                          },
                        )
                      }
                    >
                      <Link2 size={12} /> Link
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Linked & Cited Papers List OR Literature Comparison Matrix */}
        {viewMode === "matrix" ? (
          <LitMatrixView project={project} papers={papers} />
        ) : papers.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line py-14 text-center text-[13px] text-muted">
            <BookOpen size={26} className="mb-2 opacity-50" />
            <div>No Library papers cited or linked to this manuscript yet.</div>
            <div className="mt-1 text-[12px]">
              Use <code className="font-mono">\cite&#123;key&#125;</code> in the editor or click{" "}
              <b>Link library paper</b> above to organize baselines and related work.
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {papers.map((p) => (
              <div
                key={p.item.id}
                className="rounded-xl border border-line bg-panel p-3.5 transition hover:border-line"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-serif text-[14px] font-semibold text-ink">
                        {p.item.title || "Untitled"}
                      </span>
                      {p.citedCount > 0 && (
                        <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                          Cited {p.citedCount}×
                        </span>
                      )}
                      {p.manualRole && (
                        <span className="rounded bg-sunken px-1.5 py-0.5 text-[10px] font-medium capitalize text-muted">
                          {p.manualRole}
                        </span>
                      )}
                      <span
                        className={clsx(
                          "rounded px-1.5 py-0.5 text-[10px] capitalize",
                          p.item.readStatus === "read"
                            ? "bg-ok/15 text-ok"
                            : p.item.readStatus === "reading"
                              ? "bg-warn/15 text-warn"
                              : "bg-sunken text-muted",
                        )}
                      >
                        {p.item.readStatus === "unread" ? "To read" : p.item.readStatus}
                      </span>
                      {p.item.pdfPath && (
                        <AiScoreBadge
                          score={p.item.aiScore}
                          compact
                          onClick={() => navigate(`/read/${p.item.id}?ai=1`)}
                        />
                      )}
                    </div>
                    <div className="mt-1 text-[12px] text-muted">
                      {authorShort(p.item.authors)}
                      {p.item.year ? ` (${p.item.year})` : ""}
                      {p.item.venue ? ` · ${p.item.venue}` : ""} ·{" "}
                      <span className="font-mono text-accent">{p.item.citekey}</span>
                    </div>
                    {p.note && (
                      <p className="mt-1.5 text-[12px] text-ink/90">
                        <span className="font-medium text-muted">Note:</span> {p.note}
                      </p>
                    )}

                    {/* Exact citation occurrences in manuscript */}
                    {p.occurrences.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-muted">Cited at:</span>
                        {p.occurrences.slice(0, 6).map((occ, idx) => (
                          <button
                            key={`${occ.file}:${occ.line}:${idx}`}
                            type="button"
                            onClick={() =>
                              navigate(
                                `/write/${project.id}?file=${encodeURIComponent(occ.file)}&line=${occ.line}`,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded bg-sunken px-1.5 py-0.5 font-mono text-[10px] text-accent hover:bg-accent-soft"
                          >
                            <CornerDownRight size={10} />
                            {occ.file}:{occ.line}
                          </button>
                        ))}
                        {p.occurrences.length > 6 && (
                          <span className="text-[10px] text-muted">
                            +{p.occurrences.length - 6} more
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void writeText(`\\cite{${p.item.citekey}}`).then(() =>
                          toast.success(`Copied \\cite{${p.item.citekey}}`),
                        )
                      }
                      title="Copy LaTeX citation"
                    >
                      <Copy size={12} /> \cite
                    </Button>
                    {p.item.pdfPath && (
                      <Button
                        size="sm"
                        onClick={() => navigate(`/read/${p.item.id}`)}
                        title="Open paper in PDF Reader"
                      >
                        <FileText size={12} /> Read PDF
                      </Button>
                    )}
                    {p.manualRole && (
                      <button
                        type="button"
                        onClick={() =>
                          unlinkItem.mutate({ projectId: project.id, itemId: p.item.id })
                        }
                        title="Remove manual link"
                        className="rounded p-1.5 text-muted hover:bg-sunken hover:text-danger"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
