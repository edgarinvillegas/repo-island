import { describe, expect, it } from "vitest";
import { searchWorld } from "../src/game/search";
import { parseGraph } from "../src/graph/load";
import { buildModel } from "../src/graph/model";
import {
  buildColliders,
  groundAt,
  MOVE,
  raycast,
  spawnPlayer,
  stepPlayer,
  travelDuration,
  travelPoint,
  type PlayerInput,
  type PlayerState,
} from "../src/player/physics";
import { layoutWorld, type Lot, type WorldLayout } from "../src/world/layout";
import { codebaseGraph, largeGraph } from "./fixtures";

const lot = (id: string, x: number, z: number, w: number, d: number, h: number): Lot => ({
  buildingId: id,
  districtId: "d",
  blockId: "k",
  x,
  z,
  w,
  d,
  h,
  landmark: false,
  seed: 0.5,
});

/** A 400 m island with a 20 m tower, a 3 m hut and a 0.4 m kerb. */
function testWorld() {
  const lots = [lot("tower", 10, -10, 20, 20, 20), lot("hut", -30, -5, 10, 10, 3), lot("kerb", -5, 40, 10, 10, 0.4)];
  const layout: WorldLayout = {
    bounds: { x: -200, z: -200, w: 400, d: 400 },
    districts: [],
    lots: new Map(lots.map((l) => [l.buildingId, l])),
    spawn: { x: 0, z: 0 },
    maxHeight: 20,
  };
  return buildColliders(layout, () => ({ complexity: "simple" }));
}

const idle: PlayerInput = { moveX: 0, moveZ: 0, sprint: false, jump: false, dive: false };
const DT = 1 / 60;

function run(p: PlayerState, input: Partial<PlayerInput>, seconds: number, c = testWorld()): PlayerState {
  for (let t = 0; t < seconds; t += DT) stepPlayer(p, { ...idle, ...input }, DT, c);
  return p;
}

describe("colliders", () => {
  const c = testWorld();

  it("reports the surface height under a point", () => {
    expect(groundAt(c, 0, 0, MOVE.radius)).toBe(0);
    expect(groundAt(c, 20, 0, MOVE.radius)).toBe(20);
    expect(groundAt(c, -25, 0, MOVE.radius)).toBe(3);
    // Standing beside the tower, its roof is not "under" the player.
    expect(groundAt(c, 20, 0, MOVE.radius, 1)).toBe(0);
  });

  it("finds the first building along a ray", () => {
    const hit = raycast(c, 0, 1, 0, 1, 0, 0, 100);
    expect(hit?.buildingId).toBe("tower");
    expect(hit?.distance).toBeCloseTo(10);
    expect(raycast(c, 0, 1, 0, 1, 0, 0, 5)).toBeNull();
    expect(raycast(c, 0, 30, 0, 1, 0, 0, 100)).toBeNull();
    expect(raycast(c, 0, 1, 0, 0, 0, -1, 100)).toBeNull();
  });

  it("covers every building of a real layout", () => {
    const model = buildModel(parseGraph(largeGraph(200)).graph);
    const layout = layoutWorld(model);
    const colliders = buildColliders(layout, (id) => model.buildings.get(id)!);
    expect(new Set(colliders.columns.map((col) => col.buildingId)).size).toBe(layout.lots.size);
    for (const l of layout.lots.values()) {
      expect(groundAt(colliders, l.x + l.w / 2, l.z + l.d / 2, 0.1)).toBeCloseTo(l.h);
    }
    expect(colliders.ceiling).toBeGreaterThan(colliders.skyline);
  });
});

