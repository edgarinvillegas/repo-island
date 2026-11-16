// Reads an oracle answer: the file names in it become links to buildings, and
// a last "PATH:" line becomes a path to light in the city. Pure functions.
import type { WorldModel } from "../../graph/model";

interface RefIndex {
  /** File path, label or unique name to building id. */
  exact: Map<string, string>;
  paths: [string, string][];
}

const indexes = new WeakMap<WorldModel, RefIndex>();

function refIndex(model: WorldModel): RefIndex {
  let index = indexes.get(model);
  if (index) return index;
  const exact = new Map<string, string>();
  const paths: [string, string][] = [];
  // A name shared by several buildings names none of them.
  const names = new Map<string, string | null>();
  const name = (text: string, id: string) => names.set(text, names.has(text) && names.get(text) !== id ? null : id);
  for (const b of model.buildings.values()) {
    name(b.node.name, b.id);
    for (const room of b.rooms) name(room.node.name, b.id);
  }
  for (const [text, id] of names) if (id) exact.set(text, id);
  // Labels and paths are unique, and win over a name that happens to match.
  for (const b of model.buildings.values()) exact.set(b.label, b.id);
  for (const b of model.buildings.values()) {
    if (!b.node.filePath) continue;
    exact.set(b.node.filePath, b.id);
    paths.push([b.node.filePath, b.id]);
  }
  index = { exact, paths };
  indexes.set(model, index);
  return index;
}

/**
 * The building a piece of text names: a file path, the end of one, a
 * building's label, or a file, function or class name that only one building has.
 */
export function resolveRef(model: WorldModel, text: string): string | null {
  const index = refIndex(model);
  const ref = text
    .trim()
    .replace(/^\.\//, "")
    .replace(/:\d+(-\d+)?$/, "")
    .replace(/\(\)$/, "");
  if (!ref) return null;
  const hit = index.exact.get(ref);
  if (hit) return hit;
  if (ref.includes("/")) {
    const ends = index.paths.filter(([path]) => path.endsWith(`/${ref}`));
    if (ends.length === 1) return ends[0][1];
  }
  // "Cart.total" names the method "total" of the class "Cart".
  const dot = ref.lastIndexOf(".");
  return dot > 0 && !ref.includes("/") ? (index.exact.get(ref.slice(dot + 1)) ?? null) : null;
}

export interface AnswerPart {
  text: string;
  /** Set when the text names a building: it is shown as a link. */
  buildingId?: string;
  /** Text that was in backticks but names no building. */
  code?: boolean;
}

export interface ParsedAnswer {
  parts: AnswerPart[];
  /** Buildings of the "PATH:" line, in order; empty when there is none. */
  path: string[];
}

const PATH_LINE = /(?:^|\n)[ \t]*PATH:[ \t]*([^\n]*)\s*$/;

/** Splits an answer into text and links, and takes the path line off its end. */
export function parseAnswer(model: WorldModel, answer: string): ParsedAnswer {
  let body = answer;
  const path: string[] = [];
  const line = PATH_LINE.exec(body);
  if (line) {
    body = body.slice(0, line.index);
    for (const piece of line[1].split(/->|→|=>/)) {
      const id = resolveRef(model, piece.replace(/[`*]/g, ""));
      if (id && path[path.length - 1] !== id) path.push(id);
    }
  } else {
    // While the answer streams in, a path line that has only just begun is not shown.
    body = body.replace(/\n[ \t]*P(A(T(H)?)?)?$/, "");
  }
  body = body.replace(/\*\*/g, "").trimEnd();

  const parts: AnswerPart[] = [];
  const push = (part: AnswerPart) => {
    const last = parts[parts.length - 1];
    if (last && !last.buildingId && !last.code && !part.buildingId && !part.code) last.text += part.text;
    else if (part.text) parts.push(part);
  };
  const tick = /`([^`\n]+)`/g;
  let at = 0;
  for (let match = tick.exec(body); match; match = tick.exec(body)) {
    push({ text: body.slice(at, match.index) });
    at = match.index + match[0].length;
    const buildingId = resolveRef(model, match[1]);
    push(buildingId ? { text: match[1], buildingId } : { text: match[1], code: true });
  }
  push({ text: body.slice(at) });
  return { parts, path: path.length >= 2 ? path : [] };
}
