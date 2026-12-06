// In-app auto-update: wraps @tauri-apps/plugin-updater and @tauri-apps/plugin-process.
// The plugin modules are imported dynamically so they stay out of the main chunk.
import { create } from "zustand";
import type { Update } from "@tauri-apps/plugin-updater";

/** Fallback when no update metadata is available (matches the repo's origin remote). */
export const RELEASES_URL = "https://github.com/SatyajitPaul/PreReviseSresearch/releases";

/**
 * Fired on `window` after the update is downloaded and right before it is installed, so
 * editors can flush pending saves. (On Windows the installer exits the app immediately.)
 */
export const BEFORE_UPDATE_EVENT = "prr:before-update";

const STARTUP_DELAY_MS = 10_000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const FLUSH_WAIT_MS = 300;
const DISMISSED_KEY = "prr.update.dismissed";

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  date?: string;
  notes?: string;
  /** GitHub releases page derived from the asset URLs in latest.json, if any. */
  releasesUrl?: string;
}

type Phase = "idle" | "checking" | "available" | "downloading" | "installing" | "error";
export type UpdateErrorKind = "check" | "install";

interface UpdaterState {
  phase: Phase;
  update: UpdateInfo | null;
  /** 0–100, or null when the download size is unknown. */
  progress: number | null;
  error: string | null;
  /** Which operation produced `error`. */
  errorKind: UpdateErrorKind | null;
  /** Version the user dismissed with "Later"; the banner stays hidden for it. */
  dismissed: string | null;
  lastChecked: number | null;
}

function readDismissed(): string | null {
  try {
    return localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}

function writeDismissed(v: string | null) {
  try {
    if (v) localStorage.setItem(DISMISSED_KEY, v);
    else localStorage.removeItem(DISMISSED_KEY);
  } catch {
    /* storage unavailable: keep it in memory only */
  }
}

export const useUpdater = create<UpdaterState>(() => ({
  phase: "idle",
  update: null,
  progress: null,
  error: null,
  errorKind: null,
  dismissed: readDismissed(),
  lastChecked: null,
}));

let pending: Update | null = null;

function message(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  return String(e);
}

function isBusy(phase: Phase) {
  return phase === "checking" || phase === "downloading" || phase === "installing";
}

/**
 * Check the update endpoint. Resolves to the update (or null when up to date).
 * With `silent`, failures only `console.warn` and leave the error state alone.
 */
export async function checkForUpdate(opts: { silent?: boolean } = {}): Promise<UpdateInfo | null> {
  const s = useUpdater.getState();
  if (isBusy(s.phase)) return s.update;
  useUpdater.setState({ phase: "checking", error: null, errorKind: null });
  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const found = await check({ timeout: 30_000 });
    const prev = pending;
    pending = found;
    if (prev && prev !== found) prev.close().catch(() => {});
    if (!found) {
      useUpdater.setState({ phase: "idle", update: null, lastChecked: Date.now() });
      return null;
    }
    const info: UpdateInfo = {
      version: found.version,
      currentVersion: found.currentVersion,
      date: found.date,
      notes: found.body,
      releasesUrl: releasesFromRaw(found.rawJson),
    };
    useUpdater.setState({ phase: "available", update: info, lastChecked: Date.now() });
    return info;
  } catch (e) {
    const msg = message(e);
    if (opts.silent) {
      console.warn("[updater] check failed:", msg);
      useUpdater.setState((st) => ({ phase: st.update ? "available" : "idle" }));
      return null;
    }
    useUpdater.setState({ phase: "error", error: msg, errorKind: "check" });
    throw e;
  }
}

/** Hide the banner for the current version (persisted) until a newer one is found. */
export function dismissUpdate() {
  const v = useUpdater.getState().update?.version ?? null;
  writeDismissed(v);
  useUpdater.setState({ dismissed: v });
}

/** Forget a "Later" choice, e.g. when the user checks for updates explicitly. */
export function clearDismissed() {
  writeDismissed(null);
  useUpdater.setState({ dismissed: null });
}

/**
 * Download (with progress), then flush editors, then install and relaunch.
 * Editors keep autosaving during the download; the flush happens only once the package is
 * ready, because on Windows the installer terminates the app as soon as install starts.
 */
export async function installUpdate(): Promise<void> {
  if (import.meta.env.DEV) {
    throw new Error(
      "In-app updates are disabled in development builds so the installed production app is not overwritten.",
    );
  }
  const { phase } = useUpdater.getState();
  if (phase === "downloading" || phase === "installing") return;
  if (!pending) throw new Error("No update available");
  const update = pending;
  useUpdater.setState({ phase: "downloading", progress: 0, error: null, errorKind: null });
  try {
    let total = 0;
    let received = 0;
    await update.download((ev) => {
      switch (ev.event) {
        case "Started":
          total = ev.data.contentLength ?? 0;
          useUpdater.setState({ progress: total ? 0 : null });
          break;
        case "Progress":
          received += ev.data.chunkLength;
          if (total) {
            useUpdater.setState({ progress: Math.min(100, Math.round((received / total) * 100)) });
          }
          break;
        case "Finished":
          useUpdater.setState({ progress: 100 });
          break;
      }
    });

    useUpdater.setState({ phase: "installing", progress: 100 });
    window.dispatchEvent(new Event(BEFORE_UPDATE_EVENT));
    await new Promise((r) => setTimeout(r, FLUSH_WAIT_MS));

    await update.install();
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  } catch (e) {
    useUpdater.setState({ phase: "error", error: message(e), errorKind: "install" });
    throw e;
  }
}

/** Current app version from Tauri (falls back to "dev" outside Tauri). */
export async function appVersion(): Promise<string> {
  try {
    const { getVersion } = await import("@tauri-apps/api/app");
    return await getVersion();
  } catch {
    return "dev";
  }
}

/** Find `https://github.com/<owner>/<repo>/releases` in latest.json's platform URLs. */
function releasesFromRaw(raw: Record<string, unknown>): string | undefined {
  const platforms = raw?.platforms;
  if (!platforms || typeof platforms !== "object") return undefined;
  for (const p of Object.values(platforms as Record<string, { url?: unknown }>)) {
    const url = typeof p?.url === "string" ? p.url : "";
    const m = url.match(/^(https:\/\/github\.com\/[^/]+\/[^/]+\/releases)\//);
    if (m) return m[1];
  }
  return undefined;
}

/** Releases page URL, derived from the update metadata when available. */
export function releasesUrl(): string {
  const u = useUpdater.getState().update;
  return u?.releasesUrl ?? RELEASES_URL;
}

let autoStarted = false;

/**
 * Start the automatic checks once per app session: 10 s after start-up, then every 6 h.
 * Skipped in dev. Returns a stop function.
 */
export function startAutoCheck(): () => void {
  if (import.meta.env.DEV || autoStarted) return () => {};
  autoStarted = true;
  const run = () => void checkForUpdate({ silent: true }).catch(() => {});
  const t = setTimeout(run, STARTUP_DELAY_MS);
  const i = setInterval(run, CHECK_INTERVAL_MS);
  return () => {
    autoStarted = false;
    clearTimeout(t);
    clearInterval(i);
  };
}
