import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getActivePlanTier,
  getCollabSignalingUrl,
  getFeatureAccess,
  setCollabSignalingUrl,
} from "./entitlements";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe("entitlements", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults active plan tier to early_access", () => {
    expect(getActivePlanTier()).toBe("early_access");
  });

  it("grants live P2P collaboration with Free · Early Access badge on early_access tier", () => {
    expect(getFeatureAccess("early_access")).toEqual({
      tier: "early_access",
      githubSync: true,
      liveP2pCollab: true,
      liveCollabBadge: "Free · Early Access",
    });
  });

  it("keeps GitHub sync open and gates live P2P collaboration on free tier", () => {
    expect(getFeatureAccess("free")).toEqual({
      tier: "free",
      githubSync: true,
      liveP2pCollab: false,
      liveCollabBadge: "Pro",
    });
  });

  it("grants full access without promo badge on pro tier", () => {
    expect(getFeatureAccess("pro")).toEqual({
      tier: "pro",
      githubSync: true,
      liveP2pCollab: true,
      liveCollabBadge: null,
    });
  });

  it("reads, trims, persists, and clears collab signaling URL in localStorage", () => {
    setCollabSignalingUrl("  wss://signal.example.com/  ");
    expect(getCollabSignalingUrl()).toBe("wss://signal.example.com/");

    setCollabSignalingUrl("   ");
    expect(localStorage.getItem("prr.collabSignalingUrl")).toBeNull();
  });
});
