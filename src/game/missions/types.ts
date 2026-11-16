// The missions a world offers. All of them are made from the graph alone.
import { kindOfType, type Link, type WorldModel } from "../../graph/model";

/** One step of a flow mission: which building does `fromId` use next? */
export interface FlowHop {
  fromId: string;
  answerId: string;
  /** The answer and the distractors, shuffled. `fromId` uses none of the distractors. */
  options: string[];
  /** How `fromId` uses the answer: "imports", "imports, calls". */
  types: string;
}

/** Follow what an entry point uses, hop by hop. */
export interface FlowMission {
  kind: "flow";
  id: string;
  districtId: string;
  startId: string;
  hops: FlowHop[];
}

/** Find the building a summary describes; its name is blanked out. */
export interface RiddleMission {
  kind: "riddle";
  id: string;
  districtId: string;
  targetId: string;
  clue: string;
}

/** "This file is deleted": tag every building that stops working. */
export interface BlastMission {
  kind: "blast";
  id: string;
  districtId: string;
  targetId: string;
  /** Every building that uses the target, directly or through others. */
  breaks: string[];
}

/** "Make this change": tag the files that would have to be edited. Made with AI, checked against the graph. */
export interface ChangeMission {
  kind: "change";
  id: string;
  districtId: string;
  /** The change asked for, in one sentence. */
  task: string;
  /** The buildings that have to be edited. */
  touch: string[];
  /** Buildings linked to a touched one: tagging them is not wrong, and earns nothing. */
  near: string[];
  /** Per touched building: what changes there. */
  why: Record<string, string>;
}

export type Mission = FlowMission | RiddleMission | BlastMission | ChangeMission;
export type MissionKind = Mission["kind"];

/** The question at the end of a tour step, in Missions mode. */
export interface Checkpoint {
  id: string;
  step: number;
  question: string;
  /** A summary with the name blanked out, for "which file is this?" questions. */
  clue: string | null;
  options: string[];
  answerId: string;
  /** Shown after answering: why the answer is the answer. */
  why: string;
}

export interface MissionSet {
  list: Mission[];
  byId: Map<string, Mission>;
  /** Tour step index to its question. */
  checkpoints: Map<number, Checkpoint>;
}

/** Who uses whom, from the "uses" links, with ids in a stable order. */
export interface UsesGraph {
  out: Map<string, string[]>;
  in: Map<string, string[]>;
  link: Map<string, Link>;
}

const pairKey = (source: string, target: string) => `${source}\u0000${target}`;

export function usesGraph(model: WorldModel): UsesGraph {
  const graph: UsesGraph = { out: new Map(), in: new Map(), link: new Map() };
  const add = (map: Map<string, string[]>, key: string, value: string) => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };
  for (const link of model.links) {
    if (link.kind !== "uses") continue;
    add(graph.out, link.source, link.target);
    add(graph.in, link.target, link.source);
    graph.link.set(pairKey(link.source, link.target), link);
  }
  for (const list of [...graph.out.values(), ...graph.in.values()]) list.sort();
  return graph;
}

/** The "uses" link from one building to another, if there is one. */
export const usesLink = (graph: UsesGraph, source: string, target: string): Link | undefined =>
  graph.link.get(pairKey(source, target));

/** The edge types of a link that make it a dependency, most frequent first: "imports, calls". */
export function usesText(link: Link | undefined): string {
  if (!link) return "uses";
  return Object.entries(link.types)
    .filter(([type]) => kindOfType(type) === "uses")
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([type]) => type.replace(/_/g, " "))
    .join(", ");
}
