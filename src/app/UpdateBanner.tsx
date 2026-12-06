import { ChevronRight, Download, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui";
import { toast } from "@/components/toast";
import { dismissUpdate, installUpdate, useUpdater } from "@/lib/updater";

/**
 * Floating bottom-left card announcing an available update. Mounted once at the app root,
 * so it also shows on the Welcome screen; `besideRail` shifts it right of the Shell's rail.
 */
export function UpdateBanner({ besideRail = false }: { besideRail?: boolean }) {
  const update = useUpdater((s) => s.update);
  const phase = useUpdater((s) => s.phase);
  const progress = useUpdater((s) => s.progress);
  const error = useUpdater((s) => s.error);
  const errorKind = useUpdater((s) => s.errorKind);
  const dismissed = useUpdater((s) => s.dismissed);
  const [open, setOpen] = useState(false);

  const busy = phase === "downloading" || phase === "installing";
  const visible = !!update && (busy || update.version !== dismissed);

  if (!visible || !update) return null;

  async function onInstall() {
    try {
      await installUpdate();
    } catch (e) {
      toast.error(`Update failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return (
    <section
      role="region"
      aria-label="Update available"
      aria-live="polite"
      // Esc inside the card = Later (never mid-install).
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) dismissUpdate();
      }}
      className={`fixed bottom-3 z-40 ${besideRail ? "left-[78px]" : "left-3"} w-80 rounded-xl border border-line bg-panel p-3 shadow-lg`}
    >
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
          <Download size={15} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold leading-snug">
            PreReviseResearch {update.version} is available
          </div>
          <div className="text-[11px] text-muted">You have {update.currentVersion}</div>
        </div>
        {!busy && (
          <button
            onClick={dismissUpdate}
            aria-label="Dismiss until the next update"
            className="rounded p-0.5 text-muted hover:bg-sunken hover:text-ink"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {update.notes && (
        <div className="mt-2">
          <button
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="flex items-center gap-1 rounded text-[12px] font-medium text-accent hover:underline"
          >
            <ChevronRight size={13} className={open ? "rotate-90 transition" : "transition"} />
            What's new
          </button>
          {open && (
            <div className="mt-1.5 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-md border border-line bg-sunken p-2 text-[12px] leading-relaxed select-text">
              {update.notes}
            </div>
          )}
        </div>
      )}

      {busy ? (
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-[11px] text-muted">
            <span>{phase === "installing" ? "Saving your work and installing…" : "Downloading…"}</span>
            {progress !== null && phase === "downloading" && <span>{progress}%</span>}
          </div>
          <div
            className="h-1.5 overflow-hidden rounded-full bg-sunken"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress ?? undefined}
          >
            <div
              className={
                progress === null
                  ? "h-full w-1/3 animate-pulse rounded-full bg-accent"
                  : "h-full rounded-full bg-accent transition-[width]"
              }
              style={progress === null ? undefined : { width: `${progress}%` }}
            />
          </div>
          <div className="mt-1.5 text-[11px] text-muted">
            Keep working. Your edits are saved automatically before the app restarts.
          </div>
        </div>
      ) : (
        <>
          {phase === "error" && error && (
            <div className="mt-2 text-[11px] text-danger">
              {errorKind === "install"
                ? "The update couldn't be installed: "
                : "Couldn't check for updates: "}
              {error}
            </div>
          )}
          <div className="mt-3 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={dismissUpdate}>
              Later
            </Button>
            <Button size="sm" variant="primary" onClick={onInstall}>
              Update &amp; restart
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
