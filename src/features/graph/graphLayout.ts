import type { Collection, Item, ItemUsageSummary, Project, ReadStatus } from "@/lib/types";

export const CANVAS_WIDTH = 1200;
export const CANVAS_HEIGHT = 800;

export type GraphFilter = "all" | "cited" | "unread" | "uncited";
export type GraphNodeKind = "manuscript" | "paper" | "collection";
export type GraphEdgeKind = "cites" | "linked" | "collection";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  entityId: number;
  label: string;
  subtitle: string;
  x: number;
  y: number;
  radius: number;
  degree: number;
  citedCount: number;
  projectCount: number;
  readStatus?: ReadStatus;
  hasPdf?: boolean;
  citekey?: string;
  year?: number | null;
  authorsText?: string;
  stage?: string;
  venue?: string;
  collectionCount?: number;
  searchText: string;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
  weight: number;
}

export interface GraphStats {
  manuscripts: number;
  papers: number;
  citedPapers: number;
  unreadPapers: number;
  uncitedPapers: number;
  collections: number;
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  stats: GraphStats;
  width: number;
  height: number;
}

export interface FilterGraphResult {
  visibleNodeIds: Set<string>;
  visibleEdgeIds: Set<string>;
  highlightedNodeIds: Set<string>;
  hasSearch: boolean;
}

export function manuscriptNodeId(id: number): string {
  return `manuscript:${id}`;
}

export function paperNodeId(id: number): string {
  return `paper:${id}`;
}

export function collectionNodeId(id: number): string {
  return `collection:${id}`;
}

function formatAuthorsShort(item: Item): string {
  if (!item.authors || item.authors.length === 0) return "";
  const first = item.authors[0].family || item.authors[0].given || "";
  if (item.authors.length === 1) return first;
  if (item.authors.length === 2) {
    const second = item.authors[1].family || item.authors[1].given || "";
    return second ? `${first} & ${second}` : first;
  }
  return first ? `${first} et al.` : "";
}

function formatAuthorsFull(item: Item): string {
  if (!item.authors || item.authors.length === 0) return "";
  return item.authors
    .map((a) => [a.given, a.family].filter(Boolean).join(" ").trim())
    .filter(Boolean)
    .join(", ");
}

