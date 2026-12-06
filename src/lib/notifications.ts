// Deadline notifications (contract: docs/contracts/m7-tracker.md).
import { formatDaysLeft } from "@/features/tracker/dates";
import { api } from "./ipc";
import type { DeadlineAlert } from "./types";

const STORAGE_KEY = "prr.notified";
const MAX_KEYS = 500;
const CHECK_INTERVAL_MS = 60 * 60 * 1000;
/** How far ahead to ask the backend; we only notify at 7, 1 and 0 days. */
const WINDOW_DAYS = 7;
const NOTIFY_AT = new Set([7, 1, 0]);

export function notificationKey(a: DeadlineAlert): string {
  return `${a.kind}:${a.projectId}:${a.roundNo ?? 0}:${a.due}:${a.daysLeft}`;
}

export function pickNotifications(alerts: DeadlineAlert[], sent: Set<string>): DeadlineAlert[] {
  return alerts.filter((a) => NOTIFY_AT.has(a.daysLeft) && !sent.has(notificationKey(a)));
}

export function notificationText(a: DeadlineAlert): { title: string; body: string } {
  const title =
    a.kind === "review_due" ? `Reviews due: ${a.projectTitle}` : `Deadline: ${a.projectTitle}`;
  const body = formatDaysLeft(a.daysLeft) + (a.kind === "review_due" ? ` (round ${a.roundNo})` : "");
  return { title, body };
}

/**
 * `localStorage["prr.notified"]` holds `{ [libraryRoot]: key[] }` (at most 500 keys each), so two
 * libraries with the same project ids don't silence each other. A legacy flat array is adopted by
 * the current library.
 */
type SentStore = Record<string, string[]>;

const strings = (x: unknown): string[] =>
  Array.isArray(x) ? x.filter((k): k is string => typeof k === "string") : [];

function loadStore(root: string): SentStore {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    if (Array.isArray(v)) return { [root]: strings(v) };
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, strings(x)]));
    }
  } catch {
    // Corrupt value: start over.
  }
  return {};
}

function saveStore(store: SentStore) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Storage full or unavailable: worst case we notify twice.
  }
}

let running = false;
/** Once the user declined, don't ask again in this app session. */
let permissionDenied = false;

async function checkOnce() {
  if (running || permissionDenied) return;
  running = true;
  try {
    const lib = await api.currentLibrary();
    if (!lib) return;
    const alerts = await api.upcomingDeadlines(WINDOW_DAYS);
    const store = loadStore(lib.root);
    const sentList = store[lib.root] ?? [];
    const due = pickNotifications(alerts, new Set(sentList));
    if (!due.length) return;
    // Loaded lazily: keeps the plugin out of the main chunk and out of unit tests.
    const n = await import("@tauri-apps/plugin-notification");
    let granted = await n.isPermissionGranted();
    if (!granted) granted = (await n.requestPermission()) === "granted";
    if (!granted) {
      permissionDenied = true;
      return;
    }
    for (const a of due) {
      n.sendNotification(notificationText(a));
      sentList.push(notificationKey(a));
    }
    store[lib.root] = sentList.slice(-MAX_KEYS);
    saveStore(store);
  } catch (e) {
    console.warn("deadline check failed", e);
  } finally {
    running = false;
  }
}

/** Check now, then hourly. Returns a cleanup that stops the checks. */
export function startDeadlineChecks(): () => void {
  void checkOnce();
  const i = setInterval(() => void checkOnce(), CHECK_INTERVAL_MS);
  return () => clearInterval(i);
}
