// Turns a lot into the stacked boxes that make up its building. Complexity
// decides the form: simple files are plain boxes, complex ones are stepped
// towers. Pure functions, no rendering.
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

export function buildingParts(lot: Lot, complexity: Complexity): BuildingPart[] {
  const tiered = lot.h >= MIN_TIERED_HEIGHT && Math.min(lot.w, lot.d) >= MIN_TIERED_SIDE;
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
