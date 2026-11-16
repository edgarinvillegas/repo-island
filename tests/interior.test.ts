import { describe, expect, it } from "vitest";
import { markTourStep, emptySave } from "../src/game/progress";
import { buildTour, clampTourStep, tourAdvance, tourLength } from "../src/game/tour";
import { parseGraph } from "../src/graph/load";
import { buildModel } from "../src/graph/model";
import { groundAt, interiorColliders, MOVE, raycast, spawnPlayer, stepPlayer } from "../src/player/physics";
import {
  inDoorway,
  INTERIOR,
  padAt,
  padLinks,
  padProgress,
  planInterior,
  portalAt,
  surfaceAt,
  type InteriorPlan,
} from "../src/world/interiorPlan";
import { codebaseGraph, diagramGraph, knowledgeGraph, largeGraph, noLayersGraph, tinyGraph } from "./fixtures";

const modelOf = (raw: unknown) => buildModel(parseGraph(raw, "test").graph);

const ROUTES = "file:app/api/routes.py";
const CART = "file:app/services/cart.py";
const CART_CLASS = "class:app/services/cart.py:Cart";
const CART_TOTAL = "function:app/services/cart.py:Cart.total";
const CHECKOUT = "function:app/api/routes.py:checkout";
const README = "document:README.md";
const FLOW = "file:src/flow.ts";
const HELPERS = "file:src/helpers.ts";
const fn = (name: string) => `function:src/flow.ts:${name}`;

const planOf = (raw: unknown, id: string, x = 0, z = 0): InteriorPlan => {
  const model = modelOf(raw);
  return planInterior(model, model.buildings.get(id)!, x, z);
};
const pad = (plan: InteriorPlan, id: string) => plan.pads.find((p) => p.node.id === id)!;

describe("model: inside a file", () => {
  it("keeps calls between rooms of one file, and marks what the project can reach", () => {
    const model = modelOf(diagramGraph);
    const flow = model.buildings.get(FLOW)!;
    expect(flow.inner.map((e) => `${e.source.split(":").pop()}>${e.target.split(":").pop()}`).sort()).toEqual(
      ["Engine.run>step", "main>parse", "main>step", "parse>step", "step>main"].sort(),
    );
    // Exported by the file, tagged, or called from another file.
    expect(flow.exportedIds.sort()).toEqual([fn("main"), fn("parse"), "class:src/flow.ts:Engine"].sort());
    // Exports and calls inside the file are not links between buildings.
    expect(model.links.filter((l) => l.source === FLOW).map((l) => l.target)).toEqual([HELPERS]);
  });

  it("remembers which room uses which node of another file", () => {
    const model = modelOf(diagramGraph);
    expect(model.outside.get(fn("step"))).toEqual([
      { nodeId: "function:src/helpers.ts:clamp", buildingId: HELPERS, type: "calls", direction: "out" },
    ]);
    expect(model.outside.get("function:src/helpers.ts:clamp")).toEqual([
      { nodeId: fn("step"), buildingId: FLOW, type: "calls", direction: "in" },
    ]);
    expect(model.outside.get(fn("parse"))?.[0]).toMatchObject({ buildingId: "file:src/cli.ts", direction: "in" });
  });
});

