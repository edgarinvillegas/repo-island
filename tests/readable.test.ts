import { describe, expect, it } from "vitest";
import { escapeHtml, languageOf, splitHighlighted } from "../src/game/code";
import { emptySave, markMode, parseSave } from "../src/game/progress";
import { buildFileTree, foldersTo, NO_PATH, type TreeFolder } from "../src/graph/fileTree";
import { parseGraph } from "../src/graph/load";
import { buildModel } from "../src/graph/model";
import { roleOf, ROLE_INFO, ROLES, type Role } from "../src/graph/role";
import type { GraphNode } from "../src/graph/types";
import { buildingParts } from "../src/world/buildings";
import { layoutWorld, type Lot } from "../src/world/layout";
import { codebaseGraph, knowledgeGraph, largeGraph, noLayersGraph, tinyGraph } from "./fixtures";

const node = (over: Partial<GraphNode>): GraphNode => ({
  id: "n",
  type: "file",
  name: "n",
  summary: "",
  tags: [],
  complexity: "simple",
  ...over,
});

describe("roleOf", () => {
  it("reads the role from the node type", () => {
    expect(roleOf(node({ type: "document", filePath: "README.md" }))).toBe("docs");
    expect(roleOf(node({ type: "resource", filePath: "infra/main.tf" }))).toBe("infra");
    expect(roleOf(node({ type: "service", filePath: "docker-compose.yml" }))).toBe("infra");
    expect(roleOf(node({ type: "pipeline", filePath: ".github/workflows/ci.yml" }))).toBe("infra");
    expect(roleOf(node({ type: "config", filePath: "tsconfig.json" }))).toBe("config");
    expect(roleOf(node({ type: "table" }))).toBe("data");
    expect(roleOf(node({ type: "endpoint" }))).toBe("api");
    expect(roleOf(node({ type: "screen" }))).toBe("ui");
  });

  it("reads the role of a plain file from its path, extension and tags", () => {
    expect(roleOf(node({ filePath: "tests/test_audit.py" }))).toBe("test");
    expect(roleOf(node({ filePath: "src/audit.test.ts", tags: ["component"] }))).toBe("test");
    expect(roleOf(node({ filePath: "web/app/api/chat/route.ts" }))).toBe("api");
    expect(roleOf(node({ filePath: "web/components/Chat.tsx" }))).toBe("ui");
    expect(roleOf(node({ filePath: "web/app/api/chat/route.tsx" }))).toBe("api");
    expect(roleOf(node({ filePath: "Dockerfile.ec2" }))).toBe("infra");
    expect(roleOf(node({ filePath: "docs/guide.md" }))).toBe("docs");
    expect(roleOf(node({ filePath: "settings.toml" }))).toBe("config");
    expect(roleOf(node({ filePath: "app/models.py", tags: ["data-model"] }))).toBe("data");
    expect(roleOf(node({ filePath: "app/main.py", tags: ["entry-point"] }))).toBe("entry");
    expect(roleOf(node({ filePath: "app/server.py", tags: ["API-Handler"] }))).toBe("api");
    expect(roleOf(node({ filePath: "app/scoring.py", tags: ["utility"] }))).toBe("code");
  });

  it("gives every node a known role, whatever the graph", () => {
    expect(roleOf(node({ type: "something-new" }))).toBe("code");
    for (const raw of [codebaseGraph, noLayersGraph, knowledgeGraph, tinyGraph, largeGraph(50)]) {
      const model = buildModel(parseGraph(raw).graph);
      for (const b of model.buildings.values()) expect(ROLES).toContain(b.role);
    }
    for (const role of ROLES) expect(ROLE_INFO[role].name).toBeTruthy();
  });
});

describe("buildingParts by role", () => {
  const lot: Lot = { buildingId: "b", districtId: "d", blockId: "k", x: 10, z: 20, w: 20, d: 16, h: 60, landmark: false, seed: 0.5 };

  it("keeps every shape inside its lot, reaching the lot's height, with nothing floating", () => {
    for (const role of ROLES) {
      const parts = buildingParts(lot, "complex", role);
      expect(Math.max(...parts.map((p) => p.y + p.h))).toBeCloseTo(60);
      for (const part of parts) {
        expect(part.w).toBeGreaterThan(0);
        expect(part.d).toBeGreaterThan(0);
        expect(part.h).toBeGreaterThan(0);
        expect(part.cx - part.w / 2).toBeGreaterThanOrEqual(10 - 1e-9);
        expect(part.cx + part.w / 2).toBeLessThanOrEqual(30 + 1e-9);
        expect(part.cz - part.d / 2).toBeGreaterThanOrEqual(20 - 1e-9);
        expect(part.cz + part.d / 2).toBeLessThanOrEqual(36 + 1e-9);
        // A raised part rests on one below that reaches its base and covers its footprint.
        if (part.y > 0) {
          const rests = parts.some(
            (below) =>
              below !== part &&
              Math.abs(below.y + below.h - part.y) < 1e-6 &&
              below.cx - below.w / 2 <= part.cx - part.w / 2 + 1e-6 &&
              below.cx + below.w / 2 >= part.cx + part.w / 2 - 1e-6 &&
              below.cz - below.d / 2 <= part.cz - part.d / 2 + 1e-6 &&
              below.cz + below.d / 2 >= part.cz + part.d / 2 - 1e-6,
          );
          expect(rests, `${role} part at ${part.y}`).toBe(true);
        }
      }
    }
  });

  it("gives each role its own silhouette, and tiny lots a plain box", () => {
    const outline = (role: Role) =>
      JSON.stringify(buildingParts(lot, "simple", role).map((p) => [p.cx, p.cz, p.w, p.d, p.y, p.h]));
    const shaped = ROLES.filter((role) => role !== "code" && role !== "ui");
    expect(new Set(shaped.map(outline)).size).toBe(shaped.length);
    for (const role of shaped) expect(outline(role)).not.toBe(outline("code"));
    for (const role of ROLES) expect(buildingParts({ ...lot, w: 5 }, "complex", role)).toHaveLength(1);
  });

  it("keeps docs, config and infrastructure lower than the same file as code", () => {
    const graph = (type: string) => ({
      nodes: [{ id: "a", type, name: "a", filePath: "a.x", lineRange: [1, 400] }],
    });
    const height = (type: string) => layoutWorld(buildModel(parseGraph(graph(type)).graph)).lots.get("a")!.h;
    expect(height("document")).toBeLessThan(height("file"));
    expect(height("config")).toBeLessThan(height("file"));
    expect(height("resource")).toBeLessThan(height("file"));
  });
});