describe("player movement", () => {
  it("runs at run speed and sprints faster", () => {
    const c = testWorld();
    const walker = run(spawnPlayer(c, 0, 0), { moveZ: -1 }, 1, c);
    expect(walker.grounded).toBe(true);
    expect(Math.hypot(walker.vx, walker.vz)).toBeCloseTo(MOVE.run);
    expect(walker.z).toBeLessThan(-7);
    const sprinter = run(spawnPlayer(c, 0, 0), { moveZ: -1, sprint: true }, 1, c);
    expect(Math.hypot(sprinter.vx, sprinter.vz)).toBeCloseTo(MOVE.sprint);
  });

  it("stops quickly when the keys are released", () => {
    const c = testWorld();
    const p = run(spawnPlayer(c, 0, 0), { moveZ: -1 }, 1, c);
    run(p, {}, 0.2, c);
    expect(Math.hypot(p.vx, p.vz)).toBe(0);
  });

  it("is stopped by a wall and slides along it", () => {
    const c = testWorld();
    const p = run(spawnPlayer(c, 0, 0), { moveX: 1, moveZ: 0.5 }, 1.6, c);
    expect(p.x).toBeLessThanOrEqual(10 - MOVE.radius);
    expect(p.x).toBeGreaterThan(9);
    expect(p.z).toBeGreaterThan(5);
    expect(p.y).toBe(0);
  });

  it("never ends up inside a building, even at flight speed", () => {
    const c = testWorld();
    const p = spawnPlayer(c, -150, 0);
    p.y = 10;
    p.vx = 150;
    p.grounded = false;
    run(p, { moveX: 1, jump: true }, 0.3, c);
    for (let i = 0; i < 200; i++) {
      stepPlayer(p, { ...idle, moveX: 1, sprint: true, jump: i % 40 < 30 }, DT, c);
      const inside = p.x + MOVE.radius > 10 && p.x - MOVE.radius < 30 && Math.abs(p.z) < 10;
      if (inside) expect(p.y).toBeGreaterThanOrEqual(20 - 1e-6);
    }
  });

  it("steps onto a kerb but not onto a hut", () => {
    const c = testWorld();
    const onKerb = run(spawnPlayer(c, 0, 35), { moveZ: 1 }, 1, c);
    expect(onKerb.y).toBeCloseTo(0.4);
    const atHut = run(spawnPlayer(c, -10, 0), { moveX: -1 }, 2, c);
    expect(atHut.y).toBe(0);
    expect(atHut.x).toBeGreaterThanOrEqual(-20 + MOVE.radius);
  });

  it("jumps, double jumps, and then has no third jump", () => {
    const c = testWorld();
    const p = spawnPlayer(c, 0, 0);
    const tap = () => {
      stepPlayer(p, { ...idle, jump: true }, DT, c);
      stepPlayer(p, idle, DT, c);
    };
    tap();
    expect(p.grounded).toBe(false);
    expect(p.vy).toBeGreaterThan(MOVE.jump - 2);
    run(p, {}, 0.3, c);
    const before = p.vy;
    tap();
    expect(p.vy).toBeGreaterThan(before + 5);
    run(p, {}, 0.15, c);
    const falling = p.vy;
    tap();
    expect(p.vy).toBeLessThan(falling);
    run(p, {}, 3, c);
    expect(p.grounded).toBe(true);
    expect(p.y).toBe(0);
  });

  it("lands on a roof after jumping up to it", () => {
    const c = testWorld();
    const p = spawnPlayer(c, -18, 0);
    stepPlayer(p, { ...idle, jump: true }, DT, c);
    run(p, {}, 0.15, c);
    stepPlayer(p, { ...idle, jump: true }, DT, c);
    run(p, { moveX: -1 }, 0.6, c);
    run(p, {}, 1, c);
    expect(p.y).toBe(3);
    expect(p.grounded).toBe(true);
  });

  it("climbs with the jetpack while jump is held, up to the ceiling", () => {
    const c = testWorld();
    const p = run(spawnPlayer(c, 0, 0), { jump: true }, 2, c);
    expect(p.mode).toBe("jet");
    expect(p.y).toBeGreaterThan(25);
    run(p, { jump: true }, 30, c);
    expect(p.y).toBeCloseTo(c.ceiling);
  });

  it("glides down slowly after the jetpack and dives fast on request", () => {
    const c = testWorld();
    const p = run(spawnPlayer(c, 0, 0), { jump: true }, 3, c);
    run(p, { moveZ: -1 }, 2, c);
    expect(p.mode).toBe("glide");
    expect(p.vy).toBeGreaterThan(-MOVE.glideFall * 2);
    expect(p.vy).toBeLessThan(0);
    expect(Math.hypot(p.vx, p.vz)).toBeGreaterThan(MOVE.sprint);
    run(p, { dive: true }, 0.5, c);
    expect(p.mode).toBe("dive");
    expect(p.vy).toBeLessThan(-20);
    run(p, { dive: true }, 5, c);
    expect(p.grounded).toBe(true);
  });

  it("hovers at the flight ceiling until told to dive", () => {
    const c = testWorld();
    const p = run(spawnPlayer(c, 0, 0), { jump: true }, 30, c);
    run(p, {}, 5, c);
    expect(p.y).toBeGreaterThan(c.ceiling - 2);
    expect(p.mode).toBe("glide");
    run(p, { dive: true }, 1, c);
    expect(p.y).toBeLessThan(c.ceiling - 20);
  });

  it("does not open the glider on an ordinary jump", () => {
    const c = testWorld();
    const p = spawnPlayer(c, 0, 0);
    stepPlayer(p, { ...idle, jump: true }, DT, c);
    for (let t = 0; t < 1; t += DT) {
      stepPlayer(p, idle, DT, c);
      expect(p.mode === "air" || p.mode === "ground").toBe(true);
    }
  });

  it("walks off a roof and falls", () => {
    const c = testWorld();
    const p = spawnPlayer(c, -25, 0);
    expect(p.y).toBe(3);
    run(p, { moveX: 1 }, 2, c);
    expect(p.y).toBe(0);
    expect(p.x).toBeGreaterThan(-20);
  });

  it("pops onto the roof when placed inside a building", () => {
    const c = testWorld();
    const p = spawnPlayer(c, 0, 0);
    p.x = 20;
    p.y = 5;
    run(p, { moveX: 1 }, 0.1, c);
    expect(p.y).toBeGreaterThanOrEqual(20);
  });

  it("stays on the island", () => {
    const c = testWorld();
    const p = spawnPlayer(c, 150, 100);
    run(p, { moveX: 1, sprint: true }, 10, c);
    expect(p.x).toBe(c.bounds.x + c.bounds.w);
  });
});

