import type { Extension } from "@codemirror/state";
import { hoverTooltip, type Tooltip } from "@codemirror/view";

export interface MathSpan {
  from: number;
  to: number;
  tex: string;
  display: boolean;
}

const MATH_ENV_NAMES = new Set([
  "equation",
  "equation*",
  "align",
  "align*",
  "gather",
  "gather*",
  "multline",
  "multline*",
  "flalign",
  "flalign*",
  "eqnarray",
  "eqnarray*",
]);

const GREEK_LETTERS: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ϵ",
  varepsilon: "ε",
  zeta: "ζ",
  eta: "η",
  theta: "θ",
  vartheta: "ϑ",
  iota: "ι",
  kappa: "κ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  xi: "ξ",
  pi: "π",
  varpi: "ϖ",
  rho: "ρ",
  varrho: "ϱ",
  sigma: "σ",
  varsigma: "ς",
  tau: "τ",
  upsilon: "υ",
  phi: "ϕ",
  varphi: "φ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Xi: "Ξ",
  Pi: "Π",
  Sigma: "Σ",
  Upsilon: "Υ",
  Phi: "Φ",
  Psi: "Ψ",
  Omega: "Ω",
};

const OPERATORS_AND_SYMBOLS: Record<string, string> = {
  // Big operators
  sum: "∑",
  prod: "∏",
  coprod: "∐",
  int: "∫",
  iint: "∬",
  iiint: "∭",
  oint: "∮",
  bigcup: "⋃",
  bigcap: "⋂",
  bigoplus: "⨁",
  bigotimes: "⨂",
  // Calculus & constants
  partial: "∂",
  nabla: "∇",
  infty: "∞",
  hbar: "ℏ",
  ell: "ℓ",
  Re: "ℜ",
  Im: "ℑ",
  aleph: "ℵ",
  prime: "′",
  // Binary operators
  pm: "±",
  mp: "∓",
  times: "×",
  div: "÷",
  cdot: "·",
  ast: "∗",
  star: "⋆",
  circ: "∘",
  bullet: "•",
  otimes: "⊗",
  oplus: "⊕",
  ominus: "⊖",
  odot: "⊙",
  dagger: "†",
  ddagger: "‡",
  setminus: "∖",
  // Relations
  leq: "≤",
  le: "≤",
  geq: "≥",
  ge: "≥",
  neq: "≠",
  ne: "≠",
  approx: "≈",
  equiv: "≡",
  sim: "∼",
  simeq: "≃",
  cong: "≅",
  propto: "∝",
  ll: "≪",
  gg: "≫",
  prec: "≺",
  succ: "≻",
  preceq: "⪯",
  succeq: "⪰",
  perp: "⊥",
  parallel: "∥",
  mid: "∣",
  models: "⊨",
  vdash: "⊢",
  doteq: "≐",
  // Sets & logic
  in: "∈",
  notin: "∉",
  ni: "∋",
  subset: "⊂",
  subseteq: "⊆",
  supset: "⊃",
  supseteq: "⊇",
  cup: "∪",
  cap: "∩",
  emptyset: "∅",
  varnothing: "∅",
  forall: "∀",
  exists: "∃",
  nexists: "∄",
  neg: "¬",
  lnot: "¬",
  land: "∧",
  wedge: "∧",
  lor: "∨",
  vee: "∨",
  top: "⊤",
  bot: "⊥",
  // Arrows
  rightarrow: "→",
  to: "→",
  leftarrow: "←",
  gets: "←",
  leftrightarrow: "↔",
  Rightarrow: "⇒",
  implies: "⟹",
  Leftarrow: "⇐",
  impliedby: "⟸",
  Leftrightarrow: "⇔",
  iff: "⟺",
  mapsto: "↦",
  longrightarrow: "⟶",
  longleftarrow: "⟵",
  longleftrightarrow: "⟷",
  uparrow: "↑",
  downarrow: "↓",
  updownarrow: "↕",
  nearrow: "↗",
  searrow: "↘",
  // Dots & delimiters
  dots: "…",
  ldots: "…",
  cdots: "⋯",
  vdots: "⋮",
  ddots: "⋱",
  langle: "⟨",
  rangle: "⟩",
  lfloor: "⌊",
  rfloor: "⌋",
  lceil: "⌈",
  rceil: "⌉",
  colon: ":",
};

