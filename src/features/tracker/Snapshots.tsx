import clsx from "clsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  ChevronDown,
  ChevronRight,
  Cloud,
  FileDiff,
  GitCompare,
  Loader2,
  RefreshCw,
  RotateCcw,
  Users,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Button, Dialog, EmptyState, Input, Select } from "@/components/ui";
import { toast } from "@/components/toast";
import {
  formatShortRelative,
  initialsFor,
  mergeHistory,
  type HistoryFilter,
  type UnifiedHistoryItem,
} from "@/features/collab/historyTypes";
import { SharePaperModal } from "@/features/collab/SharePaperModal";
import {
  formatSnapshotToast,
  syncSnapshotToGitHubIfConnected,
} from "@/features/collab/githubAutoSync";
import { api, errorMessage } from "@/lib/ipc";
import { keys, useRestoreSnapshot, useSnapshotDiff, useSnapshotNow, useSnapshots } from "@/lib/queries";
import type { Project } from "@/lib/types";
import { formatTimestamp } from "./dates";
import { DiffViewer } from "./DiffViewer";
import { GitRemotePanel } from "./GitRemotePanel";

const RevisionDiffDialog = lazy(() =>
  import("./RevisionDiffDialog").then((m) => ({ default: m.RevisionDiffDialog })),
);

const CURRENT = "__current__";

