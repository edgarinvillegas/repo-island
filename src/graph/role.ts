// What part a building plays in the project, worked out from the node's type,
// its tags and its file path. The role decides the building's silhouette, so
// tests, docs, configuration and infrastructure can be told from code at a glance.
import type { GraphNode } from "./types";

export const ROLES = ["code", "test", "docs", "config", "api", "ui", "data", "infra", "entry"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_INFO: Record<Role, { name: string; shape: string }> = {
  code: { name: "Code", shape: "tower, stepped when complex" },
  entry: { name: "Entry point", shape: "spire on a wide base" },
  api: { name: "API route", shape: "gate: two pillars and a link on one slab" },
  ui: { name: "UI", shape: "glass block with big panes" },
  data: { name: "Data", shape: "four storage tanks on one slab" },
  test: { name: "Test", shape: "core inside corner scaffolding on one slab" },
  docs: { name: "Docs", shape: "low stepped library" },
  config: { name: "Config", shape: "low bunker" },
  infra: { name: "Infrastructure", shape: "plant with chimneys" },
};

const TYPE_ROLE: Record<string, Role> = {
  document: "docs",
  article: "docs",
  source: "docs",
  claim: "docs",
  topic: "docs",
  resource: "infra",
  service: "infra",
  pipeline: "infra",
  config: "config",
  table: "data",
  schema: "data",
  endpoint: "api",
  page: "ui",
  screen: "ui",
  component: "ui",
  componentSet: "ui",
  instance: "ui",
  token: "ui",
};

const TEST_PATH = /(^|\/)(tests?|__tests__|specs?|e2e)\/|\.(test|spec)\.[^/]+$|(^|\/)test_[^/]+$|_test\.[^/]+$|(^|\/)conftest\.py$/i;
const API_PATH = /(^|\/)api\/(.*\/)?route\.[^/]+$|(^|\/)(routes?|controllers?|handlers?|endpoints?)\//i;
const INFRA_NAME = /(^|\/)(dockerfile[^/]*|docker-compose[^/]*|\.dockerignore|makefile|jenkinsfile)$/i;

const EXT_ROLE: Record<string, Role> = {
  md: "docs",
  mdx: "docs",
  rst: "docs",
  adoc: "docs",
  txt: "docs",
  tf: "infra",
  tfvars: "infra",
  hcl: "infra",
  tftpl: "infra",
  json: "config",
  yaml: "config",
  yml: "config",
  toml: "config",
  ini: "config",
  env: "config",
  example: "config",
  lock: "config",
  sql: "data",
  prisma: "data",
  tsx: "ui",
  jsx: "ui",
  vue: "ui",
  svelte: "ui",
  css: "ui",
  scss: "ui",
  html: "ui",
};

const TAG_ROLE: Array<[Role, string[]]> = [
  ["test", ["test", "tests", "testing", "unit-test", "integration-test", "e2e"]],
  ["infra", ["terraform", "docker", "ci-cd", "infrastructure", "kubernetes", "iac"]],
  ["api", ["api-handler", "endpoint", "nextjs-route", "route-handler", "controller", "bff-proxy", "rest-api"]],
  ["data", ["data-model", "schema", "database", "migration", "orm", "repository", "model"]],
  ["ui", ["component", "react", "ui", "page", "layout", "view", "frontend"]],
  ["entry", ["entry-point", "entrypoint", "main", "cli", "bootstrap"]],
  ["config", ["configuration", "config", "settings"]],
  ["docs", ["documentation", "docs"]],
];

function extensionOf(filePath: string): string {
  const name = filePath.slice(filePath.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/**
 * The role of a top-level node. A test path wins over everything; then a
 * node type that names a role; then the file's kind (name, extension); then
 * the path and the tags; anything left is plain code.
 */
export function roleOf(node: GraphNode): Role {
  const path = node.filePath ?? "";
  if (TEST_PATH.test(path)) return "test";
  const byType = TYPE_ROLE[node.type];
  if (byType) return byType;
  if (INFRA_NAME.test(path)) return "infra";
  const byExtension = EXT_ROLE[extensionOf(path)];
  // A component file can still be an API route or an entry point: its path and tags decide.
  if (byExtension && byExtension !== "ui") return byExtension;
  if (API_PATH.test(path)) return "api";
  const tags = new Set(node.tags.map((tag) => tag.toLowerCase()));
  for (const [role, names] of TAG_ROLE) {
    if (names.some((name) => tags.has(name))) return role;
  }
  return byExtension ?? "code";
}
