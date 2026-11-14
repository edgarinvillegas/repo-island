import { describe, expect, it } from "vitest";
import { parseGraph } from "../src/graph/load";
import { buildModel, UNZONED_ID } from "../src/graph/model";
import { codebaseGraph, knowledgeGraph, noLayersGraph, tinyGraph } from "./fixtures";

const modelOf = (raw: unknown) => buildModel(parseGraph(raw).graph);

describe("parseGraph", () => {
  it("rejects input that is not a graph", () => {
    expect(() => parseGraph(null)).toThrow();
    expect(() => parseGraph([])).toThrow();
    expect(() => parseGraph({ nodes: [] })).toThrow();
  });

  it("drops dangling edges and reports them", () => {
    const { graph, warnings } = parseGraph(codebaseGraph);
    expect(graph.edges).toHaveLength(codebaseGraph.edges.length - 1);
    expect(warnings.join(" ")).toMatch(/1 edge/);
  });

  it("drops unknown ids from layers and tour, and sorts the tour", () => {
    const { graph } = parseGraph(codebaseGraph);
    expect(graph.layers.find((l) => l.id === "layer:empty")!.nodeIds).toEqual([]);
    expect(graph.tour.map((t) => t.title)).toEqual(["Start", "Cart"]);
    expect(graph.tour[0].nodeIds).toEqual(["document:README.md"]);
  });

  it("fills defaults for a minimal node", () => {
    const { graph } = parseGraph(tinyGraph, "fallback");
    expect(graph.project.name).toBe("fallback");
    expect(graph.kind).toBe("codebase");
    expect(graph.nodes[0]).toMatchObject({
      id: "only",
      name: "only",
      type: "unknown",
      complexity: "simple",
      tags: [],
    });
  });

  it("drops duplicate node ids", () => {
    const { graph, warnings } = parseGraph({ nodes: [{ id: "a" }, { id: "a" }, {}] });
    expect(graph.nodes).toHaveLength(1);
    expect(warnings).toHaveLength(2);
  });

  it("keeps unknown node and edge types", () => {
    const { graph } = parseGraph({
      nodes: [{ id: "a", type: "hologram" }, { id: "b" }],
      edges: [{ source: "a", target: "b", type: "teleports" }],
    });
    expect(graph.nodes[0].type).toBe("hologram");
    expect(graph.edges[0]).toMatchObject({ type: "teleports", weight: 0.5 });
  });
});

describe("buildModel with layers", () => {
  const model = modelOf(codebaseGraph);

  it("makes one building per top-level node and rooms from containment", () => {
    expect(model.grouping).toBe("layers");
    expect(model.buildings.size).toBe(6);
    const cart = model.buildings.get("file:app/services/cart.py")!;
    expect(cart.rooms.map((r) => [r.node.name, r.depth])).toEqual([
      ["Cart", 1],
      ["Cart.total", 2],
    ]);
    expect(cart.lines).toBe(200);
  });

  it("maps every node to its building", () => {
    expect(model.buildingOf.size).toBe(codebaseGraph.nodes.length);
    expect(model.buildingOf.get("function:app/services/cart.py:Cart.total")).toBe(
      "file:app/services/cart.py",
    );
  });

  it("turns layers into districts, skips empty ones, zones the rest as Unzoned", () => {
    expect(model.districts.map((d) => d.name)).toEqual(["API", "Services", "Data", "Unzoned"]);
    const unzoned = model.districts.find((d) => d.id === UNZONED_ID)!;
    expect(unzoned.buildingCount).toBe(2);
  });

  it("groups a district's buildings into blocks, folding small directories into the parent", () => {
    const services = model.districts.find((d) => d.name === "Services")!;
    expect(services.blocks.map((b) => b.name)).toEqual(["app"]);
    expect(services.blocks[0].buildingIds).toHaveLength(2);
    for (const b of model.buildings.values()) {
      expect(model.districts.some((d) => d.blocks.some((k) => k.id === b.blockId))).toBe(true);
    }
  });

  it("keeps a directory as its own block once it has enough buildings", () => {
    const files = ["a/x/1", "a/x/2", "a/x/3", "a/y/1", "a/2"].map((p) => ({ id: p, filePath: p }));
    const blocks = modelOf({ nodes: files }).districts[0].blocks;
    expect(blocks.map((b) => [b.name, b.buildingIds.length])).toEqual([
      ["a", 2],
      ["a/x", 3],
    ]);
  });

  it("merges edges between rooms into links between buildings", () => {
    const link = model.links.find(
      (l) => l.source === "file:app/api/routes.py" && l.target === "file:app/services/cart.py",
    )!;
    expect(link.types).toEqual({ calls: 1, imports: 1 });
    expect(link.weight).toBe(2);
    expect(model.links.every((l) => l.source !== l.target)).toBe(true);
  });

  it("marks the most depended-on building as the landmark", () => {
    const landmarks = [...model.buildings.values()].filter((b) => b.landmark);
    expect(landmarks.map((b) => b.id)).toEqual(["file:app/services/cart.py"]);
    expect(landmarks[0].fanIn).toBe(2);
  });

  it("zones a building through its rooms when only they are in a layer", () => {
    const raw = {
      nodes: [{ id: "f" }, { id: "fn" }],
      edges: [{ source: "f", target: "fn", type: "contains" }],
      layers: [{ id: "l", name: "L", nodeIds: ["fn"] }],
    };
    expect(modelOf(raw).buildings.get("f")!.districtId).toBe("l");
  });

  it("survives containment cycles", () => {
    const raw = {
      nodes: [{ id: "a" }, { id: "b" }],
      edges: [
        { source: "a", target: "b", type: "contains" },
        { source: "b", target: "a", type: "contains" },
      ],
    };
    const cyclic = modelOf(raw);
    expect([...cyclic.buildings.keys()]).toEqual(["a"]);
  });
});

describe("buildModel fallbacks", () => {
  it("groups by top-level directory when there are no layers", () => {
    const model = modelOf(noLayersGraph);
    expect(model.grouping).toBe("directory");
    expect(model.districts.map((d) => d.name)).toEqual(["(root)", "app"]);
    expect(model.districts[1].blocks.map((b) => b.name)).toEqual(["app"]);
  });

  it("groups by node type when there are no file paths", () => {
    const model = modelOf(knowledgeGraph);
    expect(model.kind).toBe("knowledge");
    expect(model.grouping).toBe("type");
    expect(model.districts.map((d) => d.name)).toEqual(["articles", "claims", "entitys", "topics"]);
  });

  it("builds a one-building world from a single node", () => {
    const model = modelOf(tinyGraph);
    expect(model.buildings.size).toBe(1);
    expect(model.districts).toHaveLength(1);
    expect(model.links).toEqual([]);
  });
});