export function Snapshots({ project }: { project: Project }) {
  const qc = useQueryClient();
  const { data: snapshots = [], isLoading: loadingLocal } = useSnapshots(project.id);
  const hasGitHub = Boolean(project.githubOwner && project.githubRepo);

  const {
    data: githubCommits = [],
    isLoading: loadingGh,
    isFetching: fetchingGh,
    refetch: refetchGh,
  } = useQuery({
    queryKey: ["githubCommits", project.id, project.githubOwner, project.githubRepo, project.githubLastSha],
    queryFn: () => api.githubListCommits(project.id),
    enabled: hasGitHub,
    retry: false,
  });

  const snap = useSnapshotNow(project.id);
  const restoreLocal = useRestoreSnapshot(project.id);
  const [restoringGh, setRestoringGh] = useState(false);
  const [syncingGh, setSyncingGh] = useState(false);

  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [message, setMessage] = useState("");
  const [fromKey, setFromKey] = useState<string | null>(null);
  const [toKey, setToKey] = useState<string>(CURRENT);
  const [confirming, setConfirming] = useState<UnifiedHistoryItem | null>(null);
  const [diffPdfOpen, setDiffPdfOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [showAdvancedGit, setShowAdvancedGit] = useState(false);

  const timeline = useMemo(
    () => mergeHistory(snapshots, hasGitHub ? githubCommits : [], filter),
    [snapshots, githubCommits, hasGitHub, filter],
  );

  // Default selection: newest item in timeline compared with current working files.
  useEffect(() => {
    if (!timeline.length) {
      setFromKey(null);
      return;
    }
    if (!fromKey || !timeline.some((t) => t.key === fromKey)) {
      setFromKey(timeline[0].key);
      setToKey(CURRENT);
    }
  }, [timeline, fromKey]);

  const fromItem = useMemo(
    () => timeline.find((t) => t.key === fromKey) ?? null,
    [timeline, fromKey],
  );

  // Only offer newer items from the same source (or Current files) in the "Compare with" dropdown.
  const newerSameSource = useMemo(() => {
    if (!fromItem) return [];
    const same = timeline.filter((t) => t.source === fromItem.source);
    const idx = same.findIndex((t) => t.key === fromItem.key);
    return idx > 0 ? same.slice(0, idx) : [];
  }, [timeline, fromItem]);

  useEffect(() => {
    if (toKey !== CURRENT && !newerSameSource.some((t) => t.key === toKey)) {
      setToKey(CURRENT);
    }
  }, [toKey, newerSameSource]);

  const toItem = useMemo(
    () => (toKey === CURRENT ? null : newerSameSource.find((t) => t.key === toKey) ?? null),
    [toKey, newerSameSource],
  );

  // Local snapshot diff query
  const localDiff = useSnapshotDiff(
    project.id,
    fromItem?.source === "local" ? fromItem.id : null,
    toItem?.source === "local" ? toItem.id : null,
  );

  // GitHub commit diff query
  const ghDiff = useQuery({
    queryKey: [
      "githubDiff",
      project.id,
      fromItem?.source === "github" ? fromItem.id : null,
      toItem?.source === "github" ? toItem.id : null,
    ],
    queryFn: () =>
      api.githubDiffCommits(
        project.id,
        fromItem!.id,
        toItem ? toItem.id : null,
      ),
    enabled: fromItem?.source === "github",
  });

  const activeDiff = fromItem?.source === "github" ? ghDiff : localDiff;

  const takeSnapshot = async () => {
    const msg = message.trim() || "Manual snapshot";
    try {
      const s = await snap.mutateAsync(msg);
      setMessage("");
      setFromKey(`local:${s.id}`);
      setToKey(CURRENT);

      if (hasGitHub) {
        setSyncingGh(true);
        try {
          const outcome = await syncSnapshotToGitHubIfConnected(project, msg);
          qc.invalidateQueries({ queryKey: keys.project(project.id) });
          qc.invalidateQueries({ queryKey: keys.projects });
          qc.invalidateQueries({ queryKey: keys.projectFiles(project.id) });
          qc.invalidateQueries({ queryKey: keys.snapshots(project.id) });
          void refetchGh();
          const notice = formatSnapshotToast(s.shortId, outcome);
          if (notice.kind === "success") toast.success(notice.text);
          else toast.info(notice.text);
          if (outcome.kind === "conflict") setShareOpen(true);
        } finally {
          setSyncingGh(false);
        }
      } else {
        toast.success(`Snapshot ${s.shortId} saved`);
      }
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const syncNow = async () => {
    if (!hasGitHub || syncingGh) return;
    setSyncingGh(true);
    try {
      const outcome = await syncSnapshotToGitHubIfConnected(project, "Sync paper updates");
      qc.invalidateQueries({ queryKey: keys.project(project.id) });
      qc.invalidateQueries({ queryKey: keys.projects });
      qc.invalidateQueries({ queryKey: keys.projectFiles(project.id) });
      qc.invalidateQueries({ queryKey: keys.snapshots(project.id) });
      void refetchGh();
      if (outcome.kind === "synced") {
        toast.success(
          outcome.status === "up_to_date"
            ? "Already up to date with GitHub"
            : outcome.summary || "Synced with GitHub",
        );
      } else if (outcome.kind === "conflict") {
        toast.info("A co-author edited the same lines — choose which version to keep.");
        setShareOpen(true);
      } else if (outcome.kind === "offline") {
        toast.info("Couldn't reach GitHub right now — your local files are safe.");
      } else {
        setShareOpen(true);
      }
    } finally {
      setSyncingGh(false);
    }
  };

  const doRestore = async (item: UnifiedHistoryItem) => {
    if (item.source === "local") {
      restoreLocal.mutate(item.id, {
        onSuccess: (r) => {
          setConfirming(null);
          setFromKey(`local:${r.id}`);
          setToKey(CURRENT);
          toast.success(
            `Restored ${item.shortId}. A safety backup of your previous files was saved first.`,
          );
        },
        onError: (e) => toast.error(errorMessage(e)),
      });
      return;
    }

    setRestoringGh(true);
    try {
      const r = await api.githubRestoreCommit(project.id, item.id);
      setConfirming(null);
      qc.invalidateQueries({ queryKey: keys.snapshots(project.id) });
      qc.invalidateQueries({ queryKey: keys.projectFiles(project.id) });
      setFromKey(`local:${r.id}`);
      setToKey(CURRENT);
      toast.success(
        `Restored ${item.authorName}'s version (${item.shortId}). Your previous files were backed up first.`,
      );
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setRestoringGh(false);
    }
  };

  const isLoadingList = loadingLocal || (hasGitHub && loadingGh && timeline.length === 0);

  return (
    <div className="flex h-full">
      <aside className="flex w-84 shrink-0 flex-col border-r border-line bg-sunken/60">
        {/* Local quick snapshot form */}
        <form
          className="flex shrink-0 gap-2 border-b border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void takeSnapshot();
          }}
        >
          <Input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={
              hasGitHub ? "What did you change? (saves & syncs)" : "Label this version (optional)"
            }
            aria-label="Snapshot message"
            className="h-7 text-[12px]"
          />
          <Button
            size="sm"
            variant="primary"
            type="submit"
            disabled={snap.isPending || syncingGh}
            title={
              hasGitHub
                ? "Save a snapshot and automatically sync it to GitHub (↵)"
                : "Save a local snapshot now (↵)"
            }
            className="shrink-0"
          >
            {snap.isPending || syncingGh ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Camera size={13} />
            )}
            {hasGitHub ? "Save & Sync" : "Save"}
          </Button>
        </form>

        {/* Collaboration status + Unified Filter bar */}
        <div className="shrink-0 space-y-2 border-b border-line px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex min-w-0 items-center gap-1.5 rounded-md bg-panel px-2 py-1 text-[11.5px] font-medium text-ink shadow-sm ring-1 ring-line hover:ring-accent"
            >
              <Users size={12} className={hasGitHub ? "text-ok" : "text-accent"} />
              <span className="truncate">
                {hasGitHub
                  ? `${project.githubOwner}/${project.githubRepo}`
                  : "Share on GitHub…"}
              </span>
            </button>
            {hasGitHub && (
              <button
                type="button"
                onClick={() => void refetchGh()}
                disabled={fetchingGh}
                title="Refresh co-author history from GitHub"
                className="rounded p-1 text-muted hover:bg-panel hover:text-ink"
              >
                <RefreshCw size={12} className={fetchingGh ? "animate-spin" : undefined} />
              </button>
            )}
          </div>

          {hasGitHub && (
            <div className="flex gap-1 rounded-lg bg-panel/70 p-0.5 text-[11px]">
              {(
                [
                  ["all", "All"],
                  ["github", `Co-authors (${githubCommits.length})`],
                  ["local", `Local (${snapshots.length})`],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilter(k)}
                  className={clsx(
                    "flex-1 rounded-md py-1 font-medium transition",
                    filter === k
                      ? "bg-sunken text-ink shadow-sm"
                      : "text-muted hover:text-ink",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Unified Version Timeline */}
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {!isLoadingList && timeline.length === 0 && (
            <div className="px-3 py-8 text-center text-[12px] text-muted">
              No saved versions yet. Save a local version above, or publish to GitHub to track co-author edits here.
            </div>
          )}
          {timeline.map((item) => {
            const selected = item.key === fromKey;
            const isTo = item.key === toKey;
            return (
              <div
                key={item.key}
                role="button"
                tabIndex={0}
                aria-pressed={selected}
                onClick={() => {
                  setFromKey(item.key);
                  setToKey(CURRENT);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setFromKey(item.key);
                    setToKey(CURRENT);
                  }
                }}
                className={clsx(
                  "group mb-1 cursor-default rounded-lg px-2.5 py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  selected
                    ? "bg-panel shadow-sm ring-1 ring-accent/40"
                    : isTo
                      ? "bg-accent-soft/50"
                      : "hover:bg-panel/60",
                )}
              >
                <div className="flex items-start gap-2">
                  {/* Author avatar or source badge */}
                  {item.source === "github" ? (
                    item.authorAvatarUrl ? (
                      <img
                        src={item.authorAvatarUrl}
                        alt={item.authorName}
                        className="mt-0.5 h-6 w-6 shrink-0 rounded-full border border-line"
                      />
                    ) : (
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[10px] font-semibold text-accent">
                        {initialsFor(item.authorName)}
                      </span>
                    )
                  ) : (
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sunken text-muted">
                      <Camera size={12} />
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-medium text-ink" title={item.title}>
                      {item.title}
                    </div>
                    {item.note && (
                      <div className="mt-0.5 line-clamp-2 text-[11.5px] text-muted">{item.note}</div>
                    )}
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted">
                      <span className="inline-flex items-center gap-1 font-medium text-ink/80">
                        {item.source === "github" && <Cloud size={10} className="text-accent" />}
                        {item.authorName}
                      </span>
                      <span>·</span>
                      <time dateTime={item.at} title={formatTimestamp(item.at)}>
                        {formatShortRelative(item.at)}
                      </time>
                      <span className="font-mono opacity-75">{item.shortId}</span>
                      {selected && (
                        <span className="rounded bg-accent-soft px-1 text-accent">from</span>
                      )}
                      {isTo && <span className="rounded bg-accent-soft px-1 text-accent">to</span>}
                    </div>
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirming(item);
                    }}
                    className="rounded p-1 text-muted opacity-0 hover:bg-sunken hover:text-ink focus:opacity-100 group-hover:opacity-100"
                    title="Restore this version"
                    aria-label={`Restore version ${item.shortId}`}
                  >
                    <RotateCcw size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom sync footer: hide Custom Git URL when already linked to GitHub */}
        <div className="shrink-0 border-t border-line px-2.5 py-2">
          {hasGitHub ? (
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
              <span
                className="inline-flex min-w-0 items-center gap-1.5"
                title={`Every snapshot automatically syncs to ${project.githubOwner}/${project.githubRepo}`}
              >
                <Cloud size={12} className="shrink-0 text-ok" />
                <span className="truncate">Auto-syncs to GitHub</span>
              </span>
              <button
                type="button"
                onClick={() => void syncNow()}
                disabled={syncingGh}
                className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-ink hover:bg-panel disabled:opacity-50"
              >
                <RefreshCw size={11} className={syncingGh ? "animate-spin" : undefined} />
                {syncingGh ? "Syncing…" : "Sync now"}
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setShowAdvancedGit((v) => !v)}
                className="flex w-full items-center gap-1 text-[11px] text-muted hover:text-ink"
              >
                {showAdvancedGit ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                <span>Advanced: Custom Git URL (Overleaf / GitLab)</span>
              </button>
              {showAdvancedGit && (
                <div className="mt-2">
                  <GitRemotePanel projectId={project.id} projectTitle={project.title} />
                </div>
              )}
            </>
          )}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        {fromItem ? (
          <>
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-4 py-2 text-[12px]">
              <GitCompare size={14} className="text-muted" />
              <span className="text-muted">Comparing</span>
              <span className="max-w-52 truncate font-medium" title={fromItem.title}>
                {fromItem.authorName}: {fromItem.title}
              </span>
              <span className="font-mono text-muted">{fromItem.shortId}</span>
              <span className="text-muted">with</span>
              <Select
                value={toKey}
                onChange={(e) => setToKey(e.target.value)}
                className="h-7 w-60 text-[12px]"
                aria-label="Compare with"
              >
                <option value={CURRENT}>Current files</option>
                {newerSameSource.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.shortId} · {s.authorName}: {s.title}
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
              <Button size="sm" onClick={() => setConfirming(fromItem)}>
                <RotateCcw size={13} /> Restore {fromItem.shortId}
              </Button>
            </div>
            <div className="min-h-0 flex-1">
              {activeDiff.isLoading ? (
                <div className="flex h-full items-center justify-center text-muted">
                  <Loader2 size={16} className="animate-spin" />
                </div>
              ) : activeDiff.error ? (
                <EmptyState icon={<GitCompare size={28} />} title="Couldn't compare">
                  {errorMessage(activeDiff.error)}
                </EmptyState>
              ) : (
                <DiffViewer files={activeDiff.data ?? []} />
              )}
            </div>
          </>
        ) : (
          <EmptyState icon={<Camera size={28} />} title="Every version & co-author edit in one place">
            Save local checkpoints or publish to a private GitHub repository to track every
            co-author&apos;s changes, compare versions side by side, or generate a marked-up
            red/blue revision PDF.
          </EmptyState>
        )}
      </section>

      <Dialog
        open={!!confirming}
        onClose={() => setConfirming(null)}
        title="Restore this version?"
        width={440}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirming(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              autoFocus
              onClick={() => confirming && void doRestore(confirming)}
              disabled={restoreLocal.isPending || restoringGh}
            >
              {(restoreLocal.isPending || restoringGh) && (
                <Loader2 size={14} className="animate-spin" />
              )}{" "}
              Restore
            </Button>
          </>
        }
      >
        {confirming && (
          <div className="space-y-2 text-[13px]">
            <p>
              Your paper files will be restored to <b>{confirming.title}</b> by{" "}
              <b>{confirming.authorName}</b> (
              <span className="font-mono">{confirming.shortId}</span>,{" "}
              {formatTimestamp(confirming.at)}).
            </p>
            <p className="text-muted">
              Nothing is lost: a safety backup of your current files is saved automatically first,
              so you can always switch back.
            </p>
          </div>
        )}
      </Dialog>

      {diffPdfOpen && (
        <Suspense fallback={null}>
          <RevisionDiffDialog
            open={diffPdfOpen}
            projectId={project.id}
            source={fromItem?.source ?? "local"}
            fromCommit={fromItem?.id ?? null}
            fromLabel={
              fromItem
                ? `${fromItem.authorName} · ${fromItem.shortId} (${fromItem.title})`
                : "Snapshot"
            }
            toCommit={toItem ? toItem.id : null}
            toLabel={
              toItem
                ? `${toItem.authorName} · ${toItem.shortId} (${toItem.title})`
                : "Current files"
            }
            onClose={() => setDiffPdfOpen(false)}
          />
        </Suspense>
      )}

      <SharePaperModal
        open={shareOpen}
        project={project}
        onClose={() => setShareOpen(false)}
        onProjectUpdated={() => {
          qc.invalidateQueries({ queryKey: keys.project(project.id) });
          qc.invalidateQueries({ queryKey: keys.projects });
          qc.invalidateQueries({ queryKey: keys.snapshots(project.id) });
          void refetchGh();
        }}
      />
    </div>
  );
}
