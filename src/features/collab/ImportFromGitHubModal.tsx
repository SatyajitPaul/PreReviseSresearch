import clsx from "clsx";
import {
  AlertCircle,
  BookOpen,
  CloudDownload,
  FolderGit2,
  Globe,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  UserCheck,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/components/toast";
import { Button, Dialog, Field, Input } from "@/components/ui";
import { GitHubSignInModal } from "@/features/collab/GitHubSignInModal";
import { relativeDate } from "@/lib/format";
import { api, errorMessage } from "@/lib/ipc";
import type {
  GitHubAuthStatus,
  GitHubImportResult,
  GitHubRepoSummary,
} from "@/lib/types";

interface Props {
  open: boolean;
  onClose: () => void;
  onImported?: (result: GitHubImportResult) => void;
}

type Tab = "repos" | "link";

export function ImportFromGitHubModal({ open, onClose, onImported }: Props) {
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [auth, setAuth] = useState<GitHubAuthStatus | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signInOpen, setSignInOpen] = useState(false);

  const [tab, setTab] = useState<Tab>("repos");
  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [reposError, setReposError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  // Paste link form
  const [repoLink, setRepoLink] = useState("");
  const [branch, setBranch] = useState("");
  const [subpath, setSubpath] = useState("");

  // Shared options & import progress
  const [importBib, setImportBib] = useState(true);
  const [importingLabel, setImportingLabel] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const reqIdRef = useRef(0);
  const reposReqIdRef = useRef(0);

  const loadRepos = useCallback(async () => {
    const id = ++reposReqIdRef.current;
    setLoadingRepos(true);
    setReposError(null);
    try {
      const list = await api.githubListRepos();
      if (reposReqIdRef.current !== id) return;
      setRepos(list);
    } catch (e) {
      if (reposReqIdRef.current !== id) return;
      setReposError(errorMessage(e));
    } finally {
      if (reposReqIdRef.current === id) {
        setLoadingRepos(false);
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
      if (status.signedIn) {
        loadRepos();
      }
    } catch (e) {
      if (reqIdRef.current !== id) return;
      setAuthError(errorMessage(e));
    } finally {
      if (reqIdRef.current === id) {
        setLoadingAuth(false);
      }
    }
  }, [loadRepos]);

  useEffect(() => {
    if (!open) {
      setSignInOpen(false);
      setImportError(null);
      setImportingLabel(null);
      return;
    }
    setSearch("");
    setRepoLink("");
    setBranch("");
    setSubpath("");
    setImportBib(true);
    setImportError(null);
    loadAuth();
    return () => {
      reqIdRef.current += 1;
      reposReqIdRef.current += 1;
    };
  }, [open, loadAuth]);

  const filteredRepos = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return repos;
    return repos.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.fullName.toLowerCase().includes(q) ||
        r.owner.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q),
    );
  }, [repos, search]);

  const runImport = async (
    target: string,
    targetBranch: string | null,
    targetSubpath: string | null,
    displayName: string,
  ) => {
    setImportingLabel(displayName);
    setImportError(null);
    try {
      const result = await api.githubImportRepo(target, targetBranch, targetSubpath, importBib);
      const bibNote =
        result.bibImportedCount > 0
          ? ` and ${result.bibImportedCount} reference${result.bibImportedCount === 1 ? "" : "s"}`
          : "";
      toast.success(
        `Imported "${result.project.title}" (${result.filesImported} file${result.filesImported === 1 ? "" : "s"}${bibNote})`,
      );
      onImported?.(result);
      onClose();
    } catch (e) {
      const msg = errorMessage(e);
      setImportError(msg);
      toast.error(msg);
    } finally {
      setImportingLabel(null);
    }
  };

  const handleImportRepoItem = (repo: GitHubRepoSummary) => {
    runImport(repo.fullName, repo.defaultBranch || null, null, repo.name);
  };

  const handleImportByLink = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = repoLink.trim();
    if (!trimmed) {
      toast.error("Please paste a GitHub link or owner/paper-name first.");
      return;
    }
    runImport(trimmed, branch.trim() || null, subpath.trim() || null, trimmed);
  };

  const handleSignedIn = (newStatus: GitHubAuthStatus) => {
    setAuth(newStatus);
    setSignInOpen(false);
    if (newStatus.signedIn) {
      loadRepos();
    }
  };

  const isImporting = importingLabel !== null;

  return (
    <>
      <Dialog
        open={open && !signInOpen}
        onClose={isImporting ? () => {} : onClose}
        title="Import Paper from GitHub"
        width={620}
        footer={
          <Button variant="secondary" onClick={onClose} disabled={isImporting}>
            Cancel
          </Button>
        }
      >
        {loadingAuth ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-muted">
            <Loader2 size={20} className="animate-spin text-accent" />
            <p className="text-[13px]">Checking your GitHub account…</p>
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
              <FolderGit2 size={22} />
            </div>
            <div className="max-w-sm space-y-1">
              <h3 className="text-sm font-semibold text-ink">
                Sign in to import your GitHub papers
              </h3>
              <p className="text-xs leading-relaxed text-muted">
                Connect your GitHub account to browse your private papers, open papers shared with
                you by co-authors, or import from a GitHub link.
              </p>
            </div>
            <Button variant="primary" onClick={() => setSignInOpen(true)} className="mt-1">
              <UserCheck size={14} />
              Sign in with GitHub
            </Button>
          </div>
        ) : isImporting ? (
          <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-accent/30 bg-accent-soft text-accent">
              <Loader2 size={22} className="animate-spin" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-ink">
                Downloading paper files and detecting main LaTeX file…
              </p>
              <p className="text-xs text-muted">
                Bringing <span className="font-medium text-ink">{importingLabel}</span> into your
                workspace. This usually takes just a few seconds.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Signed-in strip + tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-line bg-sunken/60 p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setTab("repos");
                    setImportError(null);
                  }}
                  className={clsx(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    tab === "repos"
                      ? "bg-panel text-ink shadow-xs"
                      : "text-muted hover:text-ink",
                  )}
                >
                  <BookOpen size={13} />
                  Your GitHub Papers
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab("link");
                    setImportError(null);
                  }}
                  className={clsx(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    tab === "link"
                      ? "bg-panel text-ink shadow-xs"
                      : "text-muted hover:text-ink",
                  )}
                >
                  <Link2 size={13} />
                  Paste a GitHub Link
                </button>
              </div>

              <button
                type="button"
                onClick={() => setSignInOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted hover:bg-sunken hover:text-ink transition-colors"
                title="Manage GitHub account"
              >
                <span className="h-2 w-2 rounded-full bg-ok" />
                <span>@{auth.user?.login}</span>
              </button>
            </div>

            {importError && (
              <div className="flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger/10 p-3 text-xs text-danger">
                <AlertCircle size={15} className="mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">Could not import this paper</p>
                  <p className="mt-0.5 opacity-90">{importError}</p>
                </div>
              </div>
            )}

            {/* Tab 1: Your GitHub Papers */}
            {tab === "repos" ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search
                      size={14}
                      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
                    />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search your papers by name or description…"
                      className="pl-8"
                    />
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={loadRepos}
                    disabled={loadingRepos}
                    title="Refresh paper list"
                  >
                    <RefreshCw size={13} className={clsx(loadingRepos && "animate-spin")} />
                    Refresh
                  </Button>
                </div>

                <div className="max-h-72 overflow-y-auto rounded-xl border border-line bg-sunken/30">
                  {loadingRepos ? (
                    <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted">
                      <Loader2 size={15} className="animate-spin text-accent" />
                      Loading your GitHub papers…
                    </div>
                  ) : reposError ? (
                    <div className="p-4 text-center space-y-2">
                      <p className="text-xs text-danger">{reposError}</p>
                      <Button variant="secondary" size="sm" onClick={loadRepos}>
                        Try Again
                      </Button>
                    </div>
                  ) : filteredRepos.length === 0 ? (
                    <div className="py-10 px-4 text-center text-xs text-muted">
                      {repos.length === 0
                        ? "No GitHub repositories were found on this account yet."
                        : "No papers match that search. Try a different keyword or paste a link directly."}
                    </div>
                  ) : (
                    <ul className="divide-y divide-line">
                      {filteredRepos.map((repo) => (
                        <li
                          key={repo.fullName}
                          className="flex items-center justify-between gap-3 bg-panel/80 px-3.5 py-2.5 hover:bg-sunken/50 transition-colors"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {repo.private ? (
                                <Lock
                                  size={13}
                                  className="shrink-0 text-muted"
                                  aria-label="Private paper"
                                />
                              ) : (
                                <Globe
                                  size={13}
                                  className="shrink-0 text-muted"
                                  aria-label="Public paper"
                                />
                              )}
                              <span className="truncate text-[13px] font-semibold text-ink">
                                {repo.name}
                              </span>
                              <span className="text-[11px] text-muted">by {repo.owner}</span>
                              {repo.isCollaborator && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent">
                                  <Users size={10} />
                                  Shared with you
                                </span>
                              )}
                            </div>
                            {repo.description && (
                              <p className="line-clamp-1 text-xs text-muted">{repo.description}</p>
                            )}
                            <p className="text-[11px] text-muted/80">
                              {repo.private ? "Private" : "Public"} · Updated{" "}
                              {relativeDate(repo.updatedAt)}
                            </p>
                          </div>

                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleImportRepoItem(repo)}
                          >
                            <CloudDownload size={13} />
                            Import
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ) : (
              /* Tab 2: Paste a GitHub Link */
              <form onSubmit={handleImportByLink} className="space-y-3.5">
                <p className="text-xs leading-relaxed text-muted">
                  Paste a web link from GitHub (or just <span className="font-mono text-ink">owner/paper-name</span>)
                  for any paper you own or were invited to.
                </p>

                <Field label="GitHub link or paper name">
                  <Input
                    value={repoLink}
                    onChange={(e) => setRepoLink(e.target.value)}
                    placeholder="https://github.com/owner/repo or owner/repo"
                    autoFocus
                  />
                </Field>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Branch (optional)" hint="Leave blank to use the default version.">
                    <Input
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder="Default"
                    />
                  </Field>
                  <Field
                    label="Subfolder (optional)"
                    hint="Only needed if the LaTeX paper sits inside a subfolder."
                  >
                    <Input
                      value={subpath}
                      onChange={(e) => setSubpath(e.target.value)}
                      placeholder="e.g. paper"
                    />
                  </Field>
                </div>

                <div className="pt-1">
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={!repoLink.trim()}
                    className="w-full"
                  >
                    <CloudDownload size={14} />
                    Import Paper
                  </Button>
                </div>
              </form>
            )}

            {/* Shared checked-by-default .bib import option */}
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-sunken/40 px-3 py-2.5">
              <input
                type="checkbox"
                checked={importBib}
                onChange={(e) => setImportBib(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-line accent-accent"
              />
              <span className="text-xs leading-relaxed text-ink">
                Also import <code className="font-mono text-[11px]">.bib</code> references into my
                Reference Library
              </span>
            </label>
          </div>
        )}
      </Dialog>

      <GitHubSignInModal
        open={open && signInOpen}
        onClose={() => setSignInOpen(false)}
        onSignedIn={handleSignedIn}
      />
    </>
  );
}
