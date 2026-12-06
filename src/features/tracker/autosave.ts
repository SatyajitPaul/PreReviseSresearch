/** Debounced response autosaves that haven't fired yet. Flushed before the letter is generated. */
export const pendingFlushes = new Set<() => Promise<unknown>>();

export const flushPendingResponses = () => Promise.all([...pendingFlushes].map((f) => f()));
