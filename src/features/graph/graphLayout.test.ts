import { describe, expect, it } from "vitest";
import type { Collection, Item, ItemUsageSummary, Project } from "@/lib/types";
import {
  buildKnowledgeGraph,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  collectionNodeId,
  filterGraph,
  manuscriptNodeId,
  paperNodeId,
} from "./graphLayout";

function makeProject(id: number, overrides: Partial<Project> = {}): Project {
  return {
    id,
    slug: `proj-${id}`,
    title: `Manuscript ${id}`,
    venue: "NeurIPS",
    stage: "drafting",
    deadline: null,
    mainFile: "main.tex",
    createdAt: "2026-01-01T00:00:00Z",
    dir: `/tmp/proj-${id}`,
    ...overrides,
  };
}

function makeItem(id: number, overrides: Partial<Item> = {}): Item {
  return {
    id,
    citekey: `author${id}2024`,
    itemType: "article",
    title: `Research Paper ${id}`,
    authors: [{ given: "Ada", family: `Lovelace${id}` }],
    year: 2024,
    venue: "ICML",
    volume: "",
    issue: "",
    pages: "",
    publisher: "",
    doi: null,
    arxivId: null,
    url: "",
    abstract: "",
    pdfPath: `/tmp/paper-${id}.pdf`,
    lastPage: 1,
    readStatus: "read",
    rating: 0,
    addedAt: "2026-01-01T00:00:00Z",
    modifiedAt: "2026-01-01T00:00:00Z",
    tags: [],
    collectionIds: [],
    ...overrides,
  };
}

function makeCollection(id: number, name: string, count = 0): Collection {
  return { id, name, parentId: null, count };
}

