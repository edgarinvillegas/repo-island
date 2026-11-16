// Character movement and collisions. Buildings are axis-aligned columns, so
// the player is moved one axis at a time and pushed out of anything it hits.
// Pure functions; PlayerRig.tsx feeds them input and applies the result.
import type { Complexity } from "../graph/types";
import type { Role } from "../graph/role";
import { buildingParts } from "../world/buildings";
import type { InteriorPlan } from "../world/interiorPlan";
import { LAYOUT, type Rect, type WorldLayout } from "../world/layout";
import type { Point3 } from "../world/streamNet";

export type { Point3 };

/** A solid box standing on the ground, from y = 0 up to `top`. */
export interface Column {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  top: number;
  buildingId: string;
}

export interface Colliders {
  columns: Column[];
  /** Spatial grid: cell key to indices into `columns`. */
  cells: Map<number, number[]>;
  /** Walkable ground: the island. */
  bounds: Rect;
  /** Height of the tallest building. */
  skyline: number;
  /** Highest altitude the player can reach. */
  ceiling: number;
}

const CELL = 48;
const cellKey = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);

/** Puts columns into the spatial grid. */
export function makeColliders(columns: Column[], bounds: Rect, skyline: number, ceiling: number): Colliders {
  const cells = new Map<number, number[]>();
  columns.forEach((column, index) => {
    for (let ix = Math.floor(column.minX / CELL); ix <= Math.floor(column.maxX / CELL); ix++) {
      for (let iz = Math.floor(column.minZ / CELL); iz <= Math.floor(column.maxZ / CELL); iz++) {
        const key = cellKey(ix, iz);
        const list = cells.get(key);
        if (list) list.push(index);
        else cells.set(key, [index]);
      }
    }
  });
  return { columns, cells, bounds, skyline, ceiling };
}

export function buildColliders(
  layout: WorldLayout,
  shapeOf: (buildingId: string) => { complexity: Complexity; role?: Role },
): Colliders {
  const columns: Column[] = [];
  for (const lot of layout.lots.values()) {
    const shape = shapeOf(lot.buildingId);
    for (const part of buildingParts(lot, shape.complexity, shape.role)) {
      // Upper parts sit on wider ones, so every part can reach the ground.
      columns.push({
        minX: part.cx - part.w / 2,
        maxX: part.cx + part.w / 2,
        minZ: part.cz - part.d / 2,
        maxZ: part.cz + part.d / 2,
        top: part.y + part.h,
        buildingId: part.buildingId,
      });
    }
  }
  const b = layout.bounds;
  const edge = LAYOUT.avenue;
  const span = Math.max(b.w, b.d);
  const skyline = layout.maxHeight;
  return makeColliders(
    columns,
    { x: b.x - edge, z: b.z - edge, w: b.w + 2 * edge, d: b.d + 2 * edge },
    skyline,
    skyline + 15 + Math.min(600, Math.max(120, span * 0.45)),
  );
}

/**
 * Collisions for the inside of a building. `buildingId` of a column holds the
 * terminal's node id, or nothing for floors and walls. The skyline equals the
 * ceiling, so flying up indoors never pulls the camera back.
 */
export function interiorColliders(plan: InteriorPlan): Colliders {
  const columns: Column[] = plan.boxes.map((box) => ({
    minX: box.minX,
    maxX: box.maxX,
    minZ: box.minZ,
    maxZ: box.maxZ,
    top: box.top,
    buildingId: box.id,
  }));
  const ceiling = plan.height - 2.4;
  // The walkable area stops short of the walls, so the player never overlaps one.
  const m = MOVE.radius + 0.05;
  const r = plan.rect;
  return makeColliders(columns, { x: r.x + m, z: r.z + m, w: r.w - 2 * m, d: r.d - 2 * m }, ceiling, ceiling);
}

/** Calls `visit` for every column overlapping the rectangle (some may repeat). */
function eachColumn(
  c: Colliders,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  visit: (column: Column) => void,
): void {
  for (let ix = Math.floor(minX / CELL); ix <= Math.floor(maxX / CELL); ix++) {
    for (let iz = Math.floor(minZ / CELL); iz <= Math.floor(maxZ / CELL); iz++) {
      const list = c.cells.get(cellKey(ix, iz));
      if (!list) continue;
      for (const index of list) {
        const col = c.columns[index];
        if (col.minX < maxX && col.maxX > minX && col.minZ < maxZ && col.maxZ > minZ) visit(col);
      }
    }
  }
}

/**
 * Height of the surface under a footprint of half-size `r`: the highest roof
 * not above `maxTop`, or 0 for the street.
 */
