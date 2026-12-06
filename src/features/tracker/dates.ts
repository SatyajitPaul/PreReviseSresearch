// Pure date helpers for deadline badges and notifications (contract: docs/contracts/m7-tracker.md).

const DAY_MS = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse a plain `YYYY-MM-DD` as a local calendar date, or null when invalid. */
export function parseLocalDate(s: string | null | undefined): Date | null {
  const m = ISO_DATE.exec((s ?? "").trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const date = new Date(y, mo, d);
  // Reject rollovers like 2026-02-31.
  if (date.getFullYear() !== y || date.getMonth() !== mo || date.getDate() !== d) return null;
  return date;
}

/** Whole local calendar days from `today` to `due` ("2026-12-07" vs Dec 6 → 1). Invalid → NaN. */
export function daysUntil(due: string, today: Date): number {
  const d = parseLocalDate(due);
  if (!d || Number.isNaN(today.getTime())) return NaN;
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  // Round, so DST transitions (23/25-hour days) don't shift the count.
  return Math.round((d.getTime() - t.getTime()) / DAY_MS);
}

export type DeadlineTone = "overdue" | "soon" | "normal" | "none";

export function deadlineTone(daysLeft: number): DeadlineTone {
  if (Number.isNaN(daysLeft)) return "none";
  if (daysLeft < 0) return "overdue";
  if (daysLeft <= 7) return "soon";
  return "normal";
}

export function formatDaysLeft(daysLeft: number): string {
  if (Number.isNaN(daysLeft)) return "";
  if (daysLeft === 0) return "Due today";
  const n = Math.abs(daysLeft);
  const unit = n === 1 ? "day" : "days";
  return daysLeft > 0 ? `${n} ${unit} left` : `${n} ${unit} overdue`;
}

/** "Dec 6, 2026" for a `YYYY-MM-DD`, or the raw string when it doesn't parse. */
export function formatPlainDate(s: string): string {
  const d = parseLocalDate(s);
  return d ? d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : s;
}

/** Local date + time for an RFC 3339 timestamp. */
export function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