describe("scripted flight", () => {
  const from = { x: 0, y: 0, z: 0 };
  const to = { x: 300, y: 12, z: 400 };

  it("starts and ends exactly at its endpoints", () => {
    expect(travelPoint(from, to, 0, 100)).toEqual(from);
    const end = travelPoint(from, to, 1, 100);
    expect(end.x).toBeCloseTo(300);
    expect(end.y).toBeCloseTo(12);
    expect(end.z).toBeCloseTo(400);
  });

  it("arcs over the rooftops from the street but dives straight from above", () => {
    expect(travelPoint(from, to, 0.5, 100).y).toBeGreaterThan(100);
    const high = { x: 0, y: 600, z: 0 };
    for (let s = 0.1; s < 0.9; s += 0.1) {
      expect(travelPoint(high, to, s + 0.05, 100).y).toBeLessThan(travelPoint(high, to, s, 100).y);
    }
  });

  it("takes longer for longer trips, within limits", () => {
    expect(travelDuration(from, { x: 5, y: 0, z: 0 })).toBe(1.1);
    expect(travelDuration(from, to)).toBeGreaterThan(1.1);
    expect(travelDuration(from, { x: 9000, y: 0, z: 0 })).toBe(2.8);
  });
});

describe("search", () => {
  const model = buildModel(parseGraph(codebaseGraph).graph);

  it("finds buildings by name and by path", () => {
    expect(searchWorld(model, "cart.py")[0]).toMatchObject({ kind: "building", id: "file:app/services/cart.py" });
    expect(searchWorld(model, "app/db")[0]).toMatchObject({ kind: "building", id: "file:app/db/models.py" });
  });

  it("finds a function and leads to the building that holds it", () => {
    expect(searchWorld(model, "checkout")[0]).toMatchObject({
      kind: "room",
      id: "file:app/api/routes.py",
      title: "checkout",
    });
  });

  it("finds districts, ignoring case", () => {
    expect(searchWorld(model, "SERV").some((hit) => hit.kind === "district" && hit.title === "Services")).toBe(true);
  });

  it("returns nothing for an empty or unmatched query and respects the limit", () => {
    expect(searchWorld(model, "  ")).toEqual([]);
    expect(searchWorld(model, "zzzz")).toEqual([]);
    expect(searchWorld(model, "p", 2)).toHaveLength(2);
  });

  it("only leads to places that exist in the world", () => {
    const layout = layoutWorld(model);
    for (const hit of searchWorld(model, "a", 50)) {
      if (hit.kind === "district") expect(layout.districts.some((d) => d.id === hit.id)).toBe(true);
      else expect(layout.lots.has(hit.id)).toBe(true);
    }
  });
});
