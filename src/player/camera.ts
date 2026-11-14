// Camera maths for the view from above. Distance is the zoom level: far out
// the camera looks straight down (satellite), closer in it tilts into a
// bird's-eye view. Pure functions; CameraRig.tsx applies them.
import type { Rect } from "../world/layout";

export interface RigState {
  /** Ground point the camera looks at. */
  x: number;
  z: number;
  /** Distance from that point to the camera. */
  distance: number;
  /** Rotation around the vertical axis, radians. */
  yaw: number;
}

export interface RigLimits {
  minDistance: number;
  maxDistance: number;
  bounds: Rect;
}

export const CAMERA = {
  fov: 45,
  minDistance: 60,
  /** Angle above the ground at the closest zoom, radians. */
  minElevation: 0.56,
  /** Just short of vertical so the camera keeps a stable "up". */
  maxElevation: Math.PI / 2 - 0.02,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** 0 at the closest zoom, 1 at the farthest, on a log scale. */
export function zoomLevel(distance: number, limits: RigLimits): number {
  if (limits.maxDistance <= limits.minDistance) return 1;
  const t = Math.log(distance / limits.minDistance) / Math.log(limits.maxDistance / limits.minDistance);
  return clamp(t, 0, 1);
}

/** Angle of the camera above the ground for a zoom distance. */
export function elevationFor(distance: number, limits: RigLimits): number {
  const t = smoothstep(0.3, 0.95, zoomLevel(distance, limits));
  return CAMERA.minElevation + (CAMERA.maxElevation - CAMERA.minElevation) * t;
}

export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
  elevation: number;
}

export function cameraPose(state: RigState, limits: RigLimits): CameraPose {
  const elevation = elevationFor(state.distance, limits);
  const flat = Math.cos(elevation) * state.distance;
  return {
    position: [
      state.x + Math.sin(state.yaw) * flat,
      Math.sin(elevation) * state.distance,
      state.z + Math.cos(state.yaw) * flat,
    ],
    target: [state.x, 0, state.z],
    elevation,
  };
}

/** Distance at which a w x d ground rectangle fills the view from straight above. */
export function fitDistance(w: number, d: number, fovDeg: number, aspect: number): number {
  const halfV = Math.tan((fovDeg * Math.PI) / 360);
  return Math.max(d / (2 * halfV), w / (2 * halfV * Math.max(aspect, 0.1)));
}

/** Ground kept visible around the city at the farthest zoom (shoreline, ocean). */
const FIT_MARGIN = 90;

export function rigLimits(bounds: Rect, aspect: number): RigLimits {
  const fit = fitDistance(bounds.w + FIT_MARGIN, bounds.d + FIT_MARGIN, CAMERA.fov, aspect);
  const maxDistance = Math.max(fit * 1.1, CAMERA.minDistance * 2);
  return { minDistance: CAMERA.minDistance, maxDistance, bounds };
}

/** Keeps the zoom in range and the look-at point over the island. */
export function clampRig(state: RigState, limits: RigLimits): RigState {
  const b = limits.bounds;
  return {
    x: clamp(state.x, b.x, b.x + b.w),
    z: clamp(state.z, b.z, b.z + b.d),
    distance: clamp(state.distance, limits.minDistance, limits.maxDistance),
    yaw: state.yaw,
  };
}

/**
 * Moves the look-at point as if the ground were dragged by (dx, dy) screen
 * pixels. `right` is +x on screen, `down` is +y.
 */
export function panByPixels(
  state: RigState,
  dx: number,
  dy: number,
  viewportHeight: number,
  limits: RigLimits,
): RigState {
  const perPixel = (2 * state.distance * Math.tan((CAMERA.fov * Math.PI) / 360)) / viewportHeight;
  const elevation = elevationFor(state.distance, limits);
  const right = -dx * perPixel;
  // The ground is foreshortened along the view direction when tilted.
  const forward = (dy * perPixel) / Math.max(Math.sin(elevation), 0.3);
  return {
    ...state,
    x: state.x + Math.cos(state.yaw) * right - Math.sin(state.yaw) * forward,
    z: state.z - Math.sin(state.yaw) * right - Math.cos(state.yaw) * forward,
  };
}
