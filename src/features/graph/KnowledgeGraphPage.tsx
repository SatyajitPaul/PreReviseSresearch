import clsx from "clsx";
import {
  BookOpen,
  ExternalLink,
  FileText,
  Folder,
  KanbanSquare,
  Maximize2,
  Network,
  PenLine,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, EmptyState, Input } from "@/components/ui";
import {
  useCollections,
  useItems,
  useItemsUsageSummary,
  useProjects,
} from "@/lib/queries";
import type { Collection, Item, ItemFilter, ItemUsageSummary, Project } from "@/lib/types";
import {
  buildKnowledgeGraph,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  collectionNodeId,
  filterGraph,
  manuscriptNodeId,
  paperNodeId,
  type GraphEdge,
  type GraphFilter,
  type GraphNode,
} from "./graphLayout";

const EMPTY_ITEM_FILTER: ItemFilter = {};

const FILTER_OPTIONS: { id: GraphFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "cited", label: "Cited in papers" },
  { id: "unread", label: "Unread" },
  { id: "uncited", label: "Uncited library" },
];

const MIN_SCALE = 0.35;
const MAX_SCALE = 2.8;

interface ViewTransform {
  x: number;
  y: number;
  scale: number;
}

function clampScale(s: number): number {
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, s));
}

function computeFitTransform(containerWidth: number, containerHeight: number): ViewTransform {
  if (containerWidth <= 0 || containerHeight <= 0) {
    return { x: 0, y: 0, scale: 1 };
  }
  const pad = 28;
  const scale = clampScale(
    Math.min(
      (containerWidth - pad * 2) / CANVAS_WIDTH,
      (containerHeight - pad * 2) / CANVAS_HEIGHT,
    ),
  );
  const x = (containerWidth - CANVAS_WIDTH * scale) / 2;
  const y = (containerHeight - CANVAS_HEIGHT * scale) / 2;
  return { x, y, scale };
}

function curvedEdgePath(a: GraphNode, b: GraphNode): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) || 1;
  // Slight deterministic curve perpendicular to the segment for clean readability
  const bend = Math.min(28, dist * 0.11);
  const mx = (a.x + b.x) / 2 - (dy / dist) * bend;
  const my = (a.y + b.y) / 2 + (dx / dist) * bend;
  return `M ${a.x} ${a.y} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${b.x} ${b.y}`;
}

function formatAuthors(item: Item): string {
  if (!item.authors || item.authors.length === 0) return "Unknown authors";
  return item.authors
    .map((a) => [a.given, a.family].filter(Boolean).join(" ").trim())
    .filter(Boolean)
    .join(", ");
}

function readStatusBadgeClass(status: string): string {
  if (status === "unread") return "bg-warn/15 text-warn";
  if (status === "reading") return "bg-accent-soft text-accent";
  return "bg-sunken text-muted";
}

