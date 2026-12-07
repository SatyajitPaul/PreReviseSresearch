import {
  CheckCircle2,
  FolderGit2,
  Globe,
  Loader2,
  Lock,
  LogIn,
  Mail,
  RefreshCw,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/toast";
import { Button } from "@/components/ui";
import { api, errorMessage } from "@/lib/ipc";
import type {
  GitHubAuthStatus,
  GitHubImportResult,
  GitHubInvitation,
} from "@/lib/types";
import { formatShortRelative, initialsFor } from "./historyTypes";

export interface SharedWithMeBannerProps {
  onImported: (result: GitHubImportResult) => void;
  onOpenImportModal: () => void;
  onOpenSignInModal: () => void;
  authRefreshKey?: number;
}

function Avatar({
  url,
  name,
  size = "md",
}: {
  url: string;
  name: string;
  size?: "sm" | "md";
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const dims = size === "sm" ? "h-6 w-6 text-[10px]" : "h-7 w-7 text-[11px]";

  if (url && !imgFailed) {
    return (
      <img
        src={url}
        alt={name}
        onError={() => setImgFailed(true)}
        className={`${dims} shrink-0 rounded-full border border-line bg-sunken object-cover`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${dims} inline-flex shrink-0 items-center justify-center rounded-full border border-line bg-sunken font-semibold text-ink`}
    >
      {initialsFor(name)}
    </span>
  );
}

export function SharedWithMeBanner({
  onImported,
  onOpenImportModal,
  onOpenSignInModal,
  authRefreshKey = 0,
}: SharedWithMeBannerProps) {
  const [auth, setAuth] = useState<GitHubAuthStatus | null>(null);
  const [invitations, setInvitations] = useState<GitHubInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [acceptingId, setAcceptingId] = useState<number | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const loadState = useCallback(async (isManualRefresh = false) => {
    const reqId = ++reqIdRef.current;
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setInviteError(null);

    try {
      const status = await api.githubAuthStatus();
      if (reqIdRef.current !== reqId) return;
      setAuth(status);

      if (status.signedIn) {
        try {
          const list = await api.githubListInvitations();
          if (reqIdRef.current !== reqId) return;
          setInvitations(list);
        } catch (e) {
          if (reqIdRef.current !== reqId) return;
          const msg = errorMessage(e);
          setInviteError(msg);
          if (isManualRefresh) {
            toast.error(`Couldn't check invitations: ${msg}`);
          }
        }
      } else {
        setInvitations([]);
      }
    } catch (e) {
      if (reqIdRef.current !== reqId) return;
      setAuth(null);
      setInvitations([]);
      if (isManualRefresh) {
        toast.error(errorMessage(e));
      }
    } finally {
      if (reqIdRef.current === reqId) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadState(false);
    return () => {
      reqIdRef.current += 1;
    };
  }, [authRefreshKey, loadState]);

  const handleAccept = async (inv: GitHubInvitation) => {
    if (acceptingId !== null) return;
    setAcceptingId(inv.id);
    try {
      const res = await api.githubAcceptAndImportInvitation(
        inv.id,
        inv.repoOwner,
        inv.repoName,
        true,
      );
      setInvitations((prev) => prev.filter((item) => item.id !== inv.id));
      toast.success(
        `Opened "${res.project.title}" (${res.filesImported} ${
          res.filesImported === 1 ? "file" : "files"
        } imported)`,
      );
      onImported(res);
    } catch (e) {
      toast.error(`Couldn't accept invitation: ${errorMessage(e)}`);
    } finally {
      setAcceptingId(null);
    }
  };

  const user = auth?.signedIn ? auth.user : null;

  return (
    <div className="mb-6 space-y-3">
      {/* Compact GitHub status & import bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-2.5">
        {loading && !auth ? (
          <div className="flex items-center gap-2 text-[12.5px] text-muted">
            <Loader2 size={14} className="animate-spin" />
            <span>Checking GitHub collaboration…</span>
          </div>
        ) : user ? (
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar url={user.avatarUrl} name={user.name || user.login} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                <span className="truncate">{user.name || `@${user.login}`}</span>
                <span className="truncate font-mono text-[12px] font-normal text-muted">
                  @{user.login}
                </span>
                <span
                  className="inline-flex items-center gap-1 rounded-full bg-ok/10 px-1.5 py-0.5 text-[10.5px] font-medium text-ok"
                  title="Signed in to GitHub"
                >
                  <CheckCircle2 size={10} />
                  Connected
                </span>
              </div>
              {inviteError && (
                <p className="mt-0.5 truncate text-[11.5px] text-warn" title={inviteError}>
                  Couldn&apos;t refresh invitations right now.
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sunken text-muted">
              <Users size={14} />
            </div>
            <div className="min-w-0 text-[12.5px]">
              <span className="font-medium text-ink">Co-author collaboration</span>
              <span className="ml-1.5 text-muted">
                Sign in with GitHub to sync drafts and receive shared papers.
              </span>
            </div>
          </div>
        )}

        <div className="flex shrink-0 items-center gap-2">
          {user ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void loadState(true)}
              disabled={refreshing || acceptingId !== null}
              title="Check for newly shared papers"
              aria-label="Check for newly shared papers"
            >
              <RefreshCw size={13} className={refreshing ? "animate-spin" : undefined} />
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={onOpenSignInModal}>
              <LogIn size={13} />
              Sign in with GitHub
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={onOpenImportModal}>
            <FolderGit2 size={13} />
            Import from GitHub
          </Button>
        </div>
      </div>

      {/* Warm highlighted "Shared with you" pending invitations card */}
      {invitations.length > 0 && (
        <section
          aria-label="Shared with you"
          className="rounded-xl border border-warn/35 bg-warn/10 p-4"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-warn/15 text-warn">
                <Mail size={15} />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[13.5px] font-semibold text-ink">Shared with you</h2>
                  <span className="rounded-full bg-warn/20 px-2 py-0.5 text-[11px] font-medium text-warn">
                    {invitations.length}{" "}
                    {invitations.length === 1 ? "invitation" : "invitations"}
                  </span>
                </div>
                <p className="text-[12px] text-muted">
                  A co-author invited you to collaborate. Accept to download the paper and open it
                  in your workspace.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            {invitations.map((inv) => {
              const isAccepting = acceptingId === inv.id;
              return (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-panel px-3.5 py-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar
                      url={inv.inviterAvatarUrl}
                      name={inv.inviterLogin}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-ink">
                        <span className="font-medium">@{inv.inviterLogin}</span>
                        <span className="text-muted">invited you to</span>
                        <span
                          className="truncate font-semibold text-accent"
                          title={inv.repoFullName}
                        >
                          {inv.repoFullName}
                        </span>
                        {inv.private ? (
                          <span
                            className="inline-flex items-center gap-1 rounded bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-muted"
                            title="Private repository"
                          >
                            <Lock size={10} />
                            Private
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 rounded bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-muted"
                            title="Public repository"
                          >
                            <Globe size={10} />
                            Public
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-muted">
                        Invited {formatShortRelative(inv.createdAt)}
                      </div>
                    </div>
                  </div>

                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => void handleAccept(inv)}
                    disabled={acceptingId !== null}
                  >
                    {isAccepting ? (
                      <>
                        <Loader2 size={13} className="animate-spin" />
                        Opening Paper…
                      </>
                    ) : (
                      "Accept & Open Paper"
                    )}
                  </Button>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
