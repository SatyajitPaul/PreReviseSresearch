// In-app auto-update: wraps @tauri-apps/plugin-updater and @tauri-apps/plugin-process.
// The plugin modules are imported dynamically so they stay out of the main chunk.
import { create } from "zustand";
import type { Update } from "@tauri-apps/plugin-updater";

/** Fallback when no update metadata is available (matches the repo's origin remote). */
export const RELEASES_URL = "https://github.com/SatyajitPaul/PreReviseSresearch/releases";

/** Fired on `window` right before an update is installed so editors can flush saves. */
export const BEFORE_UPDATE_EVENT = "prr:before-update";

const STARTUP_DELAY_MS = 10_000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const FLUSH_WAIT_MS = 300;

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  date?: string;
  notes?: string;
  /** GitHub releases page derived from the asset URLs in latest.json, if any. */
  releasesUrl?: string;
}

type Phase = "idle" | "checking" | "available" | "downloading" | "installing" | "error";

interface UpdaterState {
  phase: Phase;
  update: UpdateInfo | null;
  /** 0–100, or null when the download size is unknown. */
  progress: number | null;
  error: string | null;
  /** Version the user dismissed with "Later"; the banner stays hidden for it. */
  dismissed: string | null;
  lastChecked: number | null;
}

export const useUpdater = create<UpdaterState>(() => ({
  phase: "idle",
  update: null,
  progress: null,
  error: null,
  dismissed: null,
  lastChecked: null,
}));

let pending: Update | null = null;

function message(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  return String(e);
}

/**
 * Check the update endpoint. Resolves to the update (or null when up to date).
 * With `silent`, failures only `console.warn` and leave the error state alone.
 */
export async function checkForUpdate(opts: { silent?: boolean } = {}): Promise<UpdateInfo | null> {
  const s = useUpdater.getState();
  if (s.phase === "checking" || s.phase === "downloading" || s.phase === "installing") {
    return s.update;
  }
  useUpdater.setState({ phase: "checking", error: null });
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
    useUpdater.setState((st) => ({ phase: "error", error: msg, update: st.update }));
    throw e;
  }
}

/** Hide the banner for the current version until a newer one is found. */
export function dismissUpdate() {
  const v = useUpdater.getState().update?.version ?? null;
  useUpdater.setState({ dismissed: v });
}

/** Flush editors, download + install with progress, then relaunch. */
export async function installUpdate(): Promise<void> {
  if (!pending) throw new Error("No update available");
  const update = pending;
  useUpdater.setState({ phase: "downloading", progress: 0, error: null });
  try {
    window.dispatchEvent(new Event(BEFORE_UPDATE_EVENT));
    await new Promise((r) => setTimeout(r, FLUSH_WAIT_MS));

    let total = 0;
    let received = 0;
    await update.downloadAndInstall((ev) => {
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
          useUpdater.setState({ phase: "installing", progress: 100 });
          break;
      }
    });
    useUpdater.setState({ phase: "installing", progress: 100 });
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  } catch (e) {
    useUpdater.setState({ phase: "error", error: message(e) });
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

/** Start the automatic checks: 10 s after start-up, then every 6 h. Returns a stop function. */
export function startAutoCheck(): () => void {
  if (import.meta.env.DEV) return () => {};
  const run = () => void checkForUpdate({ silent: true }).catch(() => {});
  const t = setTimeout(run, STARTUP_DELAY_MS);
  const i = setInterval(run, CHECK_INTERVAL_MS);
  return () => {
    clearTimeout(t);
    clearInterval(i);
  };
}
