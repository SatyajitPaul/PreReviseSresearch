import { useQueryClient } from "@tanstack/react-query";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { CheckCircle2, ExternalLink, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import appIcon from "@/assets/app-icon.svg";
import { Button, Field, Input, Select } from "@/components/ui";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { keys, useLibrary, useSaveSettings, useSettings } from "@/lib/queries";
import type { Settings } from "@/lib/types";
import { appVersion, checkForUpdate, clearDismissed, releasesUrl, useUpdater } from "@/lib/updater";
import { OfflineTexSection } from "./OfflineTexSection";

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
    await api.closeLibrary();
    qc.setQueryData(keys.library, null);
    qc.invalidateQueries({ queryKey: keys.settings });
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
                onClick={() => library && revealItemInDir(library.root + "/prr.sqlite")}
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
          <OfflineTexSection />
        </div>

        <div className="mt-10">
          <AboutUpdates />
        </div>
      </div>
    </div>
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
