import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  graphFilePaths,
  MAX_SOURCE_BYTES,
  readSource,
  resolveSourceRoot,
  sourceIndex,
} from "../server/source";

let root: string;
let graphFile: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "ua-game-source-"));
  mkdirSync(join(root, "project/.ua"), { recursive: true });
  mkdirSync(join(root, "project/src"), { recursive: true });
  writeFileSync(join(root, "project/src/a.ts"), "export const a = 1;\n");
  writeFileSync(join(root, "project/src/big.ts"), "x".repeat(MAX_SOURCE_BYTES + 1));
  writeFileSync(join(root, "project/src/image.png"), Buffer.from([137, 80, 78, 71, 0, 1, 2, 3]));
  writeFileSync(join(root, "project/unlisted.ts"), "secret");
  writeFileSync(join(root, "outside.txt"), "outside the project");
  symlinkSync(join(root, "outside.txt"), join(root, "project/src/link.ts"));
  graphFile = join(root, "project/.ua/knowledge-graph.json");
  writeFileSync(
    graphFile,
    JSON.stringify({
      nodes: [
        { id: "a", filePath: "src/a.ts" },
        { id: "fn", filePath: "src/a.ts" },
        { id: "big", filePath: "src/big.ts" },
        { id: "img", filePath: "src/image.png" },
        { id: "link", filePath: "src/link.ts" },
        { id: "gone", filePath: "src/gone.ts" },
        { id: "up", filePath: "../outside.txt" },
        { id: "concept" },
      ],
    }),
  );
});

describe("graphFilePaths", () => {
  it("collects the distinct file paths and tolerates anything else", () => {
    expect(graphFilePaths({ nodes: [{ filePath: "a" }, { filePath: "a" }, { filePath: 3 }, null, {}] })).toEqual(
      new Set(["a"]),
    );
    expect(graphFilePaths(null).size).toBe(0);
    expect(graphFilePaths({ nodes: "no" }).size).toBe(0);
  });
});

describe("resolveSourceRoot", () => {
  it("finds the project above the output folder", () => {
    expect(resolveSourceRoot(graphFile, new Set(["src/a.ts"]))).toBe(join(root, "project"));
  });

  it("accepts a graph file kept in the project folder itself", () => {
    const loose = join(root, "project/graph.json");
    writeFileSync(loose, "{}");
    expect(resolveSourceRoot(loose, new Set(["src/a.ts"]))).toBe(join(root, "project"));
  });

  it("gives up when the files are nowhere near, or the graph names none", () => {
    expect(resolveSourceRoot(graphFile, new Set(["nope/x.ts", "nope/y.ts"]))).toBeNull();
    expect(resolveSourceRoot(graphFile, new Set())).toBeNull();
  });
});

describe("readSource", () => {
  it("reads a file the graph names", () => {
    const index = sourceIndex(graphFile);
    expect(index.root).toBe(join(root, "project"));
    expect(readSource(index, "src/a.ts")).toEqual({ ok: true, text: "export const a = 1;\n" });
  });

  it("refuses files the graph does not name, even inside the project", () => {
    const index = sourceIndex(graphFile);
    expect(readSource(index, "unlisted.ts")).toMatchObject({ ok: false, status: 403 });
    expect(readSource(index, "")).toMatchObject({ ok: false, status: 403 });
    expect(readSource(index, "../../etc/passwd")).toMatchObject({ ok: false, status: 403 });
  });

  it("refuses paths that leave the project, directly or through a link", () => {
    const index = sourceIndex(graphFile);
    expect(readSource(index, "../outside.txt")).toMatchObject({ ok: false, status: 403 });
    expect(readSource(index, "src/link.ts")).toMatchObject({ ok: false, status: 403 });
  });

  it("refuses missing, oversized and binary files", () => {
    const index = sourceIndex(graphFile);
    expect(readSource(index, "src/gone.ts")).toMatchObject({ ok: false, status: 404 });
    expect(readSource(index, "src/big.ts")).toMatchObject({ ok: false, status: 413 });
    expect(readSource(index, "src/image.png")).toMatchObject({ ok: false, status: 415 });
  });

  it("serves nothing for a world without a project folder", () => {
    expect(readSource({ root: null, paths: new Set(["src/a.ts"]) }, "src/a.ts")).toMatchObject({
      ok: false,
      status: 404,
    });
  });
});
