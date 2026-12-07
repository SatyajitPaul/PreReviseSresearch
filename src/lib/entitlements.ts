export type PlanTier = "early_access" | "free" | "pro";

export interface FeatureAccess {
  tier: PlanTier;
  githubSync: boolean;
  liveP2pCollab: boolean;
  liveCollabBadge: string | null;
}

const PLAN_TIER_STORAGE_KEY = "prr.planTier";
const SIGNALING_URL_STORAGE_KEY = "prr.collabSignalingUrl";

function isPlanTier(value: string | null): value is PlanTier {
  return value === "early_access" || value === "free" || value === "pro";
}

function safeLocalStorage(): Storage | null {
  try {
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  return null;
}

/**
 * Returns the active plan tier for feature gating.
 * Defaults to `"early_access"` so early users get live P2P collaboration free,
 * while keeping a clean entitlement boundary for future Pro licensing.
 */
export function getActivePlanTier(): PlanTier {
  const storage = safeLocalStorage();
  const stored = storage?.getItem(PLAN_TIER_STORAGE_KEY)?.trim() ?? null;
  if (isPlanTier(stored)) {
    return stored;
  }
  return "early_access";
}

/**
 * Resolves feature flags for a given plan tier.
 */
export function getFeatureAccess(tier: PlanTier = getActivePlanTier()): FeatureAccess {
  switch (tier) {
    case "early_access":
      return {
        tier: "early_access",
        githubSync: true,
        liveP2pCollab: true,
        liveCollabBadge: "Free · Early Access",
      };
    case "free":
      return {
        tier: "free",
        githubSync: true,
        liveP2pCollab: false,
        liveCollabBadge: "Pro",
      };
    case "pro":
      return {
        tier: "pro",
        githubSync: true,
        liveP2pCollab: true,
        liveCollabBadge: null,
      };
  }
}

/**
 * Returns true when a release build has `VITE_COLLAB_SIGNALING_URL` baked in at build time.
 */
export function hasBuiltInSignalingUrl(): boolean {
  const envUrl = (import.meta.env?.VITE_COLLAB_SIGNALING_URL as string | undefined)?.trim();
  return Boolean(envUrl);
}

/**
 * Only show/allow overriding the signaling URL in development builds or self-hosted builds
 * compiled without a built-in `VITE_COLLAB_SIGNALING_URL`.
 */
export function canConfigureSignalingUrl(): boolean {
  return Boolean(import.meta.env?.DEV) || !hasBuiltInSignalingUrl();
}

/**
 * Returns the configured WebRTC signaling server URL (or `"local"` for same-device testing).
 * In production builds with a built-in URL, returns the built-in URL directly so users
 * cannot accidentally break collaboration; otherwise checks `localStorage` first.
 */
export function getCollabSignalingUrl(): string {
  const envUrl = (import.meta.env?.VITE_COLLAB_SIGNALING_URL as string | undefined)?.trim() ?? "";
  if (envUrl && !import.meta.env?.DEV) {
    return envUrl;
  }
  const storage = safeLocalStorage();
  const saved = storage?.getItem(SIGNALING_URL_STORAGE_KEY)?.trim();
  if (saved) {
    return saved;
  }
  return envUrl;
}

/**
 * Persists or clears the user's custom collaboration signaling URL in `localStorage`.
 */
export function setCollabSignalingUrl(url: string): void {
  const storage = safeLocalStorage();
  if (!storage) return;
  const trimmed = url.trim();
  if (trimmed.length > 0) {
    storage.setItem(SIGNALING_URL_STORAGE_KEY, trimmed);
  } else {
    storage.removeItem(SIGNALING_URL_STORAGE_KEY);
  }
}