describe("file tree", () => {
  const model = buildModel(parseGraph(codebaseGraph).graph);
  const tree = buildFileTree(model);
  const files = (folder: TreeFolder): string[] =>
    folder.children.flatMap((c) => (c.kind === "file" ? [c.buildingId] : files(c)));

  it("holds every building exactly once", () => {
    expect(files(tree).sort()).toEqual([...model.buildings.keys()].sort());
    expect(tree.buildingIds.sort()).toEqual([...model.buildings.keys()].sort());
  });

  it("lists folders before files, by name, and counts what is below each folder", () => {
    const check = (folder: TreeFolder) => {
      const kinds = folder.children.map((c) => c.kind);
      expect(kinds.lastIndexOf("folder")).toBeLessThan(kinds.includes("file") ? kinds.indexOf("file") : Infinity);
      expect(folder.buildingIds.sort()).toEqual(files(folder).sort());
      for (const child of folder.children) if (child.kind === "folder") check(child);
    };
    check(tree);
  });

  it("joins a chain of single folders into one line", () => {
    const graph = {
      nodes: [
        { id: "a", type: "file", name: "a.ts", filePath: "src/app/api/a.ts" },
        { id: "b", type: "file", name: "b.ts", filePath: "src/app/api/deep/b.ts" },
        { id: "c", type: "file", name: "c.ts", filePath: "c.ts" },
      ],
    };
    const root = buildFileTree(buildModel(parseGraph(graph).graph));
    expect(root.children.map((c) => c.name)).toEqual(["src/app/api", "c.ts"]);
    const api = root.children[0] as TreeFolder;
    expect(api.path).toBe("src/app/api");
    expect(api.children.map((c) => c.name)).toEqual(["deep", "a.ts"]);
    expect(foldersTo(root, "b")).toEqual(["", "src/app/api", "src/app/api/deep"]);
    expect(foldersTo(root, "missing")).toEqual([]);
  });

  it("puts buildings without a file path in a folder of their own", () => {
    const root = buildFileTree(buildModel(parseGraph(knowledgeGraph).graph));
    expect(files(root).length).toBe(buildModel(parseGraph(knowledgeGraph).graph).buildings.size);
    expect(root.children.some((c) => c.kind === "folder" && c.name.startsWith(NO_PATH))).toBe(true);
  });
});

describe("code helpers", () => {
  it("names the language of a file, or none", () => {
    expect(languageOf("web/app/page.tsx")).toBe("typescript");
    expect(languageOf("app/main.py")).toBe("python");
    expect(languageOf("Dockerfile.ec2")).toBe("dockerfile");
    expect(languageOf("infra/main.tf")).toBe("ini");
    expect(languageOf("LICENSE")).toBeNull();
    expect(languageOf("data.unknownext")).toBeNull();
  });

  it("escapes HTML", () => {
    expect(escapeHtml("a < b && c > d")).toBe("a &lt; b &amp;&amp; c &gt; d");
  });

  it("cuts highlighted code into lines that are each valid on their own", () => {
    expect(splitHighlighted("a\nb\n")).toEqual(["a", "b", ""]);
    const html = '<span class="c">/* one\ntwo <span class="d">x\ny</span> */</span>\nplain';
    expect(splitHighlighted(html)).toEqual([
      '<span class="c">/* one</span>',
      '<span class="c">two <span class="d">x</span></span>',
      '<span class="c"><span class="d">y</span> */</span>',
      "plain",
    ]);
  });
});

describe("play mode in the save", () => {
  it("defaults to explore, survives a round trip and tolerates old saves", () => {
    expect(emptySave("w").mode).toBe("explore");
    const saved = markMode(emptySave("w"), "missions");
    expect(parseSave(JSON.stringify(saved), "w").mode).toBe("missions");
    expect(markMode(saved, "missions")).toBe(saved);
    expect(parseSave(JSON.stringify({ version: 1, visited: [], tourStep: 0 }), "w").mode).toBe("explore");
    expect(parseSave(JSON.stringify({ version: 1, visited: [], mode: "nonsense" }), "w").mode).toBe("explore");
  });
});
