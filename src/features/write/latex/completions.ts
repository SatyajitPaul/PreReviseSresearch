import {
  snippetCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { authorShort } from "@/lib/format";
import type { Item } from "@/lib/types";

export interface CompletionData {
  items: () => Item[];
  labels: () => string[];
  files: () => string[];
}

/** `\cite{ab|`, `\citep[p. 2]{a, b|` → completes the key under the cursor from the library. */
function citeSource(data: CompletionData) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const m = ctx.matchBefore(/\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\]){0,2}\{[^}]*/);
    if (!m) return null;
    const inside = m.text.slice(m.text.lastIndexOf("{") + 1);
    const partStart = inside.lastIndexOf(",") + 1;
    const typed = inside.slice(partStart).trimStart();
    const from = m.to - typed.length;
    const q = typed.toLowerCase();
    const items = data
      .items()
      .filter((it) => {
        if (!q) return true;
        const hay = `${it.citekey} ${it.title} ${it.authors.map((a) => a.family).join(" ")} ${it.year ?? ""}`;
        return q.split(/\s+/).every((w) => hay.toLowerCase().includes(w));
      })
      .slice(0, 60);
    return {
      from,
      filter: false, // we filter on title/author too, not just the label
      options: items.map(
        (it, i): Completion => ({
          label: it.citekey,
          detail: `${authorShort(it.authors)}${it.year ? ` ${it.year}` : ""}`,
          info: () => {
            const el = document.createElement("div");
            el.innerHTML = `<b></b><div style="margin-top:4px;color:var(--color-muted)"></div>`;
            (el.firstChild as HTMLElement).textContent = it.title;
            (el.lastChild as HTMLElement).textContent = it.venue;
            return el;
          },
          type: "text",
          boost: 60 - i,
        }),
      ),
    };
  };
}

function refSource(data: CompletionData) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const m = ctx.matchBefore(/\\(?:[a-zA-Z]*ref|eqref|autoref|cref|Cref)\{[^}]*/);
    if (!m) return null;
    const from = m.from + m.text.indexOf("{") + 1;
    return {
      from,
      options: data.labels().map((l) => ({
        label: l,
        type: "constant",
        detail: l.split(":")[0],
      })),
      validFor: /^[^}]*$/,
    };
  };
}

function fileSource(data: CompletionData) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const m = ctx.matchBefore(/\\(?:input|include|includegraphics(?:\[[^\]]*\])?)\{[^}]*/);
    if (!m) return null;
    const isGraphic = m.text.startsWith("\\includegraphics");
    const from = m.from + m.text.lastIndexOf("{") + 1;
    const files = data
      .files()
      .filter((f) =>
        isGraphic ? /\.(png|jpe?g|pdf|eps|svg)$/i.test(f) : f.endsWith(".tex"),
      )
      .map((f) => (isGraphic ? f : f.replace(/\.tex$/, "")));
    return { from, options: files.map((f) => ({ label: f, type: "variable" })), validFor: /^[^}]*$/ };
  };
}

const ENVIRONMENTS = [
  "figure",
  "table",
  "equation",
  "align",
  "itemize",
  "enumerate",
  "description",
  "tabular",
  "abstract",
  "center",
  "quote",
  "verbatim",
  "theorem",
  "proof",
  "lemma",
  "definition",
  "minipage",
];

