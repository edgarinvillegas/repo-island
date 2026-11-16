// Turns a flat knowledge graph into the hierarchy the world is built from:
// districts > blocks > buildings > rooms, plus building-to-building links.
import { roleOf, type Role } from "./role";
import type { Complexity, GraphNode, KnowledgeGraph, TourStep } from "./types";

export type GroupingMode = "layers" | "directory" | "type";

export interface Room {
  node: GraphNode;
  /** Id of the containing node (the building or another room). */
  parentId: string;
  /** 1 = directly inside the building. */
  depth: number;
}

export interface Building {
  id: string;
  node: GraphNode;
  districtId: string;
  blockId: string;
  rooms: Room[];
  /** Source lines covered, best effort (0 when the graph gives no ranges). */
  lines: number;
  complexity: Complexity;
  /** The part it plays in the project: decides its silhouette. */
  role: Role;
  /** Shortest end of the file path that tells it apart from same-named buildings. */
  label: string;
  /** Number of distinct other buildings that use this one ("uses" links only). */
  fanIn: number;
  fanOut: number;
  landmark: boolean;
  /** Dependencies between two rooms of this building (a function calling another in the same file). */
  inner: InnerEdge[];
  /** Rooms the rest of the project can reach: exported by the file, or used from another building. */
  exportedIds: string[];
}

/** A "uses" edge between two rooms of the same building. */
export interface InnerEdge {
  source: string;
  target: string;
  type: string;
}

/** A "uses" edge between a room and a node of another building, seen from the room. */
export interface OutsideEdge {
  /** The node at the other end, and the building it belongs to. */
  nodeId: string;
  buildingId: string;
  type: string;
  /** "out": the room uses the other node. "in": the other node uses the room. */
  direction: "out" | "in";
}

export interface Block {
  id: string;
  name: string;
  districtId: string;
  buildingIds: string[];
}

export interface District {
  id: string;
  name: string;
  description: string;
  blocks: Block[];
  buildingCount: number;
}

/**
 * What a link means, from the edge types in understand-anything's schema.
 * "uses": the source needs the target to work (imports, calls, inherits,
 * reads_from, depends_on, and any type not listed here, so newer or custom
 * types still connect the city). "tests": the target tests the source.
 * "docs": the source documents the target. "ops": the source configures,
 * deploys, provisions, serves or migrates the target. "related": a loose,
 * undirected association.
 */
export type LinkKind = "uses" | "tests" | "docs" | "ops" | "related";

const KIND_OF_TYPE: Record<string, LinkKind> = {
  tested_by: "tests",
  documents: "docs",
  configures: "ops",
  deploys: "ops",
  provisions: "ops",
  serves: "ops",
  migrates: "ops",
  related: "related",
  similar_to: "related",
  contradicts: "related",
  cross_domain: "related",
};

/** Kind of a single edge type. Unknown types count as "uses". */
export const kindOfType = (type: string): LinkKind => KIND_OF_TYPE[type] ?? "uses";

const KIND_RANK: LinkKind[] = ["uses", "tests", "docs", "ops", "related"];

/** All non-containment edges between two buildings, merged. */
export interface Link {
  source: string;
  target: string;
  /** Edge type to number of underlying edges. */
  types: Record<string, number>;
  weight: number;
  /** The strongest meaning among the types: any "uses" edge makes it a "uses" link. */
  kind: LinkKind;
}

/** Kind of a link from its edge types. */
export function linkKind(types: Record<string, number>): LinkKind {
  let best = KIND_RANK.length - 1;
  for (const type of Object.keys(types)) best = Math.min(best, KIND_RANK.indexOf(kindOfType(type)));
  return KIND_RANK[best];
}

export interface WorldModel {
  name: string;
  description: string;
  kind: string;
  grouping: GroupingMode;
  districts: District[];
  buildings: Map<string, Building>;
  links: Link[];
  tour: TourStep[];
  /** Any node id (building or room) to the id of its building. */
  buildingOf: Map<string, string>;
  /** Room id to its "uses" edges that cross into another building. */
  outside: Map<string, OutsideEdge[]>;
}

export const UNZONED_ID = "district:unzoned";
const ROOT_DIR = "(root)";
const CONTAINS = "contains";
/** A file listing what it offers: marks rooms as exported, not a dependency. */
const EXPORTS = "exports";
/** Directories with fewer buildings than this are merged into their parent. */
export const MIN_BLOCK_SIZE = 3;

function dirOf(filePath: string): string {
  const i = filePath.lastIndexOf("/");
  return i < 0 ? ROOT_DIR : filePath.slice(0, i);
}
function topDirOf(filePath: string): string {
  const i = filePath.indexOf("/");
  return i < 0 ? ROOT_DIR : filePath.slice(0, i);
}

