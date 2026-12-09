import { useQueryClient } from "@tanstack/react-query";
import { join } from "@tauri-apps/api/path";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { CheckCircle2, ExternalLink, Github, RefreshCw } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import appIcon from "@/assets/app-icon.svg";
import { Button, Field, Input, Select } from "@/components/ui";
import { toast } from "@/components/toast";
import { GitHubSignInModal } from "@/features/collab/GitHubSignInModal";
import { useLibraryUi } from "@/features/library/store";
import { useReaderUi } from "@/features/reader/store";
import { useQuoteBridge } from "@/features/write/quoteBridge";
import { useWorkspace } from "@/features/write/store";
import {
  canConfigureSignalingUrl,
  getCollabSignalingUrl,
  setCollabSignalingUrl,
} from "@/lib/entitlements";
import { api, errorMessage } from "@/lib/ipc";
import { keys, useLibrary, useSaveSettings, useSettings } from "@/lib/queries";
import type { GitHubAuthStatus, Settings } from "@/lib/types";
import { appVersion, checkForUpdate, clearDismissed, releasesUrl, useUpdater } from "@/lib/updater";
import { OfflineTexSection } from "./OfflineTexSection";

// M10: kept out of the main chunk (Settings is not a lazy route).
const PaperIntelligenceSection = lazy(() =>
  import("./PaperIntelligenceSection").then((m) => ({ default: m.PaperIntelligenceSection })),
);

export function SettingsPage() {
  const { data: settings } = useSettings();
  const { data: library } = useLibrary();
  const save = useSaveSettings();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Settings | null>(null);

  useEffect(() => {
    if (settings) setDraft(settings);
  }, [settings]);

  if (!draft) return null;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft({ ...draft, [k]: v });

  async function onSave() {
    try {
      await save.mutateAsync(draft!);
      toast.success("Settings saved");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function switchLibrary() {
    try {
      await api.closeLibrary();
      useLibraryUi.setState({ view: { kind: "all" }, query: "", selected: [] });
      useReaderUi.getState().reset();
      useWorkspace.setState({
        projectId: null,
        tabs: [],
        active: null,
        dirty: {},
        compileStatus: "idle",
        result: null,
        compileError: null,
        liveLog: [],
        syncTarget: null,
        zenMode: false,
      });
      useQuoteBridge.setState({ lastProjectId: null, pending: null });
      qc.clear();
      qc.setQueryData(keys.library, null);
      qc.invalidateQueries({ queryKey: keys.settings });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-xl px-8 py-10">
        <h1 className="mb-6 font-serif text-2xl font-semibold">Settings</h1>

        <Section title="Library">
          <div className="rounded-lg border border-line bg-sunken/50 p-3">
            <div className="truncate font-mono text-[12px]" title={library?.root}>
              {library?.root}
            </div>
            <div className="mt-1 text-[12px] text-muted">
              {library?.item_count} items · {library?.project_count} projects
            </div>
            <div className="mt-3 flex gap-2">
              <Button
                size="sm"
                onClick={() => {
                  if (!library) return;
                  void join(library.root, "prr.sqlite")
                    .then((p) => revealItemInDir(p))
                    .catch((e) => toast.error(errorMessage(e)));
                }}
              >
                Show in {navigator.userAgent.includes("Mac") ? "Finder" : "Explorer"}
              </Button>
              <Button size="sm" variant="ghost" onClick={switchLibrary}>
                Switch library…
              </Button>
            </div>
          </div>
        </Section>

        <Section title="Appearance">
          <Field label="Theme">
            <Select
              value={draft.theme}
              onChange={(e) => set("theme", e.target.value as Settings["theme"])}
            >
              <option value="system">Match system</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </Select>
          </Field>
        </Section>

        <Section title="Writing">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Editor font size">
              <Input
                type="number"
                min={10}
                max={24}
                value={draft.editorFontSize}
                onChange={(e) => set("editorFontSize", Number(e.target.value))}
              />
            </Field>
            <div className="flex flex-col justify-end gap-2 pb-1">
              <Check
                label="Compile on save"
                checked={draft.compileOnSave}
                onChange={(v) => set("compileOnSave", v)}
              />
              <Check
                label="Vim key bindings"
                checked={draft.vimMode}
                onChange={(v) => set("vimMode", v)}
              />
            </div>
          </div>
        </Section>

        <Section title="Metadata lookup">
          <Field
            label="Contact email for Crossref (optional)"
            hint="Crossref gives faster, more reliable service to clients that include a contact email. It is only sent to api.crossref.org."
          >
            <Input
              type="email"
              placeholder="you@university.edu"
              value={draft.crossrefEmail}
              onChange={(e) => set("crossrefEmail", e.target.value)}
            />
          </Field>
        </Section>

        <Button variant="primary" onClick={onSave} disabled={save.isPending}>
          Save settings
        </Button>

        <div className="mt-10">
          <GitHubAccountSection />
        </div>

        <div className="mt-10">
          <OfflineTexSection />
        </div>

        <div className="mt-10">
          <Suspense fallback={null}>
            <PaperIntelligenceSection />
          </Suspense>
        </div>

        <div className="mt-10">
          <AboutUpdates />
        </div>
      </div>
    </div>
  );
}

function GitHubAccountSection() {
  const [auth, setAuth] = useState<GitHubAuthStatus | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [signalUrl, setSignalUrl] = useState(() => getCollabSignalingUrl());

  const load = () => {
    api
      .githubAuthStatus()
      .then(setAuth)
      .catch(() => {});
  };
  useEffect(load, []);

  return (
    <Section title="GitHub & Live Collaboration">
      <div className="space-y-3 rounded-lg border border-line bg-sunken/50 p-3 text-[13px]">
        {auth?.signedIn && auth.user ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {auth.user.avatarUrl ? (
                <img
                  src={auth.user.avatarUrl}
                  alt={auth.user.login}
                  className="h-8 w-8 rounded-full border border-line"
                />
              ) : (
                <Github size={18} className="text-muted" />
              )}
              <div className="min-w-0">
                <div className="truncate font-medium text-ink">
                  {auth.user.name || auth.user.login}
                </div>
                <div className="truncate text-[12px] text-muted">@{auth.user.login}</div>
              </div>
            </div>
            <Button size="sm" onClick={() => setModalOpen(true)}>
              Manage account
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div className="text-[12.5px] text-muted">
              Sign in with GitHub to publish private papers, invite co-authors, and import existing repos in one click.
            </div>
            <Button size="sm" variant="primary" onClick={() => setModalOpen(true)}>
              <Github size={13} /> Sign in
            </Button>
          </div>
        )}

        <div className="border-t border-line pt-3">
          {canConfigureSignalingUrl() ? (
            <>
              <label className="block text-[12px] font-medium text-ink">
                Live P2P Signaling Server URL{" "}
                <span className="ml-1 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                  Dev / Self-Hosted
                </span>
              </label>
              <p className="mt-0.5 text-[11.5px] text-muted">
                Paste a custom <code className="font-mono">wss://…</code> signaling URL, or leave
                blank for local same-machine P2P mode. Manuscript text always travels peer-to-peer
                and is never stored on the server.
              </p>
              <div className="mt-2 flex items-center gap-2">
                <Input
                  value={signalUrl}
                  onChange={(e) => setSignalUrl(e.target.value)}
                  placeholder="wss://your-signaling-server.workers.dev"
                  className="flex-1 font-mono text-[12px]"
                />
                <Button
                  size="sm"
                  onClick={() => {
                    setCollabSignalingUrl(signalUrl);
                    toast.success(
                      signalUrl.trim()
                        ? "Live collaboration signaling URL saved"
                        : "Reset to local P2P mode",
                    );
                  }}
                >
                  Save URL
                </Button>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <div className="flex items-center gap-2 text-ink">
                <span className="h-2 w-2 rounded-full bg-ok" />
                <span className="font-medium">Live P2P Co-Authoring Ready</span>
                <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                  Free · Early Access
                </span>
              </div>
              <span className="text-[11.5px] text-muted">
                Peer-to-peer encrypted · never stored on a server
              </span>
            </div>
          )}
        </div>
      </div>
      <GitHubSignInModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          load();
        }}
        onSignedIn={(s) => setAuth(s)}
      />
    </Section>
  );
}