const UPRIGHT_FUNCTIONS = new Set([
  "lim",
  "limsup",
  "liminf",
  "inf",
  "sup",
  "max",
  "min",
  "arg",
  "argmax",
  "argmin",
  "log",
  "ln",
  "exp",
  "sin",
  "cos",
  "tan",
  "cot",
  "sec",
  "csc",
  "arcsin",
  "arccos",
  "arctan",
  "sinh",
  "cosh",
  "tanh",
  "det",
  "dim",
  "gcd",
  "deg",
  "ker",
  "hom",
  "Pr",
  "mod",
  "bmod",
]);

const BLACKBOARD_BOLD: Record<string, string> = {
  R: "ℝ",
  N: "ℕ",
  Z: "ℤ",
  Q: "ℚ",
  C: "ℂ",
  E: "𝔼",
  P: "ℙ",
  H: "ℍ",
  F: "𝔽",
  K: "𝕂",
  A: "𝔸",
  "1": "𝟙",
};

const SIZING_COMMANDS = new Set([
  "left",
  "right",
  "big",
  "Big",
  "bigg",
  "Bigg",
  "bigl",
  "bigr",
  "Bigl",
  "Bigr",
  "biggl",
  "biggr",
  "Biggl",
  "Biggr",
  "middle",
]);

const IGNORED_NO_ARG_COMMANDS = new Set([
  "displaystyle",
  "textstyle",
  "scriptstyle",
  "scriptscriptstyle",
  "limits",
  "nolimits",
  "nonumber",
  "notag",
  "allowbreak",
]);

function isEscaped(src: string, index: number): boolean {
  let backslashes = 0;
  let i = index - 1;
  while (i >= 0 && src[i] === "\\") {
    backslashes++;
    i--;
  }
  return backslashes % 2 === 1;
}

function stripLatexComments(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    if (src[i] === "%" && !isEscaped(src, i)) {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    out += src[i];
    i++;
  }
  return out;
}

function findUnescapedDelimiter(
  doc: string,
  start: number,
  delimiter: string,
  stopOnBlankLine: boolean,
): number {
  let i = start;
  while (i < doc.length) {
    if (doc[i] === "%" && !isEscaped(doc, i)) {
      while (i < doc.length && doc[i] !== "\n") i++;
      continue;
    }
    if (stopOnBlankLine && doc[i] === "\n") {
      let j = i + 1;
      while (j < doc.length && (doc[j] === " " || doc[j] === "\t" || doc[j] === "\r")) j++;
      if (doc[j] === "\n") return -1;
    }
    if (doc.startsWith(delimiter, i) && !isEscaped(doc, i)) {
      // For single "$", do not match the start of "$$"
      if (delimiter === "$" && doc[i + 1] === "$") {
        i += 2;
        continue;
      }
      return i;
    }
    i++;
  }
  return -1;
}

function scanMathSpans(doc: string): MathSpan[] {
  const spans: MathSpan[] = [];
  let i = 0;

  while (i < doc.length) {
    const ch = doc[i];

    // Skip comments
    if (ch === "%" && !isEscaped(doc, i)) {
      while (i < doc.length && doc[i] !== "\n") i++;
      continue;
    }

    // Check backslash-initiated delimiters and environments
    if (ch === "\\" && !isEscaped(doc, i)) {
      // Display \[ ... \]
      if (doc[i + 1] === "[") {
        const end = findUnescapedDelimiter(doc, i + 2, "\\]", false);
        if (end !== -1) {
          const tex = stripLatexComments(doc.slice(i + 2, end)).trim();
          if (tex.length > 0) {
            spans.push({ from: i, to: end + 2, tex, display: true });
          }
          i = end + 2;
          continue;
        }
      }

      // Inline \( ... \)
      if (doc[i + 1] === "(") {
        const end = findUnescapedDelimiter(doc, i + 2, "\\)", false);
        if (end !== -1) {
          const tex = stripLatexComments(doc.slice(i + 2, end)).trim();
          if (tex.length > 0) {
            spans.push({ from: i, to: end + 2, tex, display: false });
          }
          i = end + 2;
          continue;
        }
      }

      // Environments \begin{equation*?} ... \end{equation*?}
      if (doc.startsWith("\\begin{", i)) {
        const closeBrace = doc.indexOf("}", i + 7);
        if (closeBrace !== -1) {
          const envName = doc.slice(i + 7, closeBrace).trim();
          if (MATH_ENV_NAMES.has(envName)) {
            const endTag = `\\end{${envName}}`;
            const endIdx = findUnescapedDelimiter(doc, closeBrace + 1, endTag, false);
            if (endIdx !== -1) {
              const tex = stripLatexComments(doc.slice(closeBrace + 1, endIdx)).trim();
              if (tex.length > 0) {
                spans.push({
                  from: i,
                  to: endIdx + endTag.length,
                  tex,
                  display: true,
                });
              }
              i = endIdx + endTag.length;
              continue;
            }
          }
        }
      }
    }

    // Display $$ ... $$ and inline $ ... $
    if (ch === "$" && !isEscaped(doc, i)) {
      if (doc[i + 1] === "$") {
        const end = findUnescapedDelimiter(doc, i + 2, "$$", false);
        if (end !== -1) {
          const tex = stripLatexComments(doc.slice(i + 2, end)).trim();
          if (tex.length > 0) {
            spans.push({ from: i, to: end + 2, tex, display: true });
          }
          i = end + 2;
          continue;
        }
      } else {
        const end = findUnescapedDelimiter(doc, i + 1, "$", true);
        if (end !== -1) {
          const tex = stripLatexComments(doc.slice(i + 1, end)).trim();
          if (tex.length > 0) {
            spans.push({ from: i, to: end + 1, tex, display: false });
          }
          i = end + 1;
          continue;
        }
      }
    }

    i++;
  }

  return spans;
}

