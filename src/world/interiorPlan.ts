// The inside of a building: a hall of terraces. The ground floor is the lobby,
// with a front desk for the file itself and a terminal for each function that
// sits directly in the file. Every class (any room that contains others) gets
// its own terrace further back, one flight of steps higher, with a terminal
// for the class and one for each thing inside it.
// Pure functions; Interior.tsx draws the plan and PlayerRig.tsx walks it.
import type { Building } from "../graph/model";
import type { GraphNode } from "../graph/types";
import type { Rect } from "./layout";

export interface Terminal {
  node: GraphNode;
  /** "desk": the building itself. "head": the class a floor belongs to. "room": anything else. */
  kind: "desk" | "head" | "room";
  floor: number;
  /** Centre of the pedestal; `y` is the floor it stands on. */
  x: number;
  y: number;
  z: number;
}

export interface InteriorFloor {
  index: number;
  /** The class this floor belongs to; the lobby has none. */
  node: GraphNode | null;
  title: string;
  /** Height of the walking surface. */
  y: number;
  /** Ground covered by the floor's own strip of the hall. */
  rect: Rect;
  terminals: Terminal[];
}

/** A solid box from the ground up to `top`. */
export interface InteriorBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  top: number;
  kind: "terrace" | "step" | "terminal" | "wall";
  /** Node id for terminals, empty otherwise. */
  id: string;
}

export interface InteriorPlan {
  buildingId: string;
  /** The hall's floor area. The door is in the middle of the low-z side. */
  rect: Rect;
  /** Height of the walls. */
  height: number;
  floors: InteriorFloor[];
  terminals: Terminal[];
  boxes: InteriorBox[];
  /** Where the player appears, facing into the hall (+z). */
  spawn: { x: number; z: number };
  /** Walking into this strip in front of the door leaves the building. */
  door: Rect;
}

export const INTERIOR = {
  /** Height of one terrace above the one before it. */
  rise: 2,
  stepHeight: 0.5,
  stepDepth: 0.7,
  stairWidth: 3.2,
  /** Distance between terminals in a row, and between rows. */
  spacing: 3,
  rowDepth: 3.6,
  /** Clear floor before the first row and behind the last one. */
  lead: 5,
  /** The lobby has more: room for the camera between the door and the player. */
  lobbyLead: 8.5,
  tail: 4.5,
  terminalWidth: 0.9,
  terminalDepth: 0.5,
  terminalHeight: 1.25,
  /** Standing this close to a terminal reads it. */
  readRange: 2.3,
  wall: 1,
  /** Head room above the top floor. */
  headroom: 9,
  minPerRow: 4,
  maxPerRow: 9,
  /** Camera distance on walking in, and the farthest it may pull back indoors. */
  camera: 4.6,
  maxCamera: 13,
};

interface FloorSpec {
  node: GraphNode | null;
  title: string;
  entries: Array<{ node: GraphNode; kind: Terminal["kind"] }>;
}

/** Which terminals go on which floor. Every room of the building appears exactly once. */
function floorSpecs(building: Building): FloorSpec[] {
  const childrenOf = new Map<string, GraphNode[]>();
  for (const room of building.rooms) {
    const list = childrenOf.get(room.parentId);
    if (list) list.push(room.node);
    else childrenOf.set(room.parentId, [room.node]);
  }
  const byPosition = (a: GraphNode, b: GraphNode) =>
    (a.lineRange?.[0] ?? Infinity) - (b.lineRange?.[0] ?? Infinity) || a.id.localeCompare(b.id);

  const lobby: FloorSpec = { node: null, title: "Lobby", entries: [{ node: building.node, kind: "desk" }] };
  const floors: FloorSpec[] = [lobby];
  const direct = [...(childrenOf.get(building.id) ?? [])].sort(byPosition);
  for (const node of direct) {
    if (!childrenOf.has(node.id)) {
      lobby.entries.push({ node, kind: "room" });
      continue;
    }
    // A container gets a floor: itself first, then everything nested in it.
    const floor: FloorSpec = { node, title: node.name, entries: [{ node, kind: "head" }] };
    const collect = (parentId: string) => {
      for (const child of [...(childrenOf.get(parentId) ?? [])].sort(byPosition)) {
        floor.entries.push({ node: child, kind: "room" });
        collect(child.id);
      }
    };
    collect(node.id);
    floors.push(floor);
  }
  return floors;
}

/**
 * Lays out the inside of a building. `originX` is the centre of the door and
 * `originZ` the inner face of the front wall; the hall extends towards +z.
 */