export function groundAt(c: Colliders, x: number, z: number, r: number, maxTop = Infinity): number {
  let ground = 0;
  eachColumn(c, x - r, x + r, z - r, z + r, (col) => {
    if (col.top <= maxTop && col.top > ground) ground = col.top;
  });
  return ground;
}

export interface Nearby {
  /** Buildings within range, each once. */
  ids: string[];
  closest: string | null;
  /** Horizontal distance to the closest one's footprint; 0 on or over its roof. */
  distance: number;
}

/**
 * Buildings the point is close to: within `range` of the footprint and not
 * more than `range` above the roof, so flying high overhead does not count.
 */
export function buildingsNear(c: Colliders, x: number, y: number, z: number, range: number): Nearby {
  const found = new Map<string, number>();
  eachColumn(c, x - range, x + range, z - range, z + range, (col) => {
    if (y > col.top + range) return;
    const dx = Math.max(col.minX - x, 0, x - col.maxX);
    const dz = Math.max(col.minZ - z, 0, z - col.maxZ);
    const distance = Math.hypot(dx, dz);
    if (distance > range) return;
    const known = found.get(col.buildingId);
    if (known === undefined || distance < known) found.set(col.buildingId, distance);
  });
  let closest: string | null = null;
  let best = Infinity;
  for (const [id, distance] of found) {
    if (distance < best || (distance === best && closest !== null && id < closest)) {
      best = distance;
      closest = id;
    }
  }
  return { ids: [...found.keys()], closest, distance: best };
}

export interface RayHit {
  distance: number;
  buildingId: string;
}

/** First building hit by a ray. `dir` must be normalised. */
export function raycast(
  c: Colliders,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDistance: number,
): RayHit | null {
  let best = maxDistance;
  let hit: string | null = null;
  const ix = 1 / dx;
  const iy = 1 / dy;
  const iz = 1 / dz;
  for (const col of c.columns) {
    const x1 = (col.minX - ox) * ix;
    const x2 = (col.maxX - ox) * ix;
    let near = Math.min(x1, x2);
    let far = Math.max(x1, x2);
    const y1 = (0 - oy) * iy;
    const y2 = (col.top - oy) * iy;
    near = Math.max(near, Math.min(y1, y2));
    far = Math.min(far, Math.max(y1, y2));
    const z1 = (col.minZ - oz) * iz;
    const z2 = (col.maxZ - oz) * iz;
    near = Math.max(near, Math.min(z1, z2));
    far = Math.min(far, Math.max(z1, z2));
    // near < 0 means the ray starts inside the box: ignored.
    if (near <= far && near >= 0 && near < best) {
      best = near;
      hit = col.buildingId;
    }
  }
  return hit === null ? null : { distance: best, buildingId: hit };
}

export type MoveMode = "ground" | "air" | "jet" | "glide" | "dive" | "travel" | "ride";

export interface PlayerState {
  /** Position of the feet. */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  mode: MoveMode;
  /** Direction the character faces: forward is (sin, cos) of this angle. */
  facing: number;
  /** Height above the surface below. */
  above: number;
  airTime: number;
  jumps: number;
  coyote: number;
  jumpBuffer: number;
  jumpHeld: boolean;
  holdTime: number;
}

export interface PlayerInput {
  /** Wanted direction on the ground plane, world space, length 0..1. */
  moveX: number;
  moveZ: number;
  /** Full speed on the ground. Off: a walk. */
  sprint: boolean;
  /** Faster jetpack and glider. When left out, `sprint` decides. */
  boost?: boolean;
  /** Jump key held: tap to jump, tap again to double jump, hold for the jetpack. */
  jump: boolean;
  /** Drop fast instead of gliding. */
  dive: boolean;
}

export const MOVE = {
  /** Half-size of the player's square footprint. */
  radius: 0.45,
  height: 1.8,
  run: 9,
  sprint: 30,
  /** Shift while flying multiplies jetpack and glider speed by this. */
  flightBoost: 2,
  groundAccel: 80,
  airAccel: 28,
  gravity: 34,
  jump: 12.5,
  maxJumps: 2,
  /** Grace period to still jump after walking off an edge. */
  coyote: 0.1,
  /** A jump pressed this long before landing still counts. */
  jumpBuffer: 0.12,
  /** Holding jump this long in the air starts the jetpack. */
  jetDelay: 0.2,
  jetAccel: 60,
  jetSpeed: 18,
  glideDelay: 0.45,
  /** The glider only opens this high up, so a double jump stays a jump. */
  glideHeight: 5,
  glideFall: 5,
  glideSpeed: 26,
  diveSpeed: 70,
  /** Ledges up to this height are stepped onto instead of blocking. */
  step: 0.5,
};

