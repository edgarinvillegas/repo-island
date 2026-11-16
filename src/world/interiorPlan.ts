// The inside of a building: the floor is a diagram of the file. Every
// function or class is a pad to stand on; a class is a raised platform that
// holds its members. Calls between rooms of the file are paths on the floor.
// The diagram reads from the door to the back wall: rooms nothing else in the
// file calls come first, what they call sits a row deeper, and the back wall
// has one portal per file this one uses. The door wall lists who uses it.
// Pure functions; Interior.tsx draws the plan and PlayerRig.tsx walks it.
import { importance } from "../graph/connections";
import type { Building, WorldModel } from "../graph/model";
import type { GraphNode } from "../graph/types";
import type { Rect } from "./layout";

export interface Pad {
  node: GraphNode;
  /** "file": the building itself, by the door. "class": a platform. "room": a function, or a member of a class. */
  kind: "file" | "class" | "room";
  /** Node id of the class whose platform this pad stands on. */
  platformId: string | null;
  /** Call depth: 0 for rooms nothing else in the file calls. */
  layer: number;
  /** The rest of the project can reach it. */
  exported: boolean;
  /** Centre and size of the footprint; `y` is the surface to stand on. */
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
}

/** A call from one room of the file to another, drawn as a path between their pads. */
export interface PadCall {
  from: string;
  to: string;
}

/** A way out through the back wall, to a file this one uses. */
export interface Portal {
  buildingId: string;
  /** Centre of the opening on the wall's inner face. */
  x: number;
  z: number;
  w: number;
  /** Walking into this strip in front of it rides to the building. */
  rect: Rect;
}

/** A solid box from the ground up to `top`. */
export interface InteriorBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  top: number;
  kind: "platform" | "pad" | "wall";
  /** Node id for pads and platforms, empty otherwise. */
  id: string;
}

export interface InteriorPlan {
  buildingId: string;
  /** The hall's floor area. The door is in the middle of the low-z side. */
  rect: Rect;
  /** Height of the walls. */
  height: number;
  pads: Pad[];
  calls: PadCall[];
  portals: Portal[];
  /** Files this one uses that got no portal. */
  morePortals: number;
  /** Buildings that use this one, the most important first: listed on the door wall. */
  users: string[];
  /** Number of call depths the rooms are spread over. */
  layers: number;
  boxes: InteriorBox[];
  /** Where the player appears, facing into the hall (+z). */
  spawn: { x: number; z: number };
  /** Walking into this strip in front of the door leaves the building. */
  door: Rect;
}

export const INTERIOR = {
  /** Side of a pad, and the clear floor between two pads. */
  pad: 3.2,
  gap: 1.5,
  padTop: 0.12,
  /** A class platform: its height, the rim around its members and the strip in front for the class itself. */
  platformTop: 0.4,
  rim: 1,
  head: 2.6,
  maxMemberColumns: 5,
  /** Clear floor between two rows of the diagram. */
  rowGap: 2.8,
  maxRowWidth: 34,
  /** Floor between the hall's side walls and the diagram. */
  side: 3,
  minWidth: 18,
  /** From the door to the file's own pad, and to the first row. */
  filePadAt: 8.4,
  lead: 12.5,
  /** Clear floor in front of the portals. */
  tail: 6.5,
  portalWidth: 3,
  portalGap: 1.2,
  portalDepth: 1,
  maxPortals: 10,
  wall: 1,
  height: 9.5,
  /** Camera distance on walking in, and the farthest it may pull back indoors. */
  camera: 4.6,
  maxCamera: 14,
};

const byPosition = (a: GraphNode, b: GraphNode) =>
  (a.lineRange?.[0] ?? Infinity) - (b.lineRange?.[0] ?? Infinity) || a.id.localeCompare(b.id);

/** One thing on the hall floor: a single pad, or a platform with its members. */
interface Item {
  node: GraphNode;
  members: GraphNode[];
  layer: number;
  exported: boolean;
  w: number;
  d: number;
  columns: number;
}