function AboutUpdates() {
  const [version, setVersion] = useState<string | null>(null);
  const phase = useUpdater((s) => s.phase);
  const update = useUpdater((s) => s.update);
  const error = useUpdater((s) => s.error);
  const errorKind = useUpdater((s) => s.errorKind);
  const lastChecked = useUpdater((s) => s.lastChecked);
  // Only report "up to date" after a check the user started on this screen.
  const [checkedHere, setCheckedHere] = useState(false);

  useEffect(() => {
    appVersion().then(setVersion);
  }, []);

  async function onCheck() {
    setCheckedHere(true);
    // A dismissed version should show again when the user asks explicitly.
    clearDismissed();
    await checkForUpdate().catch(() => {});
  }

  const checking = phase === "checking";
  let status: React.ReactNode = null;
  if (checking) status = <span className="text-muted">Checking for updates…</span>;
  else if (phase === "error" && error)
    status = (
      <span className="text-danger">
        {errorKind === "install"
          ? `The update couldn't be installed: ${error}`
          : `Couldn't check for updates: ${error}`}
      </span>
    );
  else if (phase === "downloading" || phase === "installing")
    status = <span className="text-muted">Installing the update…</span>;
  else if (update)
    status = (
      <span className="text-accent">
        Version {update.version} is available. Use the update card to install it.
      </span>
    );
  else if (checkedHere && lastChecked)
    status = (
      <span className="flex items-center gap-1 text-ok">
        <CheckCircle2 size={13} /> You're up to date
      </span>
    );

  return (
    <Section title="About & updates">
      <div className="rounded-lg border border-line bg-sunken/50 p-3">
        <div className="flex items-center gap-3">
          <img src={appIcon} alt="" draggable={false} className="h-12 w-12" />
          <div>
            <div className="font-semibold">PreReviseResearch</div>
            <div className="text-[12px] text-muted">Version {version ?? "…"}</div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={onCheck} disabled={checking}>
            <RefreshCw size={12} className={checking ? "animate-spin" : undefined} />
            Check for updates
          </Button>
          <Button size="sm" variant="ghost" onClick={() => openUrl(releasesUrl())}>
            <ExternalLink size={12} /> Release notes
          </Button>
        </div>
        {status && (
          <div className="mt-2 text-[12px]" role="status" aria-live="polite">
            {status}
          </div>
        )}
      </div>
    </Section>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-[13px] font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Check(props: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-[13px]">
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
        className="accent-[var(--color-accent)]"
      />
      {props.label}
    </label>
  );
}
