import { useQueryClient } from "@tanstack/react-query";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useEffect, useState } from "react";
import { Button, Field, Input, Select } from "@/components/ui";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { keys, useLibrary, useSaveSettings, useSettings } from "@/lib/queries";
import type { Settings } from "@/lib/types";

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
      </div>
    </div>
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