/** Parent of each node from `contains` edges; first parent wins, cycles are refused. */
function buildParents(graph: KnowledgeGraph): Map<string, string> {
  const parent = new Map<string, string>();
  for (const edge of graph.edges) {
    if (edge.type !== CONTAINS || parent.has(edge.target)) continue;
    let cursor: string | undefined = edge.source;
    let cycle = false;
    while (cursor !== undefined) {
      if (cursor === edge.target) {
        cycle = true;
        break;
      }
      cursor = parent.get(cursor);
    }
    if (!cycle) parent.set(edge.target, edge.source);
  }
  return parent;
}

/**
 * Gives each building the shortest end of its path that no other building
 * shares: "route.ts" when it is the only one, "chat/route.ts" or
 * "audit/[id]/route.ts" when there are several.
 */
function assignLabels(buildings: Map<string, Building>): void {
  const byName = new Map<string, Building[]>();
  for (const b of buildings.values()) {
    const list = byName.get(b.node.name) ?? [];
    list.push(b);
    byName.set(b.node.name, list);
  }
  for (const group of byName.values()) {
    if (group.length === 1) continue;
    const parts = group.map((b) => (b.node.filePath ?? b.id).split("/").filter(Boolean));
    group.forEach((b, i) => {
      const own = parts[i];
      for (let take = 1; take <= own.length; take++) {
        const tail = own.slice(-take).join("/");
        const clash = parts.some((other, j) => j !== i && other.slice(-take).join("/") === tail);
        if (!clash || take === own.length) {
          // A path that does not end in the node's name keeps the name in front.
          b.label = tail.endsWith(b.node.name) ? tail : `${b.node.name} · ${tail}`;
          break;
        }
      }
    });
  }
}

