// Tests for the pure notification helpers, written from docs/contracts/m7-tracker.md
// before the implementation existed. Only the pure functions are exercised.
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-notification", () => ({
  isPermissionGranted: vi.fn(async () => true),
  requestPermission: vi.fn(async () => "granted"),
  sendNotification: vi.fn(),
}));

import { notificationKey, notificationText, pickNotifications } from "./notifications";
import type { DeadlineAlert } from "./types";

const alert = (over: Partial<DeadlineAlert> = {}): DeadlineAlert => ({
  projectId: 3,
  projectTitle: "Graph Transformers",
  kind: "deadline",
  roundNo: null,
  due: "2026-12-13",
  daysLeft: 7,
  ...over,
});

describe("notificationKey", () => {
  it("uses 0 for a missing round number", () => {
    expect(notificationKey(alert())).toBe("deadline:3:0:2026-12-13:7");
  });

  it("includes the round number for review_due", () => {
    expect(
      notificationKey(alert({ kind: "review_due", roundNo: 2, due: "2026-12-07", daysLeft: 1, projectId: 12 })),
    ).toBe("review_due:12:2:2026-12-07:1");
  });

  it("differs when only daysLeft differs (so 7, 1 and 0 each notify once)", () => {
    expect(notificationKey(alert({ daysLeft: 7 }))).not.toBe(notificationKey(alert({ daysLeft: 1 })));
  });

  it("differs when the due date moves", () => {
    expect(notificationKey(alert({ due: "2026-12-13" }))).not.toBe(notificationKey(alert({ due: "2026-12-20" })));
  });
});

describe("pickNotifications", () => {
  it("keeps only daysLeft 7, 1 and 0", () => {
    const alerts = [-1, 0, 1, 2, 3, 6, 7, 8, 14].map((d, i) => alert({ projectId: i + 1, daysLeft: d }));
    expect(pickNotifications(alerts, new Set()).map((a) => a.daysLeft)).toEqual([0, 1, 7]);
  });

  it("drops alerts whose key was already sent", () => {
    const a = alert({ projectId: 1, daysLeft: 1 });
    const b = alert({ projectId: 2, daysLeft: 1 });
    const out = pickNotifications([a, b], new Set([notificationKey(a)]));
    expect(out).toEqual([b]);
  });

  it("preserves the input order", () => {
    const alerts = [
      alert({ projectId: 9, daysLeft: 7 }),
      alert({ projectId: 1, daysLeft: 0 }),
      alert({ projectId: 5, kind: "review_due", roundNo: 1, daysLeft: 1 }),
    ];
    expect(pickNotifications(alerts, new Set()).map((a) => a.projectId)).toEqual([9, 1, 5]);
  });

  it("handles empty input and an everything-sent set", () => {
    expect(pickNotifications([], new Set())).toEqual([]);
    const a = alert({ daysLeft: 0 });
    expect(pickNotifications([a], new Set([notificationKey(a)]))).toEqual([]);
  });

  it("does not mutate the sent set", () => {
    const sent = new Set<string>();
    pickNotifications([alert({ daysLeft: 0 })], sent);
    expect(sent.size).toBe(0);
  });
});

describe("notificationText", () => {
  it("formats a deadline alert", () => {
    expect(notificationText(alert({ daysLeft: 7 }))).toEqual({
      title: "Deadline: Graph Transformers",
      body: "7 days left",
    });
    expect(notificationText(alert({ daysLeft: 0 }))).toEqual({
      title: "Deadline: Graph Transformers",
      body: "Due today",
    });
  });

  it("formats a review_due alert with the round", () => {
    expect(notificationText(alert({ kind: "review_due", roundNo: 2, daysLeft: 1 }))).toEqual({
      title: "Reviews due: Graph Transformers",
      body: "1 day left (round 2)",
    });
  });

  it("formats overdue alerts and unicode titles", () => {
    expect(notificationText(alert({ projectTitle: "Über Graphen — ε-Netze", daysLeft: -1 }))).toEqual({
      title: "Deadline: Über Graphen — ε-Netze",
      body: "1 day overdue",
    });
  });
});
