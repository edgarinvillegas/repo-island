import { describe, expect, it } from "vitest";
import {
  connectionsOf,
  districtFlows,
  groupByDistrict,
  linkedBuildings,
  strongFlows,
} from "../src/graph/connections";
import { parseGraph } from "../src/graph/load";
import { buildModel, kindOfType, linkKind } from "../src/graph/model";
import { buildFlows, flowPoint, flowVisibility } from "../src/world/flowNet";
import { layoutWorld } from "../src/world/layout";
import { codebaseGraph, knowledgeGraph, largeGraph } from "./fixtures";

const modelOf = (raw: unknown) => buildModel(parseGraph(raw, "test").graph);

const ROUTES = "file:app/api/routes.py";
const CART = "file:app/services/cart.py";
const MODELS = "file:app/db/models.py";
const PRICING = "file:app/services/pricing.py";
const README = "document:README.md";

describe("link kinds", () => {
  it("tells dependencies apart from documentation, setup and loose links", () => {
    expect(kindOfType("imports")).toBe("uses");
    expect(kindOfType("calls")).toBe("uses");
    expect(kindOfType("documents")).toBe("docs");
    expect(kindOfType("deploys")).toBe("ops");
    expect(kindOfType("related")).toBe("related");
    // Types nobody listed (knowledge graphs, newer analyses) count as dependencies.
    expect(kindOfType("cites")).toBe("uses");
    // One real dependency makes the whole link one.
    expect(linkKind({ documents: 2, imports: 1 })).toBe("uses");
    expect(linkKind({ configures: 1, related: 1 })).toBe("ops");
  });

  it("classifies every edge type of the understand-anything schema", () => {
    // EdgeType in understand-anything packages/core/src/types.ts (v2.9.8), minus "contains".
    const expected: Record<string, string> = {
      imports: "uses", exports: "uses", inherits: "uses", implements: "uses",
      calls: "uses", subscribes: "uses", publishes: "uses", middleware: "uses",
      reads_from: "uses", writes_to: "uses", transforms: "uses", validates: "uses",
      depends_on: "uses", tested_by: "tests", configures: "ops",
      related: "related", similar_to: "related",
      deploys: "ops", serves: "ops", provisions: "ops", triggers: "uses",
      migrates: "ops", documents: "docs", routes: "uses", defines_schema: "uses",
      contains_flow: "uses", flow_step: "uses", cross_domain: "related",
      cites: "uses", contradicts: "related", builds_on: "uses", exemplifies: "uses",
      categorized_under: "uses", authored_by: "uses",
      instance_of: "uses", variant_of: "uses", uses_token: "uses",
    };
    for (const [type, kind] of Object.entries(expected)) expect([type, kindOfType(type)]).toEqual([type, kind]);
  });

  it("does not count tests as something the tested file uses", () => {
    const model = modelOf({
      nodes: [
        { id: "file:src/cart.ts", type: "file", filePath: "src/cart.ts" },
        { id: "file:tests/cart.test.ts", type: "file", filePath: "tests/cart.test.ts" },
      ],
      edges: [{ source: "file:src/cart.ts", target: "file:tests/cart.test.ts", type: "tested_by" }],
    });
    expect(model.buildings.get("file:src/cart.ts")!.fanOut).toBe(0);
    expect(connectionsOf(model, "file:src/cart.ts").map((s) => s.title)).toEqual(["Tested by"]);
    expect(connectionsOf(model, "file:tests/cart.test.ts").map((s) => s.title)).toEqual(["Tests"]);
  });

  it("counts only dependencies towards used-by and uses", () => {
    const model = modelOf(codebaseGraph);
    const routes = model.buildings.get(ROUTES)!;
    // README documents routes.py: that is not a use.
    expect(routes.fanIn).toBe(0);
    expect(routes.fanOut).toBe(1);
    expect(model.buildings.get(README)!.fanOut).toBe(0);
    expect(model.links.find((l) => l.source === README)!.kind).toBe("docs");
  });

  it("keeps knowledge graphs connected", () => {
    const model = modelOf(knowledgeGraph);
    expect(model.links.every((l) => l.kind === "uses")).toBe(true);
    expect([...model.buildings.values()].some((b) => b.landmark)).toBe(true);
  });
});

describe("building labels", () => {
  it("adds just enough of the path to tell same-named files apart", () => {
    const file = (path: string) => ({ id: `file:${path}`, type: "file", name: path.split("/").pop(), filePath: path });
    const model = modelOf({
      nodes: [
        file("web/app/api/chat/route.ts"),
        file("web/app/api/audit/[id]/route.ts"),
        file("web/app/api/audits/[id]/route.ts"),
        file("web/lib/backend.ts"),
      ],
    });
    const label = (path: string) => model.buildings.get(`file:${path}`)!.label;
    expect(label("web/app/api/chat/route.ts")).toBe("chat/route.ts");
    expect(label("web/app/api/audit/[id]/route.ts")).toBe("audit/[id]/route.ts");
    expect(label("web/app/api/audits/[id]/route.ts")).toBe("audits/[id]/route.ts");
    expect(label("web/lib/backend.ts")).toBe("backend.ts");
  });

  it("falls back to the id when there is no path", () => {
    const model = modelOf({ nodes: [{ id: "a:x", name: "x" }, { id: "b:x", name: "x" }] });
    expect([...model.buildings.values()].map((b) => b.label).sort()).toEqual(["a:x", "b:x"]);
  });
});