function truncate(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function deterministicHash(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  return x / 0xffffffff;
}

/**
 * Build a complete offline Library <-> Manuscript <-> Collection graph with
 * deterministic, bounded, non-overlapping 2D layout coordinates.
 */
export function buildKnowledgeGraph(
  projects: Project[],
  items: Item[],
  collections: Collection[],
  usageByItem: Record<number, ItemUsageSummary>,
  dimensions?: { width?: number; height?: number },
): KnowledgeGraph {
  const width = dimensions?.width ?? CANVAS_WIDTH;
  const height = dimensions?.height ?? CANVAS_HEIGHT;
  const cx = width / 2;
  const cy = height / 2;

  const sortedProjects = [...projects].sort((a, b) => a.id - b.id);
  const sortedItems = [...items].sort((a, b) => a.id - b.id);
  const sortedCollections = [...collections].sort((a, b) => a.id - b.id);

  const projectIdSet = new Set(sortedProjects.map((p) => p.id));
  const collectionIdSet = new Set(sortedCollections.map((c) => c.id));

  const edges: GraphEdge[] = [];
  const edgeKeys = new Set<string>();
  const degreeMap = new Map<string, number>();

  const bumpDegree = (id: string) => {
    degreeMap.set(id, (degreeMap.get(id) ?? 0) + 1);
  };

  const addEdge = (source: string, target: string, kind: GraphEdgeKind, weight: number) => {
    const key = `${source}->${target}:${kind}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ id: key, source, target, kind, weight });
    bumpDegree(source);
    bumpDegree(target);
  };

  // Build edges & track stats
  let citedPapers = 0;
  let unreadPapers = 0;
  let uncitedPapers = 0;

  const paperProjectsMap = new Map<number, number[]>();
  const paperCollectionsMap = new Map<number, number[]>();

  for (const item of sortedItems) {
    const pNodeId = paperNodeId(item.id);
    const usage = usageByItem[item.id];
    const citedCount = usage?.citedCount ?? 0;
    const validProjectIds = (usage?.projectIds ?? []).filter((pid) => projectIdSet.has(pid));
    paperProjectsMap.set(item.id, validProjectIds);

    const hasUsage = citedCount > 0 || validProjectIds.length > 0 || (usage?.projectCount ?? 0) > 0;
    if (hasUsage) {
      citedPapers += 1;
    } else {
      uncitedPapers += 1;
    }
    if (item.readStatus === "unread") {
      unreadPapers += 1;
    }

    const edgeKind: GraphEdgeKind = citedCount > 0 ? "cites" : "linked";
    const edgeWeight = Math.max(1, citedCount);
    for (const pid of validProjectIds) {
      addEdge(manuscriptNodeId(pid), pNodeId, edgeKind, edgeWeight);
    }

    const validCids = (item.collectionIds ?? []).filter((cid) => collectionIdSet.has(cid));
    paperCollectionsMap.set(item.id, validCids);
    for (const cid of validCids) {
      addEdge(collectionNodeId(cid), pNodeId, "collection", 1);
    }
  }

  // Construct nodes with initial semantic placement
  const nodes: GraphNode[] = [];
  const homePos = new Map<string, { x: number; y: number }>();

  // 1. Manuscripts in a clear inner ring/band
  const mCount = sortedProjects.length;
  const mRx = mCount <= 1 ? 0 : Math.min(width * 0.19, 85 + mCount * 22);
  const mRy = mCount <= 1 ? 0 : Math.min(height * 0.17, 60 + mCount * 16);

  sortedProjects.forEach((project, idx) => {
    const id = manuscriptNodeId(project.id);
    const degree = degreeMap.get(id) ?? 0;
    const angle = mCount <= 1 ? 0 : -Math.PI / 2 + (idx / mCount) * Math.PI * 2;
    const x = cx + Math.cos(angle) * mRx;
    const y = cy + Math.sin(angle) * mRy;
    const radius = clamp(22 + Math.sqrt(degree) * 2.5, 22, 32);

    const searchText = [project.title, project.slug, project.venue, project.stage]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    nodes.push({
      id,
      kind: "manuscript",
      entityId: project.id,
      label: truncate(project.title || project.slug, 28),
      subtitle: project.venue || project.stage || "Manuscript",
      x,
      y,
      radius,
      degree,
      citedCount: 0,
      projectCount: 0,
      stage: project.stage,
      venue: project.venue,
      searchText,
    });
    homePos.set(id, { x, y });
  });

  // 2. Collections in an outer arc/ring
  const cCount = sortedCollections.length;
  const cRx = width * 0.41;
  const cRy = height * 0.4;

  sortedCollections.forEach((col, idx) => {
    const id = collectionNodeId(col.id);
    const degree = degreeMap.get(id) ?? 0;
    const angle =
      cCount === 1
        ? -Math.PI * 0.78
        : -Math.PI * 0.85 + (idx / cCount) * Math.PI * 2;
    const x = cx + Math.cos(angle) * cRx;
    const y = cy + Math.sin(angle) * cRy;
    const radius = clamp(18 + Math.sqrt(degree) * 1.8, 18, 25);

    nodes.push({
      id,
      kind: "collection",
      entityId: col.id,
      label: truncate(col.name, 22),
      subtitle: `${degree || col.count} paper${(degree || col.count) === 1 ? "" : "s"}`,
      x,
      y,
      radius,
      degree,
      citedCount: 0,
      projectCount: 0,
      collectionCount: degree || col.count,
      searchText: col.name.toLowerCase(),
    });
    homePos.set(id, { x, y });
  });

  // 3. Papers positioned near their citing manuscripts / collections, or in a clean outer spiral
  const nodeById = new Map<string, GraphNode>(nodes.map((n) => [n.id, n]));
  const isolatedIndices: number[] = [];
  const manuscriptFanCount = new Map<string, number>();
  const collectionFanCount = new Map<string, number>();

  sortedItems.forEach((item, idx) => {
    const id = paperNodeId(item.id);
    const usage = usageByItem[item.id];
    const citedCount = usage?.citedCount ?? 0;
    const validPids = paperProjectsMap.get(item.id) ?? [];
    const validCids = paperCollectionsMap.get(item.id) ?? [];
    const projectCount = Math.max(validPids.length, usage?.projectCount ?? 0);
    const degree = degreeMap.get(id) ?? 0;
    const radius = clamp(11 + Math.sqrt(Math.max(citedCount, degree)) * 2.2, 11, 19);

    let x = cx;
    let y = cy;

    if (validPids.length > 0) {
      let ax = 0;
      let ay = 0;
      for (const pid of validPids) {
        const mn = nodeById.get(manuscriptNodeId(pid));
        if (mn) {
          ax += mn.x;
          ay += mn.y;
        }
      }
      ax /= validPids.length;
      ay /= validPids.length;

      const anchorKey = validPids.join(",");
      const fanIdx = manuscriptFanCount.get(anchorKey) ?? 0;
      manuscriptFanCount.set(anchorKey, fanIdx + 1);

      const baseAngle =
        Math.hypot(ax - cx, ay - cy) > 1
          ? Math.atan2(ay - cy, ax - cx)
          : -Math.PI / 2;
      // Golden-angle spread around the outward direction
      const spread = (fanIdx % 2 === 0 ? 1 : -1) * Math.ceil(fanIdx / 2) * 0.48;
      const angle = baseAngle + spread;
      const dist = 120 + (fanIdx % 3) * 32;
      x = ax + Math.cos(angle) * dist;
      y = ay + Math.sin(angle) * dist;

      // Gently pull toward connected collections if any
      if (validCids.length > 0) {
        const cn = nodeById.get(collectionNodeId(validCids[0]));
        if (cn) {
          x = x * 0.78 + cn.x * 0.22;
          y = y * 0.78 + cn.y * 0.22;
        }
      }
    } else if (validCids.length > 0) {
      let ax = 0;
      let ay = 0;
      for (const cid of validCids) {
        const cn = nodeById.get(collectionNodeId(cid));
        if (cn) {
          ax += cn.x;
          ay += cn.y;
        }
      }
      ax /= validCids.length;
      ay /= validCids.length;

      const anchorKey = validCids.join(",");
      const fanIdx = collectionFanCount.get(anchorKey) ?? 0;
      collectionFanCount.set(anchorKey, fanIdx + 1);

      const inwardAngle = Math.atan2(cy - ay, cx - ax);
      const spread = (fanIdx % 2 === 0 ? 1 : -1) * Math.ceil(fanIdx / 2) * 0.42;
      const angle = inwardAngle + spread;
      const dist = 85 + (fanIdx % 3) * 28;
      x = ax + Math.cos(angle) * dist;
      y = ay + Math.sin(angle) * dist;
    } else {
      isolatedIndices.push(idx);
    }

    const authorsShort = formatAuthorsShort(item);
    const authorsFull = formatAuthorsFull(item);
    const subtitleParts = [authorsShort, item.year ? String(item.year) : ""].filter(Boolean);
    const searchText = [
      item.title,
      item.citekey,
      authorsFull,
      item.venue,
      item.year ? String(item.year) : "",
      ...(item.tags ?? []),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    const node: GraphNode = {
      id,
      kind: "paper",
      entityId: item.id,
      label: truncate(item.title || item.citekey, 26),
      subtitle: subtitleParts.join(" · ") || `@${item.citekey}`,
      x,
      y,
      radius,
      degree,
      citedCount,
      projectCount,
      readStatus: item.readStatus,
      hasPdf: Boolean(item.pdfPath),
      citekey: item.citekey,
      year: item.year ?? null,
      authorsText: authorsFull || authorsShort,
      venue: item.venue,
      searchText,
    };
    nodes.push(node);
    nodeById.set(id, node);
  });

  // Place isolated papers in a clean deterministic outer ellipse / ring
  if (isolatedIndices.length > 0) {
    const totalIso = isolatedIndices.length;
    isolatedIndices.forEach((itemIdx, k) => {
      const item = sortedItems[itemIdx];
      const node = nodeById.get(paperNodeId(item.id));
      if (!node) return;
      const ring = totalIso > 20 ? k % 2 : 0;
      const angle = Math.PI * 0.15 + (k / totalIso) * Math.PI * 2;
      const rx = width * (ring === 0 ? 0.34 : 0.27);
      const ry = height * (ring === 0 ? 0.34 : 0.26);
      node.x = cx + Math.cos(angle) * rx;
      node.y = cy + Math.sin(angle) * ry;
    });
  }

  // 4. Deterministic force-directed relaxation + non-overlapping separation
  if (nodes.length > 1) {
    const padding = 48;
    const nodeIndex = new Map<string, number>(nodes.map((n, i) => [n.id, i]));
    const dispX = new Float64Array(nodes.length);
    const dispY = new Float64Array(nodes.length);

    // Scale desired minimum gap gracefully for dense libraries so everything fits inside canvas
    const minExtraGap = nodes.length > 90 ? 4 : nodes.length > 45 ? 7 : 12;
    const iterations = nodes.length > 120 ? 45 : 70;

    for (let iter = 0; iter < iterations; iter++) {
      dispX.fill(0);
      dispY.fill(0);

      // Pairwise repulsion (prevents overlap and gives breathing room)
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let dist = Math.hypot(dx, dy);

          if (dist < 1e-4) {
            const fallbackAngle = deterministicHash((i + 1) * 97 + (j + 1) * 31) * Math.PI * 2;
            dx = Math.cos(fallbackAngle);
            dy = Math.sin(fallbackAngle);
            dist = 1;
          }

          const minDist = a.radius + b.radius + minExtraGap;
          const nx = dx / dist;
          const ny = dy / dist;

          if (dist < minDist) {
            const push = (minDist - dist) * 0.55;
            dispX[i] -= nx * push;
            dispY[i] -= ny * push;
            dispX[j] += nx * push;
            dispY[j] += ny * push;
          } else if (dist < minDist * 2.4) {
            const gentle = (160 / (dist * dist)) * 12;
            dispX[i] -= nx * gentle;
            dispY[i] -= ny * gentle;
            dispX[j] += nx * gentle;
            dispY[j] += ny * gentle;
          }
        }
      }

      // Edge spring attraction
      for (const edge of edges) {
        const si = nodeIndex.get(edge.source);
        const ti = nodeIndex.get(edge.target);
        if (si === undefined || ti === undefined) continue;
        const a = nodes[si];
        const b = nodes[ti];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 1e-4) continue;

        const ideal = edge.kind === "collection" ? 135 : 115;
        const strength = edge.kind === "cites" ? 0.045 : edge.kind === "linked" ? 0.035 : 0.02;
        const force = (dist - ideal) * strength;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        // Manuscripts move less than papers so they stay anchored in the center band
        const wA = a.kind === "paper" ? 0.7 : 0.25;
        const wB = b.kind === "paper" ? 0.7 : 0.25;
        dispX[si] += fx * wA;
        dispY[si] += fy * wA;
        dispX[ti] -= fx * wB;
        dispY[ti] -= fy * wB;
      }

      // Soft home-ring anchor for manuscripts and collections; weak centering for papers
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const home = homePos.get(n.id);
        if (home) {
          const k = n.kind === "manuscript" ? 0.08 : 0.05;
          dispX[i] += (home.x - n.x) * k;
          dispY[i] += (home.y - n.y) * k;
        } else {
          dispX[i] += (cx - n.x) * 0.004;
          dispY[i] += (cy - n.y) * 0.004;
        }
      }

      // Apply damped displacements and clamp within bounds
      const maxStep = Math.max(6, 26 * (1 - iter / iterations));
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const mag = Math.hypot(dispX[i], dispY[i]);
        if (mag > 0) {
          const step = Math.min(mag, maxStep);
          n.x += (dispX[i] / mag) * step;
          n.y += (dispY[i] / mag) * step;
        }
        n.x = clamp(n.x, padding + n.radius, width - padding - n.radius);
        n.y = clamp(n.y, padding + n.radius, height - padding - n.radius);
      }
    }

    // Dedicated final overlap-resolution passes to guarantee zero overlaps
    const strictGap = nodes.length > 90 ? 2 : 6;
    for (let pass = 0; pass < 40; pass++) {
      let anyOverlap = false;
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let dist = Math.hypot(dx, dy);
          const minDist = a.radius + b.radius + strictGap;
          if (dist < minDist) {
            anyOverlap = true;
            if (dist < 1e-4) {
              const fallbackAngle =
                deterministicHash((i + 1) * 53 + (j + 1) * 89 + pass) * Math.PI * 2;
              dx = Math.cos(fallbackAngle);
              dy = Math.sin(fallbackAngle);
              dist = 1;
            }
            const overlap = (minDist - dist) / 2 + 0.5;
            const nx = dx / dist;
            const ny = dy / dist;
            a.x = clamp(a.x - nx * overlap, padding + a.radius, width - padding - a.radius);
            a.y = clamp(a.y - ny * overlap, padding + a.radius, height - padding - a.radius);
            b.x = clamp(b.x + nx * overlap, padding + b.radius, width - padding - b.radius);
            b.y = clamp(b.y + ny * overlap, padding + b.radius, height - padding - b.radius);
          }
        }
      }
      if (!anyOverlap) break;
    }
  } else if (nodes.length === 1) {
    nodes[0].x = cx;
    nodes[0].y = cy;
  }

  // Round coordinates cleanly to 2 decimal places for deterministic output
  for (const n of nodes) {
    n.x = Math.round(n.x * 100) / 100;
    n.y = Math.round(n.y * 100) / 100;
  }

  return {
    nodes,
    edges,
    stats: {
      manuscripts: sortedProjects.length,
      papers: sortedItems.length,
      citedPapers,
      unreadPapers,
      uncitedPapers,
      collections: sortedCollections.length,
    },
    width,
    height,
  };
}

/**
 * Filter a KnowledgeGraph by mode, collection visibility, and search query.
 * Returns the sets of visible node IDs, visible edge IDs, and search-highlighted node IDs.
 */
export function filterGraph(
  graph: KnowledgeGraph,
  filter: GraphFilter,
  searchQuery: string,
  options?: { showCollections?: boolean },
): FilterGraphResult {
  const showCollections = options?.showCollections ?? true;
  const visibleNodeIds = new Set<string>();

  if (filter === "all") {
    for (const node of graph.nodes) {
      if (node.kind === "collection" && !showCollections) continue;
      visibleNodeIds.add(node.id);
    }
  } else {
    // Select matching papers first
    const visiblePaperIds = new Set<string>();
    for (const node of graph.nodes) {
      if (node.kind !== "paper") continue;
      const isCitedOrLinked = node.citedCount > 0 || node.projectCount > 0;
      if (filter === "cited" && isCitedOrLinked) {
        visiblePaperIds.add(node.id);
      } else if (filter === "unread" && node.readStatus === "unread") {
        visiblePaperIds.add(node.id);
      } else if (filter === "uncited" && !isCitedOrLinked) {
        visiblePaperIds.add(node.id);
      }
    }

    for (const id of visiblePaperIds) {
      visibleNodeIds.add(id);
    }

    // Bring in connected manuscripts (and collections if enabled)
    for (const edge of graph.edges) {
      if (!visiblePaperIds.has(edge.target)) continue;
      if (edge.kind === "collection") {
        if (showCollections) visibleNodeIds.add(edge.source);
      } else {
        visibleNodeIds.add(edge.source);
      }
    }
  }

  const visibleEdgeIds = new Set<string>();
  for (const edge of graph.edges) {
    if (visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target)) {
      visibleEdgeIds.add(edge.id);
    }
  }

  const tokens = searchQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const hasSearch = tokens.length > 0;
  const highlightedNodeIds = new Set<string>();

  if (hasSearch) {
    for (const node of graph.nodes) {
      if (!visibleNodeIds.has(node.id)) continue;
      const matches = tokens.every((tok) => node.searchText.includes(tok));
      if (matches) {
        highlightedNodeIds.add(node.id);
      }
    }
  }

  return {
    visibleNodeIds,
    visibleEdgeIds,
    highlightedNodeIds,
    hasSearch,
  };
}
