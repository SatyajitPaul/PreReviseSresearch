import { openUrl } from "@tauri-apps/plugin-opener";
import clsx from "clsx";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Trash2,
  Unlink,
  UploadCloud,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/toast";
import { Button, Dialog, Field, Input } from "@/components/ui";
import { ConflictResolverModal } from "@/features/collab/ConflictResolverModal";
import { GitHubSignInModal } from "@/features/collab/GitHubSignInModal";
import { writeText } from "@/features/library/clipboard";
import { relativeDate } from "@/lib/format";
import { api, errorMessage } from "@/lib/ipc";
import type {
  ConflictResolution,
  GitHubAuthStatus,
  GitHubCollaborator,
  GitHubSyncResult,
  Project,
  SyncConflict,
} from "@/lib/types";

interface Props {
  open: boolean;
  project: Project;
  onClose: () => void;
  onProjectUpdated?: (project: Project) => void;
}

function initialsOf(login: string): string {
  return (login || "?").replace(/^@/, "").slice(0, 2).toUpperCase();
}

function friendlyRole(roleName: string): string {
  const r = roleName.toLowerCase();
  if (r === "admin" || r === "owner") return "Owner";
  if (r === "write" || r === "push" || r === "maintain") return "Can edit";
  if (r === "read" || r === "pull" || r === "triage") return "Can view";
  return roleName || "Co-author";
}

function syncBannerCopy(result: GitHubSyncResult): { title: string; detail: string } {
  switch (result.status) {
    case "up_to_date":
      return {
        title: "Up to date",
        detail: "Everything on your computer already matches the latest version on GitHub.",
      };
    case "pushed": {
      const count = result.filesPushed.length;
      return {
        title: "Sent your edits to GitHub",
        detail:
          count > 0
            ? `Saved ${count} updated file${count === 1 ? "" : "s"} so your co-authors can see your latest work.`
            : "Your latest edits are now backed up on GitHub.",
      };
    }
    case "pulled": {
      const count = result.filesUpdated.length;
      return {
        title: "Downloaded co-author updates",
        detail:
          count > 0
            ? `Updated ${count} file${count === 1 ? "" : "s"} with your co-authors' latest edits.`
            : "Your paper now has the latest edits from GitHub.",
      };
    }
    case "merged":
      return {
        title: "Merged smoothly",
        detail:
          "Your edits and your co-authors' updates were combined cleanly and saved to GitHub.",
      };
    default:
      return {
        title: "Action needed",
        detail: result.summary || "Please choose which version to keep.",
      };
  }
}

function sanitizeRepoSlug(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "my-paper"
  );
}

