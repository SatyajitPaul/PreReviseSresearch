// Fast 100% offline Academic LaTeX Style Auditor (< 5 ms).
// Detects:
// 1. Undefined acronyms (used in prose without prior definition)
// 2. Mixed US/UK academic spelling in the same document
// 3. Inconsistent Fig./Figure, Tab./Table, Eq./Equation, Sec./Section references
// 4. Duplicate consecutive words ("the the", "is is")
// 5. Hyphenation drift ("real-time" vs "real time", "state-of-the-art" vs "state of the art")

export type StyleIssueKind =
  | "acronym"
  | "spelling"
  | "reference"
  | "duplicate"
  | "hyphenation";

export interface StyleFix {
  label: string;
  from: number;
  to: number;
  replacement: string;
}

export interface StyleIssue {
  id: string;
  kind: StyleIssueKind;
  severity: "warning" | "info";
  line: number; // 1-based
  message: string;
  suggestion: string;
  fix?: StyleFix;
}

// Well-known acronyms that do not require expansion in academic CS/STEM writing.
const COMMON_ACRONYMS = new Set([
  "AI", "ML", "API", "CPU", "GPU", "TPU", "RAM", "ROM", "SSD", "HDD",
  "PDF", "URL", "URI", "HTTP", "HTTPS", "HTML", "CSS", "JSON", "XML", "CSV", "SQL",
  "UTF", "ASCII", "RGB", "RGBA", "CMYK", "PNG", "JPG", "JPEG", "SVG", "EPS",
  "DOI", "ISBN", "ISSN", "ID", "IDS", "OK", "USA", "UK", "EU", "UN", "US",
  "IEEE", "ACM", "CVPR", "ICCV", "ECCV", "ICML", "ICLR", "ACL", "EMNLP", "AAAI",
  "MIT", "BSD", "GPL", "CC", "OS", "IO", "UI", "UX", "CLI", "GUI", "SDK",
  "DNA", "RNA", "PCR", "MRI", "CT", "EEG", "ECG", "WHO", "FDA", "NIH",
  "PHD", "MSC", "BSC", "BA", "MA", "MD", "ET", "AL", "VS", "EG", "IE",
  "II", "III", "IV", "VI", "VII", "VIII", "IX", "XI", "XII",
]);

// Curated academic US / UK spelling pairs: [US, UK]
const US_UK_PAIRS: [string, string][] = [
  ["optimize", "optimise"],
  ["optimized", "optimised"],
  ["optimizing", "optimising"],
  ["optimization", "optimisation"],
  ["analyze", "analyse"],
  ["analyzed", "analysed"],
  ["analyzing", "analysing"],
  ["color", "colour"],
  ["colors", "colours"],
  ["colored", "coloured"],
  ["behavior", "behaviour"],
  ["behaviors", "behaviours"],
  ["behavioral", "behavioural"],
  ["modeling", "modelling"],
  ["modeled", "modelled"],
  ["labeled", "labelled"],
  ["labeling", "labelling"],
  ["center", "centre"],
  ["centered", "centred"],
  ["generalize", "generalise"],
  ["generalization", "generalisation"],
  ["parameterize", "parameterise"],
  ["parameterized", "parameterised"],
  ["parameterization", "parameterisation"],
  ["regularization", "regularisation"],
  ["summarize", "summarise"],
  ["summarized", "summarised"],
  ["summarization", "summarisation"],
  ["utilize", "utilise"],
  ["utilized", "utilised"],
  ["utilization", "utilisation"],
  ["normalize", "normalise"],
  ["normalized", "normalised"],
  ["normalization", "normalisation"],
  ["initialize", "initialise"],
  ["initialized", "initialised"],
  ["initialization", "initialisation"],
  ["organization", "organisation"],
  ["organize", "organise"],
  ["characterize", "characterise"],
  ["characterized", "characterised"],
  ["neighbor", "neighbour"],
  ["neighbors", "neighbours"],
  ["neighborhood", "neighbourhood"],
  ["favor", "favour"],
  ["favored", "favoured"],
  ["favorable", "favourable"],
  ["artifact", "artefact"],
  ["artifacts", "artefacts"],
  ["catalog", "catalogue"],
  ["gray", "grey"],
];

