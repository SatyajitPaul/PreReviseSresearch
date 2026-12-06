import type { Stage } from "@/lib/types";

/** Ordered like the submission pipeline (mirrors `projects::STAGES` in Rust). */
export const STAGES: Stage[] = [
  "idea",
  "drafting",
  "internal_review",
  "submitted",
  "under_review",
  "revise",
  "resubmitted",
  "accepted",
  "rejected",
];

export const STAGE_LABEL: Record<string, string> = {
  idea: "Idea",
  drafting: "Drafting",
  internal_review: "Internal review",
  submitted: "Submitted",
  under_review: "Under review",
  revise: "Revise",
  resubmitted: "Resubmitted",
  accepted: "Accepted",
  rejected: "Rejected",
};

/** Terminal stages: muted on the board. */
export const DONE_STAGES: ReadonlySet<string> = new Set(["accepted", "rejected"]);

/** Dot colour per stage, theme tokens only (works in light and dark). */
export const STAGE_DOT: Record<string, string> = {
  idea: "bg-muted/50",
  drafting: "bg-muted",
  internal_review: "bg-accent/50",
  submitted: "bg-accent",
  under_review: "bg-accent",
  revise: "bg-warn",
  resubmitted: "bg-accent",
  accepted: "bg-ok",
  rejected: "bg-danger",
};

/** Pill colours (text + soft background) per stage. */
export const STAGE_PILL: Record<string, string> = {
  idea: "bg-sunken text-muted",
  drafting: "bg-sunken text-ink",
  internal_review: "bg-accent-soft text-accent",
  submitted: "bg-accent-soft text-accent",
  under_review: "bg-accent-soft text-accent",
  revise: "bg-warn/15 text-warn",
  resubmitted: "bg-accent-soft text-accent",
  accepted: "bg-ok/15 text-ok",
  rejected: "bg-danger/10 text-danger",
};

export const stageLabel = (s: string) => STAGE_LABEL[s] ?? s;
