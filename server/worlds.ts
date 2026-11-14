// Node-side world registry: resolves where each world's knowledge graph lives.
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export const GRAPH_FILE = "knowledge-graph.json";
/** Output folder names understand-anything is known to use. */
export const OUTPUT_DIRS = [".ua", ".understand-anything"];

export interface WorldEntry {
  name: string;
  /** Path as configured (project folder, output folder or JSON file). */
  path: string;
  /** Absolute path of the graph JSON, or null when it cannot be found. */
  graphFile: string | null;
}

/**
 * Accepts a JSON file, an output folder holding knowledge-graph.json,
 * or a project folder holding one of the known output folders.
 */
export function resolveGraphFile(input: string): string | null {
  if (!existsSync(input)) return null;
  if (statSync(input).isFile()) return input.endsWith(".json") ? input : null;
  const direct = join(input, GRAPH_FILE);
  if (existsSync(direct)) return direct;
  for (const dir of OUTPUT_DIRS) {
    const nested = join(input, dir, GRAPH_FILE);
    if (existsSync(nested)) return nested;
  }
  return null;
}

/** A readable default name for a world given only its path. */
export function worldNameFromPath(input: string): string {
  const abs = resolve(input);
  const base = basename(abs);
  if (base.endsWith(".json")) {
    const parent = basename(dirname(abs));
    if (base !== GRAPH_FILE) return base.replace(/\.json$/, "");
    return OUTPUT_DIRS.includes(parent) ? basename(dirname(dirname(abs))) : parent;
  }
  return OUTPUT_DIRS.includes(base) ? basename(dirname(abs)) : base;
}

interface WorldsConfig {
  worlds?: Array<{ name?: string; path?: string }>;
}

/**
 * Reads worlds.json (paths relative to its folder) and optionally adds one
 * extra world from the command line. The extra world wins on a name clash
 * and is listed first.
 */
export function loadWorlds(configFile: string, extraPath?: string): WorldEntry[] {
  const worlds: WorldEntry[] = [];
  if (existsSync(configFile)) {
    const config = JSON.parse(readFileSync(configFile, "utf8")) as WorldsConfig;
    const root = dirname(resolve(configFile));
    for (const item of config.worlds ?? []) {
      if (!item.path) continue;
      const abs = resolve(root, item.path);
      worlds.push({
        name: item.name ?? worldNameFromPath(abs),
        path: item.path,
        graphFile: resolveGraphFile(abs),
      });
    }
  }
  if (extraPath) {
    const abs = resolve(extraPath);
    const extra: WorldEntry = {
      name: worldNameFromPath(abs),
      path: extraPath,
      graphFile: resolveGraphFile(abs),
    };
    return [extra, ...worlds.filter((w) => w.name !== extra.name)];
  }
  return worlds;
}