export function KnowledgeGraphPage() {
  const navigate = useNavigate();
  const { data: projects = [], isLoading: loadingProjects } = useProjects();
  const { data: items = [], isLoading: loadingItems } = useItems(EMPTY_ITEM_FILTER);
  const { data: collections = [], isLoading: loadingCols } = useCollections();
  const { data: usageList = [], isLoading: loadingUsage } = useItemsUsageSummary();

  const [filter, setFilter] = useState<GraphFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showCollections, setShowCollections] = useState(true);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const [transform, setTransform] = useState<ViewTransform>({ x: 0, y: 0, scale: 1 });
  const [hasInitialFit, setHasInitialFit] = useState(false);

  // Pan gesture state
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, origX: 0, origY: 0 });
  const [isPanning, setIsPanning] = useState(false);

  const usageByItem = useMemo<Record<number, ItemUsageSummary>>(() => {
    const rec: Record<number, ItemUsageSummary> = {};
    for (const u of usageList) {
      rec[u.itemId] = u;
    }
    return rec;
  }, [usageList]);

  const projectById = useMemo(
    () => new Map<number, Project>(projects.map((p) => [p.id, p])),
    [projects],
  );
  const itemById = useMemo(
    () => new Map<number, Item>(items.map((it) => [it.id, it])),
    [items],
  );
  const collectionById = useMemo(
    () => new Map<number, Collection>(collections.map((c) => [c.id, c])),
    [collections],
  );

  const graph = useMemo(
    () => buildKnowledgeGraph(projects, items, collections, usageByItem),
    [projects, items, collections, usageByItem],
  );

  const nodeById = useMemo(
    () => new Map<string, GraphNode>(graph.nodes.map((n) => [n.id, n])),
    [graph.nodes],
  );

  const filtered = useMemo(
    () => filterGraph(graph, filter, searchQuery, { showCollections }),
    [graph, filter, searchQuery, showCollections],
  );

  // Adjacency map over visible edges for instant neighborhood focus & inspector lists
  const adjacency = useMemo(() => {
    const map = new Map<string, { neighbors: Set<string>; edges: GraphEdge[] }>();
    for (const edge of graph.edges) {
      if (!filtered.visibleEdgeIds.has(edge.id)) continue;
      if (!map.has(edge.source)) map.set(edge.source, { neighbors: new Set(), edges: [] });
      if (!map.has(edge.target)) map.set(edge.target, { neighbors: new Set(), edges: [] });
      map.get(edge.source)!.neighbors.add(edge.target);
      map.get(edge.source)!.edges.push(edge);
      map.get(edge.target)!.neighbors.add(edge.source);
      map.get(edge.target)!.edges.push(edge);
    }
    return map;
  }, [graph.edges, filtered.visibleEdgeIds]);

  // Fit canvas to container on mount
  const fitToView = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setTransform(computeFitTransform(rect.width, rect.height));
  }, []);

  useEffect(() => {
    if (hasInitialFit) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setTransform(computeFitTransform(rect.width, rect.height));
      setHasInitialFit(true);
    }
  }, [hasInitialFit, graph.nodes.length]);

  // Deselect if selected node becomes hidden by filter
  useEffect(() => {
    if (selectedNodeId && !filtered.visibleNodeIds.has(selectedNodeId)) {
      setSelectedNodeId(null);
    }
  }, [selectedNodeId, filtered.visibleNodeIds]);

  // Escape closes inspector drawer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selectedNodeId) {
        setSelectedNodeId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedNodeId]);

  // Smooth wheel zoom centered at pointer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const pointerX = e.clientX - rect.left;
      const pointerY = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;

      setTransform((prev) => {
        const nextScale = clampScale(prev.scale * factor);
        const ratio = nextScale / prev.scale;
        return {
          scale: nextScale,
          x: pointerX - (pointerX - prev.x) * ratio,
          y: pointerY - (pointerY - prev.y) * ratio,
        };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const zoomBy = useCallback((factor: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    setTransform((prev) => {
      const nextScale = clampScale(prev.scale * factor);
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        x: cx - (cx - prev.x) * ratio,
        y: cy - (cy - prev.y) * ratio,
      };
    });
  }, []);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    // Only initiate pan when dragging the SVG background
    if ((e.target as Element).closest("[data-graph-node]")) return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origX: transform.x,
      origY: transform.y,
    };
    setIsPanning(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) {
      dragRef.current.moved = true;
    }
    setTransform((prev) => ({
      ...prev,
      x: dragRef.current.origX + dx,
      y: dragRef.current.origY + dy,
    }));
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    const wasClick = !dragRef.current.moved;
    dragRef.current.active = false;
    setIsPanning(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if capture was already released
    }
    if (wasClick) {
      setSelectedNodeId(null);
    }
  };

  const focusNodeId = hoveredNodeId ?? selectedNodeId;
  const focusNeighbors = focusNodeId ? adjacency.get(focusNodeId)?.neighbors : undefined;

  const visibleNodes = useMemo(
    () => graph.nodes.filter((n) => filtered.visibleNodeIds.has(n.id)),
    [graph.nodes, filtered.visibleNodeIds],
  );
  const visibleEdges = useMemo(
    () => graph.edges.filter((e) => filtered.visibleEdgeIds.has(e.id)),
    [graph.edges, filtered.visibleEdgeIds],
  );

  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) ?? null : null;
  const isLoading = loadingProjects || loadingItems || loadingCols || loadingUsage;
  const isEmptyLibrary = !isLoading && graph.nodes.length === 0;

  return (
    <div className="flex h-full flex-col bg-panel text-ink">
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-4 py-2.5">
        <div className="mr-1 flex items-center gap-2">
          <Network size={16} className="text-accent" />
          <h1 className="text-sm font-semibold tracking-tight">Knowledge Graph</h1>
        </div>

        {/* Filter Pills */}
        <div
          role="group"
          aria-label="Graph filters"
          className="flex items-center rounded-lg border border-line bg-sunken p-0.5"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={clsx(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  active
                    ? "bg-panel text-accent shadow-xs"
                    : "text-muted hover:text-ink",
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Collections Visibility Toggle */}
        <button
          type="button"
          onClick={() => setShowCollections((v) => !v)}
          className={clsx(
            "inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors",
            showCollections
              ? "border-accent/40 bg-accent-soft text-accent"
              : "border-line bg-panel text-muted hover:bg-sunken hover:text-ink",
          )}
          title="Toggle collection nodes"
        >
          <Folder size={13} />
          Collections
        </button>

        {/* Search Input */}
        <div className="relative ml-auto min-w-[210px] max-w-xs flex-1">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
          />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setSearchQuery("")}
            placeholder="Highlight papers, authors, manuscripts…"
            className="h-7 pl-8 pr-7 text-xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
            >
              <X size={13} />
            </button>
          )}
        </div>

        {/* Compact Stats Summary */}
        <div className="hidden items-center gap-2 text-[11px] text-muted xl:flex">
          <span className="tabular-nums">
            <strong className="font-semibold text-ink">{graph.stats.manuscripts}</strong>{" "}
            manuscripts
          </span>
          <span>·</span>
          <span className="tabular-nums">
            <strong className="font-semibold text-ink">{graph.stats.papers}</strong> papers
          </span>
          <span>·</span>
          <span className="tabular-nums">
            <strong className="font-semibold text-accent">{graph.stats.citedPapers}</strong> cited
          </span>
          <span>·</span>
          <span className="tabular-nums">
            <strong className="font-semibold text-warn">{graph.stats.unreadPapers}</strong> unread
          </span>
          {filtered.hasSearch && (
            <>
              <span>·</span>
              <span className="rounded bg-accent-soft px-1.5 py-0.5 font-medium text-accent tabular-nums">
                {filtered.highlightedNodeIds.size} match
                {filtered.highlightedNodeIds.size === 1 ? "" : "es"}
              </span>
            </>
          )}
        </div>
      </header>

      {/* Main Workspace: Interactive SVG + Inspector Drawer */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={containerRef}
          className="relative min-w-0 flex-1 overflow-hidden bg-sunken/40 select-none"
        >
          {isEmptyLibrary ? (
            <EmptyState
              icon={<Network size={36} />}
              title="Your knowledge graph is empty"
            >
              <p className="mb-3">
                Add papers to your library or create a manuscript to visualize citations,
                linked references, and collections here.
              </p>
              <div className="flex justify-center gap-2">
                <Button size="sm" variant="primary" onClick={() => navigate("/library")}>
                  <BookOpen size={13} />
                  Open Library
                </Button>
                <Button size="sm" variant="secondary" onClick={() => navigate("/write")}>
                  <PenLine size={13} />
                  New Manuscript
                </Button>
              </div>
            </EmptyState>
          ) : visibleNodes.length === 0 ? (
            <EmptyState
              icon={<Network size={32} />}
              title="No nodes match this filter"
            >
              <p className="mb-3">
                Try switching back to <strong>All</strong> to view your full library and
                manuscript connections.
              </p>
              <Button size="sm" onClick={() => setFilter("all")}>
                Show All Nodes
              </Button>
            </EmptyState>
          ) : (
            <svg
              role="img"
              aria-label="Interactive Library and Manuscript Knowledge Graph"
              className={clsx(
                "h-full w-full touch-none",
                isPanning ? "cursor-grabbing" : "cursor-grab",
              )}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            >
              <defs>
                <pattern
                  id="kg-dot-grid"
                  width="28"
                  height="28"
                  patternUnits="userSpaceOnUse"
                >
                  <circle
                    cx="1.5"
                    cy="1.5"
                    r="1"
                    fill="var(--color-line)"
                    opacity="0.55"
                  />
                </pattern>
              </defs>

              <rect width="100%" height="100%" fill="url(#kg-dot-grid)" />

              <g
                transform={`translate(${transform.x.toFixed(2)}, ${transform.y.toFixed(2)}) scale(${transform.scale.toFixed(4)})`}
              >
                {/* Edges Layer */}
                <g>
                  {visibleEdges.map((edge) => {
                    const source = nodeById.get(edge.source);
                    const target = nodeById.get(edge.target);
                    if (!source || !target) return null;

                    const isFocusEdge =
                      focusNodeId != null &&
                      (edge.source === focusNodeId || edge.target === focusNodeId);
                    const dimmed =
                      (focusNodeId != null && !isFocusEdge) ||
                      (filtered.hasSearch &&
                        !filtered.highlightedNodeIds.has(edge.source) &&
                        !filtered.highlightedNodeIds.has(edge.target));

                    const stroke =
                      edge.kind === "cites"
                        ? "var(--color-accent)"
                        : edge.kind === "linked"
                          ? "var(--color-muted)"
                          : "var(--color-line)";
                    const strokeWidth =
                      edge.kind === "cites"
                        ? Math.min(3.2, 1.3 + Math.log2(edge.weight + 1) * 0.65)
                        : edge.kind === "linked"
                          ? 1.4
                          : 1.1;
                    const dashArray =
                      edge.kind === "linked"
                        ? "5 4"
                        : edge.kind === "collection"
                          ? "2 4"
                          : undefined;

                    return (
                      <path
                        key={edge.id}
                        d={curvedEdgePath(source, target)}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={isFocusEdge ? strokeWidth + 0.8 : strokeWidth}
                        strokeDasharray={dashArray}
                        opacity={dimmed ? 0.14 : isFocusEdge ? 0.92 : edge.kind === "cites" ? 0.6 : 0.45}
                        style={{ transition: "opacity 140ms ease" }}
                      />
                    );
                  })}
                </g>

                {/* Nodes Layer */}
                <g>
                  {visibleNodes.map((node) => {
                    const isSelected = node.id === selectedNodeId;
                    const isHovered = node.id === hoveredNodeId;
                    const isSearchHit = filtered.highlightedNodeIds.has(node.id);
                    const isConnectedToFocus =
                      focusNodeId == null ||
                      node.id === focusNodeId ||
                      Boolean(focusNeighbors?.has(node.id));
                    const dimmed =
                      (!isConnectedToFocus && !isSearchHit) ||
                      (filtered.hasSearch && !isSearchHit && !isSelected && !isHovered);

                    const isCitedPaper =
                      node.kind === "paper" && (node.citedCount > 0 || node.projectCount > 0);
                    const isUnreadPaper =
                      node.kind === "paper" && node.readStatus === "unread";

                    return (
                      <g
                        key={node.id}
                        data-graph-node={node.id}
                        transform={`translate(${node.x}, ${node.y})`}
                        className="cursor-pointer"
                        opacity={dimmed ? 0.22 : 1}
                        style={{ transition: "opacity 140ms ease" }}
                        onMouseEnter={() => setHoveredNodeId(node.id)}
                        onMouseLeave={() =>
                          setHoveredNodeId((prev) => (prev === node.id ? null : prev))
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedNodeId(node.id);
                        }}
                      >
                        {/* Search or Selection Halo */}
                        {(isSelected || isSearchHit || isHovered) && (
                          <circle
                            r={node.radius + (isSelected ? 7 : 5)}
                            fill="var(--color-accent-soft)"
                            stroke="var(--color-accent)"
                            strokeWidth={isSelected ? 1.8 : 1.2}
                            opacity={isSelected ? 0.95 : 0.7}
                          />
                        )}

                        {node.kind === "manuscript" && (
                          <>
                            <circle
                              r={node.radius}
                              fill="var(--color-accent)"
                              stroke="var(--color-panel)"
                              strokeWidth={2.5}
                            />
                            <circle
                              r={node.radius - 5}
                              fill="none"
                              stroke="var(--color-panel)"
                              strokeWidth={1}
                              opacity={0.45}
                            />
                            <text
                              textAnchor="middle"
                              dominantBaseline="central"
                              fontSize={10}
                              fontWeight={700}
                              fill="var(--color-panel)"
                              style={{ pointerEvents: "none" }}
                            >
                              TEX
                            </text>
                          </>
                        )}

                        {node.kind === "collection" && (
                          <>
                            <rect
                              x={-node.radius}
                              y={-node.radius * 0.78}
                              width={node.radius * 2}
                              height={node.radius * 1.56}
                              rx={7}
                              fill="var(--color-panel)"
                              stroke="var(--color-muted)"
                              strokeWidth={1.6}
                            />
                            <text
                              textAnchor="middle"
                              dominantBaseline="central"
                              fontSize={9}
                              fontWeight={600}
                              fill="var(--color-muted)"
                              style={{ pointerEvents: "none" }}
                            >
                              {node.collectionCount ?? 0}
                            </text>
                          </>
                        )}

                        {node.kind === "paper" && (
                          <>
                            <circle
                              r={node.radius}
                              fill={
                                isCitedPaper
                                  ? "var(--color-accent-soft)"
                                  : "var(--color-panel)"
                              }
                              stroke={
                                isCitedPaper
                                  ? "var(--color-accent)"
                                  : "var(--color-muted)"
                              }
                              strokeWidth={isCitedPaper ? 2 : 1.4}
                              strokeDasharray={isCitedPaper ? undefined : "3 2"}
                            />
                            {isUnreadPaper && (
                              <circle
                                cx={node.radius * 0.72}
                                cy={-node.radius * 0.72}
                                r={4.2}
                                fill="var(--color-warn)"
                                stroke="var(--color-panel)"
                                strokeWidth={1.4}
                              />
                            )}
                          </>
                        )}

                        {/* Node Label */}
                        <text
                          y={node.radius + 14}
                          textAnchor="middle"
                          fontSize={node.kind === "manuscript" ? 11.5 : 10.5}
                          fontWeight={
                            node.kind === "manuscript" || isSelected || isSearchHit ? 600 : 500
                          }
                          fill="var(--color-ink)"
                          style={{
                            pointerEvents: "none",
                            paintOrder: "stroke",
                            stroke: "var(--color-panel)",
                            strokeWidth: "3px",
                            strokeLinejoin: "round",
                          }}
                        >
                          {node.label}
                        </text>
                        {(node.kind === "manuscript" || isSelected || isHovered) && (
                          <text
                            y={node.radius + 26}
                            textAnchor="middle"
                            fontSize={9.5}
                            fill="var(--color-muted)"
                            style={{ pointerEvents: "none" }}
                          >
                            {node.subtitle}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              </g>
            </svg>
          )}

          {/* Legend Overlay (bottom-left) */}
          {!isEmptyLibrary && (
            <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-panel/90 px-3 py-1.5 text-[11px] text-muted shadow-sm backdrop-blur-xs">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-accent" />
                Manuscript
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-accent bg-accent-soft" />
                Cited / linked paper
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full border border-dashed border-muted bg-panel" />
                Uncited paper
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-warn" />
                Unread
              </span>
              {showCollections && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-3 rounded-xs border border-muted bg-panel" />
                  Collection
                </span>
              )}
            </div>
          )}

          {/* Zoom Controls (bottom-right) */}
          {!isEmptyLibrary && (
            <div className="absolute bottom-3 right-3 flex items-center gap-1 rounded-lg border border-line bg-panel/95 p-1 shadow-sm backdrop-blur-xs">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => zoomBy(1 / 1.2)}
                title="Zoom out"
                aria-label="Zoom out"
                className="h-7 w-7 px-0"
              >
                <ZoomOut size={14} />
              </Button>
              <span className="min-w-[42px] text-center font-mono text-[11px] text-muted tabular-nums">
                {Math.round(transform.scale * 100)}%
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => zoomBy(1.2)}
                title="Zoom in"
                aria-label="Zoom in"
                className="h-7 w-7 px-0"
              >
                <ZoomIn size={14} />
              </Button>
              <div className="mx-0.5 h-4 w-px bg-line" />
              <Button
                size="sm"
                variant="ghost"
                onClick={fitToView}
                title="Fit graph to view"
                aria-label="Fit reset"
                className="h-7 px-2 text-[11px]"
              >
                <Maximize2 size={12} />
                Fit
              </Button>
            </div>
          )}
        </div>

        {/* Right-hand Inspector Drawer */}
        {selectedNode && (
          <aside
            aria-label="Node inspector"
            className="flex w-80 shrink-0 flex-col border-l border-line bg-panel"
          >
            <div className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
              <div className="min-w-0">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
                  {selectedNode.kind === "manuscript" && (
                    <>
                      <PenLine size={11} className="text-accent" />
                      Manuscript
                    </>
                  )}
                  {selectedNode.kind === "paper" && (
                    <>
                      <FileText size={11} className="text-accent" />
                      Library Paper
                    </>
                  )}
                  {selectedNode.kind === "collection" && (
                    <>
                      <Folder size={11} className="text-muted" />
                      Collection
                    </>
                  )}
                </div>
                <h2 className="text-sm font-semibold leading-snug text-ink break-words">
                  {selectedNode.kind === "manuscript"
                    ? projectById.get(selectedNode.entityId)?.title ?? selectedNode.label
                    : selectedNode.kind === "paper"
                      ? itemById.get(selectedNode.entityId)?.title ?? selectedNode.label
                      : collectionById.get(selectedNode.entityId)?.name ?? selectedNode.label}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                aria-label="Close inspector"
                className="rounded p-1 text-muted hover:bg-sunken hover:text-ink"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {selectedNode.kind === "manuscript" && (
                <ManuscriptInspector
                  project={projectById.get(selectedNode.entityId)}
                  connectedEdges={adjacency.get(selectedNode.id)?.edges ?? []}
                  itemById={itemById}
                  onSelectNode={setSelectedNodeId}
                  onNavigate={navigate}
                />
              )}
              {selectedNode.kind === "paper" && (
                <PaperInspector
                  item={itemById.get(selectedNode.entityId)}
                  usage={usageByItem[selectedNode.entityId]}
                  projectById={projectById}
                  collectionById={collectionById}
                  onSelectNode={setSelectedNodeId}
                  onNavigate={navigate}
                />
              )}
              {selectedNode.kind === "collection" && (
                <CollectionInspector
                  collection={collectionById.get(selectedNode.entityId)}
                  items={items.filter((it) =>
                    (it.collectionIds ?? []).includes(selectedNode.entityId),
                  )}
                  onSelectNode={setSelectedNodeId}
                  onNavigate={navigate}
                />
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

function ManuscriptInspector({
  project,
  connectedEdges,
  itemById,
  onSelectNode,
  onNavigate,
}: {
  project: Project | undefined;
  connectedEdges: GraphEdge[];
  itemById: Map<number, Item>;
  onSelectNode: (id: string) => void;
  onNavigate: (to: string) => void;
}) {
  if (!project) return null;

  const connectedPapers = connectedEdges
    .map((edge) => {
      const idNum = Number(edge.target.replace("paper:", ""));
      const item = itemById.get(idNum);
      return item ? { item, edge } : null;
    })
    .filter((x): x is { item: Item; edge: GraphEdge } => x !== null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {project.stage && (
          <span className="rounded bg-accent-soft px-2 py-0.5 font-medium text-accent">
            {project.stage.replace(/_/g, " ")}
          </span>
        )}
        {project.venue && (
          <span className="rounded bg-sunken px-2 py-0.5 text-muted">{project.venue}</span>
        )}
        {project.deadline && (
          <span className="rounded bg-sunken px-2 py-0.5 font-mono text-[11px] text-muted">
            Due {project.deadline}
          </span>
        )}
      </div>

      {/* Primary Actions */}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="primary"
          onClick={() => onNavigate(`/write/${project.id}`)}
          className="flex-1"
        >
          <PenLine size={13} />
          Open in Editor
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => onNavigate(`/tracker/${project.id}`)}
          className="flex-1"
        >
          <KanbanSquare size={13} />
          Research Hub
        </Button>
      </div>

      {/* Connected Papers */}
      <div>
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
          Connected Papers ({connectedPapers.length})
        </h3>
        {connectedPapers.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line p-3 text-xs text-muted">
            No library papers cited or linked in this manuscript yet.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {connectedPapers.map(({ item, edge }) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-line bg-sunken/40 p-2 text-xs"
              >
                <button
                  type="button"
                  onClick={() => onSelectNode(paperNodeId(item.id))}
                  className="min-w-0 flex-1 text-left hover:text-accent"
                >
                  <div className="truncate font-medium text-ink">{item.title}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
                    <span className="font-mono">@{item.citekey}</span>
                    <span>·</span>
                    <span>
                      {edge.kind === "cites"
                        ? `${edge.weight} cite${edge.weight === 1 ? "" : "s"}`
                        : "linked"}
                    </span>
                  </div>
                </button>
                {item.pdfPath && (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/read/${item.id}`)}
                    title="Read PDF"
                    className="shrink-0 rounded p-1 text-muted hover:bg-panel hover:text-accent"
                  >
                    <ExternalLink size={13} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function PaperInspector({
  item,
  usage,
  projectById,
  collectionById,
  onSelectNode,
  onNavigate,
}: {
  item: Item | undefined;
  usage: ItemUsageSummary | undefined;
  projectById: Map<number, Project>;
  collectionById: Map<number, Collection>;
  onSelectNode: (id: string) => void;
  onNavigate: (to: string) => void;
}) {
  if (!item) return null;

  const linkedProjects = (usage?.projectIds ?? [])
    .map((pid) => projectById.get(pid))
    .filter((p): p is Project => p !== undefined);

  const memberCollections = (item.collectionIds ?? [])
    .map((cid) => collectionById.get(cid))
    .filter((c): c is Collection => c !== undefined);

  return (
    <div className="space-y-4">
      <div className="space-y-1.5 text-xs">
        <p className="text-muted">{formatAuthors(item)}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {item.year && (
            <span className="rounded bg-sunken px-1.5 py-0.5 font-mono text-[11px] text-ink">
              {item.year}
            </span>
          )}
          <span className="rounded bg-sunken px-1.5 py-0.5 font-mono text-[11px] text-muted">
            @{item.citekey}
          </span>
          <span
            className={clsx(
              "rounded px-1.5 py-0.5 text-[11px] font-medium capitalize",
              readStatusBadgeClass(item.readStatus),
            )}
          >
            {item.readStatus}
          </span>
          {(usage?.citedCount ?? 0) > 0 && (
            <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">
              Cited {usage!.citedCount}×
            </span>
          )}
        </div>
        {item.venue && <p className="text-[11px] text-muted">{item.venue}</p>}
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap gap-2">
        {item.pdfPath && (
          <Button
            size="sm"
            variant="primary"
            onClick={() => onNavigate(`/read/${item.id}`)}
            className="flex-1"
          >
            <BookOpen size={13} />
            Read PDF
          </Button>
        )}
        <Button
          size="sm"
          variant={item.pdfPath ? "secondary" : "primary"}
          onClick={() => onNavigate("/library")}
          className="flex-1"
        >
          <ExternalLink size={13} />
          View in Library
        </Button>
      </div>

      {/* Connected Manuscripts */}
      <div>
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
          Used in Manuscripts ({linkedProjects.length})
        </h3>
        {linkedProjects.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line p-3 text-xs text-muted">
            Not yet cited or linked in any manuscript.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {linkedProjects.map((proj) => (
              <li
                key={proj.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-line bg-sunken/40 p-2 text-xs"
              >
                <button
                  type="button"
                  onClick={() => onSelectNode(manuscriptNodeId(proj.id))}
                  className="min-w-0 flex-1 text-left hover:text-accent"
                >
                  <div className="truncate font-medium text-ink">{proj.title}</div>
                  {proj.venue && (
                    <div className="truncate text-[11px] text-muted">{proj.venue}</div>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate(`/write/${proj.id}`)}
                  title="Open in Editor"
                  className="shrink-0 rounded p-1 text-muted hover:bg-panel hover:text-accent"
                >
                  <PenLine size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Collections */}
      {memberCollections.length > 0 && (
        <div>
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
            Collections ({memberCollections.length})
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {memberCollections.map((col) => (
              <button
                key={col.id}
                type="button"
                onClick={() => onSelectNode(collectionNodeId(col.id))}
                className="inline-flex items-center gap-1 rounded-md border border-line bg-sunken px-2 py-1 text-xs text-ink hover:border-accent hover:text-accent"
              >
                <Folder size={11} />
                {col.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CollectionInspector({
  collection,
  items,
  onSelectNode,
  onNavigate,
}: {
  collection: Collection | undefined;
  items: Item[];
  onSelectNode: (id: string) => void;
  onNavigate: (to: string) => void;
}) {
  if (!collection) return null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-muted">
        <span>
          {items.length} paper{items.length === 1 ? "" : "s"} in collection
        </span>
        <Button size="sm" variant="secondary" onClick={() => onNavigate("/library")}>
          View in Library
        </Button>
      </div>

      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line p-3 text-xs text-muted">
          No papers assigned to this collection yet.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-start justify-between gap-2 rounded-lg border border-line bg-sunken/40 p-2 text-xs"
            >
              <button
                type="button"
                onClick={() => onSelectNode(paperNodeId(item.id))}
                className="min-w-0 flex-1 text-left hover:text-accent"
              >
                <div className="truncate font-medium text-ink">{item.title}</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
                  {item.year && <span>{item.year}</span>}
                  <span className="font-mono">@{item.citekey}</span>
                  <span className="capitalize">· {item.readStatus}</span>
                </div>
              </button>
              {item.pdfPath ? (
                <button
                  type="button"
                  onClick={() => onNavigate(`/read/${item.id}`)}
                  title="Read PDF"
                  className="shrink-0 rounded p-1 text-muted hover:bg-panel hover:text-accent"
                >
                  <BookOpen size={13} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate("/library")}
                  title="View in Library"
                  className="shrink-0 rounded p-1 text-muted hover:bg-panel hover:text-accent"
                >
                  <ExternalLink size={13} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default KnowledgeGraphPage;
