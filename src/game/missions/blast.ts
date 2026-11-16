// Blast radius missions: "this file is deleted, tag what breaks". What breaks
// is every building that uses the file, directly or through other buildings.
import type { WorldModel } from "../../graph/model";
import { shuffled, type Random } from "./rng";
import type { BlastMission, UsesGraph } from "./types";

export const BLAST = {
  /** A target has between this many and this many buildings depending on it. */
  min: 3,
  max: 12,
  perDistrict: 2,
  total: 10,
};

/** Every building that uses `id`, directly or through others, sorted by id. */
export function dependents(graph: UsesGraph, id: string): string[] {
  const found = new Set<string>();
  const queue = [id];
  for (let i = 0; i < queue.length; i++) {
    for (const user of graph.in.get(queue[i]) ?? []) {
      if (user === id || found.has(user)) continue;
      found.add(user);
      queue.push(user);
    }
  }
  return [...found].sort();
}

export function blastMissions(model: WorldModel, graph: UsesGraph, random: Random): BlastMission[] {
  const missions: BlastMission[] = [];
  for (const district of model.districts) {
    const candidates = district.blocks
      .flatMap((block) => block.buildingIds)
      .sort()
      .map((id) => ({ id, breaks: dependents(graph, id) }))
      .filter(({ breaks }) => breaks.length >= BLAST.min && breaks.length <= BLAST.max);
    for (const { id, breaks } of shuffled(candidates, random).slice(0, BLAST.perDistrict)) {
      missions.push({ kind: "blast", id: `blast:${id}`, districtId: district.id, targetId: id, breaks });
    }
  }
  return missions.slice(0, BLAST.total);
}

/**
 * How a building comes to depend on the deleted one: the shortest chain of
 * "uses" links from it to the target, both ends included. Null when it does
 * not depend on it at all.
 */
export function breakPath(graph: UsesGraph, targetId: string, id: string): string[] | null {
  const towards = new Map<string, string>();
  const queue = [targetId];
  for (let i = 0; i < queue.length; i++) {
    if (queue[i] === id) break;
    for (const user of graph.in.get(queue[i]) ?? []) {
      if (user === targetId || towards.has(user)) continue;
      towards.set(user, queue[i]);
      queue.push(user);
    }
  }
  if (!towards.has(id)) return null;
  const path = [id];
  while (path[path.length - 1] !== targetId) path.push(towards.get(path[path.length - 1])!);
  return path;
}