describe("buildKnowledgeGraph", () => {
  it("handles an empty library cleanly", () => {
    const graph = buildKnowledgeGraph([], [], [], {});
    expect(graph.nodes).toEqual([]);
    expect(graph.edges).toEqual([]);
    expect(graph.stats).toEqual({
      manuscripts: 0,
      papers: 0,
      citedPapers: 0,
      unreadPapers: 0,
      uncitedPapers: 0,
      collections: 0,
    });
  });

  it("handles a single node at canvas center without NaN", () => {
    const graph = buildKnowledgeGraph([makeProject(1)], [], [], {});
    expect(graph.nodes).toHaveLength(1);
    expect(graph.nodes[0].x).toBe(CANVAS_WIDTH / 2);
    expect(graph.nodes[0].y).toBe(CANVAS_HEIGHT / 2);
    expect(Number.isFinite(graph.nodes[0].x)).toBe(true);
    expect(Number.isFinite(graph.nodes[0].y)).toBe(true);
  });

  it("generates manuscript, paper, and collection nodes with cites, linked, and collection edges", () => {
    const projects = [
      makeProject(1, { title: "Transformers for Climate" }),
      makeProject(2, { title: "Graph Neural Survey" }),
    ];
    const collections = [makeCollection(10, "Foundation Models", 2)];
    const items = [
      makeItem(101, {
        title: "Attention Is All You Need",
        citekey: "vaswani2017",
        readStatus: "read",
        collectionIds: [10],
      }),
      makeItem(102, {
        title: "ClimateBench Dataset",
        citekey: "watson2022",
        readStatus: "unread",
        collectionIds: [10, 999], // 999 does not exist and must be ignored
      }),
      makeItem(103, {
        title: "Uncited Background Paper",
        citekey: "smith2020",
        readStatus: "unread",
        pdfPath: null,
      }),
    ];
    const usage: Record<number, ItemUsageSummary> = {
      101: { itemId: 101, projectIds: [1, 2], projectCount: 2, citedCount: 5 },
      102: { itemId: 102, projectIds: [1, 999], projectCount: 1, citedCount: 0 }, // linked only, stale pid 999 ignored
    };

    const graph = buildKnowledgeGraph(projects, items, collections, usage);

    expect(graph.stats).toEqual({
      manuscripts: 2,
      papers: 3,
      citedPapers: 2,
      unreadPapers: 2,
      uncitedPapers: 1,
      collections: 1,
    });

    expect(graph.nodes.filter((n) => n.kind === "manuscript")).toHaveLength(2);
    expect(graph.nodes.filter((n) => n.kind === "paper")).toHaveLength(3);
    expect(graph.nodes.filter((n) => n.kind === "collection")).toHaveLength(1);

    const citesEdges = graph.edges.filter((e) => e.kind === "cites");
    expect(citesEdges).toHaveLength(2);
    expect(citesEdges.map((e) => `${e.source}->${e.target}`).sort()).toEqual([
      `${manuscriptNodeId(1)}->${paperNodeId(101)}`,
      `${manuscriptNodeId(2)}->${paperNodeId(101)}`,
    ]);
    expect(citesEdges[0].weight).toBe(5);

    const linkedEdges = graph.edges.filter((e) => e.kind === "linked");
    expect(linkedEdges).toHaveLength(1);
    expect(linkedEdges[0].source).toBe(manuscriptNodeId(1));
    expect(linkedEdges[0].target).toBe(paperNodeId(102));

    const collectionEdges = graph.edges.filter((e) => e.kind === "collection");
    expect(collectionEdges).toHaveLength(2);
    expect(collectionEdges.every((e) => e.source === collectionNodeId(10))).toBe(true);
  });

  it("produces deterministic coordinates regardless of input ordering", () => {
    const projects = [makeProject(1), makeProject(2), makeProject(3)];
    const collections = [makeCollection(1, "ML"), makeCollection(2, "Systems")];
    const items = Array.from({ length: 12 }, (_, idx) =>
      makeItem(idx + 1, {
        collectionIds: idx % 2 === 0 ? [1] : [2],
        readStatus: idx % 3 === 0 ? "unread" : "read",
      }),
    );
    const usage: Record<number, ItemUsageSummary> = {
      1: { itemId: 1, projectIds: [1], projectCount: 1, citedCount: 3 },
      2: { itemId: 2, projectIds: [1, 2], projectCount: 2, citedCount: 1 },
      3: { itemId: 3, projectIds: [2], projectCount: 1, citedCount: 0 },
      4: { itemId: 4, projectIds: [3], projectCount: 1, citedCount: 4 },
    };

    const g1 = buildKnowledgeGraph(projects, items, collections, usage);
    const g2 = buildKnowledgeGraph(
      [...projects].reverse(),
      [...items].reverse(),
      [...collections].reverse(),
      usage,
    );

    expect(g1.nodes.map((n) => [n.id, n.x, n.y])).toEqual(
      g2.nodes.map((n) => [n.id, n.x, n.y]),
    );
  });

  it("produces finite, bounded, non-overlapping coordinates for dense graphs", () => {
    const projects = [makeProject(1), makeProject(2)];
    const collections = [makeCollection(1, "Core"), makeCollection(2, "Benchmarks")];
    const items = Array.from({ length: 28 }, (_, i) =>
      makeItem(i + 1, {
        collectionIds: i < 10 ? [1] : i < 18 ? [2] : [],
      }),
    );
    const usage: Record<number, ItemUsageSummary> = {};
    for (let i = 1; i <= 16; i++) {
      usage[i] = {
        itemId: i,
        projectIds: i % 2 === 0 ? [1] : [2],
        projectCount: 1,
        citedCount: (i % 4) + 1,
      };
    }

    const graph = buildKnowledgeGraph(projects, items, collections, usage);

    for (const node of graph.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
      expect(node.x).toBeGreaterThanOrEqual(node.radius);
      expect(node.x).toBeLessThanOrEqual(CANVAS_WIDTH - node.radius);
      expect(node.y).toBeGreaterThanOrEqual(node.radius);
      expect(node.y).toBeLessThanOrEqual(CANVAS_HEIGHT - node.radius);
    }

    // Verify no two nodes overlap
    for (let i = 0; i < graph.nodes.length; i++) {
      for (let j = i + 1; j < graph.nodes.length; j++) {
        const a = graph.nodes[i];
        const b = graph.nodes[j];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        expect(dist).toBeGreaterThanOrEqual(a.radius + b.radius - 0.1);
      }
    }
  });
});