/**
 * Find the LaTeX math span enclosing `pos` in `doc`, or null if `pos` is outside
 * math mode (including inside `%` comments or on escaped `\$`).
 */
export function findMathAtOffset(doc: string, pos: number): MathSpan | null {
  if (pos < 0 || pos > doc.length) return null;
  const spans = scanMathSpans(doc);
  for (const span of spans) {
    if (pos >= span.from && pos < span.to) {
      return span;
    }
  }
  return null;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

class MathParser {
  private readonly src: string;
  private pos = 0;

  constructor(src: string) {
    this.src = src;
  }

  parseUntil(stopChar?: string): string {
    let out = "";
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos];
      if (stopChar && ch === stopChar) {
        this.pos++;
        break;
      }
      out += this.parseAtomWithScripts();
    }
    return out;
  }

  private skipSpaces(): void {
    while (this.pos < this.src.length && /\s/.test(this.src[this.pos])) {
      this.pos++;
    }
  }

  private readRawBraceGroup(): string | null {
    this.skipSpaces();
    if (this.src[this.pos] !== "{") return null;
    this.pos++; // skip '{'
    let depth = 1;
    let raw = "";
    while (this.pos < this.src.length && depth > 0) {
      const ch = this.src[this.pos];
      if (ch === "\\" && this.pos + 1 < this.src.length) {
        raw += ch + this.src[this.pos + 1];
        this.pos += 2;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          this.pos++;
          break;
        }
      }
      raw += ch;
      this.pos++;
    }
    return raw;
  }

  private readOptionalBracketArg(): string | null {
    const saved = this.pos;
    this.skipSpaces();
    if (this.src[this.pos] !== "[") {
      this.pos = saved;
      return null;
    }
    this.pos++; // skip '['
    let depth = 1;
    let raw = "";
    while (this.pos < this.src.length && depth > 0) {
      const ch = this.src[this.pos];
      if (ch === "[") depth++;
      else if (ch === "]") {
        depth--;
        if (depth === 0) {
          this.pos++;
          break;
        }
      }
      raw += ch;
      this.pos++;
    }
    return raw;
  }

  private readRenderedArg(): string {
    this.skipSpaces();
    if (this.pos >= this.src.length) return "";
    if (this.src[this.pos] === "{") {
      this.pos++;
      return this.parseUntil("}");
    }
    return this.parseSingleAtom();
  }

  private readPlainArgText(): string {
    const raw = this.readRawBraceGroup();
    if (raw !== null) return raw;
    this.skipSpaces();
    if (this.pos >= this.src.length) return "";
    return this.src[this.pos++];
  }

  private parseAtomWithScripts(): string {
    let base = this.parseSingleAtom();

    // Attach any trailing superscripts / subscripts recursively
    while (this.pos < this.src.length) {
      const saved = this.pos;
      this.skipSpaces();
      const next = this.src[this.pos];
      if (next === "^") {
        this.pos++;
        const sup = this.readRenderedArg();
        base += `<sup style="font-size:0.74em;line-height:0;vertical-align:0.42em;">${sup}</sup>`;
      } else if (next === "_") {
        this.pos++;
        const sub = this.readRenderedArg();
        base += `<sub style="font-size:0.74em;line-height:0;vertical-align:-0.25em;">${sub}</sub>`;
      } else {
        this.pos = saved;
        break;
      }
    }

    return base;
  }

  private parseSingleAtom(): string {
    const ch = this.src[this.pos];
    if (ch === undefined) return "";

    if (ch === "{") {
      this.pos++;
      return this.parseUntil("}");
    }

    if (ch === "}") {
      // Stray closing brace
      this.pos++;
      return "";
    }

    if (ch === "^") {
      this.pos++;
      const sup = this.readRenderedArg();
      return `<sup style="font-size:0.74em;line-height:0;vertical-align:0.42em;">${sup}</sup>`;
    }

    if (ch === "_") {
      this.pos++;
      const sub = this.readRenderedArg();
      return `<sub style="font-size:0.74em;line-height:0;vertical-align:-0.25em;">${sub}</sub>`;
    }

    if (ch === "&") {
      this.pos++;
      return `<span style="display:inline-block;width:0.55em;"></span>`;
    }

    if (ch === "~") {
      this.pos++;
      return "&nbsp;";
    }

    if (ch === "\\") {
      return this.parseCommand();
    }

    // Collapse consecutive whitespace into a single space
    if (/\s/.test(ch)) {
      while (this.pos < this.src.length && /\s/.test(this.src[this.pos])) {
        this.pos++;
      }
      return " ";
    }

    // Operators with nice spacing
    if (ch === "=" || ch === "+" || ch === "-") {
      this.pos++;
      const sym = ch === "-" ? "−" : ch;
      return ` ${sym} `;
    }

    if (ch === "<" || ch === ">") {
      this.pos++;
      return ` ${escapeHtml(ch)} `;
    }

    this.pos++;
    return escapeHtml(ch);
  }

  private parseCommand(): string {
    this.pos++; // consume '\'
    if (this.pos >= this.src.length) return "\\";

    const first = this.src[this.pos];

    // Control symbols (non-letter single char)
    if (!/[a-zA-Z]/.test(first)) {
      this.pos++;
      switch (first) {
        case "\\": {
          // Optional \\[4pt] spacing argument
          this.readOptionalBracketArg();
          return "<br/>";
        }
        case ",":
          return "&#8201;";
        case ";":
        case ":":
        case " ":
          return "&nbsp;";
        case "!":
          return "";
        case "{":
          return "{";
        case "}":
          return "}";
        case "|":
          return "‖";
        case "%":
          return "%";
        case "$":
          return "$";
        case "_":
          return "_";
        case "&":
          return "&amp;";
        case "#":
          return "#";
        default:
          return escapeHtml(first);
      }
    }

    // Control word: [a-zA-Z]+
    let name = "";
    while (this.pos < this.src.length && /[a-zA-Z]/.test(this.src[this.pos])) {
      name += this.src[this.pos++];
    }

    // Spacing macros
    if (name === "quad") return `<span style="display:inline-block;width:1em;"></span>`;
    if (name === "qquad") return `<span style="display:inline-block;width:2em;"></span>`;

    // Ignored layout directives
    if (IGNORED_NO_ARG_COMMANDS.has(name)) return "";
    if (name === "label") {
      this.readRawBraceGroup();
      return "";
    }
    if (name === "tag") {
      const tagText = this.readRenderedArg();
      return `<span style="margin-left:1em;font-style:normal;opacity:0.75;">(${tagText})</span>`;
    }

    // Delimiter sizing prefixes (\left, \right, \big, ...)
    if (SIZING_COMMANDS.has(name)) {
      this.skipSpaces();
      if (this.src[this.pos] === ".") {
        // Invisible delimiter e.g. \right.
        this.pos++;
        return "";
      }
      return "";
    }

    // Fractions
    if (name === "frac" || name === "dfrac" || name === "tfrac" || name === "cfrac") {
      const num = this.readRenderedArg();
      const den = this.readRenderedArg();
      return (
        `<span class="inline-flex flex-col items-center align-middle mx-0.5 leading-tight text-[0.88em]" ` +
        `style="display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;margin:0 3px;line-height:1.15;font-size:0.88em;">` +
        `<span class="border-b border-current px-1 pb-0.5" style="border-bottom:1px solid currentColor;padding:0 3px 1px;">${num}</span>` +
        `<span class="px-1 pt-0.5" style="padding:1px 3px 0;">${den}</span>` +
        `</span>`
      );
    }

    // Binomial
    if (name === "binom" || name === "dbinom" || name === "tbinom") {
      const top = this.readRenderedArg();
      const bot = this.readRenderedArg();
      return (
        `<span style="display:inline-flex;align-items:center;vertical-align:middle;margin:0 2px;">` +
        `<span style="font-size:1.35em;font-weight:300;">(</span>` +
        `<span style="display:inline-flex;flex-direction:column;align-items:center;line-height:1.1;font-size:0.85em;padding:0 2px;">` +
        `<span>${top}</span><span>${bot}</span>` +
        `</span>` +
        `<span style="font-size:1.35em;font-weight:300;">)</span>` +
        `</span>`
      );
    }

    // Square root
    if (name === "sqrt") {
      const rootIdx = this.readOptionalBracketArg();
      const radicand = this.readRenderedArg();
      const indexHtml = rootIdx
        ? `<sup style="font-size:0.65em;margin-right:1px;">${renderLatexMathHtml(rootIdx)}</sup>`
        : "";
      return (
        `<span class="inline-flex items-baseline" style="display:inline-flex;align-items:baseline;">` +
        `${indexHtml}<span aria-hidden="true" style="font-style:normal;">√</span>` +
        `<span class="border-t border-current px-0.5" style="border-top:1px solid currentColor;padding:0 2px;line-height:1.15;">${radicand}</span>` +
        `</span>`
      );
    }

    // Blackboard bold \mathbb{R} -> ℝ
    if (name === "mathbb") {
      const raw = this.readPlainArgText().trim();
      let mapped = "";
      for (const c of raw) {
        mapped += BLACKBOARD_BOLD[c] ?? escapeHtml(c);
      }
      return `<span style="font-style:normal;">${mapped}</span>`;
    }

    // Bold math
    if (name === "mathbf" || name === "boldsymbol" || name === "bm" || name === "textbf") {
      const inner = this.readRenderedArg();
      return `<strong style="font-style:normal;font-weight:700;">${inner}</strong>`;
    }

    // Upright text / roman
    if (
      name === "text" ||
      name === "textrm" ||
      name === "mathrm" ||
      name === "operatorname" ||
      name === "mbox"
    ) {
      const raw = this.readRawBraceGroup();
      if (raw !== null) {
        return `<span style="font-style:normal;font-family:var(--font-sans,sans-serif);">${escapeHtml(raw)}</span>`;
      }
      return `<span style="font-style:normal;">${this.readRenderedArg()}</span>`;
    }

    // Calligraphic / script
    if (name === "mathcal" || name === "mathscr") {
      const inner = this.readRenderedArg();
      return `<span class="italic" style="font-style:italic;font-family:Georgia,'Times New Roman',serif;letter-spacing:0.03em;">${inner}</span>`;
    }

    // Monospace
    if (name === "texttt" || name === "mathtt") {
      const inner = this.readRenderedArg();
      return `<code style="font-style:normal;font-family:var(--font-mono,monospace);font-size:0.9em;">${inner}</code>`;
    }

    // Accents
    if (name === "hat" || name === "widehat") {
      return this.renderAccent("\u0302", "^");
    }
    if (name === "tilde" || name === "widetilde") {
      return this.renderAccent("\u0303", "~");
    }
    if (name === "vec") {
      return this.renderAccent("\u20D7", "→");
    }
    if (name === "dot") {
      return this.renderAccent("\u0307", "˙");
    }
    if (name === "ddot") {
      return this.renderAccent("\u0308", "¨");
    }
    if (name === "bar" || name === "overline") {
      const inner = this.readRenderedArg();
      return `<span style="border-top:1px solid currentColor;padding-top:1px;display:inline-block;line-height:1.1;">${inner}</span>`;
    }
    if (name === "underline") {
      const inner = this.readRenderedArg();
      return `<span style="border-bottom:1px solid currentColor;padding-bottom:1px;display:inline-block;line-height:1.1;">${inner}</span>`;
    }

    // Overset / underset
    if (name === "overset" || name === "stackrel") {
      const top = this.readRenderedArg();
      const base = this.readRenderedArg();
      return (
        `<span style="display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;line-height:1;">` +
        `<span style="font-size:0.7em;">${top}</span><span>${base}</span></span>`
      );
    }
    if (name === "underset") {
      const bot = this.readRenderedArg();
      const base = this.readRenderedArg();
      return (
        `<span style="display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;line-height:1;">` +
        `<span>${base}</span><span style="font-size:0.7em;">${bot}</span></span>`
      );
    }

    // Greek letters
    if (GREEK_LETTERS[name]) {
      return GREEK_LETTERS[name];
    }

    // Upright named math functions (\lim, \sin, \log, \max, ...)
    if (UPRIGHT_FUNCTIONS.has(name)) {
      return `<span style="font-style:normal;margin-right:0.15em;">${name}</span>`;
    }

    // Standard operators and relations
    if (OPERATORS_AND_SYMBOLS[name]) {
      return OPERATORS_AND_SYMBOLS[name];
    }

    // Unknown command: safely escaped fallback
    return `<span style="font-family:var(--font-mono,monospace);font-size:0.85em;opacity:0.8;">\\${escapeHtml(name)}</span>`;
  }

  private renderAccent(combiningChar: string, fallbackGlyph: string): string {
    const inner = this.readRenderedArg().trim();
    // Apply Unicode combining mark directly when the target is a single plain symbol
    if (!inner.includes("<") && Array.from(inner).length === 1) {
      return `${inner}${combiningChar}`;
    }
    return (
      `<span style="display:inline-flex;flex-direction:column;align-items:center;line-height:0.95;vertical-align:baseline;">` +
      `<span style="font-size:0.65em;font-style:normal;line-height:0.6;">${fallbackGlyph}</span>` +
      `<span>${inner}</span>` +
      `</span>`
    );
  }
}