/** The building's direct children as items; everything nested in a class becomes its member. */
function itemsOf(building: Building): Item[] {
  const I = INTERIOR;
  const childrenOf = new Map<string, GraphNode[]>();
  for (const room of building.rooms) {
    const list = childrenOf.get(room.parentId);
    if (list) list.push(room.node);
    else childrenOf.set(room.parentId, [room.node]);
  }
  const exported = new Set(building.exportedIds);
  return [...(childrenOf.get(building.id) ?? [])].sort(byPosition).map((node) => {
    const members: GraphNode[] = [];
    const collect = (parentId: string) => {
      for (const child of [...(childrenOf.get(parentId) ?? [])].sort(byPosition)) {
        members.push(child);
        collect(child.id);
      }
    };
    collect(node.id);
    const columns = Math.min(I.maxMemberColumns, Math.ceil(Math.sqrt(members.length)));
    const rows = members.length === 0 ? 0 : Math.ceil(members.length / columns);
    const span = (n: number) => n * I.pad + (n - 1) * I.gap;
    return {
      node,
      members,
      layer: 0,
      exported: exported.has(node.id) || members.some((m) => exported.has(m.id)),
      columns,
      w: members.length === 0 ? I.pad : span(columns) + 2 * I.rim,
      d: members.length === 0 ? I.pad : I.head + span(rows) + I.rim,
    };
  });
}

/**
 * Call depth of each item: 0 when nothing else in the file calls it, otherwise
 * one more than its deepest caller. Loops are cut where they close, walking
 * the calls from the rooms the rest of the project reaches first, so an entry
 * point that is called back from deep inside still comes first.
 */
function assignLayers(building: Building, items: Item[]): void {
  const itemOf = new Map<string, number>();
  items.forEach((item, index) => {
    itemOf.set(item.node.id, index);
    for (const member of item.members) itemOf.set(member.id, index);
  });
  const callees = items.map(() => new Set<number>());
  const called = new Set<number>();
  for (const edge of building.inner) {
    const from = itemOf.get(edge.source);
    const to = itemOf.get(edge.target);
    if (from === undefined || to === undefined || from === to) continue;
    callees[from].add(to);
    called.add(to);
  }
  // Walk the calls depth-first; a call back to an item still being walked closes a loop and is dropped.
  const callers = items.map(() => new Set<number>());
  const state = new Map<number, "open" | "done">();
  const walk = (index: number) => {
    state.set(index, "open");
    for (const callee of [...callees[index]].sort((a, b) => a - b)) {
      if (state.get(callee) === "open") continue;
      callers[callee].add(index);
      if (!state.has(callee)) walk(callee);
    }
    state.set(index, "done");
  };
  const starts = items
    .map((_, index) => index)
    .sort((a, b) => {
      const rank = (i: number) => (items[i].exported ? 0 : called.has(i) ? 2 : 1);
      return rank(a) - rank(b) || a - b;
    });
  for (const index of starts) if (!state.has(index)) walk(index);

  const depth = new Map<number, number>();
  const depthOf = (index: number): number => {
    const known = depth.get(index);
    if (known !== undefined) return known;
    let deepest = 0;
    for (const caller of callers[index]) deepest = Math.max(deepest, depthOf(caller) + 1);
    depth.set(index, deepest);
    return deepest;
  };
  items.forEach((item, index) => (item.layer = depthOf(index)));
}

/**
 * Lays out the inside of a building. `originX` is the centre of the door and
 * `originZ` the inner face of the front wall; the hall extends towards +z.
 */
