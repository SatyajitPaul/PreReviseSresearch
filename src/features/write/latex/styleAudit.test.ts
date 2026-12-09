import { describe, expect, it } from "vitest";
import { auditLatexStyle } from "./styleAudit";

describe("auditLatexStyle", () => {
  it("flags duplicate consecutive words with an exact one-click fix", () => {
    const src = "\\begin{document}\nWe observe the the model converges.\n\\end{document}";
    const issues = auditLatexStyle(src);
    const dup = issues.find((i) => i.kind === "duplicate");
    expect(dup).toBeDefined();
    expect(dup!.line).toBe(2);
    expect(dup!.fix).toBeDefined();
    const fixed = src.slice(0, dup!.fix!.from) + dup!.fix!.replacement + src.slice(dup!.fix!.to);
    expect(fixed).toContain("We observe the model converges.");
  });

  it("flags undefined acronyms but ignores defined and common acronyms", () => {
    const src = [
      "\\documentclass{article}",
      "\\newacronym{gnn}{GNN}{Graph Neural Network}",
      "\\begin{document}",
      "We use Reinforcement Learning (RL) and GNN on a GPU.",
      "Our novel QZTX module improves accuracy.",
      "\\end{document}",
    ].join("\n");
    const issues = auditLatexStyle(src).filter((i) => i.kind === "acronym");
    expect(issues.map((i) => i.message)).toEqual([
      'Acronym "QZTX" used without prior definition',
    ]);
    expect(issues[0].line).toBe(5);
  });

  it("detects mixed US/UK spelling and suggests majority variant with exact offset", () => {
    const src = [
      "\\begin{document}",
      "We optimize the loss and analyze color behavior.",
      "Later we also optimise a secondary term.",
      "\\end{document}",
    ].join("\n");
    const issues = auditLatexStyle(src).filter((i) => i.kind === "spelling");
    expect(issues).toHaveLength(1);
    expect(issues[0].line).toBe(3);
    expect(issues[0].fix?.replacement).toBe("optimize");
    const fixed =
      src.slice(0, issues[0].fix!.from) +
      issues[0].fix!.replacement +
      src.slice(issues[0].fix!.to);
    expect(fixed).toContain("Later we also optimize a secondary term.");
  });

  it("detects inconsistent Fig./Figure references while ignoring prose 'Figure out'", () => {
    const src = [
      "\\begin{document}",
      "As shown in Figure~\\ref{fig:1} and Figure 2, we figure out the trend.",
      "See also Fig.~\\ref{fig:3}.",
      "\\end{document}",
    ].join("\n");
    const issues = auditLatexStyle(src).filter((i) => i.kind === "reference");
    expect(issues).toHaveLength(1);
    expect(issues[0].line).toBe(3);
    expect(issues[0].fix?.replacement).toBe("Figure");
  });

  it("detects hyphenation drift and masks LaTeX comments and math", () => {
    const src = [
      "\\begin{document}",
      "% the the optimise Fig. 1 real time",
      "Our real-time pipeline beats real-time baselines, unlike real time methods.",
      "$x = y + z$ and \\cite{real_time_key}",
      "\\end{document}",
    ].join("\n");
    const issues = auditLatexStyle(src);
    expect(issues).toHaveLength(1);
    expect(issues[0].kind).toBe("hyphenation");
    expect(issues[0].fix?.replacement).toBe("real-time");
  });

  it("distinguishes escaped percent (\\%) from line-break plus comment (\\\\%)", () => {
    const src = [
      "\\begin{document}",
      "Accuracy reached 95\\% on the the test set.",
      "End of row \\\\% comment with duplicate word word ignored.",
      "\\end{document}",
    ].join("\n");
    const dups = auditLatexStyle(src).filter((i) => i.kind === "duplicate");
    expect(dups).toHaveLength(1);
    expect(dups[0].line).toBe(2);
    expect(dups[0].message).toContain("the the");
  });
});