describe("filterGraph", () => {
  const projects = [
    makeProject(1, { title: "Quantum Error Correction" }),
    makeProject(2, { title: "Idle Draft" }),
  ];
  const collections = [makeCollection(10, "Quantum"), makeCollection(20, "Archive")];
  const items = [
    makeItem(1, {
      title: "Surface Codes",
      citekey: "fowler2012",
      authors: [{ given: "Austin", family: "Fowler" }],
      year: 2012,
      readStatus: "read",
      collectionIds: [10],
    }),
    makeItem(2, {
      title: "Fault-Tolerant Gates",
      citekey: "shor1996",
      authors: [{ given: "Peter", family: "Shor" }],
      year: 1996,
      readStatus: "unread",
      collectionIds: [10],
    }),
    makeItem(3, {
      title: "Uncited Quantum Notes",
      citekey: "doe2025",
      authors: [{ given: "Jane", family: "Doe" }],
      year: 2025,
      readStatus: "unread",
      collectionIds: [20],
    }),
  ];
  const usage: Record<number, ItemUsageSummary> = {
    1: { itemId: 1, projectIds: [1], projectCount: 1, citedCount: 3 },
    2: { itemId: 2, projectIds: [1], projectCount: 1, citedCount: 1 },
  };
  const graph = buildKnowledgeGraph(projects, items, collections, usage);

  it("shows all nodes under 'all' filter and respects showCollections toggle", () => {
    const all = filterGraph(graph, "all", "");
    expect(all.visibleNodeIds.size).toBe(graph.nodes.length);
    expect(all.hasSearch).toBe(false);
    expect(all.highlightedNodeIds.size).toBe(0);

    const noCols = filterGraph(graph, "all", "", { showCollections: false });
    expect(noCols.visibleNodeIds.has(collectionNodeId(10))).toBe(false);
    expect(noCols.visibleNodeIds.has(collectionNodeId(20))).toBe(false);
    expect(noCols.visibleNodeIds.has(manuscriptNodeId(1))).toBe(true);
    expect(noCols.visibleNodeIds.has(paperNodeId(3))).toBe(true);
  });

  it("filters to cited papers and their connected manuscripts/collections", () => {
    const res = filterGraph(graph, "cited", "");
    expect(res.visibleNodeIds.has(paperNodeId(1))).toBe(true);
    expect(res.visibleNodeIds.has(paperNodeId(2))).toBe(true);
    expect(res.visibleNodeIds.has(paperNodeId(3))).toBe(false);
    expect(res.visibleNodeIds.has(manuscriptNodeId(1))).toBe(true);
    expect(res.visibleNodeIds.has(manuscriptNodeId(2))).toBe(false);
    expect(res.visibleNodeIds.has(collectionNodeId(10))).toBe(true);
    expect(res.visibleNodeIds.has(collectionNodeId(20))).toBe(false);
  });

  it("filters to unread papers and connected manuscripts", () => {
    const res = filterGraph(graph, "unread", "");
    expect(res.visibleNodeIds.has(paperNodeId(1))).toBe(false);
    expect(res.visibleNodeIds.has(paperNodeId(2))).toBe(true);
    expect(res.visibleNodeIds.has(paperNodeId(3))).toBe(true);
    expect(res.visibleNodeIds.has(manuscriptNodeId(1))).toBe(true);
    expect(res.visibleNodeIds.has(manuscriptNodeId(2))).toBe(false);
  });

  it("filters to uncited papers only (plus their collections)", () => {
    const res = filterGraph(graph, "uncited", "");
    expect(res.visibleNodeIds.has(paperNodeId(1))).toBe(false);
    expect(res.visibleNodeIds.has(paperNodeId(2))).toBe(false);
    expect(res.visibleNodeIds.has(paperNodeId(3))).toBe(true);
    expect(res.visibleNodeIds.has(manuscriptNodeId(1))).toBe(false);
    expect(res.visibleNodeIds.has(collectionNodeId(20))).toBe(true);
  });

  it("highlights nodes matching multi-token case-insensitive search queries", () => {
    const byAuthorYear = filterGraph(graph, "all", "FOWLER 2012");
    expect(byAuthorYear.hasSearch).toBe(true);
    expect(Array.from(byAuthorYear.highlightedNodeIds)).toEqual([paperNodeId(1)]);

    const byTitle = filterGraph(graph, "all", "quantum");
    expect(byTitle.highlightedNodeIds.has(manuscriptNodeId(1))).toBe(true);
    expect(byTitle.highlightedNodeIds.has(collectionNodeId(10))).toBe(true);
    expect(byTitle.highlightedNodeIds.has(paperNodeId(3))).toBe(true);
    expect(byTitle.highlightedNodeIds.has(paperNodeId(1))).toBe(false);
  });
});
