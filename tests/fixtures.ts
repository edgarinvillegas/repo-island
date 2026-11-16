// Small hand-made graphs covering the shapes a world must cope with.

const node = (id: string, type: string, extra: Record<string, unknown> = {}) => ({
  id,
  type,
  name: id.split(/[:/]/).pop(),
  summary: `Summary of ${id}`,
  tags: [],
  complexity: "simple",
  ...extra,
});
const edge = (source: string, target: string, type: string, weight = 1) => ({
  source,
  target,
  type,
  direction: "forward",
  weight,
});

/** Codebase graph with layers, nested containment and cross-file calls. */
export const codebaseGraph = {
  version: "1.0.0",
  project: { name: "shop", description: "A shop", languages: ["python"], frameworks: [] },
  nodes: [
    node("file:app/api/routes.py", "file", { filePath: "app/api/routes.py", complexity: "moderate" }),
    node("function:app/api/routes.py:checkout", "function", {
      filePath: "app/api/routes.py",
      lineRange: [10, 60],
    }),
    node("file:app/services/cart.py", "file", { filePath: "app/services/cart.py", complexity: "complex" }),
    node("class:app/services/cart.py:Cart", "class", {
      filePath: "app/services/cart.py",
      lineRange: [5, 200],
    }),
    node("function:app/services/cart.py:Cart.total", "function", {
      filePath: "app/services/cart.py",
      lineRange: [20, 40],
    }),
    node("file:app/services/pricing.py", "file", { filePath: "app/services/pricing.py" }),
    node("file:app/db/models.py", "file", { filePath: "app/db/models.py" }),
    node("document:README.md", "document", { filePath: "README.md" }),
    node("config:pyproject.toml", "config", { filePath: "pyproject.toml" }),
  ],
  edges: [
    edge("file:app/api/routes.py", "function:app/api/routes.py:checkout", "contains"),
    edge("file:app/services/cart.py", "class:app/services/cart.py:Cart", "contains"),
    edge("class:app/services/cart.py:Cart", "function:app/services/cart.py:Cart.total", "contains"),
    edge("function:app/api/routes.py:checkout", "function:app/services/cart.py:Cart.total", "calls"),
    edge("file:app/api/routes.py", "file:app/services/cart.py", "imports"),
    edge("file:app/services/pricing.py", "file:app/services/cart.py", "imports"),
    edge("file:app/services/cart.py", "file:app/db/models.py", "imports"),
    edge("document:README.md", "file:app/api/routes.py", "documents"),
    edge("file:app/api/routes.py", "file:missing.py", "imports"),
  ],
  layers: [
    { id: "layer:api", name: "API", description: "HTTP", nodeIds: ["file:app/api/routes.py"] },
    {
      id: "layer:services",
      name: "Services",
      description: "Logic",
      nodeIds: ["file:app/services/cart.py", "file:app/services/pricing.py"],
    },
    { id: "layer:data", name: "Data", description: "Storage", nodeIds: ["file:app/db/models.py"] },
    { id: "layer:empty", name: "Empty", description: "Nothing", nodeIds: ["file:gone.py"] },
  ],
  tour: [
    { order: 2, title: "Cart", description: "The cart", nodeIds: ["file:app/services/cart.py"] },
    { order: 1, title: "Start", description: "Read me", nodeIds: ["document:README.md", "ghost"] },
  ],
};

/** Same nodes and edges, but the analysis produced no layers and no tour. */
export const noLayersGraph = { ...codebaseGraph, layers: [], tour: [] };

/** Knowledge-base graph: no file paths, no layers. */
export const knowledgeGraph = {
  version: "1.0.0",
  kind: "knowledge",
  project: { name: "wiki" },
  nodes: [
    node("topic:pricing", "topic"),
    node("article:discounts", "article"),
    node("article:taxes", "article"),
    node("claim:vat-applies", "claim"),
    node("entity:tax-office", "entity"),
  ],
  edges: [
    edge("article:discounts", "topic:pricing", "categorized_under"),
    edge("article:taxes", "topic:pricing", "categorized_under"),
    edge("claim:vat-applies", "article:taxes", "cites"),
  ],
};

/**
 * One file with calls between its own functions (and a loop), a class with a
 * method, exports, and calls to and from other files.
 */
export const diagramGraph = {
  project: { name: "diagram" },
  nodes: [
    node("file:src/flow.ts", "file", { filePath: "src/flow.ts" }),
    node("function:src/flow.ts:main", "function", { filePath: "src/flow.ts", lineRange: [1, 10] }),
    node("function:src/flow.ts:parse", "function", { filePath: "src/flow.ts", lineRange: [12, 20] }),
    node("function:src/flow.ts:step", "function", { filePath: "src/flow.ts", lineRange: [22, 30] }),
    node("function:src/flow.ts:idle", "function", { filePath: "src/flow.ts", lineRange: [4, 5] }),
    node("class:src/flow.ts:Engine", "class", { filePath: "src/flow.ts", lineRange: [32, 60], tags: ["exported"] }),
    node("function:src/flow.ts:Engine.run", "function", { filePath: "src/flow.ts", lineRange: [34, 50] }),
    node("file:src/helpers.ts", "file", { filePath: "src/helpers.ts" }),
    node("function:src/helpers.ts:clamp", "function", { filePath: "src/helpers.ts", lineRange: [1, 5] }),
    node("file:src/cli.ts", "file", { filePath: "src/cli.ts" }),
  ],
  edges: [
    edge("file:src/flow.ts", "function:src/flow.ts:main", "contains"),
    edge("file:src/flow.ts", "function:src/flow.ts:parse", "contains"),
    edge("file:src/flow.ts", "function:src/flow.ts:step", "contains"),
    edge("file:src/flow.ts", "function:src/flow.ts:idle", "contains"),
    edge("file:src/flow.ts", "class:src/flow.ts:Engine", "contains"),
    edge("class:src/flow.ts:Engine", "function:src/flow.ts:Engine.run", "contains"),
    edge("file:src/helpers.ts", "function:src/helpers.ts:clamp", "contains"),
    edge("file:src/flow.ts", "function:src/flow.ts:main", "exports"),
    edge("function:src/flow.ts:main", "function:src/flow.ts:parse", "calls"),
    edge("function:src/flow.ts:main", "function:src/flow.ts:step", "calls"),
    edge("function:src/flow.ts:main", "function:src/flow.ts:step", "calls"),
    edge("function:src/flow.ts:parse", "function:src/flow.ts:step", "calls"),
    edge("function:src/flow.ts:step", "function:src/flow.ts:main", "calls"),
    edge("function:src/flow.ts:Engine.run", "function:src/flow.ts:step", "calls"),
    edge("function:src/flow.ts:step", "function:src/helpers.ts:clamp", "calls"),
    edge("file:src/cli.ts", "function:src/flow.ts:parse", "calls"),
  ],
};

