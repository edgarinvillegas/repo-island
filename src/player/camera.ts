// Camera maths. One number, the distance to the player, is the zoom level:
// close in it is a third-person camera, farther out it tilts down into a
// bird's-eye view, and at the limit it is a top-down satellite map of the
// island. Pure functions; PlayerRig.tsx applies them.
import type { Rect } from "../world/layout";

export interface ViewLimits {
  minDistance: number;
  maxDistance: number;
  bounds: Rect;
}

export const CAMERA = {
  /** Field of view at street level, degrees. Wide, for a sense of speed. */
  fovNear: 55,
  /** Field of view at satellite height. Narrow, so towers do not lean outwards. */
  fovFar: 24,
  minDistance: 3.5,
  /** Default third-person distance. */
  streetDistance: 9,
  defaultPitch: 0.2,
  /** Lowest camera angle: below the player, looking up at the towers. */
  minPitch: -0.6,
  maxPitch: 1.35,
  /** Just short of vertical so the camera keeps a stable "up". */
  maxElevation: Math.PI / 2 - 0.02,
  /** Height of the look-at point above the player's feet. */
  head: 1.5,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Distance at which a w x d ground rectangle fills the view from straight above. */
export function fitDistance(w: number, d: number, fovDeg: number, aspect: number): number {
  const halfV = Math.tan((fovDeg * Math.PI) / 360);
  return Math.max(d / (2 * halfV), w / (2 * halfV * Math.max(aspect, 0.1)));
}

/** Ground kept visible around the city at the farthest zoom (shoreline, ocean). */
const FIT_MARGIN = 90;

export function viewLimits(bounds: Rect, aspect: number): ViewLimits {
  const fit = fitDistance(bounds.w + FIT_MARGIN, bounds.d + FIT_MARGIN, CAMERA.fovFar, aspect);
  return { minDistance: CAMERA.minDistance, maxDistance: Math.max(fit * 1.08, 200), bounds };
}

/** 0 at the closest zoom, 1 at the farthest, on a log scale. */
export function zoomLevel(distance: number, limits: ViewLimits): number {
  const t = Math.log(distance / limits.minDistance) / Math.log(limits.maxDistance / limits.minDistance);
  return clamp(t, 0, 1);
}

/** Inverse of `zoomLevel`. */
export function distanceAt(level: number, limits: ViewLimits): number {
  return limits.minDistance * Math.pow(limits.maxDistance / limits.minDistance, clamp(level, 0, 1));
}

/** 0 while the view is a third-person camera, 1 once it is a map. */
export const mapBlend = (level: number) => smoothstep(0.52, 0.8, level);

export const fovFor = (level: number) => mix(CAMERA.fovNear, CAMERA.fovFar, smoothstep(0.45, 1, level));

/** Camera angle above the horizon: the player's own pitch up close, vertical far out. */
export const elevationFor = (pitch: number, level: number) =>
  mix(pitch, CAMERA.maxElevation, smoothstep(0.3, 0.9, level));

/**
 * The zoom that altitude forces: none among the buildings, then pulling back
 * as the player climbs above the skyline, reaching the satellite view at the
 * flight ceiling.
 */
export function altitudeDistance(
  altitude: number,
  skyline: number,
  ceiling: number,
  limits: ViewLimits,
): number {
  const start = skyline + 15;
  const u = clamp((altitude - start) / Math.max(1, ceiling - start), 0, 1);
  return limits.minDistance * Math.pow(limits.maxDistance / limits.minDistance, u);
}

export interface ViewState {
  /** Player's feet. */
  px: number;
  py: number;
  pz: number;
  distance: number;
  /** Rotation around the vertical axis; the camera looks along (-sin, -cos). */
  yaw: number;
  pitch: number;
  /** Map-view offset of the look-at point from the player, metres. */
  panX: number;
  panZ: number;
}

export interface ViewPose {
  target: [number, number, number];
  /** Unit vector from the target to the camera. */
  direction: [number, number, number];
  fov: number;
  elevation: number;
  level: number;
  map: number;
}

export function viewPose(state: ViewState, limits: ViewLimits): ViewPose {
  const level = zoomLevel(state.distance, limits);
  const map = mapBlend(level);
  const elevation = elevationFor(state.pitch, level);
  const b = limits.bounds;
  // At full zoom the view centres on the island, whatever corner the player is in.
  const centre = smoothstep(0.86, 1, level);
  const baseX = mix(state.px, b.x + b.w / 2, centre);
  const baseZ = mix(state.pz, b.z + b.d / 2, centre);
  // The map can be dragged away from the player, but not off the island.
  const x = baseX + (clamp(baseX + state.panX, b.x, b.x + b.w) - baseX) * map;
  const z = baseZ + (clamp(baseZ + state.panZ, b.z, b.z + b.d) - baseZ) * map;
  const y = mix(state.py + CAMERA.head, 0, smoothstep(0.6, 0.95, level));
  const flat = Math.cos(elevation);
  return {
    target: [x, y, z],
    direction: [Math.sin(state.yaw) * flat, Math.sin(elevation), Math.cos(state.yaw) * flat],
    fov: fovFor(level),
    elevation,
    level,
    map,
  };
}

/**
 * Ground movement that matches dragging the map by (dx, dy) screen pixels.
 * `right` is +x on screen, `down` is +y.
 */
export function panByPixels(
  dx: number,
  dy: number,
  viewportHeight: number,
  distance: number,
  yaw: number,
  fovDeg: number,
  elevation: number,
): { x: number; z: number } {
  const perPixel = (2 * distance * Math.tan((fovDeg * Math.PI) / 360)) / viewportHeight;
  const right = -dx * perPixel;
  // The ground is foreshortened along the view direction when tilted.
  const forward = (dy * perPixel) / Math.max(Math.sin(elevation), 0.3);
  return {
    x: Math.cos(yaw) * right - Math.sin(yaw) * forward,
    z: -Math.sin(yaw) * right - Math.cos(yaw) * forward,
  };
}

/** Turns keyboard axes (right, forward) into a world direction for a camera yaw. */
export function moveDirection(right: number, forward: number, yaw: number): { x: number; z: number } {
  return {
    x: right * Math.cos(yaw) - forward * Math.sin(yaw),
    z: -right * Math.sin(yaw) - forward * Math.cos(yaw),
  };
}

/** Camera yaw that looks from one ground point towards another. */
export const yawToward = (fromX: number, fromZ: number, toX: number, toZ: number) =>
  Math.atan2(fromX - toX, fromZ - toZ);