export function planInterior(model: WorldModel, building: Building, originX = 0, originZ = 0): InteriorPlan {
  const I = INTERIOR;
  const items = itemsOf(building);
  assignLayers(building, items);
  const exported = new Set(building.exportedIds);

  // Rows: one call depth after the other, each wrapped to the hall's width.
  const rows: Item[][] = [];
  const layers = [...new Set(items.map((item) => item.layer))].sort((a, b) => a - b);
  for (const layer of layers) {
    const inLayer = items
      .filter((item) => item.layer === layer)
      // Stable: what the rest of the project reaches stands first, then file order.
      .sort((a, b) => Number(b.exported) - Number(a.exported) || byPosition(a.node, b.node));
    let row: Item[] = [];
    let width = 0;
    for (const item of inLayer) {
      const next = width + (row.length > 0 ? I.gap : 0) + item.w;
      if (row.length > 0 && next > I.maxRowWidth) {
        rows.push(row);
        row = [];
        width = 0;
      }
      width += (row.length > 0 ? I.gap : 0) + item.w;
      row.push(item);
    }
    if (row.length > 0) rows.push(row);
  }
  const rowWidth = (row: Item[]) => row.reduce((sum, item) => sum + item.w, 0) + (row.length - 1) * I.gap;

  // Who this file uses (portals in the back wall) and who uses it (the door wall).
  const rank = (id: string) => importance(model.buildings.get(id)!);
  const label = (id: string) => model.buildings.get(id)!.label;
  const byRank = (a: string, b: string) => rank(b) - rank(a) || label(a).localeCompare(label(b)) || a.localeCompare(b);
  const uses = model.links.filter((l) => l.kind === "uses" && l.source === building.id).map((l) => l.target).sort(byRank);
  const users = model.links.filter((l) => l.kind === "uses" && l.target === building.id).map((l) => l.source).sort(byRank);
  const shown = uses.slice(0, I.maxPortals);
  const portalSpan = shown.length * I.portalWidth + Math.max(0, shown.length - 1) * I.portalGap;

  const width = Math.max(I.minWidth, portalSpan, ...rows.map(rowWidth)) + 2 * I.side;
  const pads: Pad[] = [];
  const boxes: InteriorBox[] = [];
  const slab = (pad: Pad, kind: InteriorBox["kind"]) =>
    boxes.push({
      minX: pad.x - pad.w / 2,
      maxX: pad.x + pad.w / 2,
      minZ: pad.z - pad.d / 2,
      maxZ: pad.z + pad.d / 2,
      top: pad.y,
      kind,
      id: pad.node.id,
    });

  const filePad: Pad = {
    node: building.node,
    kind: "file",
    platformId: null,
    layer: 0,
    exported: false,
    x: originX,
    y: I.padTop,
    z: originZ + I.filePadAt,
    w: I.pad,
    d: I.pad,
  };
  pads.push(filePad);
  slab(filePad, "pad");

  let z = originZ + I.lead;
  for (const row of rows) {
    let x = originX - rowWidth(row) / 2;
    for (const item of row) {
      const cx = x + item.w / 2;
      if (item.members.length === 0) {
        const pad: Pad = {
          node: item.node,
          kind: "room",
          platformId: null,
          layer: item.layer,
          exported: item.exported,
          x: cx,
          y: I.padTop,
          z: z + item.d / 2,
          w: item.w,
          d: item.d,
        };
        pads.push(pad);
        slab(pad, "pad");
      } else {
        const platform: Pad = {
          node: item.node,
          kind: "class",
          platformId: null,
          layer: item.layer,
          exported: exported.has(item.node.id),
          x: cx,
          y: I.platformTop,
          z: z + item.d / 2,
          w: item.w,
          d: item.d,
        };
        pads.push(platform);
        slab(platform, "platform");
        item.members.forEach((node, i) => {
          const column = i % item.columns;
          const line = Math.floor(i / item.columns);
          const pad: Pad = {
            node,
            kind: "room",
            platformId: item.node.id,
            layer: item.layer,
            exported: exported.has(node.id),
            x: x + I.rim + I.pad / 2 + column * (I.pad + I.gap),
            y: I.platformTop + I.padTop,
            z: z + I.head + I.pad / 2 + line * (I.pad + I.gap),
            w: I.pad,
            d: I.pad,
          };
          pads.push(pad);
          slab(pad, "pad");
        });
      }
      x += item.w + I.gap;
    }
    z += Math.max(...row.map((item) => item.d)) + I.rowGap;
  }
  if (rows.length > 0) z -= I.rowGap;
  const depth = z - originZ + I.tail;
  const rect: Rect = { x: originX - width / 2, z: originZ, w: width, d: depth };

  const back = rect.z + rect.d;
  const portals: Portal[] = shown.map((buildingId, i) => {
    const x = originX + (i - (shown.length - 1) / 2) * (I.portalWidth + I.portalGap);
    return {
      buildingId,
      x,
      z: back,
      w: I.portalWidth,
      rect: { x: x - I.portalWidth / 2, z: back - I.portalDepth, w: I.portalWidth, d: I.portalDepth },
    };
  });

  const placed = new Set(pads.map((pad) => pad.node.id));
  const calls: PadCall[] = building.inner
    .filter((edge) => placed.has(edge.source) && placed.has(edge.target))
    .map((edge) => ({ from: edge.source, to: edge.target }));

  // Walls stand just outside the floor area; they keep the camera indoors.
  const x0 = rect.x;
  const x1 = rect.x + rect.w;
  const wall = (minX: number, maxX: number, minZ: number, maxZ: number) =>
    boxes.push({ minX, maxX, minZ, maxZ, top: I.height, kind: "wall", id: "" });
  wall(x0 - I.wall, x1 + I.wall, rect.z - I.wall, rect.z);
  wall(x0 - I.wall, x1 + I.wall, back, back + I.wall);
  wall(x0 - I.wall, x0, rect.z, back);
  wall(x1, x1 + I.wall, rect.z, back);

  return {
    buildingId: building.id,
    rect,
    height: I.height,
    pads,
    calls,
    portals,
    morePortals: uses.length - shown.length,
    users,
    layers: layers.length,
    boxes,
    spawn: { x: originX, z: originZ + 4.5 },
    door: { x: originX - 1.6, z: originZ, w: 3.2, d: 0.9 },
  };
}

