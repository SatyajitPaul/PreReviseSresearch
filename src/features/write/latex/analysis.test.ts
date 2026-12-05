import { describe, expect, it } from "vitest";
import { labels, outline, wordCount } from "./analysis";

const DOC = String.raw`\documentclass{article}
\title{Ignored title words}
\begin{document}
\section{Introduction}\label{sec:intro}
Deep learning works well \cite{lecun2015deep}. % a comment here
\subsection*{The \emph{Key} Idea}
Math $x^2 + y^2$ is not counted.
\begin{figure}[t]
  \caption{A nice {plot}}\label{fig:plot}
\end{figure}
\end{document}`;

describe("latex analysis", () => {
  it("builds an outline with headings and floats", () => {
    const o = outline(DOC);
    expect(o.map((e) => [e.kind, e.title, e.line])).toEqual([
      ["heading", "Introduction", 4],
      ["heading", "The Key Idea", 6],
      ["figure", "A nice plot", 9],
    ]);
    expect(o[1].level).toBe(3);
  });

  it("collects labels, ignoring comments", () => {
    expect(labels(DOC + "\n% \\label{commented}")).toEqual(["sec:intro", "fig:plot"]);
  });

  it("counts prose words only", () => {
    // Introduction, Deep learning works well, The Key Idea, Math is not counted
    expect(wordCount(DOC)).toBe(12);
  });
});
