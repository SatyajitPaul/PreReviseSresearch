// Frictionless automatic GitHub sync helper used after snapshots & live sessions.
import { api, errorMessage } from "@/lib/ipc";
import type { Project } from "@/lib/types";

export type AutoSyncOutcome =
  | { kind: "skipped" }
  | {
      kind: "synced";
      status: "up_to_date" | "pushed" | "pulled" | "merged";
      summary: string;
      filesUpdated: string[];
    }
  | { kind: "conflict"; count: number }
  | { kind: "offline"; reason: string };

/**
 * If the project is linked to a GitHub repository and the user is signed in,
 * silently sync the new snapshot to GitHub so local and GitHub stay identical.
 * Never throws: offline or network failures degrade gracefully to a local-only save.
 */
export async function syncSnapshotToGitHubIfConnected(
  project: Pick<Project, "id" | "githubOwner" | "githubRepo">,
  message: string,
  coAuthors: string[] = [],
): Promise<AutoSyncOutcome> {
  if (!project.githubOwner || !project.githubRepo) {
    return { kind: "skipped" };
  }
  try {
    const auth = await api.githubAuthStatus();
    if (!auth.signedIn) {
      return { kind: "skipped" };
    }
    const res = await api.githubSyncProject(project.id, message, coAuthors, []);
    if (res.status === "conflict") {
      return { kind: "conflict", count: res.conflicts.length };
    }
    return {
      kind: "synced",
      status: res.status,
      summary: res.summary,
      filesUpdated: res.filesUpdated,
    };
  } catch (e) {
    return { kind: "offline", reason: errorMessage(e) };
  }
}

/** Format a friendly, low-cognitive-load toast message for a snapshot + auto-sync outcome. */
export function formatSnapshotToast(
  shortId: string,
  outcome: AutoSyncOutcome,
): {
  kind: "success" | "info";
  text: string;
} {
  switch (outcome.kind) {
    case "synced":
      return {
        kind: "success",
        text:
          outcome.status === "up_to_date"
            ? `Saved snapshot ${shortId} · Already synced with GitHub`
            : `Saved snapshot ${shortId} & synced to GitHub`,
      };
    case "conflict":
      return {
        kind: "info",
        text: `Saved locally (${shortId}). A co-author also edited the same lines — choose which version to keep.`,
      };
    case "offline":
      return {
        kind: "info",
        text: `Saved locally (${shortId}). Couldn't reach GitHub right now — it will sync when you're back online.`,
      };
    case "skipped":
      return {
        kind: "success",
        text: `Snapshot ${shortId} saved`,
      };
  }
}

/** Format a friendly toast message when leaving a live co-authoring session. */
export function formatLeaveLiveToast(outcome: AutoSyncOutcome): {
  kind: "success" | "info";
  text: string;
} {
  switch (outcome.kind) {
    case "synced":
      return {
        kind: "success",
        text:
          outcome.status === "up_to_date"
            ? "Left live editing · Up to date with GitHub"
            : "Left live editing · Latest edits saved to GitHub",
      };
    case "conflict":
      return {
        kind: "info",
        text: "Left live editing · Saved locally (open Share · Sync to resolve a co-author conflict).",
      };
    case "offline":
      return {
        kind: "info",
        text: "Left live editing · Saved locally (will sync to GitHub when you're back online).",
      };
    case "skipped":
      return {
        kind: "info",
        text: "Left live editing",
      };
  }
}
