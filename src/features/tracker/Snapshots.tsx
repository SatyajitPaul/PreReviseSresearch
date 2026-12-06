import clsx from "clsx";
import { Camera, FileDiff, GitCompare, Loader2, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button, Dialog, EmptyState, Input, Select } from "@/components/ui";
import { toast } from "@/components/toast";
import { errorMessage } from "@/lib/ipc";
import { useRestoreSnapshot, useSnapshotDiff, useSnapshotNow, useSnapshots } from "@/lib/queries";
import type { Project, Snapshot } from "@/lib/types";
import { formatTimestamp } from "./dates";
import { DiffViewer } from "./DiffViewer";
import { GitRemotePanel } from "./GitRemotePanel";
import { RevisionDiffDialog } from "./RevisionDiffDialog";

const CURRENT = "__current__";

export function Snapshots({ project }: { project: Project }) {
  const { data: snapshots = [], isLoading } = useSnapshots(project.id);
  const snap = useSnapshotNow(project.id);
  const restore = useRestoreSnapshot(project.id);
  const [message, setMessage] = useState("");
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string>(CURRENT);
  const [confirming, setConfirming] = useState<Snapshot | null>(null);
  const [diffPdfOpen, setDiffPdfOpen] = useState(false);

  // Default selection: compare the newest snapshot with the current files.
  useEffect(() => {
    if (!snapshots.length) return;
    if (!from || !snapshots.some((s) => s.id === from)) setFrom(snapshots[0].id);
    if (to !== CURRENT && !snapshots.some((s) => s.id === to)) setTo(CURRENT);
  }, [snapshots, from, to]);

  const diff = useSnapshotDiff(project.id, from, to === CURRENT ? null : to);

  const takeSnapshot = () => {
    const msg = message.trim() || "Manual snapshot";
    snap.mutate(msg, {
      onSuccess: (s) => {
        setMessage("");
        setFrom(s.id);
        toast.success(`Snapshot ${s.shortId} saved`);
      },
      onError: (e) => toast.error(errorMessage(e)),
    });
  };

  const doRestore = (s: Snapshot) => {
    restore.mutate(s.id, {
      onSuccess: (r) => {
        setConfirming(null);
        setFrom(r.id);
        setTo(CURRENT);
        toast.success(`Restored ${s.shortId}. Your previous files were saved as a snapshot first`);
      },
      onError: (e) => toast.error(errorMessage(e)),
    });
  };

  const fromSnap = snapshots.find((s) => s.id === from) ?? null;
  // "Compare with" only offers newer snapshots or the current files, so diffs read old → new.
  const fromIndex = snapshots.findIndex((s) => s.id === from);
  const newer = useMemo(() => (fromIndex > 0 ? snapshots.slice(0, fromIndex) : []), [snapshots, fromIndex]);

  return (
    <div className="flex h-full">
      <aside className="flex w-80 shrink-0 flex-col border-r border-line bg-sunken/60">
        <form
          className="flex shrink-0 gap-2 border-b border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            takeSnapshot();
          }}
        >
          <Input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="What changed? (optional)"
            aria-label="Snapshot message"
            className="h-7 text-[12px]"
          />
          <Button size="sm" variant="primary" type="submit" disabled={snap.isPending} title="Snapshot now (↵)">
            {snap.isPending ? <Loader2 size={13} className="animate-spin" /> : <Camera size={13} />} Snapshot
          </Button>
        </form>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {!isLoading && snapshots.length === 0 && (
            <div className="px-3 py-8 text-center text-[12px] text-muted">
              No snapshots yet. One is saved automatically at every stage change, or take one now.
            </div>
          )}
          {snapshots.map((s) => {
            const [title, ...rest] = s.message.split("\n");
            const note = rest.join("\n").trim();
            const selected = s.id === from;
            const isTo = s.id === to;
            return (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                aria-pressed={selected}
                onClick={() => {
                  setFrom(s.id);
                  if (to !== CURRENT && snapshots.findIndex((x) => x.id === to) >= snapshots.indexOf(s)) setTo(CURRENT);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setFrom(s.id);
                  }
                }}
                className={clsx(
                  "group mb-1 cursor-default rounded-lg px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  selected ? "bg-panel shadow-sm" : isTo ? "bg-accent-soft/50" : "hover:bg-panel/60",
                )}
              >
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium" title={s.message}>
                      {title}
                    </div>
                    {note && <div className="mt-0.5 line-clamp-2 text-[12px] text-muted">{note}</div>}
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted">
                      <time dateTime={s.at}>{formatTimestamp(s.at)}</time>
                      <span className="font-mono">{s.shortId}</span>
                      {selected && <span className="rounded bg-accent-soft px-1 text-accent">from</span>}
                      {isTo && <span className="rounded bg-accent-soft px-1 text-accent">to</span>}
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirming(s);
                    }}
                    className="rounded p-1 text-muted opacity-0 hover:bg-sunken hover:text-ink focus:opacity-100 group-hover:opacity-100"
                    title="Restore this snapshot"
                    aria-label={`Restore snapshot ${s.shortId}`}
                  >
                    <RotateCcw size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <div className="shrink-0 border-t border-line p-2.5">
          <GitRemotePanel
            projectId={project.id}
            projectTitle={project.title}
          />
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        {fromSnap ? (
          <>
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-4 py-2 text-[12px]">
              <GitCompare size={14} className="text-muted" />
              <span className="text-muted">Comparing</span>
              <span className="max-w-60 truncate font-medium" title={fromSnap.message}>
                {fromSnap.message.split("\n")[0]}
              </span>
              <span className="font-mono text-muted">{fromSnap.shortId}</span>
              <span className="text-muted">with</span>
              <Select value={to} onChange={(e) => setTo(e.target.value)} className="h-7 w-60 text-[12px]" aria-label="Compare with">
                <option value={CURRENT}>Current files</option>
                {newer.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.shortId} · {s.message.split("\n")[0]}
                  </option>
                ))}
              </Select>
              <div className="flex-1" />
              <Button
                size="sm"
                variant="primary"
                onClick={() => setDiffPdfOpen(true)}
                title="Generate a red/blue marked-up revision PDF (latexdiff) between these two versions"
              >
                <FileDiff size={13} /> Marked-Up PDF
              </Button>
              <Button size="sm" onClick={() => setConfirming(fromSnap)}>
                <RotateCcw size={13} /> Restore {fromSnap.shortId}
              </Button>
            </div>
            <div className="min-h-0 flex-1">
              {diff.isLoading ? (
                <div className="flex h-full items-center justify-center text-muted">
                  <Loader2 size={16} className="animate-spin" />
                </div>
              ) : diff.error ? (
                <EmptyState icon={<GitCompare size={28} />} title="Couldn't compare">
                  {errorMessage(diff.error)}
                </EmptyState>
              ) : (
                <DiffViewer files={diff.data ?? []} />
              )}
            </div>
          </>
        ) : (
          <EmptyState icon={<Camera size={28} />} title="Snapshots keep every version">
            A snapshot records all files of the paper. Compare two of them side by side, or roll
            back when an edit goes wrong. Snapshots are saved in the project folder, so they sync
            with it.
          </EmptyState>
        )}
      </section>

      <Dialog
        open={!!confirming}
        onClose={() => setConfirming(null)}
        title="Restore snapshot?"
        width={440}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirming(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              autoFocus
              onClick={() => confirming && doRestore(confirming)}
              disabled={restore.isPending}
            >
              {restore.isPending && <Loader2 size={14} className="animate-spin" />} Restore
            </Button>
          </>
        }
      >
        {confirming && (
          <div className="space-y-2 text-[13px]">
            <p>
              The project files go back to <b>{confirming.message.split("\n")[0]}</b> (
              <span className="font-mono">{confirming.shortId}</span>, {formatTimestamp(confirming.at)}).
            </p>
            <p className="text-muted">
              Nothing is lost: if your current files differ, a backup snapshot is made first, so
              you can restore them again later. Files created after this snapshot are removed
              from the folder.
            </p>
          </div>
        )}
      </Dialog>
      <RevisionDiffDialog
        open={diffPdfOpen}
        projectId={project.id}
        fromCommit={from}
        fromLabel={
          fromSnap
            ? `${fromSnap.shortId} (${fromSnap.message.split("\n")[0]})`
            : "Snapshot"
        }
        toCommit={to === CURRENT ? null : to}
        toLabel={
          to === CURRENT
            ? "Current files"
            : (() => {
                const s = snapshots.find((x) => x.id === to);
                return s ? `${s.shortId} (${s.message.split("\n")[0]})` : to;
              })()
        }
        onClose={() => setDiffPdfOpen(false)}
      />
    </div>
  );
}
