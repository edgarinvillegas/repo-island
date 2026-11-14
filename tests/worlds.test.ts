import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { loadWorlds, resolveGraphFile, worldNameFromPath } from "../server/worlds";

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "ua-game-"));
  for (const dir of ["alpha/.ua", "beta/.understand-anything", "gamma/out", "empty"]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  writeFileSync(join(root, "alpha/.ua/knowledge-graph.json"), "{}");
  writeFileSync(join(root, "beta/.understand-anything/knowledge-graph.json"), "{}");
  writeFileSync(join(root, "gamma/out/knowledge-graph.json"), "{}");
  writeFileSync(join(root, "custom.json"), "{}");
  writeFileSync(
    join(root, "worlds.json"),
    JSON.stringify({
      worlds: [
        { name: "Alpha", path: "alpha/.ua" },
        { path: "beta" },
        { name: "broken", path: "nowhere" },
        { name: "no-path" },
      ],
    }),
  );
});

describe("resolveGraphFile", () => {
  it("accepts a project folder, an output folder of any name, or a JSON file", () => {
    expect(resolveGraphFile(join(root, "alpha"))).toBe(join(root, "alpha/.ua/knowledge-graph.json"));
    expect(resolveGraphFile(join(root, "beta"))).toBe(
      join(root, "beta/.understand-anything/knowledge-graph.json"),
    );
    expect(resolveGraphFile(join(root, "gamma/out"))).toBe(join(root, "gamma/out/knowledge-graph.json"));
    expect(resolveGraphFile(join(root, "custom.json"))).toBe(join(root, "custom.json"));
  });

  it("returns null when there is no graph", () => {
    expect(resolveGraphFile(join(root, "empty"))).toBeNull();
    expect(resolveGraphFile(join(root, "nowhere"))).toBeNull();
  });
});

describe("worldNameFromPath", () => {
  it("names a world after its project", () => {
    expect(worldNameFromPath("/x/shop")).toBe("shop");
    expect(worldNameFromPath("/x/shop/.ua")).toBe("shop");
    expect(worldNameFromPath("/x/shop/.ua/knowledge-graph.json")).toBe("shop");
    expect(worldNameFromPath("/x/out/knowledge-graph.json")).toBe("out");
    expect(worldNameFromPath("/x/custom.json")).toBe("custom");
  });
});

describe("loadWorlds", () => {
  it("reads the config with paths relative to it", () => {
    const worlds = loadWorlds(join(root, "worlds.json"));
    expect(worlds.map((w) => [w.name, w.graphFile !== null])).toEqual([
      ["Alpha", true],
      ["beta", true],
      ["broken", false],
    ]);
  });

  it("puts the command-line world first and lets it replace a same-named one", () => {
    const worlds = loadWorlds(join(root, "worlds.json"), join(root, "beta"));
    expect(worlds.map((w) => w.name)).toEqual(["beta", "Alpha", "broken"]);
    const extra = loadWorlds(join(root, "worlds.json"), join(root, "gamma/out"));
    expect(extra[0]).toMatchObject({ name: "out" });
    expect(extra).toHaveLength(4);
  });

  it("works without a config file", () => {
    expect(loadWorlds(join(root, "missing.json"))).toEqual([]);
    expect(loadWorlds(join(root, "missing.json"), join(root, "alpha"))).toHaveLength(1);
  });
});
