import clsx from "clsx";
import { CheckCircle2, FileText, Loader2, ShieldCheck, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button, Dialog } from "@/components/ui";
import type { ConflictResolution, SyncConflict } from "@/lib/types";

interface Props {
  open: boolean;
  conflicts: SyncConflict[];
  resolving: boolean;
  onCancel: () => void;
  onResolve: (resolutions: ConflictResolution[]) => void;
}

type Choice = ConflictResolution["choice"];

const CHOICE_DESCRIPTIONS: Record<Choice, string> = {
  mine: "Uses your local version of this file and updates GitHub with it.",
  theirs: "Uses your co-author's version of this file on your computer.",
  both: "Keeps your version followed by your co-author's version so you can review and blend them together in the editor.",
};

export function ConflictResolverModal({
  open,
  conflicts,
  resolving,
  onCancel,
  onResolve,
}: Props) {
  const [choices, setChoices] = useState<Record<string, Choice>>({});

  // Default each conflicting file cleanly to "mine" so users are never stuck.
  useEffect(() => {
    if (!open) return;
    const initial: Record<string, Choice> = {};
    for (const c of conflicts) {
      initial[c.path] = "mine";
    }
    setChoices(initial);
  }, [open, conflicts]);

  const dialogWidth = useMemo(() => {
    if (typeof window === "undefined") return 820;
    return Math.min(860, Math.max(540, window.innerWidth - 48));
  }, []);

  const handleSelect = (path: string, choice: Choice) => {
    setChoices((prev) => ({ ...prev, [path]: choice }));
  };

  const handleApply = () => {
    const resolutions: ConflictResolution[] = conflicts.map((c) => ({
      path: c.path,
      choice: choices[c.path] ?? "mine",
    }));
    onResolve(resolutions);
  };

  return (
    <Dialog
      open={open}
      onClose={resolving ? () => {} : onCancel}
      title="Choose Which Version to Keep"
      width={dialogWidth}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={resolving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleApply}
            disabled={resolving || conflicts.length === 0}
          >
            {resolving ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                Applying Choices…
              </>
            ) : (
              "Apply Choices & Finish Sync"
            )}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Plain-English header & safety note */}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-ink">
            A co-author edited the same section — choose which version to keep
          </h3>
          <div className="flex items-start gap-2.5 rounded-lg border border-ok/30 bg-ok/10 px-3 py-2.5 text-xs text-ink">
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-ok" />
            <p className="leading-relaxed">
              Don&apos;t worry: a safety backup of your local files was already saved in{" "}
              <span className="font-medium">Snapshots</span>. You can always look back at any
              earlier version later.
            </p>
          </div>
          {conflicts.length > 1 && (
            <p className="text-xs text-muted">
              {conflicts.length} files were edited by both you and a co-author. Pick a choice for
              each file below.
            </p>
          )}
        </div>

        {/* One clear card per conflicting file */}
        <div className="space-y-4">
          {conflicts.map((conflict) => {
            const selected: Choice = choices[conflict.path] ?? "mine";
            const coAuthorLabel = conflict.remoteAuthor
              ? conflict.remoteAuthor
              : "your co-author";

            return (
              <div
                key={conflict.path}
                className="overflow-hidden rounded-xl border border-line bg-panel"
              >
                {/* File header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-sunken/50 px-3.5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText size={14} className="shrink-0 text-accent" />
                    <span className="truncate select-text font-mono text-xs font-semibold text-ink">
                      {conflict.path}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-2.5 py-0.5 text-[11px] text-muted">
                    <Users size={11} />
                    Edited by <span className="font-medium text-ink">{coAuthorLabel}</span>
                  </span>
                </div>

                {/* Side-by-side preview */}
                <div className="grid grid-cols-1 gap-3 p-3.5 md:grid-cols-2">
                  {/* Left: Your Version */}
                  <div
                    className={clsx(
                      "flex flex-col overflow-hidden rounded-lg border transition-colors",
                      selected === "mine" || selected === "both"
                        ? "border-accent/60 bg-panel"
                        : "border-line bg-panel opacity-80",
                    )}
                  >
                    <div className="flex items-center justify-between border-b border-line bg-sunken/40 px-2.5 py-1.5 text-[11px] font-semibold text-ink">
                      <span>Your Version</span>
                      {(selected === "mine" || selected === "both") && (
                        <span className="text-[10px] font-medium text-accent">Included</span>
                      )}
                    </div>
                    <pre className="max-h-56 flex-1 overflow-auto bg-sunken/25 p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-ink select-text">
                      {conflict.localContent ? (
                        conflict.localContent
                      ) : (
                        <span className="italic text-muted">(Empty file)</span>
                      )}
                    </pre>
                  </div>

                  {/* Right: Co-author's Version */}
                  <div
                    className={clsx(
                      "flex flex-col overflow-hidden rounded-lg border transition-colors",
                      selected === "theirs" || selected === "both"
                        ? "border-accent/60 bg-panel"
                        : "border-line bg-panel opacity-80",
                    )}
                  >
                    <div className="flex items-center justify-between border-b border-line bg-sunken/40 px-2.5 py-1.5 text-[11px] font-semibold text-ink">
                      <span className="truncate">
                        Co-author&apos;s Version
                        {conflict.remoteAuthor ? ` (${conflict.remoteAuthor})` : ""}
                      </span>
                      {(selected === "theirs" || selected === "both") && (
                        <span className="shrink-0 text-[10px] font-medium text-accent">
                          Included
                        </span>
                      )}
                    </div>
                    <pre className="max-h-56 flex-1 overflow-auto bg-sunken/25 p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-ink select-text">
                      {conflict.remoteContent ? (
                        conflict.remoteContent
                      ) : (
                        <span className="italic text-muted">(Empty file)</span>
                      )}
                    </pre>
                  </div>
                </div>

                {/* Three clear choice buttons */}
                <div className="space-y-2 border-t border-line bg-sunken/30 px-3.5 py-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {(
                      [
                        { id: "mine", label: "Keep Mine" },
                        { id: "theirs", label: "Keep Theirs" },
                        { id: "both", label: "Keep Both (mine + theirs)" },
                      ] as const
                    ).map((opt) => {
                      const active = selected === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={resolving}
                          onClick={() => handleSelect(conflict.path, opt.id)}
                          className={clsx(
                            "flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors",
                            "disabled:opacity-50",
                            active
                              ? "border-accent bg-accent-soft text-accent shadow-xs"
                              : "border-line bg-panel text-ink hover:bg-sunken",
                          )}
                        >
                          {active && <CheckCircle2 size={14} className="shrink-0" />}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-muted">{CHOICE_DESCRIPTIONS[selected]}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
}
