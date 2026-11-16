// Flow missions: start at an entry point and follow what it uses, hop by hop.
// At each hop the player picks the next building from the real one and a few
// the current building does not use.
import type { Building, WorldModel } from "../../graph/model";
import { shuffled, type Random } from "./rng";
import { usesLink, usesText, type FlowHop, type FlowMission, type UsesGraph } from "./types";

export const FLOW = {
  minHops: 3,
  maxHops: 6,
  /** Choices per hop, the answer included. */
  options: 4,
  /** Missions per world. */
  max: 8,
  /** Buildings looked at while searching for one chain. */
  budget: 4000,
};

const isEntry = (b: Building): boolean =>
  b.role === "entry" || b.node.tags.includes("entry-point") || b.rooms.some((room) => room.node.tags.includes("entry-point"));

/** Where flows start: entry points, else buildings nothing uses that use others. */
export function flowStarts(model: WorldModel, graph: UsesGraph): string[] {
  const all = [...model.buildings.values()].filter((b) => (graph.out.get(b.id)?.length ?? 0) > 0);
  const entries = all.filter(isEntry);
  const starts = entries.length > 0 ? entries : all.filter((b) => !graph.in.has(b.id));
  return starts.map((b) => b.id).sort();
}

/**
 * The longest chain of "uses" links from a building, up to `FLOW.maxHops`
 * hops, never visiting a building twice. Buildings in `avoid` (already part of
 * another mission) are tried last, so missions cover different ground.
 */
export function longestChain(graph: UsesGraph, startId: string, random: Random, avoid: ReadonlySet<string>): string[] {
  let best: string[] = [startId];
  let budget = FLOW.budget;
  const path = [startId];
  const onPath = new Set(path);
  const walk = (id: string): boolean => {
    if (path.length > best.length) best = [...path];
    if (path.length > FLOW.maxHops) return true;
    const next = shuffled(graph.out.get(id) ?? [], random)
      .filter((other) => !onPath.has(other))
      .sort((a, b) => Number(avoid.has(a)) - Number(avoid.has(b)));
    for (const other of next) {
      if (--budget < 0) return true;
      path.push(other);
      onPath.add(other);
      const done = walk(other);
      path.pop();
      onPath.delete(other);
      if (done) return true;
    }
    return false;
  };
  walk(startId);
  return best;
}

/**
 * Buildings to offer next to the right answer: connected ones that `fromId`
 * does not use, from the answer's district first so they are believable.
 */
export function distractors(
  model: WorldModel,
  graph: UsesGraph,
  fromId: string,
  answerId: string,
  random: Random,
  count: number,
): string[] {
  const used = new Set(graph.out.get(fromId) ?? []);
  const district = model.buildings.get(answerId)!.districtId;
  const pool = [...model.buildings.keys()]
    .sort()
    .filter((id) => id !== fromId && id !== answerId && !used.has(id) && (graph.out.has(id) || graph.in.has(id)));
  const near = shuffled(pool.filter((id) => model.buildings.get(id)!.districtId === district), random);
  const far = shuffled(pool.filter((id) => model.buildings.get(id)!.districtId !== district), random);
  // Two names of different files can read the same on a button: keep labels distinct.
  const labels = new Set([model.buildings.get(answerId)!.label]);
  const picked: string[] = [];
  for (const id of [...near, ...far]) {
    if (picked.length >= count) break;
    const label = model.buildings.get(id)!.label;
    if (labels.has(label)) continue;
    labels.add(label);
    picked.push(id);
  }
  return picked;
}

export function flowMissions(model: WorldModel, graph: UsesGraph, random: Random): FlowMission[] {
  const missions: FlowMission[] = [];
  const covered = new Set<string>();
  for (const startId of shuffled(flowStarts(model, graph), random)) {
    if (missions.length >= FLOW.max) break;
    const chain = longestChain(graph, startId, random, covered);
    // Not every mission is the longest it could be: lengths vary from 3 to 6.
    const wanted = FLOW.minHops + Math.floor(random() * (FLOW.maxHops - FLOW.minHops + 1));
    const hops: FlowHop[] = [];
    for (let i = 0; i + 1 < chain.length && hops.length < wanted; i++) {
      const [fromId, answerId] = [chain[i], chain[i + 1]];
      const wrong = distractors(model, graph, fromId, answerId, random, FLOW.options - 1);
      if (wrong.length === 0) break;
      hops.push({
        fromId,
        answerId,
        options: shuffled([answerId, ...wrong], random),
        types: usesText(usesLink(graph, fromId, answerId)),
      });
    }
    if (hops.length < FLOW.minHops) continue;
    for (const hop of hops) covered.add(hop.answerId);
    missions.push({ kind: "flow", id: `flow:${startId}`, districtId: model.buildings.get(startId)!.districtId, startId, hops });
  }
  return missions;
}
