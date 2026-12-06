import clsx from "clsx";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  GitBranch,
  KeyRound,
  Loader2,
  Pencil,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/toast";
import { Button, Field, Input } from "@/components/ui";
import { api, errorMessage } from "@/lib/ipc";
import type { GitRemoteStatus, GitSyncResult } from "@/lib/types";

interface Props {
  projectId: number;
  projectTitle: string;
  onSynced?: () => void;
}

export function GitRemotePanel({ projectId, projectTitle, onSynced }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<GitRemoteStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editingRemote, setEditingRemote] = useState(false);
  const [remoteUrl, setRemoteUrl] = useState("");
  const [branch, setBranch] = useState("main");
  const [savingRemote, setSavingRemote] = useState(false);

  // Session-only HTTPS Personal Access Token — kept strictly in React state, never saved to disk.
  const [token, setToken] = useState("");
  const [commitMessage, setCommitMessage] = useState("");
  const [syncing, setSyncing] = useState<"push" | "pull" | null>(null);
  const [syncResult, setSyncResult] = useState<GitSyncResult | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const s = await api.getGitRemoteStatus(projectId);
      setStatus(s);
      setRemoteUrl(s.remoteUrl ?? "");
      setBranch(s.branch || "main");
      if (!s.remoteUrl) {
        setEditingRemote(true);
      }
    } catch (e) {
      setLoadError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    setSyncResult(null);
    setCommitMessage("");
    setEditingRemote(false);
    loadStatus();
  }, [loadStatus]);

  const handleSaveRemote = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = remoteUrl.trim();
    if (!trimmedUrl) {
      toast.error("Enter a Git remote URL");
      return;
    }
    const targetBranch = branch.trim() || "main";
    setSavingRemote(true);
    setSyncResult(null);
    try {
      const updated = await api.setGitRemote(projectId, trimmedUrl, targetBranch);
      setStatus(updated);
      setRemoteUrl(updated.remoteUrl ?? trimmedUrl);
      setBranch(updated.branch || targetBranch);
      setEditingRemote(false);
      toast.success("Git remote saved");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSavingRemote(false);
    }
  };

  const handlePush = async () => {
    const msg = commitMessage.trim() || `Update ${projectTitle}`;
    setSyncing("push");
    setSyncResult(null);
    try {
      const res = await api.gitPushRemote(projectId, msg, token.trim() || null);
      setSyncResult(res);
      if (res.ok) {
        setCommitMessage("");
        toast.success("Pushed to remote");
        onSynced?.();
      } else {
        toast.error(res.summary || "Push failed");
      }
      await loadStatus();
    } catch (e) {
      const msgErr = errorMessage(e);
      setSyncResult({ ok: false, summary: msgErr, conflicts: [] });
      toast.error(msgErr);
    } finally {
      setSyncing(null);
    }
  };

  const handlePull = async () => {
    setSyncing("pull");
    setSyncResult(null);
    try {
      const res = await api.gitPullRemote(projectId, token.trim() || null);
      setSyncResult(res);
      if (res.ok) {
        toast.success("Pulled from remote");
        onSynced?.();
      } else if (res.conflicts.length > 0) {
        toast.error(`Pull completed with ${res.conflicts.length} merge conflict(s)`);
        onSynced?.();
      } else {
        toast.error(res.summary || "Pull failed");
      }
      await loadStatus();
    } catch (e) {
      const msgErr = errorMessage(e);
      setSyncResult({ ok: false, summary: msgErr, conflicts: [] });
      toast.error(msgErr);
    } finally {
      setSyncing(null);
    }
  };

  const isConfigured = Boolean(status?.gitAvailable && status?.remoteUrl);

  return (
    <div className="rounded-lg border border-line bg-panel">
      {/* Collapsible Header */}
      <div className="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          aria-expanded={expanded}
        >
          {expanded ? (
            <ChevronDown size={14} className="shrink-0 text-muted" />
          ) : (
            <ChevronRight size={14} className="shrink-0 text-muted" />
          )}
          {status && !status.gitAvailable ? (
            <CloudOff size={14} className="shrink-0 text-muted" />
          ) : (
            <Cloud size={14} className={clsx("shrink-0", isConfigured ? "text-accent" : "text-muted")} />
          )}
          <span className="truncate text-[12.5px] font-semibold text-ink">Git Remote Sync</span>

          {!loading && status && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {!status.gitAvailable ? (
                <span className="rounded bg-sunken px-1.5 py-0.5 text-muted">Offline</span>
              ) : !status.remoteUrl ? (
                <span className="rounded bg-sunken px-1.5 py-0.5 text-muted">Not configured</span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-0.5 rounded bg-sunken px-1.5 py-0.5 font-mono text-ink">
                    <GitBranch size={10} className="text-muted" />
                    {status.branch}
                  </span>
                  {status.dirtyFiles > 0 && (
                    <span className="rounded bg-warn/15 px-1.5 py-0.5 font-medium text-warn tabular-nums">
                      {status.dirtyFiles} changed
                    </span>
                  )}
                  {(status.ahead > 0 || status.behind > 0) && (
                    <span className="inline-flex items-center gap-1 rounded bg-accent/10 px-1.5 py-0.5 font-mono text-accent tabular-nums">
                      {status.ahead > 0 && (
                        <span className="inline-flex items-center">
                          <ArrowUp size={10} />
                          {status.ahead}
                        </span>
                      )}
                      {status.behind > 0 && (
                        <span className="inline-flex items-center">
                          <ArrowDown size={10} />
                          {status.behind}
                        </span>
                      )}
                    </span>
                  )}
                </>
              )}
            </div>
          )}
        </button>

        <Button
          size="sm"
          variant="ghost"
          onClick={loadStatus}
          disabled={loading || syncing !== null}
          title="Refresh Git remote status"
          aria-label="Refresh Git remote status"
        >
          <RefreshCw size={12} className={loading ? "animate-spin" : undefined} />
        </Button>
      </div>

      {/* Expanded Content */}
      {expanded && (
        <div className="space-y-3 border-t border-line p-3 text-[12.5px]">
          {loading && !status ? (
            <div className="flex items-center gap-2 py-2 text-muted">
              <Loader2 size={14} className="animate-spin" />
              Checking Git remote status…
            </div>
          ) : loadError ? (
            <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-[12px] text-danger">
              {loadError}
            </div>
          ) : status && !status.gitAvailable ? (
            <div className="flex items-start gap-2.5 rounded-md border border-line bg-sunken/60 p-3 text-[12px]">
              <CloudOff size={15} className="mt-0.5 shrink-0 text-muted" />
              <div className="space-y-1">
                <div className="font-medium text-ink">System Git not installed</div>
                <p className="text-muted">
                  Syncing with GitHub, GitLab, or Overleaf Git requires the system{" "}
                  <code className="rounded bg-panel px-1 font-mono text-[11px] text-ink">git</code>{" "}
                  command on your PATH. Your local snapshots continue working completely offline
                  without installing Git.
                </p>
              </div>
            </div>
          ) : status ? (
            <>
              {/* Remote Configuration Form or Summary */}
              {!isConfigured || editingRemote ? (
                <form
                  onSubmit={handleSaveRemote}
                  className="space-y-2.5 rounded-md border border-line bg-sunken/40 p-3"
                >
                  <div className="text-[11.5px] font-medium text-muted">
                    Connect to GitHub, GitLab, or Overleaf Git
                  </div>
                  <Field
                    label="Remote URL"
                    hint="HTTPS or SSH URL, e.g. https://git.overleaf.com/… or git@github.com:user/paper.git"
                  >
                    <Input
                      value={remoteUrl}
                      onChange={(e) => setRemoteUrl(e.target.value)}
                      placeholder="https://github.com/you/paper.git"
                      disabled={savingRemote}
                    />
                  </Field>
                  <div className="flex flex-wrap items-end gap-2">
                    <Field label="Branch" className="w-36">
                      <Input
                        value={branch}
                        onChange={(e) => setBranch(e.target.value)}
                        placeholder="main"
                        disabled={savingRemote}
                      />
                    </Field>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="submit"
                        size="sm"
                        variant="primary"
                        disabled={savingRemote || !remoteUrl.trim()}
                      >
                        {savingRemote && <Loader2 size={12} className="animate-spin" />}
                        Save Remote
                      </Button>
                      {isConfigured && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setRemoteUrl(status.remoteUrl ?? "");
                            setBranch(status.branch || "main");
                            setEditingRemote(false);
                          }}
                        >
                          Cancel
                        </Button>
                      )}
                    </div>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-sunken/40 px-3 py-2 text-[12px]">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-[11.5px] text-ink" title={status.remoteUrl ?? ""}>
                      {status.remoteUrl}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <GitBranch size={11} />
                        {status.branch}
                      </span>
                      <span className="tabular-nums">
                        {status.dirtyFiles} dirty file{status.dirtyFiles === 1 ? "" : "s"}
                      </span>
                      <span className="tabular-nums">
                        ↑{status.ahead} ahead · ↓{status.behind} behind
                      </span>
                    </div>
                    {status.lastCommit && (
                      <div
                        className="mt-0.5 truncate text-[11px] text-muted"
                        title={status.lastCommit}
                      >
                        Last commit: <span className="text-ink">{status.lastCommit}</span>
                      </div>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setEditingRemote(true)}
                    title="Change remote URL or branch"
                  >
                    <Pencil size={12} />
                    Edit
                  </Button>
                </div>
              )}

              {/* Sync Controls (once configured) */}
              {isConfigured && (
                <div className="space-y-2.5">
                  <Field
                    label="HTTPS Personal Access Token (optional, session-only)"
                    hint="Leave blank to use SSH keys or system Git Credential Manager. Never saved to disk."
                  >
                    <div className="relative">
                      <KeyRound
                        size={13}
                        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
                      />
                      <Input
                        type="password"
                        autoComplete="off"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        placeholder="ghp_… or Overleaf Git token"
                        className="pl-8"
                        disabled={syncing !== null}
                      />
                    </div>
                  </Field>

                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={commitMessage}
                      onChange={(e) => setCommitMessage(e.target.value)}
                      placeholder={`Commit message (default: Update ${projectTitle})`}
                      aria-label="Commit message"
                      className="min-w-44 flex-1"
                      disabled={syncing !== null}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey && syncing === null) {
                          e.preventDefault();
                          handlePush();
                        }
                      }}
                    />
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={handlePush}
                      disabled={syncing !== null}
                    >
                      {syncing === "push" ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <ArrowUp size={13} />
                      )}
                      Push
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={handlePull}
                      disabled={syncing !== null}
                    >
                      {syncing === "pull" ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <ArrowDown size={13} />
                      )}
                      Pull
                    </Button>
                  </div>
                </div>
              )}

              {/* Sync Result Banner */}
              {syncResult && (
                <div
                  className={clsx(
                    "rounded-md border px-3 py-2.5 text-[12px]",
                    syncResult.ok
                      ? "border-ok/35 bg-ok/5 text-ink"
                      : syncResult.conflicts.length > 0
                        ? "border-warn/40 bg-warn/5 text-ink"
                        : "border-danger/35 bg-danger/5 text-danger",
                  )}
                >
                  <div className="flex items-start gap-2">
                    {syncResult.ok ? (
                      <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-ok" />
                    ) : (
                      <AlertTriangle
                        size={14}
                        className={clsx(
                          "mt-0.5 shrink-0",
                          syncResult.conflicts.length > 0 ? "text-warn" : "text-danger",
                        )}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="whitespace-pre-wrap break-words font-medium">
                        {syncResult.summary || (syncResult.ok ? "Sync complete" : "Sync failed")}
                      </div>
                      {syncResult.conflicts.length > 0 && (
                        <div className="mt-2">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-warn">
                            Merge Conflicts ({syncResult.conflicts.length})
                          </div>
                          <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-ink">
                            {syncResult.conflicts.map((file) => (
                              <li key={file} className="rounded bg-panel px-2 py-0.5">
                                {file}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