export function SharePaperModal({ open, project, onClose, onProjectUpdated }: Props) {
  const [currentProject, setCurrentProject] = useState<Project>(project);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [auth, setAuth] = useState<GitHubAuthStatus | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signInOpen, setSignInOpen] = useState(false);

  // Case A: Publish form
  const [repoName, setRepoName] = useState("");
  const [description, setDescription] = useState("");
  const [isPrivate, setIsPrivate] = useState(true);
  const [publishing, setPublishing] = useState(false);

  // Case B: Sync state
  const [updateNote, setUpdateNote] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [lastSyncResult, setLastSyncResult] = useState<GitHubSyncResult | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Conflict resolution modal state
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [pendingSyncNote, setPendingSyncNote] = useState("");
  const [resolvingConflicts, setResolvingConflicts] = useState(false);

  // Case B: Co-authors state
  const [collaborators, setCollaborators] = useState<GitHubCollaborator[]>([]);
  const [loadingCollabs, setLoadingCollabs] = useState(false);
  const [collabsError, setCollabsError] = useState<string | null>(null);
  const [inviteInput, setInviteInput] = useState("");
  const [inviting, setInviting] = useState(false);
  const [removingLogin, setRemovingLogin] = useState<string | null>(null);
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});

  // Disconnect confirmation
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [unlinking, setUnlinking] = useState(false);

  const reqIdRef = useRef(0);
  const collabReqIdRef = useRef(0);

  useEffect(() => {
    setCurrentProject(project);
  }, [project]);

  const isPublished = Boolean(currentProject.githubOwner && currentProject.githubRepo);

  const loadCollaborators = useCallback(async (projectId: number) => {
    const id = ++collabReqIdRef.current;
    setLoadingCollabs(true);
    setCollabsError(null);
    try {
      const list = await api.githubListCollaborators(projectId);
      if (collabReqIdRef.current !== id) return;
      setCollaborators(list);
    } catch (e) {
      if (collabReqIdRef.current !== id) return;
      setCollabsError(errorMessage(e));
    } finally {
      if (collabReqIdRef.current === id) {
        setLoadingCollabs(false);
      }
    }
  }, []);

  const loadAuth = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoadingAuth(true);
    setAuthError(null);
    try {
      const status = await api.githubAuthStatus();
      if (reqIdRef.current !== id) return;
      setAuth(status);
      if (status.signedIn && project.githubOwner && project.githubRepo) {
        loadCollaborators(project.id);
      }
    } catch (e) {
      if (reqIdRef.current !== id) return;
      setAuthError(errorMessage(e));
    } finally {
      if (reqIdRef.current === id) {
        setLoadingAuth(false);
      }
    }
  }, [loadCollaborators, project.githubOwner, project.githubRepo, project.id]);

  useEffect(() => {
    if (!open) {
      setSignInOpen(false);
      setConflicts([]);
      setConfirmUnlink(false);
      return;
    }
    setCurrentProject(project);
    setRepoName(sanitizeRepoSlug(project.slug || project.title));
    setDescription("");
    setIsPrivate(true);
    setUpdateNote("");
    setLastSyncResult(null);
    setSyncError(null);
    setInviteInput("");
    setConfirmUnlink(false);
    setFailedAvatars({});
    loadAuth();
    return () => {
      reqIdRef.current += 1;
      collabReqIdRef.current += 1;
    };
  }, [open, project, loadAuth]);

  const refreshProject = useCallback(async () => {
    try {
      const fresh = await api.getProject(currentProject.id);
      setCurrentProject(fresh);
      onProjectUpdated?.(fresh);
      return fresh;
    } catch {
      return currentProject;
    }
  }, [currentProject, onProjectUpdated]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = repoName.trim();
    if (!cleanedName) {
      toast.error("Please enter a repository name for your paper.");
      return;
    }
    setPublishing(true);
    try {
      const updated = await api.githubPublishProject(
        currentProject.id,
        cleanedName,
        isPrivate,
        description.trim(),
      );
      setCurrentProject(updated);
      onProjectUpdated?.(updated);
      toast.success(
        isPrivate
          ? "Published as a private paper on GitHub!"
          : "Published paper to GitHub!",
      );
      loadCollaborators(updated.id);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setPublishing(false);
    }
  };

  const applySyncOutcome = async (result: GitHubSyncResult, noteUsed: string) => {
    if (result.status === "conflict") {
      setPendingSyncNote(noteUsed);
      setConflicts(result.conflicts);
      return;
    }

    setConflicts([]);
    setLastSyncResult(result);
    setSyncError(null);
    if (result.status === "pushed" || result.status === "merged") {
      setUpdateNote("");
    }
    const copy = syncBannerCopy(result);
    toast.success(copy.title);
    await refreshProject();
  };

  const handleSync = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const note = updateNote.trim();
    setSyncing(true);
    setSyncError(null);
    setLastSyncResult(null);
    try {
      const result = await api.githubSyncProject(currentProject.id, note, [], []);
      await applySyncOutcome(result, note);
    } catch (e) {
      const msg = errorMessage(e);
      setSyncError(msg);
      toast.error(msg);
    } finally {
      setSyncing(false);
    }
  };

  const handleResolveConflicts = async (resolutions: ConflictResolution[]) => {
    setResolvingConflicts(true);
    setSyncError(null);
    try {
      const result = await api.githubSyncProject(
        currentProject.id,
        pendingSyncNote,
        [],
        resolutions,
      );
      await applySyncOutcome(result, pendingSyncNote);
    } catch (e) {
      const msg = errorMessage(e);
      setSyncError(msg);
      toast.error(msg);
    } finally {
      setResolvingConflicts(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = inviteInput.trim();
    if (!target) {
      toast.error("Enter a co-author's GitHub username or profile link.");
      return;
    }
    setInviting(true);
    try {
      const updatedList = await api.githubInviteCollaborator(currentProject.id, target);
      setCollaborators(updatedList);
      setInviteInput("");
      toast.success("Invitation sent! You can also copy the invite link below to share by email.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setInviting(false);
    }
  };

  const handleCopyInviteLink = async () => {
    if (!currentProject.githubOwner || !currentProject.githubRepo) return;
    const url = `https://github.com/${currentProject.githubOwner}/${currentProject.githubRepo}/invitations`;
    try {
      await writeText(url);
      toast.success("Invite link copied — paste it into an email or message for your co-author.");
    } catch (e) {
      toast.error(`Could not copy link: ${errorMessage(e)}`);
    }
  };

  const handleRemoveCollaborator = async (collab: GitHubCollaborator) => {
    setRemovingLogin(collab.login);
    try {
      const updatedList = await api.githubRemoveCollaborator(
        currentProject.id,
        collab.login,
        collab.invitationId,
      );
      setCollaborators(updatedList);
      toast.success(
        collab.pending
          ? `Cancelled invitation for @${collab.login}`
          : `Removed @${collab.login} from this paper`,
      );
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setRemovingLogin(null);
    }
  };

  const handleOpenOnGitHub = async () => {
    if (!currentProject.githubOwner || !currentProject.githubRepo) return;
    try {
      await openUrl(
        `https://github.com/${currentProject.githubOwner}/${currentProject.githubRepo}`,
      );
    } catch (e) {
      toast.error(`Could not open browser: ${errorMessage(e)}`);
    }
  };

  const handleUnlink = async () => {
    setUnlinking(true);
    try {
      const updated = await api.githubUnlinkProject(currentProject.id);
      setCurrentProject(updated);
      onProjectUpdated?.(updated);
      setConfirmUnlink(false);
      setCollaborators([]);
      setLastSyncResult(null);
      setSyncError(null);
      toast.success("Paper disconnected from GitHub — your local files are safe.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUnlinking(false);
    }
  };

  const handleSignedIn = (newStatus: GitHubAuthStatus) => {
    setAuth(newStatus);
    setSignInOpen(false);
    if (newStatus.signedIn && currentProject.githubOwner && currentProject.githubRepo) {
      loadCollaborators(currentProject.id);
    }
  };

  const conflictModalOpen = conflicts.length > 0;
  const repoFullName =
    currentProject.githubOwner && currentProject.githubRepo
      ? `${currentProject.githubOwner}/${currentProject.githubRepo}`
      : "";

  return (
    <>
      <Dialog
        open={open && !signInOpen && !conflictModalOpen}
        onClose={publishing || syncing || unlinking ? () => {} : onClose}
        title="Share & Sync Paper"
        width={600}
        footer={
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={publishing || syncing || unlinking}
          >
            Done
          </Button>
        }
      >
        {loadingAuth ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-muted">
            <Loader2 size={20} className="animate-spin text-accent" />
            <p className="text-[13px]">Checking your GitHub connection…</p>
          </div>
        ) : authError ? (
          <div className="space-y-3">
            <div className="flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger/10 p-3 text-xs text-danger">
              <AlertCircle size={15} className="mt-0.5 shrink-0" />
              <span>{authError}</span>
            </div>
            <Button variant="secondary" onClick={loadAuth}>
              Try Again
            </Button>
          </div>
        ) : !auth?.signedIn ? (
          <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-sunken text-accent">
              <Users size={22} />
            </div>
            <div className="max-w-sm space-y-1">
              <h3 className="text-sm font-semibold text-ink">
                Sign in with GitHub to share this paper
              </h3>
              <p className="text-xs leading-relaxed text-muted">
                Keep a private cloud backup of <span className="font-medium text-ink">{currentProject.title}</span>,
                invite co-authors, and sync everyone&apos;s edits in one click.
              </p>
            </div>
            <Button variant="primary" onClick={() => setSignInOpen(true)} className="mt-1">
              <UserCheck size={14} />
              Sign in with GitHub
            </Button>
          </div>
        ) : !isPublished ? (
          /* Case A: Not published yet */
          <form onSubmit={handlePublish} className="space-y-4">
            <div className="rounded-xl border border-line bg-sunken/40 p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Lock size={15} className="text-accent" />
                <span>Publish as a Private Paper on GitHub</span>
              </div>
              <p className="text-xs leading-relaxed text-muted">
                Your paper is created as a Private repository so only people you invite can see or
                edit it.
              </p>
            </div>

            <Field
              label="Repository name"
              hint={
                auth.user?.login
                  ? `Will be created at github.com/${auth.user.login}/${repoName.trim() || "my-paper"}`
                  : undefined
              }
            >
              <Input
                value={repoName}
                onChange={(e) => setRepoName(e.target.value)}
                placeholder="my-paper"
                disabled={publishing}
              />
            </Field>

            <Field label="Description (optional)">
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Draft manuscript for NeurIPS 2026"
                disabled={publishing}
              />
            </Field>

            <div className="space-y-1.5">
              <span className="block text-[11px] font-medium uppercase tracking-wide text-muted">
                Visibility
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={publishing}
                  onClick={() => setIsPrivate(true)}
                  className={clsx(
                    "flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors",
                    isPrivate
                      ? "border-accent bg-accent-soft/60 text-ink"
                      : "border-line bg-panel text-muted hover:bg-sunken/50",
                  )}
                >
                  <Lock
                    size={15}
                    className={clsx("mt-0.5 shrink-0", isPrivate ? "text-accent" : "text-muted")}
                  />
                  <div>
                    <p className="text-xs font-semibold text-ink">Private (Recommended)</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      Only you and invited co-authors can view or edit.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={publishing}
                  onClick={() => setIsPrivate(false)}
                  className={clsx(
                    "flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors",
                    !isPrivate
                      ? "border-accent bg-accent-soft/60 text-ink"
                      : "border-line bg-panel text-muted hover:bg-sunken/50",
                  )}
                >
                  <Globe
                    size={15}
                    className={clsx("mt-0.5 shrink-0", !isPrivate ? "text-accent" : "text-muted")}
                  />
                  <div>
                    <p className="text-xs font-semibold text-ink">Public</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      Anyone on GitHub can view the paper files.
                    </p>
                  </div>
                </button>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              disabled={publishing || !repoName.trim()}
              className="w-full"
            >
              {publishing ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Publishing paper to GitHub…
                </>
              ) : (
                <>
                  <UploadCloud size={14} />
                  {isPrivate ? "Publish Private Paper" : "Publish Public Paper"}
                </>
              )}
            </Button>
          </form>
        ) : (
          /* Case B: Already published */
          <div className="space-y-4">
            {/* Header strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-sunken/50 px-3.5 py-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  {currentProject.githubPrivate === false ? (
                    <Globe size={14} className="shrink-0 text-muted" />
                  ) : (
                    <Lock size={14} className="shrink-0 text-accent" />
                  )}
                  <span className="truncate font-mono text-xs font-semibold text-ink select-text">
                    {repoFullName}
                  </span>
                  <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-[10px] font-medium text-muted">
                    {currentProject.githubPrivate === false ? "Public" : "Private"}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-muted">
                  <Clock size={11} />
                  {currentProject.githubLastSyncedAt ? (
                    <span title={new Date(currentProject.githubLastSyncedAt).toLocaleString()}>
                      Last synced {relativeDate(currentProject.githubLastSyncedAt)}
                    </span>
                  ) : (
                    <span>Not synced yet</span>
                  )}
                </div>
              </div>

              <Button variant="secondary" size="sm" onClick={handleOpenOnGitHub}>
                <ExternalLink size={12} />
                Open on GitHub
              </Button>
            </div>

            {/* Sync Card */}
            <form
              onSubmit={handleSync}
              className="space-y-3 rounded-xl border border-line bg-panel p-4"
            >
              <div>
                <h3 className="text-xs font-semibold text-ink">Sync Changes</h3>
                <p className="mt-0.5 text-[11px] text-muted">
                  Sends your latest edits to GitHub and downloads any updates from your co-authors.
                </p>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={updateNote}
                  onChange={(e) => setUpdateNote(e.target.value)}
                  placeholder="Summary of your edits, e.g. Revised Section 3"
                  disabled={syncing}
                  className="flex-1"
                />
                <Button type="submit" variant="primary" disabled={syncing}>
                  {syncing ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      Syncing…
                    </>
                  ) : (
                    <>
                      <RefreshCw size={14} />
                      Sync with GitHub
                    </>
                  )}
                </Button>
              </div>

              {lastSyncResult && lastSyncResult.status !== "conflict" && (
                <div className="flex items-start gap-2 rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-xs text-ink">
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-ok" />
                  <div>
                    <p className="font-semibold text-ok">{syncBannerCopy(lastSyncResult).title}</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {syncBannerCopy(lastSyncResult).detail}
                    </p>
                  </div>
                </div>
              )}

              {syncError && (
                <div className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
                  <AlertCircle size={15} className="mt-0.5 shrink-0" />
                  <span>{syncError}</span>
                </div>
              )}
            </form>

            {/* Co-authors Card */}
            <div className="space-y-3 rounded-xl border border-line bg-panel p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Users size={14} className="text-accent" />
                  <h3 className="text-xs font-semibold text-ink">Co-authors</h3>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => loadCollaborators(currentProject.id)}
                  disabled={loadingCollabs}
                  title="Refresh co-authors"
                >
                  <RefreshCw size={12} className={clsx(loadingCollabs && "animate-spin")} />
                  Refresh
                </Button>
              </div>

              <form onSubmit={handleInvite} className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  placeholder="Invite a co-author by GitHub username or profile link"
                  disabled={inviting}
                  className="flex-1"
                />
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={inviting || !inviteInput.trim()}
                >
                  {inviting ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <UserPlus size={13} />
                  )}
                  Invite
                </Button>
              </form>

              {loadingCollabs ? (
                <div className="flex items-center justify-center gap-2 py-5 text-xs text-muted">
                  <Loader2 size={14} className="animate-spin text-accent" />
                  Loading co-authors…
                </div>
              ) : collabsError ? (
                <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
                  {collabsError}
                </div>
              ) : collaborators.length === 0 ? (
                <p className="rounded-lg border border-dashed border-line bg-sunken/30 py-4 text-center text-xs text-muted">
                  No co-authors added yet. Invite someone above to collaborate on this paper.
                </p>
              ) : (
                <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
                  {collaborators.map((collab) => {
                    const isOwner =
                      collab.login.toLowerCase() ===
                      (currentProject.githubOwner || "").toLowerCase();
                    const isSelf =
                      collab.login.toLowerCase() === (auth.user?.login || "").toLowerCase();
                    const isRemoving = removingLogin === collab.login;

                    return (
                      <li
                        key={`${collab.login}-${collab.pending ? "pending" : "active"}`}
                        className="flex flex-wrap items-center justify-between gap-2 bg-panel px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          {collab.avatarUrl && !failedAvatars[collab.login] ? (
                            <img
                              src={collab.avatarUrl}
                              alt={collab.login}
                              onError={() =>
                                setFailedAvatars((prev) => ({ ...prev, [collab.login]: true }))
                              }
                              className="h-7 w-7 shrink-0 rounded-full border border-line object-cover"
                            />
                          ) : (
                            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-sunken text-[11px] font-semibold text-muted">
                              {initialsOf(collab.login)}
                            </div>
                          )}

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-xs font-medium text-ink">
                                @{collab.login}
                              </span>
                              {isSelf && (
                                <span className="rounded-full bg-sunken px-1.5 py-0.5 text-[10px] text-muted">
                                  You
                                </span>
                              )}
                              {collab.pending ? (
                                <span className="rounded-full border border-warn/30 bg-warn/10 px-2 py-0.5 text-[10px] font-medium text-warn">
                                  Pending invite
                                </span>
                              ) : (
                                <span className="text-[11px] text-muted">
                                  · {friendlyRole(collab.roleName)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {collab.pending && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={handleCopyInviteLink}
                              title="Copy the GitHub invitation link to send by email or chat"
                            >
                              <Copy size={12} />
                              Copy invite link
                            </Button>
                          )}

                          {!isOwner && !isSelf && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleRemoveCollaborator(collab)}
                              disabled={isRemoving}
                              title={
                                collab.pending ? "Cancel invitation" : "Remove co-author"
                              }
                              className="text-muted hover:text-danger"
                            >
                              {isRemoving ? (
                                <Loader2 size={12} className="animate-spin" />
                              ) : (
                                <Trash2 size={12} />
                              )}
                              Remove
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Subtle bottom action: Disconnect paper from GitHub */}
            <div className="border-t border-line pt-3">
              {!confirmUnlink ? (
                <button
                  type="button"
                  onClick={() => setConfirmUnlink(true)}
                  className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-danger transition-colors"
                >
                  <Unlink size={13} />
                  Disconnect paper from GitHub
                </button>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2.5">
                  <p className="text-xs text-ink">
                    Disconnect this paper from GitHub?{" "}
                    <span className="text-muted">
                      Your local files and Snapshots stay safe on your computer.
                    </span>
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setConfirmUnlink(false)}
                      disabled={unlinking}
                    >
                      Keep Connected
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={handleUnlink}
                      disabled={unlinking}
                    >
                      {unlinking ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        "Disconnect"
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </Dialog>

      <GitHubSignInModal
        open={open && signInOpen}
        onClose={() => setSignInOpen(false)}
        onSignedIn={handleSignedIn}
      />

      <ConflictResolverModal
        open={open && conflictModalOpen}
        conflicts={conflicts}
        resolving={resolvingConflicts}
        onCancel={() => setConflicts([])}
        onResolve={handleResolveConflicts}
      />
    </>
  );
}
