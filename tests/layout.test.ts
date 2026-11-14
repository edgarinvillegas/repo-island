import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseGraph } from "../src/graph/load";
import { buildModel } from "../src/graph/model";
import { LAYOUT, layoutWorld, squarify, type Rect, type WorldLayout } from "../src/world/layout";
import { codebaseGraph, knowledgeGraph, largeGraph, noLayersGraph, tinyGraph } from "./fixtures";

const EPS = 1e-6;
const layoutOf = (raw: unknown) => {
  const model = buildModel(parseGraph(raw).graph);
  return { model, layout: layoutWorld(model) };
};
const inside = (inner: Rect, outer: Rect) =>
  inner.x >= outer.x - EPS &&
  inner.z >= outer.z - EPS &&
  inner.x + inner.w <= outer.x + outer.w + EPS &&
  inner.z + inner.d <= outer.z + outer.d + EPS;
const overlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.z < b.z + b.d - EPS && b.z < a.z + a.d - EPS;

/** The invariants every generated city must satisfy. */
function expectSoundCity(layout: WorldLayout, buildingCount: number) {
  expect(layout.lots.size).toBe(buildingCount);
  const lots = [...layout.lots.values()];
  for (const lot of lots) {
    expect(lot.w).toBeGreaterThan(0);
    expect(lot.d).toBeGreaterThan(0);
    expect(lot.h).toBeGreaterThanOrEqual(LAYOUT.minHeight);
    expect(lot.h).toBeLessThanOrEqual(LAYOUT.maxHeight);
    expect(Number.isFinite(lot.x + lot.z)).toBe(true);
  }
  for (const district of layout.districts) {
    expect(inside(district.rect, layout.bounds)).toBe(true);
    for (const block of district.blocks) {
      expect(inside(block.rect, district.rect)).toBe(true);
      for (const id of block.lotIds) expect(inside(layout.lots.get(id)!, block.rect)).toBe(true);
    }
  }
  for (let i = 0; i < layout.districts.length; i++) {
    for (let j = i + 1; j < layout.districts.length; j++) {
      expect(overlap(layout.districts[i].rect, layout.districts[j].rect)).toBe(false);
    }
  }
  // Lots are confined to their block, so only same-block pairs can collide.
  for (const district of layout.districts) {
    const blocks = district.blocks;
    for (let i = 0; i < blocks.length; i++) {
      for (let j = i + 1; j < blocks.length; j++) {
        expect(overlap(blocks[i].rect, blocks[j].rect)).toBe(false);
      }
      const own = blocks[i].lotIds.map((id) => layout.lots.get(id)!);
      for (let a = 0; a < own.length; a++) {
        for (let b = a + 1; b < own.length; b++) expect(overlap(own[a], own[b])).toBe(false);
      }
    }
  }
}

describe("squarify", () => {
  const rect = { x: 0, z: 0, w: 100, d: 60 };

  it("fills the rectangle with areas proportional to the weights", () => {
    const rects = squarify([6, 3, 1], rect);
    const areas = rects.map((r) => r.w * r.d);
    expect(areas.reduce((a, b) => a + b, 0)).toBeCloseTo(6000);
    expect(areas[0] / areas[2]).toBeCloseTo(6);
    for (const r of rects) expect(inside(r, rect)).toBe(true);
  });

  it("keeps tiny weights from becoming slivers", () => {
    const rects = squarify([1000, 1], rect, 0.04);
    expect((rects[1].w * rects[1].d) / 6000).toBeGreaterThan(0.035);
  });

  it("handles empty and single inputs", () => {
    expect(squarify([], rect)).toEqual([]);
    expect(squarify([5], rect)[0]).toEqual(rect);
  });
});

describe("layoutWorld", () => {
  it.each([
    ["codebase with layers", codebaseGraph],
    ["no layers", noLayersGraph],
    ["knowledge graph", knowledgeGraph],
    ["single node", tinyGraph],
    ["large synthetic", largeGraph()],
  ])("builds a sound city: %s", (_name, raw) => {
    const { model, layout } = layoutOf(raw);
    expectSoundCity(layout, model.buildings.size);
  });

  it("is deterministic", () => {
    const a = layoutOf(largeGraph(120)).layout;
    const b = layoutOf(largeGraph(120)).layout;
    expect([...a.lots.values()]).toEqual([...b.lots.values()]);
    expect(a.spawn).toEqual(b.spawn);
  });

  it("makes complex, larger buildings taller", () => {
    const { layout } = layoutOf(codebaseGraph);
    const cart = layout.lots.get("file:app/services/cart.py")!;
    const pricing = layout.lots.get("file:app/services/pricing.py")!;
    expect(cart.h).toBeGreaterThan(pricing.h * 2);
    expect(cart.landmark).toBe(true);
  });

  it("spawns the player on open ground", () => {
    const { layout } = layoutOf(largeGraph(200));
    const point = { x: layout.spawn.x, z: layout.spawn.z, w: 0.01, d: 0.01 };
    expect(inside(point, layout.bounds)).toBe(true);
    for (const lot of layout.lots.values()) expect(overlap(point, lot)).toBe(false);
  });

  // Optional: runs only on a machine that has this real graph next to the repo.
  const realGraph = resolve(import.meta.dirname, "../../landing-page-agent/.ua/knowledge-graph.json");
  it.skipIf(!existsSync(realGraph))("builds a sound city from a real understand-anything graph", () => {
    const { model, layout } = layoutOf(JSON.parse(readFileSync(realGraph, "utf8")));
    expect(model.districts.length).toBeGreaterThan(1);
    expectSoundCity(layout, model.buildings.size);
  });
});