describe("connections of a building", () => {
  const model = modelOf(codebaseGraph);

  it("splits them into panel sections by meaning and direction", () => {
    const sections = connectionsOf(model, CART);
    expect(sections.map((s) => s.title)).toEqual(["Uses", "Used by"]);
    expect(sections[0].links.map((l) => l.target)).toEqual([MODELS]);
    expect(sections[1].links.map((l) => l.source).sort()).toEqual([PRICING, ROUTES].sort());
    expect(connectionsOf(model, ROUTES).map((s) => s.title)).toEqual(["Uses", "Documented by"]);
    expect(connectionsOf(model, README).map((s) => s.title)).toEqual(["Documents"]);
    expect(connectionsOf(model, "config:pyproject.toml")).toEqual([]);
  });

  it("groups links by the district at their other end", () => {
    const usedBy = connectionsOf(model, CART)[1].links;
    const groups = groupByDistrict(model, CART, usedBy);
    expect(groups.map((g) => [g.districtId, g.links.length])).toEqual([
      ["layer:api", 1],
      ["layer:services", 1],
    ]);
  });

  it("ranks the linked buildings worth a label, both directions", () => {
    const linked = linkedBuildings(model, CART);
    expect(linked.map((l) => l.id).sort()).toEqual([MODELS, PRICING, ROUTES].sort());
    expect(linked.find((l) => l.id === MODELS)!.direction).toBe("out");
    expect(linked.find((l) => l.id === ROUTES)!.direction).toBe("in");
    // Documentation does not get a label.
    expect(linkedBuildings(model, ROUTES).map((l) => l.id)).toEqual([CART]);
  });
});

describe("flows between districts", () => {
  it("sums dependencies across district borders, one flow per direction", () => {
    const flows = districtFlows(modelOf(codebaseGraph));
    expect(flows).toEqual([
      { source: "layer:api", target: "layer:services", count: 1 },
      { source: "layer:services", target: "layer:data", count: 1 },
    ]);
  });

  it("keeps the biggest flows that cover most of the links", () => {
    const flows = [10, 6, 2, 1, 1].map((count, i) => ({ source: `a${i}`, target: `b${i}`, count }));
    expect(strongFlows(flows, 14, 0.8).map((f) => f.count)).toEqual([10, 6]);
    expect(strongFlows(flows, 1, 1).map((f) => f.count)).toEqual([10]);
    expect(strongFlows([], 14, 0.8)).toEqual([]);
  });
});

describe("flow arcs on the map", () => {
  it("draws one arc per flow, between district centres, wider for more links", () => {
    const model = modelOf(largeGraph(200));
    const layout = layoutWorld(model);
    const network = buildFlows(model, layout);
    expect(network.arcs.length).toBe(districtFlows(model).length);
    for (const arc of network.arcs) {
      const rect = layout.districts.find((d) => d.id === arc.flow.source)!.rect;
      expect(arc.from.x).toBeCloseTo(rect.x + rect.w / 2);
      expect(flowPoint(arc, 0)).toEqual(arc.from);
      expect(flowPoint(arc, 1)).toEqual(arc.to);
      expect(network.byDistrict.get(arc.flow.source)).toContain(network.arcs.indexOf(arc));
    }
    const sorted = [...network.arcs].sort((a, b) => b.flow.count - a.flow.count);
    expect(sorted[0].width).toBeGreaterThanOrEqual(sorted[sorted.length - 1].width);
    // Opposite flows bow to opposite sides, so they do not overlap.
    const pair = network.arcs.find((a) => network.arcs.some((b) => b.flow.source === a.flow.target && b.flow.target === a.flow.source));
    if (pair) {
      const back = network.arcs.find((b) => b.flow.source === pair.flow.target && b.flow.target === pair.flow.source)!;
      const p = flowPoint(pair, 0.5);
      const q = flowPoint(back, 0.5);
      expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(1);
    }
  });

  it("shows the strong flows, or all of one district's while it is pointed at", () => {
    const model = modelOf(largeGraph(200));
    const network = buildFlows(model, layoutWorld(model));
    const idle = flowVisibility(network, null, false);
    expect(idle.filter((v) => v > 0).length).toBe(network.arcs.filter((a) => a.strong).length);
    const districtId = network.arcs[0].flow.source;
    const focused = flowVisibility(network, districtId, false);
    network.arcs.forEach((arc, i) => {
      const mine = arc.flow.source === districtId || arc.flow.target === districtId;
      expect(focused[i]).toBe(mine ? 1 : 0);
    });
    expect(Math.max(...flowVisibility(network, null, true))).toBeLessThan(0.5);
  });
});
