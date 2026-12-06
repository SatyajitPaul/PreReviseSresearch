import { describe, expect, it } from "vitest";
import type { ProjectPaperLink } from "@/lib/types";
import { defaultLitMatrix, exportMatrixToCsv, exportMatrixToLatex } from "./litMatrix";

const SAMPLE_PAPERS: ProjectPaperLink[] = [
  {
    item: {
      id: 1,
      citekey: "vaswani2017",
      itemType: "inproceedings",
      title: "Attention Is All You Need",
      authors: [{ given: "Ashish", family: "Vaswani" }],
      year: 2017,
      venue: "NeurIPS",
      volume: "",
      issue: "",
      pages: "",
      publisher: "",
      doi: null,
      arxivId: null,
      url: "",
      abstract: "",
      pdfPath: null,
      lastPage: 1,
      readStatus: "read",
      rating: 5,
      addedAt: "",
      modifiedAt: "",
      tags: [],
      collectionIds: [],
    },
    citedCount: 3,
    occurrences: [],
    manualRole: "baseline",
    note: "",
  },
];

describe("litMatrix", () => {
  it("exports a booktabs LaTeX table preserving \\cite{} in column 0 and escaping notes", () => {
    const state = {
      ...defaultLitMatrix(),
      columns: [
        { id: "method", label: "Method" },
        { id: "metric", label: "BLEU (%)" },
      ],
      cells: {
        "1": { method: "Self-attention & FFN", metric: "28.4%" },
      },
    };
    const tex = exportMatrixToLatex(SAMPLE_PAPERS, state);
    expect(tex).toContain("Vaswani (2017)~\\cite{vaswani2017}");
    expect(tex).toContain("Self-attention \\& FFN");
    expect(tex).toContain("28.4\\%");
    expect(tex).toContain("\\toprule");
    expect(tex).toContain("\\bottomrule");
  });

  it("exports RFC-4180 CSV with quoted cells when commas appear", () => {
    const state = {
      ...defaultLitMatrix(),
      columns: [{ id: "pros", label: "Strengths" }],
      cells: { "1": { pros: "Fast, parallelizable" } },
    };
    const csv = exportMatrixToCsv(SAMPLE_PAPERS, state);
    expect(csv).toContain("Paper,Citekey,Year,Strengths");
    expect(csv).toContain('Attention Is All You Need,vaswani2017,2017,"Fast, parallelizable"');
  });
});
