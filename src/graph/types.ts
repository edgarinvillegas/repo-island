// The understand-anything knowledge-graph contract, as the game consumes it.
// Types are open strings on purpose: the plugin adds node/edge types over time
// and an unknown one must still produce a world.

export type Complexity = "simple" | "moderate" | "complex";

export interface GraphNode {
  id: string;
  type: string;
  name: string;
  filePath?: string;
  lineRange?: [number, number];
  summary: string;
  tags: string[];
  complexity: Complexity;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: string;
  description?: string;
  weight: number;
}

export interface Layer {
  id: string;
  name: string;
  description: string;
  nodeIds: string[];
}

export interface TourStep {
  order: number;
  title: string;
  description: string;
  nodeIds: string[];
}

export interface ProjectMeta {
  name: string;
  description: string;
  languages: string[];
  frameworks: string[];
}

export interface KnowledgeGraph {
  kind: string;
  project: ProjectMeta;
  nodes: GraphNode[];
  edges: GraphEdge[];
  layers: Layer[];
  tour: TourStep[];
}
