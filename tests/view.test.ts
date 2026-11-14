import { describe, expect, it } from "vitest";
import { parseGraph } from "../src/graph/load";
import { buildModel } from "../src/graph/model";
import {
  CAMERA,
  cameraPose,
  clampRig,
  elevationFor,
  fitDistance,
  panByPixels,
  rigLimits,
} from "../src/player/camera";
import { buildingParts } from "../src/world/buildings";
import { layoutWorld, type Lot } from "../src/world/layout";
import { codebaseGraph } from "./fixtures";

const lot = (over: Partial<Lot> = {}): Lot => ({
  buildingId: "b",
  districtId: "d",
  blockId: "k",
  x: 10,
  z: 20,
  w: 20,
  d: 16,
  h: 100,
  landmark: false,
  seed: 0.5,
  ...over,
});

describe("buildingParts", () => {
  it("stacks tiers that add up to the lot height and stay inside the lot", () => {
    for (const complexity of ["simple", "moderate", "complex"] as const) {
      const parts = buildingParts(lot(), complexity);
      expect(parts.reduce((sum, p) => sum + p.h, 0)).toBeCloseTo(100);
      let y = 0;
      for (const part of parts) {
        expect(part.y).toBeCloseTo(y);
        y += part.h;
        expect(part.cx - part.w / 2).toBeGreaterThanOrEqual(10);
        expect(part.cx + part.w / 2).toBeLessThanOrEqual(30);
        expect(part.cz - part.d / 2).toBeGreaterThanOrEqual(20);
        expect(part.cz + part.d / 2).toBeLessThanOrEqual(36);
      }
    }
  });

  it("gives more complex buildings more tiers", () => {
    expect(buildingParts(lot(), "simple")).toHaveLength(1);
    expect(buildingParts(lot(), "moderate")).toHaveLength(2);
    expect(buildingParts(lot(), "complex")).toHaveLength(3);
  });

  it("keeps small buildings as a single box", () => {
    expect(buildingParts(lot({ h: 12 }), "complex")).toHaveLength(1);
    expect(buildingParts(lot({ w: 6 }), "complex")).toHaveLength(1);
  });

  it("produces parts for every building of a real layout", () => {
    const model = buildModel(parseGraph(codebaseGraph).graph);
    const layout = layoutWorld(model);
    for (const l of layout.lots.values()) {
      const parts = buildingParts(l, model.buildings.get(l.buildingId)!.complexity);
      expect(parts.length).toBeGreaterThan(0);
      expect(parts.every((p) => p.w > 0 && p.d > 0 && p.h > 0)).toBe(true);
    }
  });
});

describe("camera", () => {
  const bounds = { x: -500, z: -500, w: 1000, d: 1000 };
  const limits = rigLimits(bounds, 16 / 9);

  it("fits the whole island at the farthest zoom", () => {
    expect(limits.maxDistance).toBeGreaterThanOrEqual(fitDistance(1000, 1000, CAMERA.fov, 16 / 9));
    // A narrow window needs to back off further to fit the width.
    expect(rigLimits(bounds, 0.5).maxDistance).toBeGreaterThan(limits.maxDistance);
  });

  it("looks straight down from orbit and tilts when close", () => {
    expect(elevationFor(limits.maxDistance, limits)).toBeCloseTo(CAMERA.maxElevation);
    expect(elevationFor(limits.minDistance, limits)).toBeCloseTo(CAMERA.minElevation);
    const mid = elevationFor(Math.sqrt(limits.minDistance * limits.maxDistance), limits);
    expect(mid).toBeGreaterThan(CAMERA.minElevation);
    expect(mid).toBeLessThan(CAMERA.maxElevation);
  });

  it("places the camera at the requested distance from its target", () => {
    const pose = cameraPose({ x: 30, z: -40, distance: 400, yaw: 1.2 }, limits);
    const [px, py, pz] = pose.position;
    expect(Math.hypot(px - 30, py, pz + 40)).toBeCloseTo(400);
    expect(pose.target).toEqual([30, 0, -40]);
    expect(py).toBeGreaterThan(0);
  });

  it("clamps zoom and keeps the target over the island", () => {
    const clamped = clampRig({ x: 9999, z: -9999, distance: Infinity, yaw: 0 }, limits);
    expect(clamped).toEqual({ x: 500, z: -500, distance: limits.maxDistance, yaw: 0 });
    expect(clampRig({ x: 0, z: 0, distance: 1, yaw: 0 }, limits).distance).toBe(limits.minDistance);
  });

  it("pans opposite to the drag, following the camera's rotation", () => {
    const state = { x: 0, z: 0, distance: 500, yaw: 0 };
    const right = panByPixels(state, 100, 0, 800, limits);
    expect(right.x).toBeLessThan(0);
    expect(right.z).toBeCloseTo(0);
    const down = panByPixels(state, 0, 100, 800, limits);
    expect(down.z).toBeLessThan(0);
    expect(down.x).toBeCloseTo(0);
    // Rotated a quarter turn, a drag to the right moves along z instead.
    const turned = panByPixels({ ...state, yaw: Math.PI / 2 }, 100, 0, 800, limits);
    expect(turned.x).toBeCloseTo(0);
    expect(turned.z).toBeGreaterThan(0);
  });
});
