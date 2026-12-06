import { describe, expect, it } from "vitest";
import type { Item } from "@/lib/types";
import { buildFtsClaimQuery, extractClaimKeywords, rankClaimMatches } from "./claimFinder";

function makeItem(id: number, overrides: Partial<Item>): Item {
  return {
    id,
    citekey: `key${id}`,
    itemType: "article",
    title: "",
    authors: [],
    year: 2024,
    venue: "",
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
    readStatus: "unread",
    rating: 0,
    addedAt: "",
    modifiedAt: "",
    tags: [],
    collectionIds: [],
    ...overrides,
  };
}

describe("claimFinder", () => {
  it("extracts salient terms while stripping LaTeX commands and stopwords", () => {
    const terms = extractClaimKeywords(
      "Prior work \\cite{foo} shows that \\textbf{quantization} reduces transformer latency on $O(n)$ hardware.",
    );
    expect(terms).toContain("quantization");
    expect(terms).toContain("transformer");
    expect(terms).toContain("latency");
    expect(terms).not.toContain("that");
    expect(terms).not.toContain("foo");
  });

  it("builds a clean FTS query from extracted keywords", () => {
    expect(buildFtsClaimQuery(["quantization", "low-bit", "transformer"])).toBe(
      "quantization lowbit transformer",
    );
  });

  it("ranks papers by field match + FTS boost and marks already-cited items", () => {
    const items = [
      makeItem(1, {
        citekey: "dettmers2022",
        title: "LLM.int8(): 8-bit Matrix Multiplication for Transformers",
        abstract: "Quantization reduces memory and latency in large language models.",
        tags: ["quantization", "efficiency"],
      }),
      makeItem(2, {
        citekey: "smith2020",
        title: "Graph Clustering on Social Networks",
        abstract: "Community detection algorithms for large graphs.",
      }),
    ];

    const ranked = rankClaimMatches(
      "8-bit quantization reduces transformer latency.",
      items,
      new Set([1]),
      new Set([1]),
    );
    expect(ranked).toHaveLength(1);
    expect(ranked[0].item.citekey).toBe("dettmers2022");
    expect(ranked[0].alreadyCited).toBe(true);
    expect(ranked[0].matchedTerms).toContain("quantization");
    expect(ranked[0].matchedTerms).toContain("transformer");
  });
});
