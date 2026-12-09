import clsx from "clsx";
import { useQueryClient } from "@tanstack/react-query";
import { FileText, Github, Loader2, Lock, PenLine, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Dialog, EmptyState, Field, Input } from "@/components/ui";
import { AiScoreBadge } from "@/components/AiDetectorPanel";
import { toast } from "@/components/toast";
import { GitHubSignInModal } from "@/features/collab/GitHubSignInModal";
import { ImportFromGitHubModal } from "@/features/collab/ImportFromGitHubModal";
import { SharedWithMeBanner } from "@/features/collab/SharedWithMeBanner";
import { api, errorMessage } from "@/lib/ipc";
import { relativeDate } from "@/lib/format";
import { keys, useProjects, useTemplates } from "@/lib/queries";
import { STAGE_LABEL } from "@/features/tracker/stages";

// Moved to the tracker feature; re-exported so existing imports keep working.
export { STAGE_LABEL };

export function ProjectsPage() {
  const { data: projects = [], isLoading } = useProjects();
  const [creating, setCreating] = useState(false);
  const [importingGh, setImportingGh] = useState(false);
  const [signingInGh, setSigningInGh] = useState(false);
  const [authRefreshKey, setAuthRefreshKey] = useState(0);
  const navigate = useNavigate();
  const qc = useQueryClient();

  async function remove(id: number, title: string) {
    if (!window.confirm(`Remove "${title}"? Its folder is moved to projects/.trash in your library.`)) return;
    try {
      await api.deleteProject(id);
      qc.invalidateQueries({ queryKey: keys.projects });
      qc.invalidateQueries({ queryKey: keys.trackerCards });
      qc.invalidateQueries({ queryKey: keys.itemsUsage });
      qc.invalidateQueries({ queryKey: keys.library });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-8 py-8">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="font-serif text-2xl font-semibold">Writing</h1>
            <p className="mt-1 text-[13px] text-muted">
              LaTeX papers with a live PDF preview, built from your library.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => setImportingGh(true)}>
              <Github size={14} /> Import from GitHub
            </Button>
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus size={14} /> New paper
            </Button>
          </div>
        </div>

        <SharedWithMeBanner
          authRefreshKey={authRefreshKey}
          onOpenImportModal={() => setImportingGh(true)}
          onOpenSignInModal={() => setSigningInGh(true)}
          onImported={(res) => {
            qc.invalidateQueries({ queryKey: keys.projects });
            qc.invalidateQueries({ queryKey: ["items"] });
            navigate(`/write/${res.project.id}`);
          }}
        />

        {!isLoading && projects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line py-16">
            <EmptyState icon={<PenLine size={32} />} title="Start your first paper">
              Pick a template (IEEE, ACM, Springer, Elsevier…). Citations come straight from your
              library, and the bibliography is generated for you.
              <div className="mt-4">
                <Button variant="primary" onClick={() => setCreating(true)}>
                  <Plus size={14} /> New paper
                </Button>
              </div>
            </EmptyState>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
            {projects.map((p) => (
              <div
                key={p.id}
                onClick={() => navigate(`/write/${p.id}`)}
                className="group relative cursor-default rounded-xl border border-line bg-panel p-4 transition hover:border-accent hover:shadow-sm"
              >
                <div className="mb-3 flex h-24 items-center justify-center rounded-lg bg-sunken text-muted">
                  <FileText size={28} />
                </div>
                <div className="truncate font-serif text-[15px] font-semibold" title={p.title}>
                  {p.title}
                </div>
                <div className="mt-1 flex items-center gap-2 text-[12px] text-muted">
                  <span className="rounded bg-accent-soft px-1.5 py-0.5 text-accent">
                    {STAGE_LABEL[p.stage] ?? p.stage}
                  </span>
                  {p.githubOwner && p.githubRepo && (
                    <span
                      title={`Linked to GitHub: ${p.githubOwner}/${p.githubRepo}`}
                      className="inline-flex items-center gap-1 rounded bg-sunken px-1.5 py-0.5 text-[11px] text-ink/80"
                    >
                      {p.githubPrivate !== false ? <Lock size={10} /> : <Github size={10} />}
                      GitHub
                    </span>
                  )}
                  {p.venue && <span className="truncate">{p.venue}</span>}
                </div>
                <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-muted">
                  <span>Created {relativeDate(p.createdAt)}</span>
                  <AiScoreBadge
                    score={p.aiScore}
                    compact
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/write/${p.id}?ai=1`);
                    }}
                  />
                </div>
                <button
                  className="absolute right-3 top-3 hidden rounded-md bg-panel/90 p-1 text-muted hover:text-danger group-hover:block"
                  onClick={(e) => {
                    e.stopPropagation();
                    remove(p.id, p.title);
                  }}
                  aria-label={`Remove ${p.title}`}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      <NewProjectDialog open={creating} onClose={() => setCreating(false)} />
      <ImportFromGitHubModal
        open={importingGh}
        onClose={() => setImportingGh(false)}
        onImported={(res) => {
          setImportingGh(false);
          qc.invalidateQueries({ queryKey: keys.projects });
          qc.invalidateQueries({ queryKey: ["items"] });
          navigate(`/write/${res.project.id}`);
        }}
      />
      <GitHubSignInModal
        open={signingInGh}
        onClose={() => setSigningInGh(false)}
        onSignedIn={() => setAuthRefreshKey((k) => k + 1)}
      />
    </div>
  );
}

function NewProjectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: templates = [] } = useTemplates();
  const [title, setTitle] = useState("");
  const [venue, setVenue] = useState("");
  const [template, setTemplate] = useState("article");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();

  async function create() {
    setBusy(true);
    try {
      const p = await api.createProject(title, template, venue);
      qc.invalidateQueries({ queryKey: keys.projects });
      onClose();
      setTitle("");
      setVenue("");
      navigate(`/write/${p.id}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New paper"
      width={620}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={create} disabled={busy || !title.trim()}>
            {busy && <Loader2 size={14} className="animate-spin" />} Create
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Title" className="col-span-2">
          <Input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && title.trim() && create()}
            placeholder="e.g. Efficient Attention for Long Documents"
          />
        </Field>
        <Field label="Target venue (optional)" className="col-span-2">
          <Input value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="e.g. NeurIPS 2027" />
        </Field>
      </div>
      <div className="mb-2 mt-4 text-[11px] font-medium uppercase tracking-wide text-muted">Template</div>
      <div className="grid grid-cols-3 gap-2">
        {templates.map((t) => (
          <button
            key={t.id}
            onClick={() => setTemplate(t.id)}
            className={clsx(
              "rounded-lg border p-3 text-left transition",
              template === t.id ? "border-accent bg-accent-soft" : "border-line hover:border-muted",
            )}
          >
            <div className="text-[13px] font-semibold">{t.name}</div>
            <div className="mt-0.5 text-[11px] leading-snug text-muted">{t.description}</div>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