describe("interior plan", () => {
  it("gives every room a pad and a class a platform holding its members", () => {
    const routes = planOf(codebaseGraph, ROUTES);
    expect(routes.pads.map((p) => [p.node.id, p.kind])).toEqual([
      [ROUTES, "file"],
      [CHECKOUT, "room"],
    ]);
    const cart = planOf(codebaseGraph, CART);
    expect(cart.pads.map((p) => [p.node.id, p.kind, p.platformId])).toEqual([
      [CART, "file", null],
      [CART_CLASS, "class", null],
      [CART_TOTAL, "room", CART_CLASS],
    ]);
    const platform = pad(cart, CART_CLASS);
    const member = pad(cart, CART_TOTAL);
    expect(platform.y).toBe(INTERIOR.platformTop);
    expect(member.y).toBeGreaterThan(platform.y);
    // The member stands inside the platform, behind its front strip.
    expect(Math.abs(member.x - platform.x) + member.w / 2).toBeLessThanOrEqual(platform.w / 2);
    expect(member.z - member.d / 2).toBeGreaterThanOrEqual(platform.z - platform.d / 2 + INTERIOR.head - 1e-9);
    expect(member.z + member.d / 2).toBeLessThanOrEqual(platform.z + platform.d / 2);
  });

  it("gives a building without rooms just its own pad", () => {
    const plan = planOf(tinyGraph, "only");
    expect(plan.pads.map((p) => p.kind)).toEqual(["file"]);
    expect(plan.calls).toEqual([]);
    expect(plan.portals).toEqual([]);
    expect(padProgress(plan, new Set())).toEqual({ read: 0, total: 0 });
  });

  it("orders rooms from the door to the back by call depth, ignoring loops", () => {
    const plan = planOf(diagramGraph, FLOW);
    // main calls parse and step; parse calls step; step calls main back (a loop).
    expect(pad(plan, fn("main")).layer).toBe(0);
    expect(pad(plan, fn("parse")).layer).toBe(1);
    expect(pad(plan, fn("step")).layer).toBe(2);
    expect(pad(plan, fn("main")).z).toBeLessThan(pad(plan, fn("parse")).z);
    expect(pad(plan, fn("parse")).z).toBeLessThan(pad(plan, fn("step")).z);
    // The class calls step from a method, so it is a caller too: first row.
    expect(pad(plan, "class:src/flow.ts:Engine").layer).toBe(0);
    expect(plan.layers).toBe(3);
    expect(plan.calls).toHaveLength(5);
    expect(padLinks(plan, fn("step"))).toEqual({
      calls: [fn("main")],
      callers: [fn("main"), fn("parse"), "function:src/flow.ts:Engine.run"],
    });
    // Within a row, what the project can reach stands first (lower x), then file order.
    expect(pad(plan, fn("main")).x).toBeLessThan(pad(plan, fn("idle")).x);
    expect(pad(plan, fn("main")).exported).toBe(true);
    expect(pad(plan, fn("idle")).exported).toBe(false);
  });

  it("opens a portal in the back wall for each file used, and lists the users", () => {
    const plan = planOf(diagramGraph, FLOW, 10, 20);
    expect(plan.portals.map((p) => p.buildingId)).toEqual([HELPERS]);
    expect(plan.morePortals).toBe(0);
    expect(plan.users).toEqual(["file:src/cli.ts"]);
    const portal = plan.portals[0];
    expect(portal.z).toBeCloseTo(plan.rect.z + plan.rect.d);
    expect(portalAt(plan, portal.x, 0, portal.z - 0.5)?.buildingId).toBe(HELPERS);
    expect(portalAt(plan, portal.x, 0, portal.z - INTERIOR.portalDepth - 1)).toBeNull();
    expect(portalAt(plan, portal.x, 4, portal.z - 0.5)).toBeNull();
    // A hub: more files used than portals fit.
    const model = modelOf(largeGraph(40));
    const hub = planInterior(model, model.buildings.get("file:pkg0/sub0/file0.ts")!);
    expect(hub.users.length).toBeGreaterThan(20);
    const busy = {
      ...diagramGraph,
      nodes: [...diagramGraph.nodes, ...Array.from({ length: 14 }, (_, i) => ({ id: `file:lib/x${i}.ts`, type: "file", filePath: `lib/x${i}.ts` }))],
      edges: [...diagramGraph.edges, ...Array.from({ length: 14 }, (_, i) => ({ source: FLOW, target: `file:lib/x${i}.ts`, type: "imports" }))],
    };
    const wide = planOf(busy, FLOW);
    expect(wide.portals).toHaveLength(INTERIOR.maxPortals);
    expect(wide.morePortals).toBe(5);
    for (const p of wide.portals) {
      expect(p.x - p.w / 2).toBeGreaterThanOrEqual(wide.rect.x);
      expect(p.x + p.w / 2).toBeLessThanOrEqual(wide.rect.x + wide.rect.w);
    }
  });

  it("places every room exactly once, inside the hall, with no two pads overlapping", () => {
    for (const raw of [codebaseGraph, noLayersGraph, knowledgeGraph, tinyGraph, diagramGraph, largeGraph(120)]) {
      const model = modelOf(raw);
      for (const building of model.buildings.values()) {
        const plan = planInterior(model, building, 40, -25);
        const ids = plan.pads.map((p) => p.node.id).sort();
        expect(ids).toEqual([building.id, ...building.rooms.map((r) => r.node.id)].sort());
        const r = plan.rect;
        for (const [i, p] of plan.pads.entries()) {
          expect(p.x - p.w / 2).toBeGreaterThan(r.x + 1);
          expect(p.x + p.w / 2).toBeLessThan(r.x + r.w - 1);
          expect(p.z - p.d / 2).toBeGreaterThan(r.z + 2);
          expect(p.z + p.d / 2).toBeLessThan(r.z + r.d - INTERIOR.portalDepth - 2);
          for (const other of plan.pads.slice(i + 1)) {
            // A member overlaps only the platform it stands on.
            if (other.platformId === p.node.id || p.platformId === other.node.id) continue;
            const apart =
              Math.abs(other.x - p.x) >= (other.w + p.w) / 2 + 1 - 1e-9 ||
              Math.abs(other.z - p.z) >= (other.d + p.d) / 2 + 1 - 1e-9;
            expect(apart).toBe(true);
          }
        }
        for (const call of plan.calls) {
          expect(ids).toContain(call.from);
          expect(ids).toContain(call.to);
        }
        // The door is centred on the origin and the player starts clear of it and of every pad.
        expect(plan.door.x + plan.door.w / 2).toBeCloseTo(40);
        expect(inDoorway(plan, plan.spawn.x, 0, plan.spawn.z)).toBe(false);
        expect(inDoorway(plan, 40, 0, -25 + 0.5)).toBe(true);
        expect(padAt(plan, plan.spawn.x, 0, plan.spawn.z)).toBeNull();
      }
    }
  });

  it("is deterministic and moves with its origin", () => {
    expect(planOf(diagramGraph, FLOW, 3, 4)).toEqual(planOf(diagramGraph, FLOW, 3, 4));
    const a = planOf(diagramGraph, FLOW, 0, 0);
    const b = planOf(diagramGraph, FLOW, 100, -50);
    const round = (points: number[][]) => points.map((point) => point.map((v) => Math.round(v * 1e6) / 1e6 + 0));
    expect(round(b.pads.map((p) => [p.x - 100, p.z + 50]))).toEqual(round(a.pads.map((p) => [p.x, p.z])));
    expect(round(b.portals.map((p) => [p.x - 100, p.z + 50]))).toEqual(round(a.portals.map((p) => [p.x, p.z])));
  });

  it("finds the pad the player stands on: a member before its platform", () => {
    const plan = planOf(codebaseGraph, CART);
    const platform = pad(plan, CART_CLASS);
    const member = pad(plan, CART_TOTAL);
    expect(padAt(plan, member.x, member.y, member.z)?.node.id).toBe(CART_TOTAL);
    // The front strip of the platform is the class itself.
    expect(padAt(plan, platform.x, platform.y, platform.z - platform.d / 2 + 0.5)?.node.id).toBe(CART_CLASS);
    expect(padAt(plan, member.x, member.y + 3, member.z)).toBeNull();
    const file = pad(plan, CART);
    expect(padAt(plan, file.x, file.y, file.z)?.kind).toBe("file");
    expect(surfaceAt(plan, member.x, member.z)).toBe(member.y);
    expect(surfaceAt(plan, plan.spawn.x, plan.spawn.z)).toBe(0);
    expect(padProgress(plan, new Set([CART_CLASS]))).toEqual({ read: 1, total: 2 });
  });
});