export function planInterior(building: Building, originX = 0, originZ = 0): InteriorPlan {
  const I = INTERIOR;
  const specs = floorSpecs(building);
  const most = Math.max(...specs.map((s) => s.entries.length));
  const perRow = Math.min(I.maxPerRow, Math.max(I.minPerRow, Math.ceil(Math.sqrt(most * 1.6))));
  const width = perRow * I.spacing + 4;
  const steps = Math.round(I.rise / I.stepHeight) - 1;

  const floors: InteriorFloor[] = [];
  const terminals: Terminal[] = [];
  const boxes: InteriorBox[] = [];
  let z = originZ;
  specs.forEach((spec, index) => {
    const y = index * I.rise;
    const rows = Math.ceil(spec.entries.length / perRow);
    const lead = index === 0 ? I.lobbyLead : I.lead;
    const depth = lead + (rows - 1) * I.rowDepth + I.tail;
    const floor: InteriorFloor = {
      index,
      node: spec.node,
      title: spec.title,
      y,
      rect: { x: originX - width / 2, z, w: width, d: depth },
      terminals: [],
    };
    spec.entries.forEach((entry, i) => {
      const row = Math.floor(i / perRow);
      const inRow = Math.min(perRow, spec.entries.length - row * perRow);
      const column = i - row * perRow;
      const terminal: Terminal = {
        node: entry.node,
        kind: entry.kind,
        floor: index,
        x: originX + (column - (inRow - 1) / 2) * I.spacing,
        y,
        z: z + lead + row * I.rowDepth,
      };
      floor.terminals.push(terminal);
      terminals.push(terminal);
      boxes.push({
        minX: terminal.x - I.terminalWidth / 2,
        maxX: terminal.x + I.terminalWidth / 2,
        minZ: terminal.z - I.terminalDepth / 2,
        maxZ: terminal.z + I.terminalDepth / 2,
        top: y + I.terminalHeight,
        kind: "terminal",
        id: entry.node.id,
      });
    });
    floors.push(floor);
    z += depth;
  });
  const depth = z - originZ;
  const height = (floors.length - 1) * I.rise + I.headroom;
  const rect: Rect = { x: originX - width / 2, z: originZ, w: width, d: depth };

  // Terraces: each floor above the lobby is a slab running to the back wall,
  // with a flight of steps in the middle of its front edge.
  for (const floor of floors.slice(1)) {
    boxes.push({
      minX: rect.x,
      maxX: rect.x + rect.w,
      minZ: floor.rect.z,
      maxZ: rect.z + rect.d,
      top: floor.y,
      kind: "terrace",
      id: "",
    });
    for (let s = 1; s <= steps; s++) {
      boxes.push({
        minX: originX - I.stairWidth / 2,
        maxX: originX + I.stairWidth / 2,
        minZ: floor.rect.z - (steps - s + 1) * I.stepDepth,
        maxZ: floor.rect.z,
        top: floor.y - I.rise + s * I.stepHeight,
        kind: "step",
        id: "",
      });
    }
  }
  // Walls stand just outside the floor area; they keep the camera indoors.
  const x0 = rect.x;
  const x1 = rect.x + rect.w;
  const z0 = rect.z;
  const z1 = rect.z + rect.d;
  const wall = (minX: number, maxX: number, minZ: number, maxZ: number) =>
    boxes.push({ minX, maxX, minZ, maxZ, top: height, kind: "wall", id: "" });
  wall(x0 - I.wall, x1 + I.wall, z0 - I.wall, z0);
  wall(x0 - I.wall, x1 + I.wall, z1, z1 + I.wall);
  wall(x0 - I.wall, x0, z0, z1);
  wall(x1, x1 + I.wall, z0, z1);

  return {
    buildingId: building.id,
    rect,
    height,
    floors,
    terminals,
    boxes,
    spawn: { x: originX, z: originZ + 5 },
    door: { x: originX - 1.6, z: originZ, w: 3.2, d: 0.9 },
  };
}

/** The terminal the point is standing at: the closest within reading range on the same floor. */
export function terminalNear(plan: InteriorPlan, x: number, y: number, z: number): Terminal | null {
  let best: Terminal | null = null;
  let bestDistance = INTERIOR.readRange;
  for (const terminal of plan.terminals) {
    if (Math.abs(y - terminal.y) > 1.6) continue;
    const distance = Math.hypot(terminal.x - x, terminal.z - z);
    if (distance < bestDistance) {
      best = terminal;
      bestDistance = distance;
    }
  }
  return best;
}

export const inDoorway = (plan: InteriorPlan, x: number, y: number, z: number): boolean =>
  y < 1 &&
  x >= plan.door.x &&
  x <= plan.door.x + plan.door.w &&
  z >= plan.door.z &&
  z <= plan.door.z + plan.door.d;

/** How many of a floor's rooms have been read; the front desk does not count. */
export function floorProgress(floor: InteriorFloor, seen: ReadonlySet<string>): { read: number; total: number } {
  const rooms = floor.terminals.filter((t) => t.kind !== "desk");
  return { read: rooms.filter((t) => seen.has(t.node.id)).length, total: rooms.length };
}
