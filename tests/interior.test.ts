import { describe, expect, it } from "vitest";
import { markTourStep, emptySave } from "../src/game/progress";
import { buildTour, clampTourStep, tourAdvance, tourLength } from "../src/game/tour";
import { parseGraph } from "../src/graph/load";
import { buildModel } from "../src/graph/model";
import { groundAt, interiorColliders, MOVE, raycast, spawnPlayer, stepPlayer } from "../src/player/physics";
import { floorProgress, inDoorway, INTERIOR, planInterior, terminalNear } from "../src/world/interiorPlan";
import { codebaseGraph, knowledgeGraph, largeGraph, noLayersGraph, tinyGraph } from "./fixtures";

const modelOf = (raw: unknown) => buildModel(parseGraph(raw, "test").graph);

const ROUTES = "file:app/api/routes.py";
const CART = "file:app/services/cart.py";
const CART_CLASS = "class:app/services/cart.py:Cart";
const CART_TOTAL = "function:app/services/cart.py:Cart.total";
const CHECKOUT = "function:app/api/routes.py:checkout";
const README = "document:README.md";

describe("interior plan", () => {
  it("puts functions in the lobby and gives each class its own floor", () => {
    const model = modelOf(codebaseGraph);
    const routes = planInterior(model.buildings.get(ROUTES)!);
    expect(routes.floors.map((f) => f.title)).toEqual(["Lobby"]);
    expect(routes.terminals.map((t) => [t.node.id, t.kind])).toEqual([
      [ROUTES, "desk"],
      [CHECKOUT, "room"],
    ]);

    const cart = planInterior(model.buildings.get(CART)!);
    expect(cart.floors.map((f) => f.title)).toEqual(["Lobby", "Cart"]);
    expect(cart.floors[1].y).toBe(INTERIOR.rise);
    expect(cart.floors[1].terminals.map((t) => [t.node.id, t.kind])).toEqual([
      [CART_CLASS, "head"],
      [CART_TOTAL, "room"],
    ]);
  });

  it("gives a building without rooms a lobby with just the front desk", () => {
    const model = modelOf(tinyGraph);
    const plan = planInterior(model.buildings.get("only")!);
    expect(plan.floors).toHaveLength(1);
    expect(plan.terminals.map((t) => t.kind)).toEqual(["desk"]);
    expect(floorProgress(plan.floors[0], new Set())).toEqual({ read: 0, total: 0 });
  });

  it("has exactly one terminal per room, inside the hall and apart from the others", () => {
    for (const raw of [codebaseGraph, noLayersGraph, knowledgeGraph, tinyGraph, largeGraph(120)]) {
      const model = modelOf(raw);
      for (const building of model.buildings.values()) {
        const plan = planInterior(building, 40, -25);
        const ids = plan.terminals.map((t) => t.node.id).sort();
        expect(ids).toEqual([building.id, ...building.rooms.map((r) => r.node.id)].sort());
        const r = plan.rect;
        for (const [i, t] of plan.terminals.entries()) {
          expect(t.x).toBeGreaterThan(r.x + 1);
          expect(t.x).toBeLessThan(r.x + r.w - 1);
          expect(t.z).toBeGreaterThan(r.z + 2);
          expect(t.z).toBeLessThan(r.z + r.d - 2);
          expect(t.y).toBe(plan.floors[t.floor].y);
          for (const other of plan.terminals.slice(i + 1)) {
            expect(Math.hypot(other.x - t.x, other.z - t.z)).toBeGreaterThanOrEqual(INTERIOR.spacing - 1e-9);
          }
        }
        // The door is centred on the origin and the player starts clear of it.
        expect(plan.door.x + plan.door.w / 2).toBeCloseTo(40);
        expect(inDoorway(plan, plan.spawn.x, 0, plan.spawn.z)).toBe(false);
        expect(inDoorway(plan, 40, 0, -25 + 0.5)).toBe(true);
      }
    }
  });

  it("is deterministic and moves with its origin", () => {
    const building = modelOf(codebaseGraph).buildings.get(CART)!;
    expect(planInterior(building, 3, 4)).toEqual(planInterior(building, 3, 4));
    const a = planInterior(building, 0, 0);
    const b = planInterior(building, 100, -50);
    expect(b.terminals.map((t) => [t.x - 100, t.z + 50])).toEqual(a.terminals.map((t) => [t.x, t.z]));
  });

  it("finds the terminal the player is standing at, on the same floor only", () => {
    const plan = planInterior(modelOf(codebaseGraph).buildings.get(CART)!);
    const head = plan.terminals.find((t) => t.node.id === CART_CLASS)!;
    expect(terminalNear(plan, head.x, head.y, head.z - 1)?.node.id).toBe(CART_CLASS);
    expect(terminalNear(plan, head.x, head.y - INTERIOR.rise, head.z - 1)).toBeNull();
    expect(terminalNear(plan, plan.spawn.x, 0, plan.spawn.z)?.node.id ?? null).toBeNull();
    expect(floorProgress(plan.floors[1], new Set([CART_CLASS]))).toEqual({ read: 1, total: 2 });
  });
});

describe("walking indoors", () => {
  const plan = planInterior(modelOf(codebaseGraph).buildings.get(CART)!);
  const colliders = interiorColliders(plan);
  const idle = { moveX: 0, moveZ: 0, sprint: false, jump: false, dive: false };

  it("starts the player on the lobby floor, inside the walls", () => {
    const p = spawnPlayer(colliders, plan.spawn.x, plan.spawn.z);
    expect(p.y).toBe(0);
    for (let i = 0; i < 30; i++) stepPlayer(p, idle, 1 / 60, colliders);
    expect(p.grounded).toBe(true);
    expect(p.y).toBe(0);
  });

  it("climbs the steps to the next floor on foot", () => {
    // Beside the lobby desk, heading straight down the hall.
    const p = spawnPlayer(colliders, plan.spawn.x + 1.2, plan.spawn.z);
    const top = plan.floors[1];
    for (let i = 0; i < 600 && p.z < top.rect.z + 1; i++) {
      stepPlayer(p, { ...idle, moveZ: 1 }, 1 / 60, colliders);
    }
    expect(p.z).toBeGreaterThan(top.rect.z);
    expect(p.y).toBeCloseTo(top.y);
    expect(p.grounded).toBe(true);
  });

  it("is stopped by the terrace away from the steps, and by the walls", () => {
    const top = plan.floors[1];
    const p = spawnPlayer(colliders, plan.rect.x + 2, plan.spawn.z);
    for (let i = 0; i < 600; i++) stepPlayer(p, { ...idle, moveZ: 1 }, 1 / 60, colliders);
    expect(p.y).toBe(0);
    expect(p.z).toBeLessThan(top.rect.z);
    for (let i = 0; i < 600; i++) stepPlayer(p, { ...idle, moveX: -1, sprint: true }, 1 / 60, colliders);
    expect(p.x).toBeGreaterThan(plan.rect.x + MOVE.radius);
    expect(p.y).toBe(0);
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
