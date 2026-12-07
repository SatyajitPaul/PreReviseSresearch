import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatLeaveLiveToast,
  formatSnapshotToast,
  syncSnapshotToGitHubIfConnected,
} from "./githubAutoSync";

const { githubAuthStatus, githubSyncProject } = vi.hoisted(() => ({
  githubAuthStatus: vi.fn(),
  githubSyncProject: vi.fn(),
}));

vi.mock("@/lib/ipc", () => ({
  api: {
    githubAuthStatus,
    githubSyncProject,
  },
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));

describe("syncSnapshotToGitHubIfConnected", () => {
  beforeEach(() => {
    githubAuthStatus.mockReset();
    githubSyncProject.mockReset();
  });

  it("skips sync when project is not linked to GitHub", async () => {
    const out = await syncSnapshotToGitHubIfConnected(
      { id: 1, githubOwner: null, githubRepo: null },
      "Snapshot",
    );
    expect(out).toEqual({ kind: "skipped" });
    expect(githubAuthStatus).not.toHaveBeenCalled();
    expect(githubSyncProject).not.toHaveBeenCalled();
  });

  it("skips sync when user is signed out of GitHub", async () => {
    githubAuthStatus.mockResolvedValue({ signedIn: false, user: null });
    const out = await syncSnapshotToGitHubIfConnected(
      { id: 7, githubOwner: "prof", githubRepo: "paper" },
      "Revised intro",
    );
    expect(out).toEqual({ kind: "skipped" });
    expect(githubSyncProject).not.toHaveBeenCalled();
  });

  it("pushes snapshot commit with co-authors when linked and signed in", async () => {
    githubAuthStatus.mockResolvedValue({ signedIn: true, user: { login: "prof" } });
    githubSyncProject.mockResolvedValue({
      status: "pushed",
      newSha: "abcdef1234567890",
      summary: "Pushed 1 file",
      filesUpdated: [],
      filesPushed: ["main.tex"],
      conflicts: [],
    });

    const out = await syncSnapshotToGitHubIfConnected(
      { id: 7, githubOwner: "prof", githubRepo: "paper" },
      "Revised intro",
      ["Co-authored-by: Ada <ada@users.noreply.github.com>"],
    );

    expect(githubSyncProject).toHaveBeenCalledWith(
      7,
      "Revised intro",
      ["Co-authored-by: Ada <ada@users.noreply.github.com>"],
      [],
    );
    expect(out).toEqual({
      kind: "synced",
      status: "pushed",
      summary: "Pushed 1 file",
      filesUpdated: [],
    });
  });

  it("returns conflict outcome when co-authors edited overlapping lines", async () => {
    githubAuthStatus.mockResolvedValue({ signedIn: true, user: { login: "prof" } });
    githubSyncProject.mockResolvedValue({
      status: "conflict",
      newSha: null,
      summary: "1 conflict",
      filesUpdated: [],
      filesPushed: [],
      conflicts: [
        {
          path: "main.tex",
          baseContent: "base",
          localContent: "mine",
          remoteContent: "theirs",
          remoteAuthor: "student",
        },
      ],
    });

    const out = await syncSnapshotToGitHubIfConnected(
      { id: 7, githubOwner: "prof", githubRepo: "paper" },
      "Snapshot",
    );
    expect(out).toEqual({ kind: "conflict", count: 1 });
  });

  it("degrades gracefully to offline when network or API throws", async () => {
    githubAuthStatus.mockResolvedValue({ signedIn: true, user: { login: "prof" } });
    githubSyncProject.mockRejectedValue(new Error("dns error: failed to lookup api.github.com"));

    const out = await syncSnapshotToGitHubIfConnected(
      { id: 7, githubOwner: "prof", githubRepo: "paper" },
      "Offline work",
    );
    expect(out).toEqual({
      kind: "offline",
      reason: "dns error: failed to lookup api.github.com",
    });
  });
});

describe("snapshot & live-exit toast copy", () => {
  it("formats clear, jargon-free snapshot toasts for every outcome", () => {
    expect(
      formatSnapshotToast("abc1234", {
        kind: "synced",
        status: "pushed",
        summary: "ok",
        filesUpdated: [],
      }),
    ).toEqual({
      kind: "success",
      text: "Saved snapshot abc1234 & synced to GitHub",
    });

    expect(
      formatSnapshotToast("abc1234", {
        kind: "synced",
        status: "up_to_date",
        summary: "ok",
        filesUpdated: [],
      }),
    ).toEqual({
      kind: "success",
      text: "Saved snapshot abc1234 · Already synced with GitHub",
    });

    expect(formatSnapshotToast("abc1234", { kind: "conflict", count: 1 }).kind).toBe("info");
    expect(formatSnapshotToast("abc1234", { kind: "offline", reason: "timeout" }).text).toContain(
      "Saved locally (abc1234)",
    );
    expect(formatSnapshotToast("abc1234", { kind: "skipped" })).toEqual({
      kind: "success",
      text: "Snapshot abc1234 saved",
    });
  });

  it("formats clear live-exit toasts for every outcome", () => {
    expect(
      formatLeaveLiveToast({
        kind: "synced",
        status: "pushed",
        summary: "ok",
        filesUpdated: [],
      }),
    ).toEqual({
      kind: "success",
      text: "Left live editing · Latest edits saved to GitHub",
    });

    expect(
      formatLeaveLiveToast({
        kind: "synced",
        status: "up_to_date",
        summary: "ok",
        filesUpdated: [],
      }),
    ).toEqual({
      kind: "success",
      text: "Left live editing · Up to date with GitHub",
    });

    expect(formatLeaveLiveToast({ kind: "offline", reason: "net" }).text).toContain("Saved locally");
    expect(formatLeaveLiveToast({ kind: "skipped" })).toEqual({
      kind: "info",
      text: "Left live editing",
    });
  });
});
