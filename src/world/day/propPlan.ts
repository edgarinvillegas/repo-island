// Where the trees, lamp posts and roof equipment of the sunny look stand.
// Pure and seeded by position, so a world always gets the same ones. Nothing
// stands on a road or inside a building, and none of it is solid: the player
// walks through, so it all stays thin or out of the way.
import type { Building } from "../../graph/model";
import { buildingParts } from "../buildings";
import { LAYOUT, type Rect, type WorldLayout } from "../layout";

export interface Tree {
  x: number;
  z: number;
  /** Height in metres. */
  size: number;
  /** 0..1, for the shade of green and the turn of the crown. */
  seed: number;
}

export interface Lamp {
  x: number;
  z: number;
  /** Angle of the arm about the vertical; the lamp hangs over the road. */
  turn: number;
}

export interface RoofBox {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  /** 0 an air conditioning unit, 1 a water tank. */
  kind: number;
}

export interface Props {
  trees: Tree[];
  lamps: Lamp[];
  roofBoxes: RoofBox[];
}

/** Grass between the outer avenue and the beach: how far it reaches, in metres. */
export const PARK = { from: 5, to: 30 };
/** Distance of a street tree from the kerb. */
const KERB_GAP = 1.7;
const TREE_STEP = 8;

/** A stable 0..1 value for a point and a salt. */
function chance(x: number, z: number, salt: number): number {
  let h = Math.imul(Math.round(x * 8) | 0, 374761393) ^ Math.imul(Math.round(z * 8) | 0, 668265263) ^ Math.imul(salt, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const within = (x: number, z: number, r: Rect, margin: number) =>
  x > r.x - margin && x < r.x + r.w + margin && z > r.z - margin && z < r.z + r.d + margin;

export function placeProps(layout: WorldLayout, buildingOf: (id: string) => Building): Props {
  const trees: Tree[] = [];
  const lamps: Lamp[] = [];
  const roofBoxes: RoofBox[] = [];

  for (const district of layout.districts) {
    for (const block of district.blocks) {
      const lots = block.lotIds.map((id) => layout.lots.get(id)!);
      const free = (x: number, z: number) => !lots.some((lot) => within(x, z, lot, 1.6));
      const r = block.rect;
      // Walk the pavement just inside the kerb: a tree at each step, and
      // every fourth place a lamp post instead.
      const sides: Array<{ along: "x" | "z"; at: number; from: number; to: number; turn: number }> = [
        { along: "x", at: r.z + KERB_GAP, from: r.x, to: r.x + r.w, turn: Math.PI },
        { along: "x", at: r.z + r.d - KERB_GAP, from: r.x, to: r.x + r.w, turn: 0 },
        { along: "z", at: r.x + KERB_GAP, from: r.z, to: r.z + r.d, turn: -Math.PI / 2 },
        { along: "z", at: r.x + r.w - KERB_GAP, from: r.z, to: r.z + r.d, turn: Math.PI / 2 },
      ];
      for (const side of sides) {
        const length = side.to - side.from;
        const count = Math.floor((length - 6) / TREE_STEP);
        if (count < 1) continue;
        const start = side.from + (length - count * TREE_STEP) / 2 + TREE_STEP / 2;
        for (let i = 0; i < count; i++) {
          const along = start + i * TREE_STEP;
          const x = side.along === "x" ? along : side.at;
          const z = side.along === "x" ? side.at : along;
          if (!free(x, z)) continue;
          const pick = chance(x, z, 1);
          if (i % 4 === 1) lamps.push({ x, z, turn: side.turn });
          else if (pick > 0.18) trees.push({ x, z, size: 5.5 + 4 * chance(x, z, 2), seed: chance(x, z, 3) });
        }
      }
    }
  }

  // A park round the city: trees scattered on the grass, thinning towards the beach.
  const b = layout.bounds;
  const inner = LAYOUT.avenue + PARK.from;
  const outer = LAYOUT.avenue + PARK.to;
  const cell = 9;
  for (let x = b.x - outer; x < b.x + b.w + outer; x += cell) {
    for (let z = b.z - outer; z < b.z + b.d + outer; z += cell) {
      const px = x + chance(x, z, 4) * cell;
      const pz = z + chance(x, z, 5) * cell;
      if (within(px, pz, b, inner)) continue;
      // Rounded like the island: no trees out on the corners of the beach.
      const cx = Math.max(b.x - px, 0, px - b.x - b.w);
      const cz = Math.max(b.z - pz, 0, pz - b.z - b.d);
      const out = Math.hypot(cx, cz);
      if (out < inner || out > outer) continue;
      if (chance(x, z, 6) > 0.62 - 0.3 * ((out - inner) / (outer - inner))) continue;
      trees.push({ x: px, z: pz, size: 6 + 7 * chance(x, z, 7), seed: chance(x, z, 8) });
    }
  }

  // On the roofs: an air conditioning unit or two, and a water tank on the bigger ones.
  for (const lot of layout.lots.values()) {
    const building = buildingOf(lot.buildingId);
    if (lot.landmark || building.role === "data" || building.role === "test" || building.role === "api") continue;
    const parts = buildingParts(lot, building.complexity, building.role);
    const top = parts.reduce((a, p) => (p.y + p.h > a.y + a.h ? p : a));
    if (Math.min(top.w, top.d) < 7) continue;
    const count = 1 + Math.floor(chance(lot.x, lot.z, 9) * 2.4);
    for (let i = 0; i < count; i++) {
      const u = 0.22 + 0.56 * chance(lot.x + i, lot.z, 10);
      const v = i % 2 === 0 ? 0.24 : 0.76;
      const tank = i === 0 && Math.min(top.w, top.d) > 13 && chance(lot.x, lot.z, 11) > 0.6;
      roofBoxes.push({
        x: top.cx + (u - 0.5) * top.w * 0.8,
        y: top.y + top.h,
        z: top.cz + (v - 0.5) * top.d * 0.8,
        w: tank ? 2.4 : 1.7,
        h: tank ? 2.8 : 1.0,
        d: tank ? 2.4 : 1.2,
        kind: tank ? 1 : 0,
      });
    }
  }

  return { trees, lamps, roofBoxes };
}