describe("walking indoors", () => {
  const plan = planOf(codebaseGraph, CART);
  const colliders = interiorColliders(plan);
  const idle = { moveX: 0, moveZ: 0, sprint: false, jump: false, dive: false };

  it("starts the player on the hall floor, inside the walls", () => {
    const p = spawnPlayer(colliders, plan.spawn.x, plan.spawn.z);
    expect(p.y).toBe(0);
    for (let i = 0; i < 30; i++) stepPlayer(p, idle, 1 / 60, colliders);
    expect(p.grounded).toBe(true);
    expect(p.y).toBe(0);
  });

  it("walks from the door over the file's pad, onto the platform and onto a member's pad", () => {
    const member = pad(plan, CART_TOTAL);
    const p = spawnPlayer(colliders, member.x, plan.spawn.z);
    let onFile = false;
    for (let i = 0; i < 900 && p.z < member.z; i++) {
      stepPlayer(p, { ...idle, moveZ: 1 }, 1 / 60, colliders);
      if (padAt(plan, p.x, p.y, p.z)?.kind === "file") onFile = true;
    }
    expect(p.z).toBeGreaterThanOrEqual(member.z);
    expect(p.y).toBeCloseTo(member.y);
    expect(p.grounded).toBe(true);
    expect(padAt(plan, p.x, p.y, p.z)?.node.id).toBe(CART_TOTAL);
    // The member is not in line with the door in this file, so the file's pad was not crossed.
    expect(onFile).toBe(Math.abs(member.x - pad(plan, CART).x) < INTERIOR.pad / 2);
  });

  it("is stopped by the walls", () => {
    const p = spawnPlayer(colliders, plan.rect.x + 2, plan.spawn.z);
    for (let i = 0; i < 600; i++) stepPlayer(p, { ...idle, moveX: -1, sprint: true }, 1 / 60, colliders);
    expect(p.x).toBeGreaterThan(plan.rect.x + MOVE.radius);
    expect(p.y).toBe(0);
    for (let i = 0; i < 900; i++) stepPlayer(p, { ...idle, moveZ: 1, sprint: true }, 1 / 60, colliders);
    expect(p.z).toBeLessThan(plan.rect.z + plan.rect.d);
  });

  it("reaches a portal on foot", () => {
    const flow = planOf(diagramGraph, FLOW);
    const solid = interiorColliders(flow);
    const portal = flow.portals[0];
    const p = spawnPlayer(solid, flow.rect.x + 1.5, flow.spawn.z);
    for (let i = 0; i < 1500 && p.z < portal.z - 0.6; i++) stepPlayer(p, { ...idle, moveZ: 1 }, 1 / 60, solid);
    for (let i = 0; i < 1500 && Math.abs(p.x - portal.x) > 0.3; i++) {
      stepPlayer(p, { ...idle, moveX: Math.sign(portal.x - p.x) }, 1 / 60, solid);
    }
    expect(portalAt(flow, p.x, p.y, p.z)?.buildingId).toBe(HELPERS);
  });

  it("keeps a jetpack under the ceiling and the camera inside the walls", () => {
    const p = spawnPlayer(colliders, plan.spawn.x + 1.2, plan.spawn.z);
    for (let i = 0; i < 600; i++) stepPlayer(p, { ...idle, jump: true }, 1 / 60, colliders);
    expect(p.y).toBeLessThanOrEqual(colliders.ceiling);
    expect(p.y).toBeLessThan(plan.height);
    // A ray from the spawn point back towards the door hits the front wall.
    const hit = raycast(colliders, plan.spawn.x, 1.5, plan.spawn.z, 0, 0, -1, 50);
    expect(hit?.distance).toBeCloseTo(plan.spawn.z - plan.rect.z);
    expect(groundAt(colliders, plan.rect.x - 0.5, plan.spawn.z, 0.1)).toBe(plan.height);
  });
});