// Reference style pairs: [short, full]
const REF_GROUPS: { name: string; short: string; full: string }[] = [
  { name: "Figure", short: "Fig.", full: "Figure" },
  { name: "Table", short: "Tab.", full: "Table" },
  { name: "Equation", short: "Eq.", full: "Equation" },
  { name: "Section", short: "Sec.", full: "Section" },
];

// Common hyphenation drift pairs: [hyphenated, open/closed]
const HYPHEN_PAIRS: [string, string][] = [
  ["real-time", "real time"],
  ["state-of-the-art", "state of the art"],
  ["end-to-end", "end to end"],
  ["fine-tuned", "fine tuned"],
  ["fine-tuning", "fine tuning"],
  ["open-source", "open source"],
  ["zero-shot", "zero shot"],
  ["few-shot", "few shot"],
  ["pre-trained", "pretrained"],
  ["pre-training", "pretraining"],
  ["multi-modal", "multimodal"],
  ["cross-validation", "cross validation"],
  ["large-scale", "large scale"],
  ["high-level", "high level"],
  ["low-level", "low level"],
  ["well-known", "well known"],
  ["trade-off", "tradeoff"],
  ["dataset", "data set"],
];

// Precompiled lookup maps & regexes (allocated once at module load, never per audit).
const US_TO_UK = new Map<string, string>(US_UK_PAIRS.map(([u, k]) => [u.toLowerCase(), k]));
const UK_TO_US = new Map<string, string>(US_UK_PAIRS.map(([u, k]) => [k.toLowerCase(), u]));
const ALL_SPELLING_RE = new RegExp(
  `\\b(?:${US_UK_PAIRS.flatMap(([u, k]) => [u, k]).join("|")})\\b`,
  "gi",
);

const COMPILED_REF_GROUPS = REF_GROUPS.map((grp) => ({
  ...grp,
  shortRe: new RegExp(`\\b(${grp.short.replace(".", "\\.")})`, "g"),
  fullRe: new RegExp(`\\b(${grp.full})\\b`, "g"),
}));
const REF_TAIL_RE = /^[\s~]+(?:\d|\\(?:eq|auto|c)?ref\b)/i;

const COMPILED_HYPHEN_PAIRS = HYPHEN_PAIRS.map(([formA, formB]) => ({
  formA,
  formB,
  reA: new RegExp(`\\b${formA}\\b`, "gi"),
  reB: new RegExp(`\\b${formB.replace(/\s+/g, "\\s+")}\\b`, "gi"),
}));

const ENV_RE =
  /\\begin\{(verbatim|lstlisting|minted|equation|align|gather|multline|eqnarray|tikzcd|tikzpicture)\*?\}[\s\S]*?\\end\{\1\*?\}/g;
const MATH_RE =
  /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|(?:^|[^\\])(?:\\\\)*\$[^$\n]+?(?:^|[^\\])(?:\\\\)*\$/g;
const CMD_WITH_ARG_RE =
  /\\(?:cite[a-z]*|ref|eqref|autoref|cref|Cref|label|includegraphics|bibliography[a-z]*|usepackage|documentclass|input|include|url|href|begin|end|newacronym|acrodef|DeclareAcronym|newcommand|renewcommand|def)\*?(\[[^\]]*\])*(\{[^}]*\})+/g;