export function buildModel(graph: KnowledgeGraph): WorldModel {
  const parent = buildParents(graph);

  // Every node resolves to its top-most container: that is its building.
  const buildingOf = new Map<string, string>();
  const depthOf = new Map<string, number>();
  for (const node of graph.nodes) {
    let top = node.id;
    let depth = 0;
    for (let p = parent.get(top); p !== undefined; p = parent.get(top)) {
      top = p;
      depth++;
    }
    buildingOf.set(node.id, top);
    depthOf.set(node.id, depth);
  }

  const layerOf = new Map<string, string>();
  for (const layer of graph.layers) {
    for (const id of layer.nodeIds) if (!layerOf.has(id)) layerOf.set(id, layer.id);
  }
  const topNodes = graph.nodes.filter((n) => buildingOf.get(n.id) === n.id);
  const grouping: GroupingMode =
    layerOf.size > 0 ? "layers" : topNodes.some((n) => n.filePath) ? "directory" : "type";

  const roomsByBuilding = new Map<string, Room[]>();
  for (const node of graph.nodes) {
    const top = buildingOf.get(node.id)!;
    if (top === node.id) continue;
    const list = roomsByBuilding.get(top) ?? [];
    list.push({ node, parentId: parent.get(node.id)!, depth: depthOf.get(node.id)! });
    roomsByBuilding.set(top, list);
  }

  const districtMeta = new Map<string, { name: string; description: string }>();
  for (const layer of graph.layers) {
    districtMeta.set(layer.id, { name: layer.name, description: layer.description });
  }

  const districtFor = (node: GraphNode, rooms: Room[]): string => {
    if (grouping === "layers") {
      const own = layerOf.get(node.id);
      if (own) return own;
      // A building is zoned by its rooms when only they are listed in a layer.
      for (const room of rooms) {
        const viaRoom = layerOf.get(room.node.id);
        if (viaRoom) return viaRoom;
      }
      districtMeta.set(UNZONED_ID, {
        name: "Unzoned",
        description: "Parts of the project not assigned to any layer.",
      });
      return UNZONED_ID;
    }
    const key =
      grouping === "directory" && node.filePath ? topDirOf(node.filePath) : `${node.type}s`;
    const id = `district:${key}`;
    if (!districtMeta.has(id)) districtMeta.set(id, { name: key, description: "" });
    return id;
  };

  const buildings = new Map<string, Building>();
  for (const node of topNodes) {
    const rooms = roomsByBuilding.get(node.id) ?? [];
    let lines = node.lineRange ? Math.max(0, node.lineRange[1] - node.lineRange[0] + 1) : 0;
    for (const room of rooms) {
      if (room.node.lineRange) lines = Math.max(lines, room.node.lineRange[1]);
    }
    buildings.set(node.id, {
      id: node.id,
      node,
      districtId: districtFor(node, rooms),
      blockId: "",
      rooms,
      lines,
      complexity: node.complexity,
      role: roleOf(node),
      label: node.name,
      fanIn: 0,
      fanOut: 0,
      landmark: false,
      inner: [],
      exportedIds: [],
    });
  }

  // Blocks: one per directory, but a directory with too few buildings is
  // folded into its parent so a district is not a scatter of one-house blocks.
  const blocks = new Map<string, Block>();
  const byDistrict = new Map<string, Building[]>();
  for (const b of buildings.values()) {
    const list = byDistrict.get(b.districtId) ?? [];
    list.push(b);
    byDistrict.set(b.districtId, list);
  }
  for (const [districtId, members] of byDistrict) {
    const groups = new Map<string, Building[]>();
    for (const b of members) {
      const name = b.node.filePath ? dirOf(b.node.filePath) : `${b.node.type}s`;
      groups.set(name, [...(groups.get(name) ?? []), b]);
    }
    const depth = (name: string) => name.split("/").length;
    for (;;) {
      const small = [...groups.keys()]
        .filter((name) => name.includes("/") && groups.get(name)!.length < MIN_BLOCK_SIZE)
        .sort((a, b) => depth(b) - depth(a) || a.localeCompare(b))[0];
      if (small === undefined) break;
      const parentName = dirOf(small);
      groups.set(parentName, [...(groups.get(parentName) ?? []), ...groups.get(small)!]);
      groups.delete(small);
    }
    for (const [name, list] of groups) {
      const id = `${districtId}/${name}`;
      blocks.set(id, { id, name, districtId, buildingIds: list.map((b) => b.id) });
      for (const b of list) b.blockId = id;
    }
  }

  // Merge every non-containment edge into one link per ordered building pair.
  const linkMap = new Map<string, Link>();
  const exported = new Set<string>();
  const outside = new Map<string, OutsideEdge[]>();
  const note = (roomId: string, edge: OutsideEdge) => {
    const list = outside.get(roomId);
    if (!list) outside.set(roomId, [edge]);
    else if (!list.some((e) => e.nodeId === edge.nodeId && e.direction === edge.direction)) list.push(edge);
  };
  for (const edge of graph.edges) {
    if (edge.type === CONTAINS) continue;
    const source = buildingOf.get(edge.source)!;
    const target = buildingOf.get(edge.target)!;
    if (source === target) {
      // Inside one building: an export marks the room, a dependency between two rooms is kept.
      if (edge.type === EXPORTS && edge.target !== target) exported.add(edge.target);
      else if (edge.source !== source && edge.target !== target && edge.source !== edge.target && kindOfType(edge.type) === "uses") {
        const owner = buildings.get(source)!;
        if (!owner.inner.some((e) => e.source === edge.source && e.target === edge.target)) {
          owner.inner.push({ source: edge.source, target: edge.target, type: edge.type });
        }
      }
      continue;
    }
    if (kindOfType(edge.type) === "uses") {
      if (edge.source !== source) note(edge.source, { nodeId: edge.target, buildingId: target, type: edge.type, direction: "out" });
      if (edge.target !== target) {
        note(edge.target, { nodeId: edge.source, buildingId: source, type: edge.type, direction: "in" });
        exported.add(edge.target);
      }
    }
    const key = `${source}\u0000${target}`;
    let link = linkMap.get(key);
    if (!link) {
      link = { source, target, types: {}, weight: 0, kind: "related" };
      linkMap.set(key, link);
    }
    link.types[edge.type] = (link.types[edge.type] ?? 0) + 1;
    link.weight += edge.weight;
  }
  const links = [...linkMap.values()];
  for (const link of links) {
    link.kind = linkKind(link.types);
    if (link.kind !== "uses") continue;
    buildings.get(link.target)!.fanIn++;
    buildings.get(link.source)!.fanOut++;
  }
  for (const b of buildings.values()) {
    b.exportedIds = b.rooms
      .filter((room) => exported.has(room.node.id) || room.node.tags.includes("exported"))
      .map((room) => room.node.id);
  }
  assignLabels(buildings);

  // Landmarks: the most depended-on buildings (about 5%, between 1 and 8).
  const ranked = [...buildings.values()]
    .filter((b) => b.fanIn > 0)
    .sort((a, b) => b.fanIn - a.fanIn || a.id.localeCompare(b.id));
  const landmarkCount = Math.min(8, Math.max(1, Math.ceil(buildings.size * 0.05)));
  for (const b of ranked.slice(0, landmarkCount)) b.landmark = true;

  // Districts keep layer order first, then any generated ones by name.
  const layerOrder = new Map(graph.layers.map((l, i) => [l.id, i]));
  const districts: District[] = [...districtMeta.entries()]
    .map(([id, meta]) => {
      const own = [...blocks.values()]
        .filter((b) => b.districtId === id)
        .sort((a, b) => a.name.localeCompare(b.name));
      for (const block of own) block.buildingIds.sort();
      return {
        id,
        name: meta.name,
        description: meta.description,
        blocks: own,
        buildingCount: own.reduce((sum, b) => sum + b.buildingIds.length, 0),
      };
    })
    .filter((d) => d.buildingCount > 0)
    .sort(
      (a, b) =>
        (layerOrder.get(a.id) ?? Infinity) - (layerOrder.get(b.id) ?? Infinity) ||
        a.name.localeCompare(b.name),
    );

  return {
    name: graph.project.name,
    description: graph.project.description,
    kind: graph.kind,
    grouping,
    districts,
    buildings,
    links,
    tour: graph.tour,
    buildingOf,
    outside,
  };
}