describe("tour", () => {
  it("turns the graph's tour into stops, in order, one per building", () => {
    const model = modelOf(codebaseGraph);
    const tour = buildTour(model);
    expect(tour.generated).toBe(false);
    expect(tour.steps.map((s) => s.title)).toEqual(["Start", "Cart"]);
    expect(tour.steps[0].stops).toEqual([{ buildingId: README, roomIds: [] }]);
    expect(tour.steps[1].stops).toEqual([{ buildingId: CART, roomIds: [] }]);
  });

  it("merges the rooms of one file into one stop and remembers them", () => {
    const raw = {
      ...codebaseGraph,
      tour: [
        { order: 1, title: "Checkout", description: "", nodeIds: [CHECKOUT, CART_TOTAL, CART, CART_CLASS, ROUTES] },
        { order: 2, title: "Nowhere", description: "Just words", nodeIds: [] },
      ],
    };
    const tour = buildTour(modelOf(raw));
    expect(tour.steps[0].stops).toEqual([
      { buildingId: ROUTES, roomIds: [CHECKOUT] },
      { buildingId: CART, roomIds: [CART_TOTAL, CART_CLASS] },
    ]);
    expect(tour.steps[1].stops).toEqual([]);
    expect(tourLength(tour)).toBe(3);
  });

  it("makes a tour from the districts when the graph has none", () => {
    for (const raw of [noLayersGraph, knowledgeGraph, tinyGraph, largeGraph(80)]) {
      const model = modelOf(raw);
      const tour = buildTour(model);
      expect(tour.generated).toBe(true);
      expect(tour.steps.map((s) => s.title)).toEqual(model.districts.map((d) => d.name));
      for (const [i, step] of tour.steps.entries()) {
        expect(step.stops).toHaveLength(1);
        const building = model.buildings.get(step.stops[0].buildingId)!;
        expect(building.districtId).toBe(model.districts[i].id);
      }
    }
    // The stop is the building the rest of the district leans on.
    const tour = buildTour(modelOf(noLayersGraph));
    const app = tour.steps.find((s) => s.title === "app")!;
    expect(app.stops[0].buildingId).toBe(CART);
  });

  it("walks every stop of a step before the next step, both ways", () => {
    const tour = {
      generated: false,
      steps: [
        { title: "a", description: "", stops: [{ buildingId: "1", roomIds: [] }, { buildingId: "2", roomIds: [] }] },
        { title: "b", description: "", stops: [] },
        { title: "c", description: "", stops: [{ buildingId: "3", roomIds: [] }] },
      ],
    };
    const path = [];
    let at: { step: number; stop: number } | null = { step: 0, stop: 0 };
    while (at) {
      path.push(`${at.step}.${at.stop}`);
      at = tourAdvance(tour, at, 1);
    }
    expect(path).toEqual(["0.0", "0.1", "1.0", "2.0"]);
    expect(tourAdvance(tour, { step: 1, stop: 0 }, -1)).toEqual({ step: 0, stop: 1 });
    expect(tourAdvance(tour, { step: 0, stop: 0 }, -1)).toBeNull();
    expect(tourAdvance(tour, { step: 9, stop: 0 }, 1)).toBeNull();
  });

  it("keeps a saved step within the tour", () => {
    const tour = buildTour(modelOf(codebaseGraph));
    expect(clampTourStep(tour, 1)).toBe(1);
    expect(clampTourStep(tour, 7)).toBe(1);
    expect(clampTourStep(tour, -2)).toBe(0);
    expect(clampTourStep(tour, Number.NaN)).toBe(0);
    expect(clampTourStep({ steps: [], generated: true }, 3)).toBe(0);
    const save = emptySave("shop");
    expect(markTourStep(save, 0)).toBe(save);
    expect(markTourStep(save, 2)).toEqual({ ...save, tourStep: 2 });
  });
});