const CMD_RE = /\\[a-zA-Z@]+\*?/g;
const NEWACRONYM_RE = /\\newacronym\{[^}]*\}\{([A-Z][A-Z0-9-]{1,9})\}/g;
const ACRODEF_RE = /\\acrodef\{([A-Z][A-Z0-9-]{1,9})\}/g;
const SHORT_ACR_RE = /short\s*=\s*\{?([A-Z][A-Z0-9-]{1,9})\}?/g;
const DUP_WORD_RE = /\b([a-zA-Z]{2,})([ \t]+)(\1)\b/gi;
const ACRONYM_RE = /\b([A-Z]{2,8})(s?)\b/g;

interface ProseSpan {
  text: string;
  start: number; // character offset in original document
  line: number; // 1-based
}

/** True if the character at `idx` is preceded by an odd number of backslashes (`\%`, `\$`). */
function isEscaped(source: string, idx: number): boolean {
  let slashes = 0;
  for (let j = idx - 1; j >= 0 && source.charCodeAt(j) === 92; j--) {
    slashes++;
  }
  return (slashes & 1) === 1;
}

/**
 * Mask LaTeX comments, math blocks, verbatim blocks, and command arguments that shouldn't be
 * style-audited, preserving exact character offsets so fixes map 1:1 back to the editor!
 */
function buildMaskedProse(source: string): string {
  const len = source.length;
  const codes = new Uint16Array(len);
  for (let i = 0; i < len; i++) codes[i] = source.charCodeAt(i);
  const maskRange = (from: number, to: number) => {
    const start = Math.max(0, from);
    const end = Math.min(len, to);
    for (let i = start; i < end; i++) {
      if (codes[i] !== 10) codes[i] = 32; // preserve '\n' (10), replace others with ' ' (32)
    }
  };

  // Mask preamble before \begin{document} if present.
  const docIdx = source.indexOf("\\begin{document}");
  if (docIdx >= 0) {
    maskRange(0, docIdx + "\\begin{document}".length);
  }
  const endDocIdx = source.indexOf("\\end{document}");
  if (endDocIdx >= 0) {
    maskRange(endDocIdx, len);
  }

  // Mask comments (% to end of line, honoring \\% vs \%).
  for (let i = 0; i < len; i++) {
    if (source.charCodeAt(i) === 37 /* '%' */ && !isEscaped(source, i)) {
      let end = source.indexOf("\n", i);
      if (end < 0) end = len;
      maskRange(i, end);
      i = end;
    }
  }

  // Mask verbatim/lstlisting/minted/equation/align/math environments.
  for (const m of source.matchAll(ENV_RE)) {
    maskRange(m.index!, m.index! + m[0].length);
  }

  // Mask display & inline math: $$...$$, \[...\], \(...\), $...$
  for (const m of source.matchAll(MATH_RE)) {
    const raw = m[0];
    const lead = raw.startsWith("$") || raw.startsWith("\\") ? 0 : 1;
    maskRange(m.index! + lead, m.index! + raw.length);
  }

  // Mask command arguments whose contents are keys/paths/macros, not prose.
  for (const m of source.matchAll(CMD_WITH_ARG_RE)) {
    maskRange(m.index!, m.index! + m[0].length);
  }

  // Mask remaining bare \commands (leaving {prose} inside \textbf{prose}, \emph{prose}, etc. intact).
  for (const m of source.matchAll(CMD_RE)) {
    maskRange(m.index!, m.index! + m[0].length);
  }

  // Convert Uint16Array back to string in chunks to avoid call-stack limits.
  const chunks: string[] = [];
  const CHUNK = 16384;
  for (let i = 0; i < len; i += CHUNK) {
    chunks.push(String.fromCharCode(...codes.subarray(i, Math.min(len, i + CHUNK))));
  }
  return chunks.join("");
}

function buildLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

function offsetToLine(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(1, hi + 1);
}

