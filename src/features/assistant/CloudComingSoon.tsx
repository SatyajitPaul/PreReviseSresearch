// M10 Paper Intelligence — Pro cloud "Coming soon" placeholders (contract §10.1).
// Display only: no network, no plan or entitlement checks. Pro replaces this single file.
import clsx from "clsx";
import { Cloud, Lock } from "lucide-react";
import { toast } from "@/components/toast";

const SOON_TOAST =
  "Cloud answers are coming soon in PreReviseResearch Pro. Paper Intelligence keeps answering locally on this computer.";

function ProSoonBadge() {
  return (
    <span className="inline-flex items-center gap-0.5 rounded bg-accent-soft px-1 py-px text-[9px] font-semibold uppercase tracking-wide text-accent">
      <Lock size={8} /> Pro · Soon
    </span>
  );
}

/** Settings → Paper Intelligence row shown below the local model. */
export function CloudAnswersComingSoonRow() {
  return (
    <button
      type="button"
      onClick={() => toast.info(SOON_TOAST)}
      title="Pro feature — coming soon"
      className="flex w-full items-start gap-2 rounded-md border border-dashed border-line bg-sunken/70 px-3 py-2 text-left text-muted transition hover:border-accent/50 hover:text-ink"
    >
      <Cloud size={14} className="mt-0.5 shrink-0 text-accent" />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-[12px] font-medium">
          Cloud answers <ProSoonBadge />
        </span>
        <span className="mt-0.5 block text-[11.5px]">
          Ask a larger cloud model when the local one is unsure. Only the quoted passages would be
          sent, with your consent.
        </span>
      </span>
    </button>
  );
}

/** Shown beside "related passages" on abstained or low-confidence answers (Phase 2). */
export function AskCloudComingSoonButton({ compact = false }: { compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        toast.info(SOON_TOAST);
      }}
      title="Pro feature — coming soon"
      className={clsx(
        "inline-flex items-center gap-1 rounded-md border border-dashed border-line bg-sunken/70 text-muted transition hover:border-accent/50 hover:text-ink",
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-1 text-[11px]",
      )}
    >
      <Cloud size={compact ? 10 : 11} className="text-accent" />
      <span>Ask cloud</span>
      <ProSoonBadge />
    </button>
  );
}
