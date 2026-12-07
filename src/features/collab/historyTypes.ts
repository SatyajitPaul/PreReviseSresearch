import type { GitHubCommitEntry, Snapshot } from "@/lib/types";

export type HistorySource = "local" | "github";
export type HistoryFilter = "all" | "github" | "local";

export interface UnifiedHistoryItem {
  key: string;
  source: HistorySource;
  id: string;
  shortId: string;
  title: string;
  note: string;
  at: string;
  authorName: string;
  authorLogin: string;
  authorAvatarUrl: string;
  htmlUrl: string | null;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

function splitMessage(message: string): { title: string; note: string } {
  const normalized = message.replace(/\r\n?/g, "\n");
  const [first = "", ...rest] = normalized.split("\n");
  const title = first.trim() || "Saved version";
  const note = rest.join("\n").trim();
  return { title, note };
}

function parseTimestamp(iso: string): number {
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? Number.NEGATIVE_INFINITY : ts;
}

/**
 * Merges local snapshots and GitHub commits into a single collaboration timeline,
 * sorted newest-first by ISO timestamp `at`.
 */
export function mergeHistory(
  local: Snapshot[],
  github: GitHubCommitEntry[],
  filter: HistoryFilter = "all",
): UnifiedHistoryItem[] {
  const items: UnifiedHistoryItem[] = [];

  if (filter === "all" || filter === "local") {
    for (const snap of local) {
      const { title, note } = splitMessage(snap.message);
      items.push({
        key: `local:${snap.id}`,
        source: "local",
        id: snap.id,
        shortId: snap.shortId || snap.id.slice(0, 7),
        title,
        note,
        at: snap.at,
        authorName: "This computer",
        authorLogin: "",
        authorAvatarUrl: "",
        htmlUrl: null,
      });
    }
  }

  if (filter === "all" || filter === "github") {
    for (const commit of github) {
      const { title, note } = splitMessage(commit.message);
      const authorLogin = commit.authorLogin.trim();
      const authorName = commit.authorName.trim() || authorLogin || "Co-author";
      items.push({
        key: `github:${commit.sha}`,
        source: "github",
        id: commit.sha,
        shortId: commit.shortSha || commit.sha.slice(0, 7),
        title,
        note,
        at: commit.at,
        authorName,
        authorLogin,
        authorAvatarUrl: commit.authorAvatarUrl,
        htmlUrl: commit.htmlUrl || null,
      });
    }
  }

  items.sort((a, b) => {
    const diff = parseTimestamp(b.at) - parseTimestamp(a.at);
    if (diff !== 0) return diff;
    // Deterministic tie-breaker when timestamps match: prefer GitHub entry first.
    if (a.source !== b.source) return a.source === "github" ? -1 : 1;
    return a.key.localeCompare(b.key);
  });

  return items;
}

/**
 * Returns clean 1–2 uppercase initials for an author's avatar fallback.
 */
export function initialsFor(name: string): string {
  const cleaned = name.trim().replace(/^@+/, "");
  if (!cleaned) return "?";

  const tokens = cleaned
    .split(/[\s._-]+/)
    .map((part) => part.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ""))
    .filter(Boolean);

  if (tokens.length === 0) return "?";
  if (tokens.length === 1) {
    return tokens[0].charAt(0).toUpperCase();
  }
  const first = tokens[0].charAt(0);
  const last = tokens[tokens.length - 1].charAt(0);
  return (first + last).toUpperCase();
}

/**
 * Plain-English relative timestamp for timeline rows:
 * "Just now", "12m ago", "3h ago", "Yesterday", "Dec 4", or "Dec 4, 2025".
 */
export function formatShortRelative(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime()) || Number.isNaN(now.getTime())) {
    return iso;
  }

  const diffMs = now.getTime() - date.getTime();

  // Treat minor clock skew (up to 1 minute ahead) as "Just now".
  if (diffMs < MINUTE_MS && diffMs > -MINUTE_MS) {
    return "Just now";
  }

  if (diffMs >= MINUTE_MS && diffMs < HOUR_MS) {
    const mins = Math.floor(diffMs / MINUTE_MS);
    return `${mins}m ago`;
  }

  if (diffMs >= HOUR_MS && diffMs < DAY_MS) {
    const hours = Math.floor(diffMs / HOUR_MS);
    return `${hours}h ago`;
  }

  if (diffMs >= DAY_MS && diffMs < 2 * DAY_MS) {
    return "Yesterday";
  }

  const month = MONTHS[date.getMonth()];
  const day = date.getDate();
  if (date.getFullYear() === now.getFullYear()) {
    return `${month} ${day}`;
  }
  return `${month} ${day}, ${date.getFullYear()}`;
}
