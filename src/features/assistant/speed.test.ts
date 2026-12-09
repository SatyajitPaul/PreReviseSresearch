import { describe, expect, it } from "vitest";
import { SPEED_ALPHA, smoothSpeed } from "./speed";

describe("smoothSpeed", () => {
  it("starts at zero for a new job", () => {
    expect(smoothSpeed(null, { jobId: "a", doneBytes: 100 }, 0)).toEqual({
      jobId: "a",
      doneBytes: 100,
      at: 0,
      bytesPerSec: 0,
    });
  });

  it("uses the first instantaneous speed, then an EMA", () => {
    const s1 = smoothSpeed(null, { jobId: "a", doneBytes: 0 }, 0);
    const s2 = smoothSpeed(s1, { jobId: "a", doneBytes: 1000 }, 1000);
    expect(s2.bytesPerSec).toBe(1000);
    const s3 = smoothSpeed(s2, { jobId: "a", doneBytes: 4000 }, 2000);
    expect(s3.bytesPerSec).toBeCloseTo(1000 + SPEED_ALPHA * (3000 - 1000));
  });

  it("resets on a different job or a backwards jump", () => {
    const s = { jobId: "a", doneBytes: 5000, at: 0, bytesPerSec: 800 };
    expect(smoothSpeed(s, { jobId: "b", doneBytes: 6000 }, 1000).bytesPerSec).toBe(0);
    expect(smoothSpeed(s, { jobId: "a", doneBytes: 10 }, 1000).bytesPerSec).toBe(0);
  });

  it("keeps the speed when no time has passed", () => {
    const s = { jobId: "a", doneBytes: 5000, at: 1000, bytesPerSec: 800 };
    expect(smoothSpeed(s, { jobId: "a", doneBytes: 6000 }, 1000).bytesPerSec).toBe(800);
  });
});