/**
 * A small app with real descriptions, an entry point, a chain of files using
 * each other, and helpers several files lean on: enough for every mission.
 */
export const missionGraph = (() => {
  const files: [string, string, string[]?][] = [
    ["src/main.ts", "Starts the server: reads the settings, opens the database pool and mounts the routes.", ["entry-point"]],
    ["src/routes.ts", "Maps every HTTP path to its handler and checks the caller's session first."],
    ["src/orders.ts", "Places an order: validates the basket, charges the card and writes the result."],
    ["src/billing.ts", "Talks to the payment provider and retries a charge that timed out."],
    ["src/store.ts", "Reads and writes orders and customers through prepared SQL statements."],
    ["src/pool.ts", "Keeps a fixed number of database connections open and hands them out."],
    ["src/driver.ts", "Speaks the wire protocol of the database: frames, handshake and errors."],
    ["src/logger.ts", "Writes structured log lines with a request id so one call can be traced."],
    ["src/settings.ts", "Loads configuration from the environment and fails early when a value is missing."],
    ["web/cart.tsx", "Shows the basket, lets the customer change quantities and sends the order."],
    ["web/api.ts", "Thin fetch wrapper the pages use to call the server and decode its errors."],
  ];
  const id = (path: string) => `file:${path}`;
  const uses: [string, string][] = [
    ["src/main.ts", "src/routes.ts"],
    ["src/main.ts", "src/settings.ts"],
    ["src/routes.ts", "src/orders.ts"],
    ["src/routes.ts", "src/logger.ts"],
    ["src/orders.ts", "src/billing.ts"],
    ["src/orders.ts", "src/store.ts"],
    ["src/billing.ts", "src/logger.ts"],
    ["src/store.ts", "src/pool.ts"],
    ["src/pool.ts", "src/driver.ts"],
    ["src/pool.ts", "src/settings.ts"],
    ["web/cart.tsx", "web/api.ts"],
  ];
  return {
    project: { name: "orders" },
    nodes: files.map(([path, summary, tags]) => node(id(path), "file", { filePath: path, summary, tags: tags ?? [] })),
    edges: uses.map(([source, target]) => edge(id(source), id(target), "imports")),
    layers: [
      { id: "layer:server", name: "Server", description: "The API", nodeIds: files.slice(0, 5).map(([path]) => id(path)) },
      { id: "layer:infra", name: "Plumbing", description: "Shared parts", nodeIds: files.slice(5, 9).map(([path]) => id(path)) },
      { id: "layer:web", name: "Web", description: "The pages", nodeIds: files.slice(9).map(([path]) => id(path)) },
    ],
    tour: [
      { order: 1, title: "Start", description: "Where it boots", nodeIds: [id("src/main.ts"), id("src/routes.ts")] },
      { order: 2, title: "Orders", description: "The core", nodeIds: [id("src/orders.ts")] },
      { order: 3, title: "Nowhere", description: "No place", nodeIds: [] },
    ],
  };
})();

/** The smallest valid graph: a single node and nothing else. */
export const tinyGraph = { nodes: [{ id: "only" }] };

/** A big synthetic codebase to exercise the layout at scale. */
export function largeGraph(files = 600) {
  const nodes = [];
  const edges = [];
  const layers = Array.from({ length: 7 }, (_, i) => ({
    id: `layer:${i}`,
    name: `Layer ${i}`,
    description: "",
    nodeIds: [] as string[],
  }));
  for (let i = 0; i < files; i++) {
    const path = `pkg${i % 23}/sub${i % 5}/file${i}.ts`;
    const id = `file:${path}`;
    nodes.push(
      node(id, "file", {
        filePath: path,
        complexity: ["simple", "moderate", "complex"][i % 3],
      }),
    );
    layers[(i * i) % 7].nodeIds.push(id);
    for (let f = 0; f < i % 9; f++) {
      const fid = `function:${path}:f${f}`;
      nodes.push(node(fid, "function", { filePath: path, lineRange: [f * 30 + 1, f * 30 + 25] }));
      edges.push(edge(id, fid, "contains"));
    }
    if (i > 0) edges.push(edge(id, `file:pkg${(i - 1) % 23}/sub${(i - 1) % 5}/file${i - 1}.ts`, "imports"));
    if (i > 10) edges.push(edge(id, "file:pkg0/sub0/file0.ts", "imports"));
  }
  return { project: { name: "large" }, nodes, edges, layers, tour: [] };
}
