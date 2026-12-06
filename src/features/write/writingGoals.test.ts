import { describe, expect, it } from "vitest";
import {
  computeWritingStreak,
  defaultWritingGoals,
  recordWordCountSample,
  todayKey,
} from "./writingGoals";

describe("writingGoals", () => {
  it("tracks net positive word additions without penalizing deletions", () => {
    let s = defaultWritingGoals("2026-12-06");
    // First observation sets baseline (0 added)
    s = recordWordCountSample(s, "1:main.tex", 1000, "2026-12-06");
    expect(s.history["2026-12-06"]).toBeUndefined();

    // Adding 150 words increases today's total
    s = recordWordCountSample(s, "1:main.tex", 1150, "2026-12-06");
    expect(s.history["2026-12-06"]).toBe(150);

    // Deleting 50 words does not subtract from progress
    s = recordWordCountSample(s, "1:main.tex", 1100, "2026-12-06");
    expect(s.history["2026-12-06"]).toBe(150);

    // Adding 80 more words adds +80
    s = recordWordCountSample(s, "1:main.tex", 1180, "2026-12-06");
    expect(s.history["2026-12-06"]).toBe(230);
  });

  it("computes consecutive streaks ending today or yesterday", () => {
    const now = new Date(2026, 11, 6); // 2026-12-06
    expect(todayKey(now)).toBe("2026-12-06");

    const activeStreak = {
      ...defaultWritingGoals("2026-12-06"),
      dailyTarget: 300,
      history: {
        "2026-12-04": 400,
        "2026-12-05": 350,
        "2026-12-06": 500,
      },
    };
    expect(computeWritingStreak(activeStreak, now)).toBe(3);

    // Still preserves yesterday's streak while today is in progress
    const inProgress = {
      ...activeStreak,
      history: {
        "2026-12-04": 400,
        "2026-12-05": 350,
        "2026-12-06": 50,
      },
    };
    expect(computeWritingStreak(inProgress, now)).toBe(2);
  });
});
