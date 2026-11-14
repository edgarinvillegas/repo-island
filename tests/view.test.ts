import { describe, expect, it } from "vitest";
import { parseGraph } from "../src/graph/load";
import { buildModel } from "../src/graph/model";
import {
  altitudeDistance,
  CAMERA,
  distanceAt,
  elevationFor,
  fitDistance,
  moveDirection,
  panByPixels,
  viewLimits,
  viewPose,
  yawToward,
  zoomLevel,
  type ViewState,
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
  const limits = viewLimits(bounds, 16 / 9);
  const view = (over: Partial<ViewState> = {}): ViewState => ({
    px: 100,
    py: 0,
    pz: -200,
    distance: CAMERA.streetDistance,
    yaw: 0,
    pitch: CAMERA.defaultPitch,
    panX: 0,
    panZ: 0,
    ...over,
  });

  it("fits the whole island at the farthest zoom", () => {
    expect(limits.maxDistance).toBeGreaterThanOrEqual(fitDistance(1000, 1000, CAMERA.fovFar, 16 / 9));
    // A narrow window needs to back off further to fit the width.
    expect(viewLimits(bounds, 0.5).maxDistance).toBeGreaterThan(limits.maxDistance);
  });

  it("maps distance to a zoom level and back", () => {
    expect(zoomLevel(limits.minDistance, limits)).toBe(0);
    expect(zoomLevel(limits.maxDistance, limits)).toBe(1);
    expect(distanceAt(zoomLevel(120, limits), limits)).toBeCloseTo(120);
  });

  it("is a third-person camera on the player at street level", () => {
    const pose = viewPose(view({ pitch: 0.4 }), limits);
    expect(pose.target).toEqual([100, CAMERA.head, -200]);
    expect(pose.elevation).toBeCloseTo(0.4);
    expect(pose.map).toBe(0);
    expect(pose.fov).toBeCloseTo(CAMERA.fovNear);
    expect(Math.hypot(...pose.direction)).toBeCloseTo(1);
    // Yaw 0 puts the camera south of the player (+z), looking north.
    expect(pose.direction[2]).toBeGreaterThan(0);
    expect(pose.direction[0]).toBeCloseTo(0);
  });

  it("is a top-down map centred on the island at the farthest zoom", () => {
    const pose = viewPose(view({ distance: limits.maxDistance, py: 300 }), limits);
    expect(pose.elevation).toBeCloseTo(CAMERA.maxElevation);
    expect(pose.target[0]).toBeCloseTo(0);
    expect(pose.target[1]).toBeCloseTo(0);
    expect(pose.target[2]).toBeCloseTo(0);
    expect(pose.map).toBe(1);
    expect(pose.fov).toBeCloseTo(CAMERA.fovFar);
  });

  it("tilts gradually between street and satellite", () => {
    let last = -Infinity;
    for (let level = 0; level <= 1; level += 0.1) {
      const elevation = elevationFor(CAMERA.defaultPitch, level);
      expect(elevation).toBeGreaterThanOrEqual(last);
      last = elevation;
    }
  });

  it("applies the map offset only in map view and keeps it over the island", () => {
    expect(viewPose(view({ panX: 50 }), limits).target[0]).toBe(100);
    const mapDistance = distanceAt(0.82, limits);
    expect(viewPose(view({ distance: mapDistance, panX: 50 }), limits).target[0]).toBeCloseTo(150);
    expect(viewPose(view({ distance: mapDistance, panX: 9999 }), limits).target[0]).toBeCloseTo(500);
  });

  it("pulls the view back as the player climbs above the skyline", () => {
    const at = (altitude: number) => altitudeDistance(altitude, 200, 600, limits);
    expect(at(0)).toBe(limits.minDistance);
    expect(at(200)).toBe(limits.minDistance);
    expect(at(400)).toBeGreaterThan(at(300));
    expect(at(600)).toBeCloseTo(limits.maxDistance);
    expect(at(9999)).toBeCloseTo(limits.maxDistance);
  });

  it("pans opposite to the drag, following the camera's rotation", () => {
    const pan = (dx: number, dy: number, yaw: number) => panByPixels(dx, dy, 800, 500, yaw, 45, 1.2);
    const right = pan(100, 0, 0);
    expect(right.x).toBeLessThan(0);
    expect(right.z).toBeCloseTo(0);
    const down = pan(0, 100, 0);
    expect(down.z).toBeLessThan(0);
    expect(down.x).toBeCloseTo(0);
    // Rotated a quarter turn, a drag to the right moves along z instead.
    const turned = pan(100, 0, Math.PI / 2);
    expect(turned.x).toBeCloseTo(0);
    expect(turned.z).toBeGreaterThan(0);
  });

  it("moves relative to where the camera looks", () => {
    // Yaw 0 looks north (-z).
    expect(moveDirection(0, 1, 0).x).toBeCloseTo(0);
    expect(moveDirection(0, 1, 0).z).toBeCloseTo(-1);
    expect(moveDirection(1, 0, 0).x).toBeCloseTo(1);
    // Looking from (0, 0) towards (10, 0): forward is +x.
    const forward = moveDirection(0, 1, yawToward(0, 0, 10, 0));
    expect(forward.x).toBeCloseTo(1);
    expect(forward.z).toBeCloseTo(0);
  });
});