export function spawnPlayer(c: Colliders, x: number, z: number, facing = 0): PlayerState {
  return {
    x,
    y: groundAt(c, x, z, MOVE.radius),
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: true,
    mode: "ground",
    facing,
    above: 0,
    airTime: 0,
    jumps: 0,
    coyote: 0,
    jumpBuffer: 0,
    jumpHeld: false,
    holdTime: 0,
  };
}

/** Flight gets faster with altitude, so crossing the island from high up is quick. */
export const flightScale = (altitude: number) => 1 + Math.max(0, altitude - 30) / 100;

/** Jetpack climb rate: steady among the towers, accelerating above the skyline. */
export const climbSpeed = (altitude: number, skyline: number) =>
  22 + 0.25 * altitude + 0.6 * Math.max(0, altitude - skyline);

const approach = (value: number, target: number, step: number) =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

const EPS = 1e-4;

/** Moves along one horizontal axis and stops at walls. */
function moveAxis(p: PlayerState, c: Colliders, axis: "x" | "z", delta: number): void {
  const r = MOVE.radius;
  const before = p[axis];
  let after = before + delta;
  const minX = axis === "x" ? Math.min(before, after) - r : p.x - r;
  const maxX = axis === "x" ? Math.max(before, after) + r : p.x + r;
  const minZ = axis === "z" ? Math.min(before, after) - r : p.z - r;
  const maxZ = axis === "z" ? Math.max(before, after) + r : p.z + r;
  let blocked = false;
  eachColumn(c, minX, maxX, minZ, maxZ, (col) => {
    if (col.top <= p.y + MOVE.step) return;
    const lo = axis === "x" ? col.minX : col.minZ;
    const hi = axis === "x" ? col.maxX : col.maxZ;
    if (before + r <= lo + EPS) {
      if (after + r > lo) {
        after = lo - r - EPS;
        blocked = true;
      }
    } else if (before - r >= hi - EPS) {
      if (after - r < hi) {
        after = hi + r + EPS;
        blocked = true;
      }
    } else {
      // Already inside (after a teleport): pop up onto the roof.
      p.y = Math.max(p.y, col.top);
      p.vy = Math.max(p.vy, 0);
    }
  });
  p[axis] = after;
  if (blocked) {
    if (axis === "x") p.vx = 0;
    else p.vz = 0;
  }
}

