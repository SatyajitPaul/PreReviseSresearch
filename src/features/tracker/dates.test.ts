// Tests for the tracker date helpers, written from docs/contracts/m7-tracker.md
// before the implementation existed.
import { describe, expect, it } from "vitest";
import { daysUntil, deadlineTone, formatDaysLeft } from "./dates";

/** Local-time date (month is 1-based here for readability). */
const local = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min);

describe("daysUntil", () => {
  it("counts whole local calendar days (contract example)", () => {
    expect(daysUntil("2026-12-07", local(2026, 12, 6))).toBe(1);
  });

  it("is 0 for today, negative for past dates", () => {
    expect(daysUntil("2026-12-06", local(2026, 12, 6))).toBe(0);
    expect(daysUntil("2026-12-05", local(2026, 12, 6))).toBe(-1);
    expect(daysUntil("2026-11-26", local(2026, 12, 6))).toBe(-10);
  });

  it("ignores the time of day of `today`", () => {
    expect(daysUntil("2026-12-07", local(2026, 12, 6, 0, 0))).toBe(1);
    expect(daysUntil("2026-12-07", local(2026, 12, 6, 23, 59))).toBe(1);
    expect(daysUntil("2026-12-06", local(2026, 12, 6, 23, 59))).toBe(0);
  });

  it("crosses month and year boundaries", () => {
    expect(daysUntil("2026-12-01", local(2026, 11, 30))).toBe(1);
    expect(daysUntil("2027-01-01", local(2026, 12, 31))).toBe(1);
    expect(daysUntil("2026-12-31", local(2027, 1, 1))).toBe(-1);
    expect(daysUntil("2027-12-06", local(2026, 12, 6))).toBe(365);
  });

  it("handles leap years", () => {
    expect(daysUntil("2028-03-01", local(2028, 2, 28))).toBe(2); // 2028 is a leap year
    expect(daysUntil("2027-03-01", local(2027, 2, 28))).toBe(1);
    expect(daysUntil("2028-02-29", local(2028, 2, 28))).toBe(1);
  });

  it("is not thrown off by daylight-saving transitions", () => {
    // Spans the spring and autumn DST changes of the common zones.
    expect(daysUntil("2027-04-15", local(2027, 3, 1))).toBe(45);
    expect(daysUntil("2027-11-15", local(2027, 10, 1))).toBe(45);
  });

  it("returns NaN for invalid input", () => {
    expect(daysUntil("", local(2026, 12, 6))).toBeNaN();
    expect(daysUntil("not a date", local(2026, 12, 6))).toBeNaN();
    expect(daysUntil("2026-12", local(2026, 12, 6))).toBeNaN();
    // Ambiguity note: the contract only says "invalid → NaN". Read literally, an
    // out-of-range month is invalid and must not roll over into the next year.
    expect(daysUntil("2026-13-01", local(2026, 12, 6))).toBeNaN();
  });
});

describe("deadlineTone", () => {
  it("maps NaN to none", () => {
    expect(deadlineTone(NaN)).toBe("none");
  });
  it("is overdue below zero", () => {
    expect(deadlineTone(-1)).toBe("overdue");
    expect(deadlineTone(-30)).toBe("overdue");
  });
  it("is soon from 0 to 7 inclusive", () => {
    expect(deadlineTone(0)).toBe("soon");
    expect(deadlineTone(1)).toBe("soon");
    expect(deadlineTone(7)).toBe("soon");
  });
  it("is normal beyond 7 days", () => {
    expect(deadlineTone(8)).toBe("normal");
    expect(deadlineTone(400)).toBe("normal");
  });
});

describe("formatDaysLeft", () => {
  it("covers every branch", () => {
    expect(formatDaysLeft(0)).toBe("Due today");
    expect(formatDaysLeft(1)).toBe("1 day left");
    expect(formatDaysLeft(2)).toBe("2 days left");
    expect(formatDaysLeft(30)).toBe("30 days left");
    expect(formatDaysLeft(-1)).toBe("1 day overdue");
    expect(formatDaysLeft(-2)).toBe("2 days overdue");
    expect(formatDaysLeft(-45)).toBe("45 days overdue");
    expect(formatDaysLeft(NaN)).toBe("");
  });

  it("composes with daysUntil", () => {
    const today = local(2026, 12, 6);
    expect(formatDaysLeft(daysUntil("2026-12-06", today))).toBe("Due today");
    expect(formatDaysLeft(daysUntil("2026-12-04", today))).toBe("2 days overdue");
    expect(formatDaysLeft(daysUntil("garbage", today))).toBe("");
  });
});