function matchCase(original: string, target: string): string {
  if (original === original.toUpperCase()) return target.toUpperCase();
  if (original[0] === original[0].toUpperCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

function collectDefinedAcronyms(source: string): Set<string> {
  const defined = new Set<string>();
  // \newacronym{key}{ACR}{...}, \acrodef{ACR}{...}, \DeclareAcronym{key}{short=ACR,...}
  for (const m of source.matchAll(NEWACRONYM_RE)) {
    defined.add(m[1]);
  }
  for (const m of source.matchAll(ACRODEF_RE)) {
    defined.add(m[1]);
  }
  for (const m of source.matchAll(SHORT_ACR_RE)) {
    defined.add(m[1]);
  }
  return defined;
}

/** Run the full offline academic style audit on a LaTeX file. */
export function auditLatexStyle(source: string): StyleIssue[] {
  if (!source.trim()) return [];
  const masked = buildMaskedProse(source);
  const lineStarts = buildLineStarts(source);
  const issues: StyleIssue[] = [];
  let seq = 0;

  // 1. Duplicate consecutive words ("the the", "is is")
  for (const m of masked.matchAll(DUP_WORD_RE)) {
    const word = m[1];
    const start = m.index!;
    const end = start + m[0].length;
    const line = offsetToLine(lineStarts, start);
    issues.push({
      id: `dup-${seq++}`,
      kind: "duplicate",
      severity: "warning",
      line,
      message: `Duplicate word "${m[1]} ${m[3]}"`,
      suggestion: `Remove the repeated "${m[3]}".`,
      fix: {
        label: `Replace with "${word}"`,
        from: start,
        to: end,
        replacement: word,
      },
    });
  }

  // 2. Undefined acronyms
  const preDefined = collectDefinedAcronyms(source);
  const seenAcronyms = new Set<string>();
  // Look for standalone 2-8 char all-caps tokens (allowing trailing 's' plural like LLMs).
  for (const m of masked.matchAll(ACRONYM_RE)) {
    const base = m[1];
    const start = m.index!;
    if (COMMON_ACRONYMS.has(base) || preDefined.has(base) || seenAcronyms.has(base)) continue;

    // Check if defined right here in parentheses "(ACR)" or "ACR (Full Name)"
    const before = masked.slice(Math.max(0, start - 3), start);
    const after = masked.slice(start + m[0].length, start + m[0].length + 4);
    if (before.endsWith("(") && (after.startsWith(")") || after.startsWith(","))) {
      seenAcronyms.add(base);
      continue;
    }
    // Check if the acronym is defined later in parentheses — still worth flagging first use before definition,
    // or if never defined at all.
    seenAcronyms.add(base);
    const line = offsetToLine(lineStarts, start);
    issues.push({
      id: `acr-${seq++}`,
      kind: "acronym",
      severity: "info",
      line,
      message: `Acronym "${base}" used without prior definition`,
      suggestion: `Define "${base}" on first use, e.g. "Full Name (${base})" or via \\newacronym.`,
    });
  }

  // 3. Mixed US/UK spelling
  interface Hit {
    from: number;
    to: number;
    raw: string;
    line: number;
    replacement: string;
  }
  const usHits: Hit[] = [];
  const ukHits: Hit[] = [];

  // Single-pass scan for all US/UK spelling pairs.
  for (const m of masked.matchAll(ALL_SPELLING_RE)) {
    const raw = m[0];
    const lower = raw.toLowerCase();
    const from = m.index!;
    const ukEquiv = US_TO_UK.get(lower);
    if (ukEquiv) {
      usHits.push({
        from,
        to: from + raw.length,
        raw,
        line: offsetToLine(lineStarts, from),
        replacement: matchCase(raw, ukEquiv),
      });
    } else {
      const usEquiv = UK_TO_US.get(lower);
      if (usEquiv) {
        ukHits.push({
          from,
          to: from + raw.length,
          raw,
          line: offsetToLine(lineStarts, from),
          replacement: matchCase(raw, usEquiv),
        });
      }
    }
  }

  if (usHits.length > 0 && ukHits.length > 0) {
    const preferUs = usHits.length >= ukHits.length;
    const minority = preferUs ? ukHits : usHits;
    const dominantLabel = preferUs ? "US" : "UK";
    const minorityLabel = preferUs ? "UK" : "US";
    for (const hit of minority) {
      issues.push({
        id: `spell-${seq++}`,
        kind: "spelling",
        severity: "warning",
        line: hit.line,
        message: `Mixed ${minorityLabel} spelling "${hit.raw}" in predominantly ${dominantLabel} document`,
        suggestion: `Standardize to ${dominantLabel} spelling "${hit.replacement}".`,
        fix: {
          label: `Change to "${hit.replacement}"`,
          from: hit.from,
          to: hit.to,
          replacement: hit.replacement,
        },
      });
    }
  }

  // 4. Inconsistent Fig./Figure, Tab./Table, Eq./Equation, Sec./Section references
  for (const grp of COMPILED_REF_GROUPS) {
    const shortHits: ProseSpan[] = [];
    const fullHits: ProseSpan[] = [];

    for (const m of masked.matchAll(grp.shortRe)) {
      const start = m.index!;
      const tail = source.slice(start + m[1].length, start + m[1].length + 20);
      if (REF_TAIL_RE.test(tail)) {
        shortHits.push({ text: m[1], start, line: offsetToLine(lineStarts, start) });
      }
    }
    for (const m of masked.matchAll(grp.fullRe)) {
      const start = m.index!;
      const tail = source.slice(start + m[1].length, start + m[1].length + 20);
      if (REF_TAIL_RE.test(tail)) {
        fullHits.push({ text: m[1], start, line: offsetToLine(lineStarts, start) });
      }
    }

    if (shortHits.length > 0 && fullHits.length > 0) {
      const preferFull = fullHits.length >= shortHits.length;
      const minority = preferFull ? shortHits : fullHits;
      const target = preferFull ? grp.full : grp.short;
      for (const hit of minority) {
        issues.push({
          id: `ref-${seq++}`,
          kind: "reference",
          severity: "warning",
          line: hit.line,
          message: `Inconsistent ${grp.name.toLowerCase()} reference "${hit.text}" (document mostly uses "${target}")`,
          suggestion: `Use "${target}" consistently across the manuscript.`,
          fix: {
            label: `Change to "${target}"`,
            from: hit.start,
            to: hit.start + hit.text.length,
            replacement: target,
          },
        });
      }
    }
  }

  // 5. Hyphenation drift
  for (const { formA, formB, reA, reB } of COMPILED_HYPHEN_PAIRS) {
    const hitsA: Hit[] = [];
    const hitsB: Hit[] = [];
    for (const m of masked.matchAll(reA)) {
      const from = m.index!;
      hitsA.push({
        from,
        to: from + m[0].length,
        raw: m[0],
        line: offsetToLine(lineStarts, from),
        replacement: matchCase(m[0], formB),
      });
    }
    for (const m of masked.matchAll(reB)) {
      const from = m.index!;
      hitsB.push({
        from,
        to: from + m[0].length,
        raw: m[0],
        line: offsetToLine(lineStarts, from),
        replacement: matchCase(m[0], formA),
      });
    }
    if (hitsA.length > 0 && hitsB.length > 0) {
      const preferA = hitsA.length >= hitsB.length;
      const minority = preferA ? hitsB : hitsA;
      const dominantText = preferA ? formA : formB;
      for (const hit of minority) {
        issues.push({
          id: `hyph-${seq++}`,
          kind: "hyphenation",
          severity: "info",
          line: hit.line,
          message: `Hyphenation drift: "${hit.raw}" vs. "${dominantText}"`,
          suggestion: `Standardize to "${hit.replacement}" for consistency.`,
          fix: {
            label: `Change to "${hit.replacement}"`,
            from: hit.from,
            to: hit.to,
            replacement: hit.replacement,
          },
        });
      }
    }
  }

  issues.sort((a, b) => a.line - b.line || (a.severity === "warning" ? -1 : 1));
  return issues;
}
