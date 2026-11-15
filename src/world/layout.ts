// Deterministic city layout: districts and blocks by squarified treemap,
// buildings on a grid inside each block. Pure functions, no rendering.
import type { Building, WorldModel } from "../graph/model";

/** Axis-aligned ground rectangle; (x, z) is the minimum corner. */
export interface Rect {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface Lot extends Rect {
  buildingId: string;
  districtId: string;
  blockId: string;
  /** Building height in world units (metres). */
  h: number;
  landmark: boolean;
  /** Stable 0..1 value for per-building visual variation. */
  seed: number;
}

export interface BlockLayout {
  id: string;
  name: string;
  rect: Rect;
  lotIds: string[];
}

export interface DistrictLayout {
  id: string;
  name: string;
  description: string;
  /** Index into the neon palette. */
  colorIndex: number;
  rect: Rect;
  blocks: BlockLayout[];
}

export interface WorldLayout {
  bounds: Rect;
  districts: DistrictLayout[];
  lots: Map<string, Lot>;
  /** A street-level starting point next to the first landmark. */
  spawn: { x: number; z: number };
  maxHeight: number;
}

export const LAYOUT = {
  avenue: 28, // gap between districts
  street: 12, // gap between blocks
  alley: 5, // gap between buildings
  minSide: 10,
  maxSide: 34,
  minHeight: 8,
  maxHeight: 220,
  /** Smallest share of its parent a district or block may get. */
  minShare: 0.04,
};

export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
/** Stable 0..1 value for a string. */
export function seedOf(text: string): number {
  return hashString(text) / 4294967296;
}

function desiredSide(b: Building): number {
  const side = LAYOUT.minSide + Math.sqrt(b.rooms.length) * 4 + (b.landmark ? 6 : 0);
  return Math.min(LAYOUT.maxSide, side);
}

const COMPLEXITY_FACTOR = { simple: 1, moderate: 1.5, complex: 2.2 } as const;
/** Docs, configuration and infrastructure stay low, so code owns the skyline. */
const ROLE_FACTOR: Partial<Record<Building["role"], number>> = { docs: 0.6, config: 0.55, infra: 0.8 };

export function buildingHeight(b: Building, seed: number): number {
  const base = 10 + Math.sqrt(b.lines) * 3 + b.rooms.length * 2.5;
  const h = base * COMPLEXITY_FACTOR[b.complexity] * (0.9 + seed * 0.2) * (b.landmark ? 1.35 : 1) * (ROLE_FACTOR[b.role] ?? 1);
  return Math.max(LAYOUT.minHeight, Math.min(LAYOUT.maxHeight, h));
}

function worst(row: number[], side: number): number {
  const sum = row.reduce((a, b) => a + b, 0);
  const max = Math.max(...row);
  const min = Math.min(...row);
  return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
}

/**
 * Squarified treemap. Returns one rect per weight, in input order.
 * Weights are floored at `minShare` of the total so nothing becomes a sliver.
 */
export function squarify(weights: number[], rect: Rect, minShare = 0): Rect[] {
  const out: Rect[] = new Array(weights.length);
  if (weights.length === 0) return out;
  const rawTotal = weights.reduce((a, b) => a + b, 0) || 1;
  const floored = weights.map((w) => Math.max(w, rawTotal * minShare, 1e-9));
  const total = floored.reduce((a, b) => a + b, 0);
  const scale = (rect.w * rect.d) / total;
  const order = floored
    .map((w, i) => ({ area: w * scale, i }))
    .sort((a, b) => b.area - a.area || a.i - b.i);

  let free = { ...rect };
  let cursor = 0;
  while (cursor < order.length) {
    const side = Math.min(free.w, free.d);
    const row = [order[cursor].area];
    let end = cursor + 1;
    while (end < order.length && worst([...row, order[end].area], side) <= worst(row, side)) {
      row.push(order[end].area);
      end++;
    }
    const rowArea = row.reduce((a, b) => a + b, 0);
    const thickness = rowArea / side;
    let offset = 0;
    for (let k = 0; k < row.length; k++) {
      const length = row[k] / thickness;
      out[order[cursor + k].i] =
        free.w >= free.d
          ? { x: free.x, z: free.z + offset, w: thickness, d: length }
          : { x: free.x + offset, z: free.z, w: length, d: thickness };
      offset += length;
    }
    free =
      free.w >= free.d
        ? { x: free.x + thickness, z: free.z, w: free.w - thickness, d: free.d }
        : { x: free.x, z: free.z + thickness, w: free.w, d: free.d - thickness };
    cursor = end;
  }
  return out;
}

function inset(rect: Rect, margin: number): Rect {
  const m = Math.min(margin, rect.w / 2 - 0.5, rect.d / 2 - 0.5);
  return { x: rect.x + m, z: rect.z + m, w: rect.w - 2 * m, d: rect.d - 2 * m };
}

export function layoutWorld(model: WorldModel): WorldLayout {
  const lots = new Map<string, Lot>();
  // 30% slack: a grid never packs a non-square block perfectly.
  const cell = (b: Building) => (desiredSide(b) + LAYOUT.alley) ** 2 * 1.3;

  // Bottom-up: how much ground each block and district needs.
  const blockArea = new Map<string, number>();
  const districtArea: number[] = [];
  for (const district of model.districts) {
    let area = 0;
    for (const block of district.blocks) {
      const need = block.buildingIds.reduce((sum, id) => sum + cell(model.buildings.get(id)!), 0);
      // Room for the street ring around the block.
      const padded = (Math.sqrt(need) + LAYOUT.street) ** 2;
      blockArea.set(block.id, padded);
      area += padded;
    }
    districtArea.push((Math.sqrt(area) + LAYOUT.avenue) ** 2);
  }

  const totalArea = districtArea.reduce((a, b) => a + b, 0);
  const side = Math.sqrt(totalArea);
  const bounds: Rect = { x: -side / 2, z: -side / 2, w: side, d: side };
  const districtRects = squarify(districtArea, bounds, LAYOUT.minShare);

  const districts: DistrictLayout[] = model.districts.map((district, di) => {
    const rect = inset(districtRects[di], LAYOUT.avenue / 2);
    const blockRects = squarify(
      district.blocks.map((b) => blockArea.get(b.id)!),
      rect,
      LAYOUT.minShare,
    );
    const blocks: BlockLayout[] = district.blocks.map((block, bi) => {
      const blockRect = inset(blockRects[bi], LAYOUT.street / 2);
      // Grid sized to the block's shape; each building is centred in its cell
      // and shrunk if the cell is smaller than it would like.
      const ordered = block.buildingIds
        .map((id) => model.buildings.get(id)!)
        .sort((a, b) => desiredSide(b) - desiredSide(a) || a.id.localeCompare(b.id));
      const n = ordered.length;
      // Pick the column count whose cells are the least squashed.
      let cols = 1;
      let best = -1;
      for (let c = 1; c <= n; c++) {
        const smallest = Math.min(blockRect.w / c, blockRect.d / Math.ceil(n / c));
        if (smallest > best) {
          best = smallest;
          cols = c;
        }
      }
      const rows = Math.ceil(n / cols);
      const cw = blockRect.w / cols;
      const cd = blockRect.d / rows;
      ordered.forEach((b, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const want = desiredSide(b);
        const w = Math.max(1, Math.min(want, cw - LAYOUT.alley));
        const d = Math.max(1, Math.min(want, cd - LAYOUT.alley));
        const seed = seedOf(b.id);
        lots.set(b.id, {
          buildingId: b.id,
          districtId: district.id,
          blockId: block.id,
          x: blockRect.x + col * cw + (cw - w) / 2,
          z: blockRect.z + row * cd + (cd - d) / 2,
          w,
          d,
          h: buildingHeight(b, seed),
          landmark: b.landmark,
          seed,
        });
      });
      return { id: block.id, name: block.name, rect: blockRect, lotIds: ordered.map((b) => b.id) };
    });
    return {
      id: district.id,
      name: district.name,
      description: district.description,
      colorIndex: di,
      rect,
      blocks,
    };
  });

  let maxHeight = 0;
  let spawnLot: Lot | undefined;
  for (const lot of lots.values()) {
    maxHeight = Math.max(maxHeight, lot.h);
    if (lot.landmark && (!spawnLot || lot.buildingId < spawnLot.buildingId)) spawnLot = lot;
  }
  spawnLot ??= lots.values().next().value;
  const spawn = spawnLot
    ? { x: spawnLot.x + spawnLot.w / 2, z: spawnLot.z - LAYOUT.alley / 2 }
    : { x: 0, z: 0 };

  return { bounds, districts, lots, spawn, maxHeight };
}
