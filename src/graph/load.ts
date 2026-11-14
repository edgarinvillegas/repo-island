import type {
  Complexity,
  GraphEdge,
  GraphNode,
  KnowledgeGraph,
  Layer,
  TourStep,
} from "./types";

export interface LoadResult {
  graph: KnowledgeGraph;
  /** Human-readable notes about anything dropped or defaulted. */
  warnings: string[];
}

const COMPLEXITIES: Complexity[] = ["simple", "moderate", "complex"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}
function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}
function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/**
 * Turns any understand-anything output into a clean graph. Never throws on
 * odd content: bad entries are dropped and reported in `warnings`. Throws only
 * when the input is not a graph at all (no usable nodes).
 */
export function parseGraph(raw: unknown, fallbackName = "unknown"): LoadResult {
  if (!isRecord(raw)) throw new Error("Not a knowledge graph: expected a JSON object");
  const warnings: string[] = [];

  const nodes: GraphNode[] = [];
  const ids = new Set<string>();
  for (const n of records(raw.nodes)) {
    const id = str(n.id);
    if (!id || ids.has(id)) {
      warnings.push(id ? `Duplicate node id dropped: ${id}` : "Node without id dropped");
      continue;
    }
    ids.add(id);
    const range = n.lineRange;
    const node: GraphNode = {
      id,
      type: str(n.type, "unknown"),
      name: str(n.name) || id,
      summary: str(n.summary),
      tags: strings(n.tags),
      complexity: COMPLEXITIES.includes(n.complexity as Complexity)
        ? (n.complexity as Complexity)
        : "simple",
    };
    if (typeof n.filePath === "string" && n.filePath) node.filePath = n.filePath;
    if (
      Array.isArray(range) &&
      range.length === 2 &&
      typeof range[0] === "number" &&
      typeof range[1] === "number"
    ) {
      node.lineRange = [range[0], range[1]];
    }
    nodes.push(node);
  }
  if (nodes.length === 0) throw new Error("Not a knowledge graph: no nodes found");

  const edges: GraphEdge[] = [];
  let dangling = 0;
  for (const e of records(raw.edges)) {
    const source = str(e.source);
    const target = str(e.target);
    if (!ids.has(source) || !ids.has(target) || source === target) {
      dangling++;
      continue;
    }
    const edge: GraphEdge = {
      source,
      target,
      type: str(e.type, "related"),
      weight: typeof e.weight === "number" && Number.isFinite(e.weight) ? e.weight : 0.5,
    };
    if (typeof e.description === "string") edge.description = e.description;
    edges.push(edge);
  }
  if (dangling > 0) warnings.push(`${dangling} edge(s) with missing endpoints dropped`);

  const layers: Layer[] = records(raw.layers).map((l, i) => ({
    id: str(l.id) || `layer-${i}`,
    name: str(l.name) || `Layer ${i + 1}`,
    description: str(l.description),
    nodeIds: strings(l.nodeIds).filter((id) => ids.has(id)),
  }));

  const tour: TourStep[] = records(raw.tour)
    .map((t, i) => ({
      order: typeof t.order === "number" ? t.order : i + 1,
      title: str(t.title) || `Step ${i + 1}`,
      description: str(t.description),
      nodeIds: strings(t.nodeIds).filter((id) => ids.has(id)),
    }))
    .sort((a, b) => a.order - b.order);

  const project = isRecord(raw.project) ? raw.project : {};
  return {
    graph: {
      kind: str(raw.kind, "codebase"),
      project: {
        name: str(project.name) || fallbackName,
        description: str(project.description),
        languages: strings(project.languages),
        frameworks: strings(project.frameworks),
      },
      nodes,
      edges,
      layers,
      tour,
    },
    warnings,
  };
}
