// Turns a lot into the boxes that make up its building. The role decides the
// silhouette (a gate for an API route, tanks for data, a bunker for config...)
// and, for plain code, complexity decides how many steps the tower has.
// Every box stands on the ground or on a wider one, so collisions can treat
// each as a column. Pure functions, no rendering.
import type { Role } from "../graph/role";
import type { Complexity } from "../graph/types";
import type { Lot } from "./layout";

export interface BuildingPart {
  buildingId: string;
  /** Centre of the box on the ground plane. */
  cx: number;
  cz: number;
  w: number;
  d: number;
  /** Height of the box's base above the ground. */
  y: number;
  h: number;
}

/** Tiers as [share of height, share of footprint side], bottom to top. */
const TIERS: Record<Complexity, Array<[number, number]>> = {
  simple: [[1, 1]],
  moderate: [
    [0.62, 1],
    [0.38, 0.72],
  ],
  complex: [
    [0.46, 1],
    [0.32, 0.74],
    [0.22, 0.48],
  ],
};

/** Below these sizes a stepped tower would be unreadable, so it stays a box. */
const MIN_TIERED_HEIGHT = 30;
const MIN_TIERED_SIDE = 12;
/** Below this footprint a role shape would be a clutter of slivers. */
const MIN_SHAPED_SIDE = 7;

/** A box as shares of the lot: [x0, z0, x1, z1, base, top]. The low-z side faces the street. */
type Box = [number, number, number, number, number, number];

const SHAPES: Partial<Record<Role, Box[]>> = {
  // A spire on a wide base.
  entry: [
    [0, 0, 1, 1, 0, 0.25],
    [0.28, 0.28, 0.72, 0.72, 0.25, 1],
  ],
  // Shapes made of separate pieces stand on one slab covering the whole lot,
  // with the same neon rim as any roof, so they read as one building and not
  // as several. Pieces of one building are the same height: only the
  // building's height carries meaning.
  // A gate: two pillars and a low link between them.
  api: [
    [0, 0, 1, 1, 0, 0.07],
    [0.03, 0.03, 0.3, 0.97, 0.07, 1],
    [0.7, 0.03, 0.97, 0.97, 0.07, 1],
    [0.3, 0.18, 0.7, 0.82, 0.07, 0.38],
  ],
  // Four storage tanks on a slab.
  data: [
    [0, 0, 1, 1, 0, 0.1],
    [0.04, 0.04, 0.485, 0.485, 0.1, 1],
    [0.515, 0.04, 0.96, 0.485, 0.1, 1],
    [0.04, 0.515, 0.485, 0.96, 0.1, 1],
    [0.515, 0.515, 0.96, 0.96, 0.1, 1],
  ],
  // A core inside scaffolding posts.
  test: [
    [0, 0, 1, 1, 0, 0.07],
    [0.2, 0.2, 0.8, 0.8, 0.07, 1],
    [0.03, 0.03, 0.14, 0.14, 0.07, 1],
    [0.86, 0.03, 0.97, 0.14, 0.07, 1],
    [0.03, 0.86, 0.14, 0.97, 0.07, 1],
    [0.86, 0.86, 0.97, 0.97, 0.07, 1],
  ],
  // A stepped library.
  docs: [
    [0, 0, 1, 1, 0, 0.4],
    [0.12, 0.12, 0.88, 0.88, 0.4, 0.72],
    [0.26, 0.26, 0.74, 0.74, 0.72, 1],
  ],
  // A bunker with a hatch.
  config: [
    [0, 0, 1, 1, 0, 0.72],
    [0.3, 0.3, 0.7, 0.7, 0.72, 1],
  ],
  // A plant: a hall and two chimneys.
  infra: [
    [0, 0, 1, 1, 0, 0.45],
    [0.1, 0.1, 0.32, 0.32, 0.45, 1],
    [0.66, 0.58, 0.88, 0.8, 0.45, 0.82],
  ],
};

export function buildingParts(lot: Lot, complexity: Complexity, role: Role = "code"): BuildingPart[] {
  const side = Math.min(lot.w, lot.d);
  const shape = side >= MIN_SHAPED_SIDE ? SHAPES[role] : undefined;
  if (shape) {
    return shape.map(([x0, z0, x1, z1, base, top]) => ({
      buildingId: lot.buildingId,
      cx: lot.x + (lot.w * (x0 + x1)) / 2,
      cz: lot.z + (lot.d * (z0 + z1)) / 2,
      w: lot.w * (x1 - x0),
      d: lot.d * (z1 - z0),
      y: lot.h * base,
      h: lot.h * (top - base),
    }));
  }
  const tiered = lot.h >= MIN_TIERED_HEIGHT && side >= MIN_TIERED_SIDE;
  const tiers = tiered ? TIERS[complexity] : TIERS.simple;
  const cx = lot.x + lot.w / 2;
  const cz = lot.z + lot.d / 2;
  const parts: BuildingPart[] = [];
  let y = 0;
  for (const [heightShare, sideShare] of tiers) {
    const h = lot.h * heightShare;
    parts.push({ buildingId: lot.buildingId, cx, cz, w: lot.w * sideShare, d: lot.d * sideShare, y, h });
    y += h;
  }
  return parts;
}

/** The centre of a building's highest roof: where a flight or a ride onto the roof sets down. */
export function roofTop(lot: Lot, complexity: Complexity, role: Role = "code"): { x: number; y: number; z: number } {
  const top = buildingParts(lot, complexity, role).reduce((a, b) => (b.y + b.h > a.y + a.h ? b : a));
  return { x: top.cx, y: top.y + top.h, z: top.cz };
}
