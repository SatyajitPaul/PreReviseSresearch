// Lightweight LaTeX source analysis: outline, labels, word count.

export interface OutlineEntry {
  level: number; // 0 part, 1 chapter, 2 section, 3 subsection, 4 subsubsection, 5 paragraph
  title: string;
  line: number; // 1-based
  kind: "heading" | "figure" | "table";
}

const LEVELS: Record<string, number> = {
  part: 0,
  chapter: 1,
  section: 2,
  subsection: 3,
  subsubsection: 4,
  paragraph: 5,
};

function stripComment(line: string): string {
  const m = /(^|[^\\])%/.exec(line);
  return m ? line.slice(0, m.index + m[1].length) : line;
}

export function outline(text: string): OutlineEntry[] {
  const out: OutlineEntry[] = [];
  const lines = text.split("\n");
  let inFloat: "figure" | "table" | null = null;
  lines.forEach((raw, i) => {
    const line = stripComment(raw);
    const h = /\\(part|chapter|section|subsection|subsubsection|paragraph)\*?\s*(?:\[[^\]]*\])?\s*\{(.*)/.exec(
      line,
    );
    if (h) {
      out.push({ level: LEVELS[h[1]], title: balanced(h[2]), line: i + 1, kind: "heading" });
    }
    const begin = /\\begin\{(figure|table)\*?\}/.exec(line);
    if (begin) inFloat = begin[1] as "figure" | "table";
    const cap = /\\caption\s*(?:\[[^\]]*\])?\s*\{(.*)/.exec(line);
    if (cap && inFloat) {
      out.push({ level: 6, title: balanced(cap[1]), line: i + 1, kind: inFloat });
    }
    if (/\\end\{(figure|table)\*?\}/.test(line)) inFloat = null;
  });
  return out;
}

/** Take text up to the matching close brace (opening brace already consumed). */
function balanced(s: string): string {
  let depth = 1;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}") {
      depth--;
      if (depth === 0) return cleanTitle(s.slice(0, i));
    }
  }
  return cleanTitle(s);
}

function cleanTitle(s: string): string {
  return s
    .replace(/\\(?:emph|textbf|textit|texttt)\{([^}]*)\}/g, "$1")
    .replace(/\\label\{[^}]*\}/g, "")
    .replace(/[{}]/g, "")
    .trim();
}

export function labels(text: string): string[] {
  const out = new Set<string>();
  for (const raw of text.split("\n")) {
    const line = stripComment(raw);
    for (const m of line.matchAll(/\\label\{([^}]+)\}/g)) out.add(m[1].trim());
  }
  return [...out];
}

/** Approximate word count of the prose (commands, math and comments removed). */
export function wordCount(text: string): number {
  const body = text.includes("\\begin{document}")
    ? text.slice(text.indexOf("\\begin{document}") + 16)
    : text;
  const prose = body
    .split("\n")
    .map(stripComment)
    .join("\n")
    .replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g, " ")
    .replace(/\\begin\{(equation|align|figure|table|tabular)\*?\}[\s\S]*?\\end\{\1\*?\}/g, " ")
    .replace(/\\(?:cite[a-z]*|ref|eqref|label|includegraphics|bibliography[a-z]*|usepackage|input|include)\*?(\[[^\]]*\])*\{[^}]*\}/g, " ")
    .replace(/\\(?:begin|end)\{[^}]*\}(\[[^\]]*\])?/g, " ")
    .replace(/\\[a-zA-Z@]+\*?/g, " ")
    .replace(/[{}[\]~\\&#^_]/g, " ");
  return prose.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
