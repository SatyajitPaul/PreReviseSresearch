// M10 Paper Intelligence — pure download-speed smoothing for the ETA (no React, no IPC).
import type { JobProgress } from "@/lib/types";

export interface SpeedSample {
  jobId: string;
  doneBytes: number;
  /** Milliseconds (performance.now()). */
  at: number;
  bytesPerSec: number;
}

/** Weight of the newest instantaneous speed in the exponential moving average. */
export const SPEED_ALPHA = 0.25;

/**
 * Returns the next sample. A new job, a backwards jump (e.g. resume restarted a part)
 * or a non-positive time step resets/keeps the speed instead of producing nonsense.
 */
export function smoothSpeed(
  prev: SpeedSample | null,
  p: Pick<JobProgress, "jobId" | "doneBytes">,
  now: number,
): SpeedSample {
  if (!prev || prev.jobId !== p.jobId || p.doneBytes < prev.doneBytes) {
    return { jobId: p.jobId, doneBytes: p.doneBytes, at: now, bytesPerSec: 0 };
  }
  const dt = (now - prev.at) / 1000;
  if (!(dt > 0)) return { ...prev, doneBytes: p.doneBytes };
  const inst = (p.doneBytes - prev.doneBytes) / dt;
  const bytesPerSec = prev.bytesPerSec > 0 ? prev.bytesPerSec + SPEED_ALPHA * (inst - prev.bytesPerSec) : inst;
  return { jobId: p.jobId, doneBytes: p.doneBytes, at: now, bytesPerSec };
}
