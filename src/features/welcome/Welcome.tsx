import { open } from "@tauri-apps/plugin-dialog";
import { useQueryClient } from "@tanstack/react-query";
import { FolderOpen, FolderPlus, Clock } from "lucide-react";
import { useState } from "react";
import appIcon from "@/assets/app-icon.svg";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { keys, useSettings } from "@/lib/queries";

export function Welcome() {
  const qc = useQueryClient();
  const { data: settings } = useSettings();
  const [busy, setBusy] = useState(false);

  async function openAt(path: string, creating: boolean) {
    setBusy(true);
    try {
      const check = await api.checkLibrary(path);
      if (!creating && check.exists && !check.isLibrary) {
        const ok = window.confirm(
          "This folder isn't a PreReviseResearch library yet. Create a new library here?",
        );
        if (!ok) return;
      }
      if (check.lock) {
        const ok = window.confirm(
          `This library looks open on "${check.lock.host}" (since ${check.lock.since}). ` +
            "Opening it on two computers at once can corrupt a synced library. Open anyway?",
        );
        if (!ok) return;
      }
      const info = await api.openLibrary(path);
      qc.setQueryData(keys.library, info);
      qc.invalidateQueries({ queryKey: keys.settings });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function pick(creating: boolean) {
    const dir = await open({
      directory: true,
      title: creating ? "Choose a folder for your new library" : "Open an existing library",
    });
    if (typeof dir === "string") openAt(dir, creating);
  }

  return (
    <div className="flex h-full items-center justify-center">
      <div className="w-[480px]">
        <div className="mb-8">
          <img
            src={appIcon}
            alt=""
            draggable={false}
            className="-ml-2 mb-3 h-20 w-20"
          />
          <div className="flex items-center gap-2.5">
            <h1 className="font-serif text-3xl font-semibold tracking-tight">PreReviseResearch</h1>
            {import.meta.env.DEV && (
              <span
                title="Development build — isolated from installed production app"
                className="rounded-md bg-accent-soft px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-accent"
              >
                DEV
              </span>
            )}
          </div>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">
            Collect papers, read and annotate them, write in LaTeX with a live PDF, and take each
            manuscript through review and revision, all in one place.
          </p>
          {import.meta.env.DEV && (
            <p className="mt-2 text-[12px] text-muted">
              Running in isolated development mode — settings, WebView data, and updates are
              separated from any installed production copy.
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <ChoiceCard
            icon={<FolderPlus size={20} />}
            title="New library"
            text="Pick an empty folder. Put it inside iCloud, Dropbox or OneDrive to sync it between computers."
            onClick={() => pick(true)}
            disabled={busy}
          />
          <ChoiceCard
            icon={<FolderOpen size={20} />}
            title="Open library"
            text="Open a library folder you created before."
            onClick={() => pick(false)}
            disabled={busy}
          />
        </div>

        {!!settings?.recentLibraries.length && (
          <div className="mt-8">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted">
              <Clock size={12} /> Recent
            </div>
            <div className="divide-y divide-line rounded-lg border border-line bg-panel">
              {settings.recentLibraries.map((p) => (
                <button
                  key={p}
                  disabled={busy}
                  onClick={() => openAt(p, false)}
                  className="block w-full truncate px-3 py-2 text-left font-mono text-[12px] hover:bg-sunken"
                  title={p}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ChoiceCard(props: {
  icon: React.ReactNode;
  title: string;
  text: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={props.onClick}
      disabled={props.disabled}
      className="rounded-xl border border-line bg-panel p-4 text-left transition hover:border-accent hover:shadow-sm disabled:opacity-50"
    >
      <div className="mb-2 text-accent">{props.icon}</div>
      <div className="mb-1 font-semibold">{props.title}</div>
      <div className="text-[12px] leading-snug text-muted">{props.text}</div>
    </button>
  );
}