/**
 * Render a LaTeX math string to safe, styled semantic HTML with zero external
 * dependencies. All literal user input is HTML-escaped so arbitrary tags/scripts
 * can never be injected.
 */
export function renderLatexMathHtml(tex: string): string {
  const cleaned = stripLatexComments(tex).trim();
  if (!cleaned) return "";
  const parser = new MathParser(cleaned);
  return parser.parseUntil().replace(/\s{2,}/g, " ").trim();
}

/**
 * CodeMirror 6 hoverTooltip extension that displays a clean offline math preview
 * whenever the user hovers over an inline or display LaTeX math expression.
 */
export function latexMathHoverExtension(): Extension {
  return hoverTooltip(
    (view, pos): Tooltip | null => {
      // Slice a bounded window around the hover offset so large documents aren't stringified on hover.
      const windowRadius = 4096;
      const winStart = Math.max(0, pos - windowRadius);
      const winEnd = Math.min(view.state.doc.length, pos + windowRadius);
      const slice = view.state.doc.sliceString(winStart, winEnd);
      const local = findMathAtOffset(slice, pos - winStart);
      if (!local) return null;
      const match: MathSpan = {
        ...local,
        from: local.from + winStart,
        to: local.to + winStart,
      };

      return {
        pos: match.from,
        end: match.to,
        above: true,
        create() {
          const dom = document.createElement("div");
          dom.className = "cm-math-preview";
          dom.style.cssText = [
            "padding: 8px 12px",
            "max-width: 480px",
            "background: var(--color-panel)",
            "color: var(--color-ink)",
            "font-family: Georgia, 'Cambria Math', 'Times New Roman', serif",
            "line-height: 1.5",
          ].join(";");

          const header = document.createElement("div");
          header.style.cssText = [
            "display: flex",
            "align-items: center",
            "justify-content: space-between",
            "gap: 8px",
            "margin-bottom: 6px",
            "font-family: var(--font-sans, system-ui, sans-serif)",
            "font-size: 10px",
            "font-weight: 600",
            "letter-spacing: 0.04em",
            "text-transform: uppercase",
            "color: var(--color-muted)",
          ].join(";");

          const badge = document.createElement("span");
          badge.textContent = match.display ? "Display math" : "Inline math";
          badge.style.cssText = [
            "padding: 1px 6px",
            "border-radius: 4px",
            "background: var(--color-accent-soft)",
            "color: var(--color-accent)",
          ].join(";");
          header.appendChild(badge);
          dom.appendChild(header);

          const body = document.createElement("div");
          body.style.cssText = [
            "overflow-x: auto",
            "font-style: italic",
            `font-size: ${match.display ? "16px" : "14.5px"}`,
            `text-align: ${match.display ? "center" : "left"}`,
            "padding: 2px 4px",
          ].join(";");
          body.innerHTML = renderLatexMathHtml(match.tex);
          dom.appendChild(body);

          return { dom };
        },
      };
    },
    { hoverTime: 260 },
  );
}
