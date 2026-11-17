// The cars and birds of the sunny look, as numbers. Pure and seeded by
// position. A car drives round a block (or round a district, on the avenue)
// with the kerb on its right, so the two sides of a street run opposite ways.
// They are scenery: nothing stops for them and they stop for nothing.
import { LAYOUT, type WorldLayout } from "../layout";

export interface CarLoop {
  /** Centre and half size of the rectangle the car drives round. */
  cx: number;
  cz: number;
  hw: number;
  hd: number;
  /** Where on the loop the car starts, 0..1. */
  phase: number;
  /** Metres per second. */
  speed: number;
  /** 0..1, picks the paint. */
  paint: number;
}

export interface Flock {
  x: number;
  z: number;
  /** Radius of the circle the flock flies, and its height. */
  radius: number;
  height: number;
  phase: number;
  birds: number;
}

/** The middle of the lane next to the kerb, and of the avenue's inner lane, from the edge of the block or district. */
export const LANE = { street: LAYOUT.street / 4, avenue: LAYOUT.street / 2 + (LAYOUT.avenue - LAYOUT.street) / 4 + 1 };
const MAX_CARS = 420;

function chance(x: number, z: number, salt: number): number {
  let h = Math.imul(Math.round(x * 8) | 0, 374761393) ^ Math.imul(Math.round(z * 8) | 0, 668265263) ^ Math.imul(salt, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function planTraffic(layout: WorldLayout): { cars: CarLoop[]; flocks: Flock[] } {
  const cars: CarLoop[] = [];
  const loop = (x: number, z: number, w: number, d: number, out: number, every: number, speed: number, salt: number) => {
    const hw = w / 2 + out;
    const hd = d / 2 + out;
    const perimeter = 4 * (hw + hd);
    const count = Math.floor(perimeter / every + chance(x, z, salt));
    const start = chance(x, z, salt + 1);
    for (let i = 0; i < count; i++) {
      // Evenly spread with a little slack, all at one speed: cars of one loop never meet.
      const jitter = (chance(x + i, z, salt + 2) - 0.5) * 0.35;
      cars.push({ cx: x + w / 2, cz: z + d / 2, hw, hd, phase: (((start + (i + jitter) / count) % 1) + 1) % 1, speed, paint: chance(x + i, z - i, salt + 3) });
    }
  };
  for (const district of layout.districts) {
    const r = district.rect;
    loop(r.x, r.z, r.w, r.d, LANE.avenue, 70, 13, 21);
    for (const block of district.blocks) {
      const b = block.rect;
      loop(b.x, b.z, b.w, b.d, LANE.street, 95, 7 + 3 * chance(b.x, b.z, 30), 31);
    }
  }
  // A big world keeps the same number of cars, thinned evenly.
  const kept = cars.length > MAX_CARS ? cars.filter((_, i) => Math.floor((i * MAX_CARS) / cars.length) !== Math.floor(((i - 1) * MAX_CARS) / cars.length)) : cars;

  const b = layout.bounds;
  const span = Math.max(b.w, b.d);
  const flocks: Flock[] = [0, 1, 2].map((i) => ({
    x: b.x + b.w * (0.25 + 0.25 * i),
    z: b.z + b.d * (0.3 + 0.2 * ((i * 2) % 3)),
    radius: span * (0.12 + 0.07 * i),
    height: Math.min(layout.maxHeight * 0.6, 70) + 22 * i,
    phase: i * 2.1,
    birds: 9 + i * 3,
  }));
  return { cars: kept, flocks };
}
