// Daily word count goals & writing streak tracking (100% offline, persisted in localStorage).

export interface WritingGoalsState {
  dailyTarget: number;
  /** Map of YYYY-MM-DD -> net words added that day. */
  history: Record<string, number>;
  /** Last observed word count per projectId on `baselineDate` so edits compute accurate daily deltas. */
  baselineDate: string;
  projectLastCount: Record<string, number>;
}

const STORAGE_KEY = "prr.writingGoals.v1";
export const DEFAULT_DAILY_TARGET = 500;

export function todayKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function defaultWritingGoals(today: string = todayKey()): WritingGoalsState {
  return {
    dailyTarget: DEFAULT_DAILY_TARGET,
    history: {},
    baselineDate: today,
    projectLastCount: {},
  };
}

export function loadWritingGoals(today: string = todayKey()): WritingGoalsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultWritingGoals(today);
    const parsed = JSON.parse(raw) as Partial<WritingGoalsState>;
    const dailyTarget =
      typeof parsed.dailyTarget === "number" && parsed.dailyTarget >= 50
        ? Math.floor(parsed.dailyTarget)
        : DEFAULT_DAILY_TARGET;
    const history =
      parsed.history && typeof parsed.history === "object" ? parsed.history : {};
    const baselineDate = typeof parsed.baselineDate === "string" ? parsed.baselineDate : today;
    const projectLastCount =
      baselineDate === today && parsed.projectLastCount && typeof parsed.projectLastCount === "object"
        ? parsed.projectLastCount
        : {};
    return { dailyTarget, history, baselineDate: today, projectLastCount };
  } catch {
    return defaultWritingGoals(today);
  }
}

export function saveWritingGoals(state: WritingGoalsState): void {
  try {
    // Keep at most the most recent 180 days of history so localStorage stays tiny.
    const keys = Object.keys(state.history).sort().slice(-180);
    const trimmed: Record<string, number> = {};
    for (const k of keys) trimmed[k] = state.history[k];
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, history: trimmed }));
  } catch {
    // ignore storage errors
  }
}

/**
 * Record an updated word count for a project/file key on `today`.
 * Only positive word additions increase the daily written count (so deleting or switching files
 * never penalizes your progress). First observation of the day sets the baseline without adding words.
 */
export function recordWordCountSample(
  state: WritingGoalsState,
  sampleKey: string,
  wordCount: number,
  today: string = todayKey(),
): WritingGoalsState {
  const prevCounts = state.baselineDate === today ? state.projectLastCount : {};
  const prev = prevCounts[sampleKey];
  if (prev == null) {
    return {
      ...state,
      baselineDate: today,
      projectLastCount: { ...prevCounts, [sampleKey]: wordCount },
    };
  }
  const delta = wordCount - prev;
  const added = delta > 0 ? delta : 0;
  const currentToday = state.history[today] ?? 0;
  return {
    ...state,
    baselineDate: today,
    projectLastCount: { ...prevCounts, [sampleKey]: wordCount },
    history: added > 0 ? { ...state.history, [today]: currentToday + added } : state.history,
  };
}

/**
 * Compute consecutive days meeting `state.dailyTarget` ending today (or yesterday if today isn't met yet).
 */
export function computeWritingStreak(
  state: WritingGoalsState,
  now: Date = new Date(),
): number {
  const target = Math.max(1, state.dailyTarget);
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayStr = todayKey(d);
  let streak = 0;

  if ((state.history[todayStr] ?? 0) >= target) {
    streak = 1;
    d.setDate(d.getDate() - 1);
  } else {
    // Allow streak to continue if yesterday met target (today is still in progress).
    d.setDate(d.getDate() - 1);
  }

  for (let i = 0; i < 365; i++) {
    const k = todayKey(d);
    if ((state.history[k] ?? 0) >= target) {
      streak++;
      d.setDate(d.getDate() - 1);
    } else {
      break;
    }
  }
  return streak;
}
