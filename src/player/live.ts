// Per-frame player and camera values, written by the player rig and read by
// the character model, the radar and the labels without going through React.
import type { MoveMode } from "./physics";

export const live = {
  x: 0,
  y: 0,
  z: 0,
  speed: 0,
  verticalSpeed: 0,
  facing: 0,
  above: 0,
  mode: "ground" as MoveMode,
  /** Camera yaw: the view looks along (-sin, -cos). */
  yaw: 0,
  /** Camera distance from its look-at point. */
  distance: 10,
  /** Zoom level 0..1 and how map-like the view is, 0..1. */
  level: 0,
  map: 0,
};
