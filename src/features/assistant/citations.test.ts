import { describe, expect, it } from "vitest";
import type { ResolvedCitation } from "@/lib/types";
import {
  evidenceRectsToPdfRects,
  formatCitationLocation,
  isEditorCitationStale,
} from "./citations";

const baseCitation = (over: Partial<ResolvedCitation> = {}): ResolvedCitation => ({
  index: 1,
  evidenceId: "u:1",
  text: "Our transformer model achieves 94.2% accuracy on the benchmark dataset.",
  page: null,
  file: "sections/results.tex",
  startLine: 4,
  endLine: 5,
  rects: [],
  sectionPath: "Results",
  ...over,
});

describe("evidenceRectsToPdfRects", () => {
  it("converts x/y/w/h rects into x1/y1/x2/y2 and drops degenerate rects", () => {
    expect(
      evidenceRectsToPdfRects([
        { x: 10, y: 20, w: 120, h: 12 },
        { x: 0, y: 0, w: 0, h: 10 },
      ]),
    ).toEqual([{ x1: 10, y1: 20, x2: 130, y2: 32 }]);
  });
});

describe("formatCitationLocation", () => {
  it("formats PDF page citations and LaTeX file:line citations cleanly", () => {
    expect(formatCitationLocation(baseCitation({ page: 7, file: null, startLine: null }))).toBe(
      "p. 7",
    );
    expect(formatCitationLocation(baseCitation({ startLine: 14, endLine: 14 }))).toBe(
      "results.tex:14",
    );
    expect(formatCitationLocation(baseCitation({ startLine: 14, endLine: 18 }))).toBe(
      "results.tex:14-18",
    );
  });
});

describe("isEditorCitationStale", () => {
  const draft = [
    "\\section{Results}",
    "",
    "We evaluate our method against three baselines.",
    "Our \\textbf{transformer} model achieves 94.2\\% accuracy",
    "on the benchmark dataset.",
    "",
    "Additional ablations appear in Table 2.",
  ].join("\n");

  it("returns false when the cited lines still match the current buffer", () => {
    expect(isEditorCitationStale(baseCitation(), draft)).toBe(false);
  });

  it("returns true when the cited lines were rewritten since indexing", () => {
    const edited = [
      "\\section{Results}",
      "",
      "Completely unrelated discussion about hardware latency.",
      "We measured memory overhead across mobile devices.",
      "Battery draw remained below two watts.",
    ].join("\n");
    expect(isEditorCitationStale(baseCitation(), edited)).toBe(true);
  });

  it("returns true when the cited line number is now beyond EOF", () => {
    expect(isEditorCitationStale(baseCitation({ startLine: 50, endLine: 52 }), draft)).toBe(true);
  });
});
