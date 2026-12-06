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

interface ProseSpan {
  text: string;
  start: number; // character offset in original document
  line: number; // 1-based
}

/**
 * Mask LaTeX comments, math blocks, verbatim blocks, and command arguments that shouldn't be
 * style-audited, preserving exact character offsets so fixes map 1:1 back to the editor!
 */
function buildMaskedProse(source: string): string {
  const chars = source.split("");
  const maskRange = (from: number, to: number) => {
    for (let i = Math.max(0, from); i < Math.min(chars.length, to); i++) {
      if (chars[i] !== "\n") chars[i] = " ";
    }
  };

  // Mask preamble before \begin{document} if present.
  const docIdx = source.indexOf("\\begin{document}");
  if (docIdx >= 0) {
    maskRange(0, docIdx + "\\begin{document}".length);
  }
  const endDocIdx = source.indexOf("\\end{document}");
  if (endDocIdx >= 0) {
    maskRange(endDocIdx, source.length);
  }

  // Mask comments (% to end of line, skipping \%).
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "%" && (i === 0 || source[i - 1] !== "\\")) {
      let end = source.indexOf("\n", i);
      if (end < 0) end = source.length;
      maskRange(i, end);
      i = end;
    }
  }

  // Mask verbatim/lstlisting/minted/equation/align/math environments.
  const envRe =
    /\\begin\{(verbatim|lstlisting|minted|equation|align|gather|multline|eqnarray|tikzcd|tikzpicture)\*?\}[\s\S]*?\\end\{\1\*?\}/g;
  for (const m of source.matchAll(envRe)) {
    maskRange(m.index!, m.index! + m[0].length);
  }

  // Mask display & inline math: $$...$$, \[...\], \(...\), $...$
  const mathRe = /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|(?<!\\)\$[^$\n]+(?<!\\)\$/g;
  for (const m of source.matchAll(mathRe)) {
    maskRange(m.index!, m.index! + m[0].length);
  }

  // Mask command arguments whose contents are keys/paths/macros, not prose.
  const cmdWithArgRe =
    /\\(?:cite[a-z]*|ref|eqref|autoref|cref|Cref|label|includegraphics|bibliography[a-z]*|usepackage|documentclass|input|include|url|href|begin|end|newacronym|acrodef|DeclareAcronym|newcommand|renewcommand|def)\*?(\[[^\]]*\])*(\{[^}]*\})+/g;
  for (const m of source.matchAll(cmdWithArgRe)) {
    maskRange(m.index!, m.index! + m[0].length);
  }

  // Mask remaining bare \commands (leaving {prose} inside \textbf{prose}, \emph{prose}, etc. intact).
  const cmdRe = /\\[a-zA-Z@]+\*?/g;
  for (const m of source.matchAll(cmdRe)) {
    maskRange(m.index!, m.index! + m[0].length);
  }

  return chars.join("");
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
  for (const m of source.matchAll(/\\newacronym\{[^}]*\}\{([A-Z][A-Z0-9-]{1,9})\}/g)) {
    defined.add(m[1]);
  }
  for (const m of source.matchAll(/\\acrodef\{([A-Z][A-Z0-9-]{1,9})\}/g)) {
    defined.add(m[1]);
  }
  for (const m of source.matchAll(/short\s*=\s*\{?([A-Z][A-Z0-9-]{1,9})\}?/g)) {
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
  const dupRe = /\b([a-zA-Z]{2,})([ \t]+)(\1)\b/gi;
  for (const m of masked.matchAll(dupRe)) {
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
  const acrRe = /\b([A-Z]{2,8})(s?)\b/g;
  for (const m of masked.matchAll(acrRe)) {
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

  for (const [us, uk] of US_UK_PAIRS) {
    const usRe = new RegExp(`\\b${us}\\b`, "gi");
    const ukRe = new RegExp(`\\b${uk}\\b`, "gi");
    for (const m of masked.matchAll(usRe)) {
      const from = m.index!;
      usHits.push({
        from,
        to: from + m[0].length,
        raw: m[0],
        line: offsetToLine(lineStarts, from),
        replacement: matchCase(m[0], uk),
      });
    }
    for (const m of masked.matchAll(ukRe)) {
      const from = m.index!;
      ukHits.push({
        from,
        to: from + m[0].length,
        raw: m[0],
        line: offsetToLine(lineStarts, from),
        replacement: matchCase(m[0], us),
      });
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
  for (const grp of REF_GROUPS) {
    const shortEsc = grp.short.replace(".", "\\.");
    const shortRe = new RegExp(`\\b(${shortEsc})`, "g");
    const fullRe = new RegExp(`\\b(${grp.full})\\b`, "g");
    const refTailRe = /^[\s~]+(?:\d|\\(?:eq|auto|c)?ref\b)/i;
    const shortHits: ProseSpan[] = [];
    const fullHits: ProseSpan[] = [];

    for (const m of masked.matchAll(shortRe)) {
      const start = m.index!;
      const tail = source.slice(start + m[1].length, start + m[1].length + 20);
      if (refTailRe.test(tail)) {
        shortHits.push({ text: m[1], start, line: offsetToLine(lineStarts, start) });
      }
    }
    for (const m of masked.matchAll(fullRe)) {
      const start = m.index!;
      const tail = source.slice(start + m[1].length, start + m[1].length + 20);
      if (refTailRe.test(tail)) {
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
  for (const [formA, formB] of HYPHEN_PAIRS) {
    const reA = new RegExp(`\\b${formA.replace(/-/g, "-")}\\b`, "gi");
    const reB = new RegExp(`\\b${formB.replace(/\s+/g, "\\s+")}\\b`, "gi");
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
