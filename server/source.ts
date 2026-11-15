// Node-side access to the source files of a world's project. Only files the
// knowledge graph names can be read, and only from inside the project folder.
import { existsSync, openSync, readSync, closeSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, resolve, sep } from "node:path";
import { GRAPH_FILE } from "./worlds.ts";

/** Files larger than this are not served. */
export const MAX_SOURCE_BYTES = 400 * 1024;

export interface SourceIndex {
  /** Project folder the graph's file paths are relative to; null when it cannot be found. */
  root: string | null;
  /** Every `filePath` the graph names. */
  paths: Set<string>;
}

export type SourceResult =
  | { ok: true; text: string }
  | { ok: false; status: 403 | 404 | 413 | 415; error: string };

/** File paths named by the nodes of a parsed graph. Tolerates anything that is not a graph. */
export function graphFilePaths(raw: unknown): Set<string> {
  const paths = new Set<string>();
  const nodes = (raw as { nodes?: unknown } | null)?.nodes;
  if (!Array.isArray(nodes)) return paths;
  for (const node of nodes) {
    const filePath = (node as { filePath?: unknown } | null)?.filePath;
    if (typeof filePath === "string" && filePath.length > 0) paths.add(filePath);
  }
  return paths;
}

/**
 * The project folder for a graph file. understand-anything writes
 * `<project>/<output folder>/knowledge-graph.json`, so the project is two
 * levels up; a graph file kept elsewhere may sit in the project folder itself.
 * A folder counts when at least half of a sample of the graph's paths exist in it.
 */
export function resolveSourceRoot(graphFile: string, paths: Set<string>): string | null {
  if (paths.size === 0) return null;
  const here = dirname(resolve(graphFile));
  const candidates = basename(graphFile) === GRAPH_FILE ? [dirname(here), here] : [here, dirname(here)];
  const sample = [...paths].slice(0, 20);
  for (const candidate of candidates) {
    const found = sample.filter((p) => existsSync(resolve(candidate, p))).length;
    if (found * 2 >= sample.length) return candidate;
  }
  return null;
}

const cache = new Map<string, { mtime: number; index: SourceIndex }>();

/** The source index of a graph file, re-read only when the file changes. */
export function sourceIndex(graphFile: string): SourceIndex {
  const mtime = statSync(graphFile).mtimeMs;
  const hit = cache.get(graphFile);
  if (hit && hit.mtime === mtime) return hit.index;
  let paths = new Set<string>();
  try {
    paths = graphFilePaths(JSON.parse(readFileSync(graphFile, "utf8")));
  } catch {
    /* not a readable graph: no source */
  }
  const index = { root: resolveSourceRoot(graphFile, paths), paths };
  cache.set(graphFile, { mtime, index });
  return index;
}

function looksBinary(file: string): boolean {
  const buffer = Buffer.alloc(8192);
  const fd = openSync(file, "r");
  try {
    const read = readSync(fd, buffer, 0, buffer.length, 0);
    return buffer.subarray(0, read).includes(0);
  } finally {
    closeSync(fd);
  }
}

/** Reads one source file, refusing anything the graph does not name or that leaves the project. */
export function readSource(index: SourceIndex, filePath: string): SourceResult {
  if (!index.root) return { ok: false, status: 404, error: "This world has no source files" };
  if (!index.paths.has(filePath)) return { ok: false, status: 403, error: "Not a file of this world" };
  const target = resolve(index.root, filePath);
  if (!existsSync(target) || !statSync(target).isFile()) {
    return { ok: false, status: 404, error: "The file is no longer there" };
  }
  // Resolve links on both sides, so a link inside the project cannot point out of it.
  const root = realpathSync(index.root);
  const real = realpathSync(target);
  if (!real.startsWith(root + sep)) return { ok: false, status: 403, error: "Outside the project" };
  if (statSync(real).size > MAX_SOURCE_BYTES) return { ok: false, status: 413, error: "The file is too large to show" };
  if (looksBinary(real)) return { ok: false, status: 415, error: "Not a text file" };
  return { ok: true, text: readFileSync(real, "utf8") };
}