const SNIPPETS: Completion[] = [
  snippetCompletion("\\section{${title}}\\label{sec:${label}}\n${}", {
    label: "\\section",
    detail: "Section",
    type: "keyword",
  }),
  snippetCompletion("\\subsection{${title}}\\label{sec:${label}}\n${}", {
    label: "\\subsection",
    detail: "Subsection",
    type: "keyword",
  }),
  snippetCompletion("\\subsubsection{${title}}\n${}", { label: "\\subsubsection", type: "keyword" }),
  snippetCompletion("\\paragraph{${title}} ${}", { label: "\\paragraph", type: "keyword" }),
  snippetCompletion(
    "\\begin{figure}[t]\n\t\\centering\n\t\\includegraphics[width=\\linewidth]{${figures/}}\n\t\\caption{${caption}}\n\t\\label{fig:${label}}\n\\end{figure}\n${}",
    { label: "\\begin{figure}", detail: "Figure with image", type: "keyword", boost: 5 },
  ),
  snippetCompletion(
    "\\begin{table}[t]\n\t\\centering\n\t\\caption{${caption}}\n\t\\label{tab:${label}}\n\t\\begin{tabular}{${lcc}}\n\t\t\\hline\n\t\t${A} & ${B} & ${C} \\\\\n\t\t\\hline\n\t\\end{tabular}\n\\end{table}\n${}",
    { label: "\\begin{table}", detail: "Table", type: "keyword", boost: 5 },
  ),
  snippetCompletion("\\begin{equation}\n\t${}\n\t\\label{eq:${label}}\n\\end{equation}", {
    label: "\\begin{equation}",
    detail: "Numbered equation",
    type: "keyword",
    boost: 5,
  }),
  snippetCompletion("\\begin{itemize}\n\t\\item ${}\n\\end{itemize}", {
    label: "\\begin{itemize}",
    detail: "Bullet list",
    type: "keyword",
    boost: 5,
  }),
  snippetCompletion("\\begin{enumerate}\n\t\\item ${}\n\\end{enumerate}", {
    label: "\\begin{enumerate}",
    detail: "Numbered list",
    type: "keyword",
    boost: 5,
  }),
  ...ENVIRONMENTS.map((env) =>
    snippetCompletion(`\\begin{${env}}\n\t\${}\n\\end{${env}}`, {
      label: `\\begin{${env}}`,
      type: "keyword",
    }),
  ),
  snippetCompletion("\\cite{${}}", { label: "\\cite", detail: "Citation", type: "function", boost: 10 }),
  snippetCompletion("\\citep{${}}", { label: "\\citep", detail: "(Author, year)", type: "function" }),
  snippetCompletion("\\citet{${}}", { label: "\\citet", detail: "Author (year)", type: "function" }),
  snippetCompletion("\\ref{${}}", { label: "\\ref", detail: "Reference", type: "function", boost: 8 }),
  snippetCompletion("\\eqref{${}}", { label: "\\eqref", type: "function" }),
  snippetCompletion("\\label{${}}", { label: "\\label", type: "function", boost: 6 }),
  snippetCompletion("\\emph{${}}", { label: "\\emph", type: "function" }),
  snippetCompletion("\\textbf{${}}", { label: "\\textbf", type: "function" }),
  snippetCompletion("\\textit{${}}", { label: "\\textit", type: "function" }),
  snippetCompletion("\\texttt{${}}", { label: "\\texttt", type: "function" }),
  snippetCompletion("\\footnote{${}}", { label: "\\footnote", type: "function" }),
  snippetCompletion("\\url{${}}", { label: "\\url", type: "function" }),
  snippetCompletion("\\href{${url}}{${text}}", { label: "\\href", type: "function" }),
  snippetCompletion("\\includegraphics[width=${\\linewidth}]{${}}", {
    label: "\\includegraphics",
    type: "function",
  }),
  snippetCompletion("\\input{${}}", { label: "\\input", type: "function" }),
  snippetCompletion("\\usepackage{${}}", { label: "\\usepackage", type: "function" }),
  snippetCompletion("\\frac{${num}}{${den}}", { label: "\\frac", type: "function" }),
  snippetCompletion("\\mathbf{${}}", { label: "\\mathbf", type: "function" }),
  snippetCompletion("\\mathcal{${}}", { label: "\\mathcal", type: "function" }),
  snippetCompletion("\\item ${}", { label: "\\item", type: "function", boost: 4 }),
  ...["alpha", "beta", "gamma", "delta", "epsilon", "theta", "lambda", "mu", "sigma", "phi", "omega", "sum", "prod", "int", "infty", "partial", "nabla", "cdot", "times", "leq", "geq", "neq", "approx", "in", "mathbb", "hline", "centering", "maketitle", "tableofcontents", "newpage", "clearpage", "noindent", "today"].map(
    (c): Completion => ({ label: `\\${c}`, type: "function" }),
  ),
];

function commandSource(ctx: CompletionContext): CompletionResult | null {
  const m = ctx.matchBefore(/\\[a-zA-Z{]*/);
  if (!m || (m.from === m.to && !ctx.explicit)) return null;
  return { from: m.from, options: SNIPPETS, validFor: /^\\[a-zA-Z{]*$/ };
}

export function latexCompletions(data: CompletionData) {
  return [citeSource(data), refSource(data), fileSource(data), commandSource];
}
