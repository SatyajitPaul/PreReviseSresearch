// Pure, unit-tested helpers for Smart Find & Replace in the LaTeX editor.

export interface FindOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
  skipLatexComments: boolean;
  inSelection?: { from: number; to: number } | null;
}

export interface TextMatch {
  from: number;
  to: number;
  line: number;
  col: number;
  text: string;
  lineText: string;
}

export interface ProjectSearchHit {
  file: string;
  line: number;
  col: number;
  preview: string;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Return the index of the first unescaped `%` comment marker on `line`, or -1. */
export function latexCommentStart(line: string): number {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "%") {
      let backslashes = 0;
      let j = i - 1;
      while (j >= 0 && line[j] === "\\") {
        backslashes++;
        j--;
      }
      if (backslashes % 2 === 0) return i;
    }
  }
  return -1;
}

/** Preserve ALL CAPS, Title Case, or lowercase from `matched` when inserting `replacement`. */
export function applyPreserveCase(matched: string, replacement: string): string {
  if (!matched || !replacement) return replacement;
  const letters = matched.replace(/[^A-Za-z]/g, "");
  if (!letters) return replacement;
  if (letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
    return replacement.toUpperCase();
  }
  if (letters === letters.toLowerCase()) {
    return replacement.toLowerCase();
  }
  if (
    matched[0] === matched[0].toUpperCase() &&
    matched[0] !== matched[0].toLowerCase() &&
    matched.slice(1) === matched.slice(1).toLowerCase()
  ) {
    return replacement[0].toUpperCase() + replacement.slice(1).toLowerCase();
  }
  return replacement;
}

export function buildFindRegex(
  query: string,
  opts: Pick<FindOptions, "caseSensitive" | "wholeWord" | "regex">,
): { regex: RegExp | null; error: string | null } {
  if (!query) return { regex: null, error: null };
  try {
    let source = opts.regex ? query : escapeRegex(query);
    if (opts.wholeWord) source = `\\b(?:${source})\\b`;
    const flags = opts.caseSensitive ? "g" : "gi";
    return { regex: new RegExp(source, flags), error: null };
  } catch (e) {
    return { regex: null, error: e instanceof Error ? e.message : "Invalid regular expression" };
  }
}

/** Find all matches in `doc`, respecting selection bounds and optional LaTeX comment skipping. */
export function findMatchesInText(
  doc: string,
  query: string,
  opts: FindOptions,
): { matches: TextMatch[]; error: string | null } {
  const { regex, error } = buildFindRegex(query, opts);
  if (error || !regex) return { matches: [], error };

  const sel = opts.inSelection;
  const matches: TextMatch[] = [];
  const lines = doc.split("\n");
  let offset = 0;

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    const lineStart = offset;
    const lineEnd = offset + lineText.length;
    const commentCol = opts.skipLatexComments ? latexCommentStart(lineText) : -1;

    if (!sel || (lineEnd >= sel.from && lineStart <= sel.to)) {
      regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(lineText)) !== null) {
        if (m[0].length === 0) {
          regex.lastIndex++;
          continue;
        }
        const col = m.index;
        const from = lineStart + col;
        const to = from + m[0].length;
        if (commentCol >= 0 && col >= commentCol) {
          break;
        }
        if (sel && (from < sel.from || to > sel.to)) {
          continue;
        }
        matches.push({
          from,
          to,
          line: i + 1,
          col: col + 1,
          text: m[0],
          lineText: lineText.trim(),
        });
        if (matches.length >= 5000) break;
      }
    }
    offset = lineEnd + 1;
    if (matches.length >= 5000) break;
  }

  return { matches, error: null };
}

export function searchProjectFiles(
  files: { path: string; content: string }[],
  query: string,
  opts: Omit<FindOptions, "inSelection">,
): { hits: ProjectSearchHit[]; error: string | null } {
  const { error } = buildFindRegex(query, opts);
  if (error || !query) return { hits: [], error };
  const hits: ProjectSearchHit[] = [];
  for (const f of files) {
    const res = findMatchesInText(f.content, query, { ...opts, inSelection: null });
    for (const m of res.matches) {
      hits.push({
        file: f.path,
        line: m.line,
        col: m.col,
        preview: m.lineText.slice(0, 140),
      });
      if (hits.length >= 300) return { hits, error: null };
    }
  }
  return { hits, error: null };
}
