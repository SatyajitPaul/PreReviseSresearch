// Pure scoring & filtering for the Global Command Palette (⌘P / Ctrl+P).

export type CommandCategory = "Navigation" | "Papers" | "Manuscripts" | "Actions";

export interface CommandEntry {
  id: string;
  category: CommandCategory;
  title: string;
  subtitle?: string;
  keywords?: string;
  shortcut?: string;
  run: () => void;
}

/** Score a command entry against a multi-word query; returns -1 if it does not match. */
export function scoreCommand(entry: CommandEntry, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;

  const title = entry.title.toLowerCase();
  const sub = (entry.subtitle ?? "").toLowerCase();
  const kw = (entry.keywords ?? "").toLowerCase();
  const cat = entry.category.toLowerCase();
  const haystack = `${title} ${sub} ${kw} ${cat}`;

  const tokens = q.split(/\s+/).filter(Boolean);
  let score = 0;

  for (const tok of tokens) {
    if (title.startsWith(tok)) {
      score += 40;
    } else if (title.includes(tok)) {
      score += 25;
    } else if (sub.includes(tok)) {
      score += 14;
    } else if (kw.includes(tok) || cat.includes(tok)) {
      score += 8;
    } else if (isSubsequence(tok, haystack)) {
      score += 3;
    } else {
      return -1;
    }
  }
  if (title === q) score += 60;
  return score;
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j++) {
    if (haystack[j] === needle[i]) i++;
  }
  return i === needle.length;
}

export function filterCommands(
  entries: CommandEntry[],
  query: string,
  limit = 40,
): CommandEntry[] {
  const q = query.trim();
  if (!q) return entries.slice(0, limit);
  const scored: { entry: CommandEntry; score: number; idx: number }[] = [];
  for (let idx = 0; idx < entries.length; idx++) {
    const score = scoreCommand(entries[idx], q);
    if (score >= 0) scored.push({ entry: entries[idx], score, idx });
  }
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.slice(0, limit).map((s) => s.entry);
}
