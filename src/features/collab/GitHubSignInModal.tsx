import { openUrl } from "@tauri-apps/plugin-opener";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/toast";
import { Button, Dialog, Field, Input } from "@/components/ui";
import { writeText } from "@/features/library/clipboard";
import { api, errorMessage } from "@/lib/ipc";
import type { GitHubAuthStatus, GitHubDeviceStart } from "@/lib/types";

interface Props {
  open: boolean;
  onClose: () => void;
  onSignedIn?: (status: GitHubAuthStatus) => void;
}

function initialsOf(name: string, login: string): string {
  const source = (name || login || "?").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function GitHubSignInModal({ open, onClose, onSignedIn }: Props) {
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<GitHubAuthStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Device sign-in flow state
  const [startingDevice, setStartingDevice] = useState(false);
  const [deviceStart, setDeviceStart] = useState<GitHubDeviceStart | null>(null);
  const [deviceStatusMessage, setDeviceStatusMessage] = useState<string | null>(null);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Advanced / Token / OAuth App Client ID section
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [signingInWithToken, setSigningInWithToken] = useState(false);
  const [clientIdInput, setClientIdInput] = useState("");
  const [savingClientId, setSavingClientId] = useState(false);

  // Sign-out & avatar state
  const [signingOut, setSigningOut] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  // Refs for clean async cancellation & polling teardown
  const reqIdRef = useRef(0);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollingActiveRef = useRef(false);
  const onSignedInRef = useRef(onSignedIn);
  onSignedInRef.current = onSignedIn;

  const stopPolling = useCallback(() => {
    pollingActiveRef.current = false;
    if (pollTimerRef.current !== null) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadStatus = useCallback(async () => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const s = await api.githubAuthStatus();
      if (reqIdRef.current !== id) return;
      setStatus(s);
      setClientIdInput(s.clientId || "");
      setAvatarFailed(false);
      // Automatically open the fallback section if no OAuth App Client ID is configured yet.
      setAdvancedOpen(!s.hasClientId);
    } catch (e) {
      if (reqIdRef.current !== id) return;
      setLoadError(errorMessage(e));
    } finally {
      if (reqIdRef.current === id) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open) {
      stopPolling();
      setDeviceStart(null);
      setDeviceError(null);
      setDeviceStatusMessage(null);
      setCopiedCode(false);
      setToken("");
      setShowToken(false);
      return;
    }
    loadStatus();
    return () => {
      reqIdRef.current += 1;
      stopPolling();
    };
  }, [open, loadStatus, stopPolling]);

  const schedulePoll = useCallback(
    (deviceCode: string, delayMs: number) => {
      stopPolling();
      pollingActiveRef.current = true;

      const tick = async (currentDelay: number) => {
        if (!pollingActiveRef.current) return;
        try {
          const poll = await api.githubPollDeviceLogin(deviceCode);
          if (!pollingActiveRef.current) return;

          if (poll.status === "authorized") {
            stopPolling();
            const freshStatus = await api.githubAuthStatus();
            setStatus(freshStatus);
            setDeviceStart(null);
            setDeviceStatusMessage(null);
            setDeviceError(null);
            setAvatarFailed(false);
            const displayName =
              poll.user?.name || poll.user?.login || freshStatus.user?.login || "GitHub";
            toast.success(`Signed in as ${displayName}`);
            onSignedInRef.current?.(freshStatus);
            return;
          }

          if (poll.status === "expired") {
            stopPolling();
            setDeviceStart(null);
            setDeviceStatusMessage(null);
            setDeviceError("That sign-in code expired. Click below to generate a fresh code.");
            return;
          }

          if (poll.status === "denied") {
            stopPolling();
            setDeviceStart(null);
            setDeviceStatusMessage(null);
            setDeviceError("Sign-in was cancelled on GitHub. You can try again whenever you're ready.");
            return;
          }

          const nextDelay = poll.status === "slow_down" ? currentDelay + 5000 : currentDelay;
          setDeviceStatusMessage("Waiting for you to approve sign-in in your browser…");
          pollTimerRef.current = setTimeout(() => {
            tick(nextDelay);
          }, nextDelay);
        } catch (e) {
          if (!pollingActiveRef.current) return;
          stopPolling();
          setDeviceStatusMessage(null);
          setDeviceError(errorMessage(e));
        }
      };

      pollTimerRef.current = setTimeout(() => {
        tick(delayMs);
      }, delayMs);
    },
    [stopPolling],
  );

  const handleStartDeviceLogin = async () => {
    stopPolling();
    setStartingDevice(true);
    setDeviceError(null);
    setDeviceStatusMessage(null);
    setCopiedCode(false);
    try {
      const start = await api.githubStartDeviceLogin();
      setDeviceStart(start);
      setDeviceStatusMessage("Waiting for you to approve sign-in in your browser…");
      const intervalMs = Math.max(5, start.interval || 5) * 1000;
      schedulePoll(start.deviceCode, intervalMs);
    } catch (e) {
      setDeviceError(errorMessage(e));
    } finally {
      setStartingDevice(false);
    }
  };

  const handleCopyAndOpen = async () => {
    if (!deviceStart) return;
    try {
      await writeText(deviceStart.userCode);
      setCopiedCode(true);
      toast.success("Code copied — paste it on GitHub to finish signing in");
    } catch {
      toast.info("Enter the code shown above on GitHub to finish signing in");
    }
    try {
      await openUrl(deviceStart.verificationUri);
    } catch (e) {
      toast.error(`Could not open browser: ${errorMessage(e)}`);
    }
  };

  const handleCancelDevice = () => {
    stopPolling();
    setDeviceStart(null);
    setDeviceError(null);
    setDeviceStatusMessage(null);
    setCopiedCode(false);
  };

  const handleTokenSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = token.trim();
    if (!trimmed) {
      toast.error("Please paste your GitHub access token first.");
      return;
    }
    setSigningInWithToken(true);
    try {
      const updated = await api.githubSignInWithToken(trimmed);
      stopPolling();
      setDeviceStart(null);
      setDeviceError(null);
      setStatus(updated);
      setToken("");
      setShowToken(false);
      setAvatarFailed(false);
      const displayName = updated.user?.name || updated.user?.login || "GitHub";
      toast.success(`Signed in as ${displayName}`);
      onSignedInRef.current?.(updated);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSigningInWithToken(false);
    }
  };

  const handleSaveClientId = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = clientIdInput.trim();
    setSavingClientId(true);
    try {
      const updated = await api.githubSetClientId(trimmed);
      setStatus(updated);
      setClientIdInput(updated.clientId || "");
      if (updated.hasClientId) {
        toast.success("OAuth App Client ID saved — one-click sign-in is now ready.");
      } else {
        toast.info("Cleared the saved OAuth App Client ID.");
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSavingClientId(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await api.githubSignOut();
      const fresh = await api.githubAuthStatus();
      setStatus(fresh);
      setClientIdInput(fresh.clientId || "");
      setAdvancedOpen(!fresh.hasClientId);
      toast.success("Signed out of GitHub");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSigningOut(false);
    }
  };

  const handleOpenTokenPage = async () => {
    try {
      await openUrl(
        "https://github.com/settings/tokens/new?description=PreReviseResearch&scopes=repo",
      );
    } catch (e) {
      toast.error(`Could not open browser: ${errorMessage(e)}`);
    }
  };

  const signedInUser = status?.signedIn ? status.user : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="GitHub Account"
      width={520}
      footer={
        <Button variant={signedInUser ? "primary" : "secondary"} onClick={onClose}>
          {signedInUser ? "Done" : "Close"}
        </Button>
      }
    >
      {loading ? (
        <div className="flex flex-col items-center justify-center gap-2 py-10 text-muted">
          <Loader2 size={20} className="animate-spin text-accent" />
          <p className="text-[13px]">Checking your GitHub connection…</p>
        </div>
      ) : loadError ? (
        <div className="space-y-3">
          <div className="flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger/10 p-3 text-[13px] text-danger">
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-medium">Could not check GitHub sign-in status</p>
              <p className="mt-0.5 text-xs opacity-90">{loadError}</p>
            </div>
          </div>
          <Button variant="secondary" onClick={loadStatus}>
            Try Again
          </Button>
        </div>
      ) : signedInUser ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3.5 rounded-xl border border-line bg-sunken/50 p-4">
            {signedInUser.avatarUrl && !avatarFailed ? (
              <img
                src={signedInUser.avatarUrl}
                alt={signedInUser.name || signedInUser.login}
                onError={() => setAvatarFailed(true)}
                className="h-12 w-12 shrink-0 rounded-full border border-line object-cover"
              />
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-line bg-accent-soft text-sm font-semibold text-accent">
                {initialsOf(signedInUser.name, signedInUser.login)}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-semibold text-ink">
                  {signedInUser.name || signedInUser.login}
                </p>
                <span className="inline-flex items-center gap-1 rounded-full border border-ok/30 bg-ok/10 px-2 py-0.5 text-[11px] font-medium text-ok">
                  <CheckCircle2 size={11} />
                  Connected
                </span>
              </div>
              <p className="truncate text-xs text-muted">@{signedInUser.login}</p>
              {signedInUser.email && (
                <p className="truncate text-[11px] text-muted/80">{signedInUser.email}</p>
              )}
            </div>

            <Button
              variant="secondary"
              size="sm"
              onClick={handleSignOut}
              disabled={signingOut}
            >
              {signingOut ? <Loader2 size={13} className="animate-spin" /> : <LogOut size={13} />}
              Sign Out
            </Button>
          </div>

          <div className="flex items-start gap-2.5 rounded-lg border border-line bg-panel p-3 text-xs text-muted">
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-ok" />
            <p className="leading-relaxed">
              Your GitHub account is connected. You can import papers from GitHub, publish private
              drafts, and invite co-authors directly from PreReviseResearch.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1">
            <p className="text-[13px] leading-relaxed text-ink">
              Connect your free GitHub account to back up papers privately, import drafts shared by
              colleagues, and sync edits with co-authors in one click.
            </p>
          </div>

          {status?.hasClientId && (
            <div className="rounded-xl border border-line bg-sunken/40 p-4">
              {!deviceStart ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <UserCheck size={16} className="text-accent" />
                    <span>Quick Browser Sign-In</span>
                  </div>
                  <p className="text-xs leading-relaxed text-muted">
                    We will give you a short code to confirm on GitHub in your web browser. You
                    never have to type your GitHub password into this app.
                  </p>
                  {deviceError && (
                    <div className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 p-2.5 text-xs text-danger">
                      <AlertCircle size={14} className="mt-0.5 shrink-0" />
                      <span>{deviceError}</span>
                    </div>
                  )}
                  <Button
                    variant="primary"
                    onClick={handleStartDeviceLogin}
                    disabled={startingDevice}
                    className="w-full"
                  >
                    {startingDevice ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        Preparing sign-in code…
                      </>
                    ) : (
                      <>
                        <ExternalLink size={14} />
                        Sign in with GitHub
                      </>
                    )}
                  </Button>
                </div>
              ) : (
                <div className="space-y-3.5 text-center">
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-muted">
                      Step 1: Copy this one-time code and paste it on GitHub
                    </p>
                    <div className="mx-auto inline-flex items-center gap-2 rounded-lg border border-line bg-panel px-5 py-2.5 shadow-xs">
                      <span className="select-text font-mono text-2xl font-bold tracking-[0.2em] text-ink">
                        {deviceStart.userCode}
                      </span>
                    </div>
                  </div>

                  <Button variant="primary" onClick={handleCopyAndOpen} className="w-full">
                    {copiedCode ? <CheckCircle2 size={14} /> : <Copy size={14} />}
                    Copy Code &amp; Open GitHub
                  </Button>

                  <div className="flex items-center justify-center gap-2 text-xs text-muted">
                    <Loader2 size={13} className="animate-spin text-accent" />
                    <span>
                      {deviceStatusMessage || "Waiting for you to approve sign-in in your browser…"}
                    </span>
                  </div>

                  <div>
                    <Button variant="ghost" size="sm" onClick={handleCancelDevice}>
                      Cancel &amp; start over
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Expandable Access Token & OAuth App Client ID section */}
          <div className="rounded-xl border border-line bg-panel">
            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-ink hover:bg-sunken/50 rounded-xl transition-colors"
            >
              <span className="flex items-center gap-2">
                <KeyRound size={14} className="text-muted" />
                {Boolean(import.meta.env.DEV) || !status?.hasClientId
                  ? "Use a GitHub Access Token / Configure OAuth App"
                  : "Sign in with a GitHub Access Token (optional)"}
              </span>
              {advancedOpen ? (
                <ChevronDown size={15} className="text-muted" />
              ) : (
                <ChevronRight size={15} className="text-muted" />
              )}
            </button>

            {advancedOpen && (
              <div className="space-y-4 border-t border-line px-3.5 py-3.5">
                {/* Option 1: Sign in with a GitHub Access Token */}
                <form onSubmit={handleTokenSignIn} className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">
                      Sign in with a GitHub Access Token
                    </span>
                    <button
                      type="button"
                      onClick={handleOpenTokenPage}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
                    >
                      Create one on GitHub
                      <ExternalLink size={11} />
                    </button>
                  </div>
                  <p className="text-xs leading-relaxed text-muted">
                    Already have a GitHub access token? Paste it below to connect right away. When
                    creating a token on GitHub, make sure repository access is checked.
                  </p>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Input
                        type={showToken ? "text" : "password"}
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        placeholder="ghp_… or github_pat_…"
                        autoComplete="off"
                        className="pr-8 font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setShowToken((v) => !v)}
                        aria-label={showToken ? "Hide token" : "Show token"}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                      >
                        {showToken ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                    <Button
                      type="submit"
                      variant={status?.hasClientId ? "secondary" : "primary"}
                      disabled={signingInWithToken || !token.trim()}
                    >
                      {signingInWithToken ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        "Sign In"
                      )}
                    </Button>
                  </div>
                </form>

                {(Boolean(import.meta.env.DEV) || !status?.hasClientId) && (
                  <>
                    <div className="border-t border-line" />

                    {/* Option 2: Configure OAuth App Client ID (Dev / self-hosted builds only) */}
                    <form onSubmit={handleSaveClientId} className="space-y-2.5">
                      <Field
                        label="GitHub OAuth App Client ID"
                        hint="Optional (self-hosted builds): save an OAuth App Client ID to enable one-click browser sign-in above."
                      >
                        <div className="flex gap-2">
                          <Input
                            value={clientIdInput}
                            onChange={(e) => setClientIdInput(e.target.value)}
                            placeholder="Ov23li…"
                            className="font-mono text-xs"
                          />
                          <Button
                            type="submit"
                            variant="secondary"
                            disabled={
                              savingClientId || clientIdInput.trim() === (status?.clientId || "")
                            }
                          >
                            {savingClientId ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              "Save Client ID"
                            )}
                          </Button>
                        </div>
                      </Field>
                    </form>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