const within = (pad: Pad, x: number, z: number, margin = 0): boolean =>
  Math.abs(x - pad.x) <= pad.w / 2 + margin && Math.abs(z - pad.z) <= pad.d / 2 + margin;

/**
 * The pad the point stands on. A member's pad wins over the platform it is
 * on; anywhere else on a platform is the class itself.
 */
export function padAt(plan: InteriorPlan, x: number, y: number, z: number): Pad | null {
  let best: Pad | null = null;
  for (const pad of plan.pads) {
    if (Math.abs(y - pad.y) > 1.2 || !within(pad, x, z, pad.kind === "class" ? 0 : 0.2)) continue;
    if (!best || pad.w * pad.d < best.w * best.d) best = pad;
  }
  return best;
}

/** Height of the floor at a point: the top of the pad or platform there, else the hall floor. */
export function surfaceAt(plan: InteriorPlan, x: number, z: number): number {
  let top = 0;
  for (const pad of plan.pads) if (pad.y > top && within(pad, x, z)) top = pad.y;
  return top;
}

const inStrip = (rect: Rect, x: number, z: number): boolean =>
  x >= rect.x && x <= rect.x + rect.w && z >= rect.z && z <= rect.z + rect.d;

export const inDoorway = (plan: InteriorPlan, x: number, y: number, z: number): boolean =>
  y < 1 && inStrip(plan.door, x, z);

/** The portal the point has walked into, if any. */
export const portalAt = (plan: InteriorPlan, x: number, y: number, z: number): Portal | null =>
  y < 1.5 ? (plan.portals.find((portal) => inStrip(portal.rect, x, z)) ?? null) : null;

/** What a room's pad links to: the rooms it calls and the rooms that call it, within the file. */
export function padLinks(plan: InteriorPlan, nodeId: string): { calls: string[]; callers: string[] } {
  return {
    calls: plan.calls.filter((c) => c.from === nodeId).map((c) => c.to),
    callers: plan.calls.filter((c) => c.to === nodeId).map((c) => c.from),
  };
}

/** How many of the file's rooms have been read; the file's own pad does not count. */
export function padProgress(plan: InteriorPlan, read: ReadonlySet<string>): { read: number; total: number } {
  const rooms = plan.pads.filter((pad) => pad.kind !== "file");
  return { read: rooms.filter((pad) => read.has(pad.node.id)).length, total: rooms.length };
}