/** Advances the player by `dt` seconds. Mutates and returns `p`. */
export function stepPlayer(p: PlayerState, input: PlayerInput, dt: number, c: Colliders): PlayerState {
  dt = Math.min(dt, 0.05);
  const r = MOVE.radius;

  // Timers.
  const pressed = input.jump && !p.jumpHeld;
  p.jumpHeld = input.jump;
  p.jumpBuffer = pressed ? MOVE.jumpBuffer : Math.max(0, p.jumpBuffer - dt);
  p.holdTime = input.jump ? p.holdTime + dt : 0;
  if (p.grounded) {
    p.coyote = MOVE.coyote;
    p.jumps = 0;
    p.airTime = 0;
  } else {
    p.coyote = Math.max(0, p.coyote - dt);
    p.airTime += dt;
  }

  // Jump and double jump.
  if (p.jumpBuffer > 0) {
    if (p.grounded || p.coyote > 0) {
      p.vy = MOVE.jump;
      p.jumps = 1;
      p.grounded = false;
      p.coyote = 0;
      p.jumpBuffer = 0;
    } else if (p.jumps < MOVE.maxJumps) {
      p.vy = MOVE.jump;
      // Falling off a ledge uses up the first jump.
      p.jumps = Math.max(p.jumps, 1) + 1;
      p.jumpBuffer = 0;
    }
  }

  const scale = flightScale(p.y);
  p.above = p.y - groundAt(c, p.x, p.z, r, p.y + MOVE.step);

  let mode: MoveMode;
  if (p.grounded) mode = "ground";
  else if (input.dive) mode = "dive";
  else if (input.jump && p.holdTime > MOVE.jetDelay) mode = "jet";
  else if (p.vy <= 0 && (p.mode === "glide" ? p.above > 0.5 : p.airTime > MOVE.glideDelay && p.above > MOVE.glideHeight))
    mode = "glide";
  else mode = "air";
  p.mode = mode;

  // Vertical velocity.
  if (mode === "ground") {
    // A small push down keeps the ground check honest when walking off a roof.
    p.vy = -2;
  } else if (mode === "jet") {
    p.vy = approach(p.vy, climbSpeed(p.y, c.skyline), MOVE.jetAccel * dt);
  } else if (mode === "glide") {
    // Near the flight ceiling the glider holds its height, so the satellite
    // view stays put while the player picks where to dive.
    const band = Math.max(1, (c.ceiling - c.skyline) * 0.15);
    const sink = Math.min(1, Math.max(0, (c.ceiling - p.y) / band));
    const fall = -MOVE.glideFall * Math.sqrt(scale) * sink;
    p.vy = p.vy < fall ? approach(p.vy, fall, 60 * dt) : p.vy - MOVE.gravity * 0.3 * dt;
  } else if (mode === "dive") {
    p.vy = Math.max(-MOVE.diveSpeed * scale, p.vy - MOVE.gravity * 1.6 * dt);
  } else {
    // Cutting the jetpack sheds its climb speed quickly instead of coasting upwards.
    if (p.vy > MOVE.jump) p.vy = approach(p.vy, MOVE.jump, 140 * dt);
    p.vy = Math.max(-60, p.vy - MOVE.gravity * dt);
  }

  // Horizontal velocity.
  let mx = input.moveX;
  let mz = input.moveZ;
  const length = Math.hypot(mx, mz);
  if (length > 1) {
    mx /= length;
    mz /= length;
  }
  const boost = (input.boost ?? input.sprint) ? MOVE.flightBoost : 1;
  let speed: number;
  let accel: number;
  if (mode === "ground") {
    speed = input.sprint ? MOVE.sprint : MOVE.run;
    accel = MOVE.groundAccel;
  } else if (mode === "jet") {
    speed = MOVE.jetSpeed * scale * boost;
    accel = 40 * scale;
  } else if (mode === "glide") {
    speed = MOVE.glideSpeed * scale * boost;
    accel = 30 * scale;
  } else if (mode === "dive") {
    speed = 12 * scale;
    accel = 20 * scale;
  } else {
    speed = input.sprint ? MOVE.sprint : MOVE.run;
    accel = MOVE.airAccel;
  }
  // In the air, letting go of the keys keeps most of the momentum.
  if (length < 0.01 && mode !== "ground") accel *= 0.35;
  const tx = mx * speed;
  const tz = mz * speed;
  const gap = Math.hypot(tx - p.vx, tz - p.vz);
  if (gap > 0) {
    const k = Math.min(1, (accel * dt) / gap);
    p.vx += (tx - p.vx) * k;
    p.vz += (tz - p.vz) * k;
  }

  if (length > 0.01 && Math.hypot(p.vx, p.vz) > 0.5) {
    const want = Math.atan2(p.vx, p.vz);
    const diff = Math.atan2(Math.sin(want - p.facing), Math.cos(want - p.facing));
    p.facing += diff * (1 - Math.exp(-dt * 14));
  }

  // Move in small steps so nothing is tunnelled through at flight speed.
  const travel = Math.hypot(p.vx, p.vy, p.vz) * dt;
  const steps = Math.min(32, Math.max(1, Math.ceil(travel / 0.4)));
  const h = dt / steps;
  let landed = false;
  for (let i = 0; i < steps; i++) {
    if (p.vx !== 0) moveAxis(p, c, "x", p.vx * h);
    if (p.vz !== 0) moveAxis(p, c, "z", p.vz * h);
    const ground = groundAt(c, p.x, p.z, r, p.y + MOVE.step);
    const next = p.y + p.vy * h;
    if (p.vy <= 0 && next <= ground) {
      p.y = ground;
      p.vy = 0;
      landed = true;
    } else {
      p.y = next;
      landed = false;
    }
  }
  p.grounded = landed;

  // World limits: the island's shore and the flight ceiling.
  const b = c.bounds;
  p.x = Math.min(b.x + b.w, Math.max(b.x, p.x));
  p.z = Math.min(b.z + b.d, Math.max(b.z, p.z));
  if (p.y > c.ceiling) {
    p.y = c.ceiling;
    p.vy = Math.min(p.vy, 0);
  }
  p.above = p.y - groundAt(c, p.x, p.z, r, p.y + MOVE.step);
  if (p.grounded) p.mode = "ground";
  return p;
}

/** Seconds a scripted flight between two points takes. */
export function travelDuration(from: Point3, to: Point3): number {
  const distance = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  return Math.min(2.8, Math.max(1.1, 0.9 + distance / 500));
}

/**
 * Point on a scripted flight (dive, teleport), `s` from 0 to 1. Eases in and
 * out; flights that start low hop over the rooftops in an arc.
 */
export function travelPoint(from: Point3, to: Point3, s: number, clearance = 0): Point3 {
  const t = Math.min(1, Math.max(0, s));
  const e = t * t * t * (t * (t * 6 - 15) + 10);
  const flat = Math.hypot(to.x - from.x, to.z - from.z);
  const arc = Math.max(0, Math.min(flat * 0.35, clearance + 30) - Math.max(0, from.y - to.y) * 0.5);
  return {
    x: from.x + (to.x - from.x) * e,
    y: from.y + (to.y - from.y) * e + Math.sin(Math.PI * e) * arc,
    z: from.z + (to.z - from.z) * e,
  };
}
