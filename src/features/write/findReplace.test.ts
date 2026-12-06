import { describe, expect, it } from "vitest";
import {
  applyPreserveCase,
  findMatchesInText,
  latexCommentStart,
  searchProjectFiles,
} from "./findReplace";

describe("latexCommentStart", () => {
  it("ignores escaped percent signs and finds real comments", () => {
    expect(latexCommentStart("Accuracy is 95\\% on test set.")).toBe(-1);
    expect(latexCommentStart("Accuracy is 95\\% % TODO verify")).toBe(17);
    expect(latexCommentStart("Line break \\\\% comment right after")).toBe(13);
    expect(latexCommentStart("% full comment")).toBe(0);
  });
});

describe("applyPreserveCase", () => {
  it("preserves UPPER, Title, and lower case", () => {
    expect(applyPreserveCase("METHOD", "approach")).toBe("APPROACH");
    expect(applyPreserveCase("Method", "approach")).toBe("Approach");
    expect(applyPreserveCase("method", "Approach")).toBe("approach");
    expect(applyPreserveCase("CamelCase", "Other")).toBe("Other");
  });
});

describe("findMatchesInText", () => {
  const sample = [
    "Our method outperforms baselines.",
    "% Our method in a comment should be skippable.",
    "We call this Method-2 and methodology.",
  ].join("\n");

  it("finds matches case-insensitively and skips LaTeX comments when requested", () => {
    const all = findMatchesInText(sample, "method", {
      caseSensitive: false,
      wholeWord: false,
      regex: false,
      skipLatexComments: false,
    });
    expect(all.error).toBeNull();
    expect(all.matches.length).toBe(4);

    const noComments = findMatchesInText(sample, "method", {
      caseSensitive: false,
      wholeWord: false,
      regex: false,
      skipLatexComments: true,
    });
    expect(noComments.matches.length).toBe(3);
    expect(noComments.matches.every((m) => m.line !== 2)).toBe(true);
  });

  it("supports whole word, case sensitivity, and selection bounds", () => {
    const ww = findMatchesInText(sample, "method", {
      caseSensitive: false,
      wholeWord: true,
      regex: false,
      skipLatexComments: true,
    });
    // matches `method` on line 1 and `Method` in `Method-2`, excludes `methodology`
    expect(ww.matches.map((m) => m.text)).toEqual(["method", "Method"]);

    const cs = findMatchesInText(sample, "Method", {
      caseSensitive: true,
      wholeWord: true,
      regex: false,
      skipLatexComments: true,
    });
    expect(cs.matches.map((m) => m.line)).toEqual([3]);

    const sel = findMatchesInText(sample, "method", {
      caseSensitive: false,
      wholeWord: false,
      regex: false,
      skipLatexComments: false,
      inSelection: { from: 0, to: 20 },
    });
    expect(sel.matches.length).toBe(1);
    expect(sel.matches[0].line).toBe(1);
  });

  it("reports invalid regex cleanly without throwing", () => {
    const res = findMatchesInText(sample, "[unclosed", {
      caseSensitive: false,
      wholeWord: false,
      regex: true,
      skipLatexComments: false,
    });
    expect(res.matches).toEqual([]);
    expect(res.error).toBeTruthy();
  });
});

describe("searchProjectFiles", () => {
  it("finds matches across multiple project .tex files", () => {
    const res = searchProjectFiles(
      [
        { path: "main.tex", content: "Intro \\cite{vaswani2017}\n% \\cite{vaswani2017}" },
        { path: "sections/method.tex", content: "As in \\cite{vaswani2017}, we use attention." },
      ],
      "vaswani2017",
      { caseSensitive: true, wholeWord: false, regex: false, skipLatexComments: true },
    );
    expect(res.error).toBeNull();
    expect(res.hits.length).toBe(2);
    expect(res.hits.map((h) => `${h.file}:${h.line}`)).toEqual([
      "main.tex:1",
      "sections/method.tex:1",
    ]);
  });
});
