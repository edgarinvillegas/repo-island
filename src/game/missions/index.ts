// Every mission of a world, made from its graph and seeded by its name, so
// the same world always gets the same missions.
import type { WorldModel } from "../../graph/model";
import type { TourPlan } from "../tour";
import { blastMissions } from "./blast";
import { checkpoints } from "./checkpoint";
import { flowMissions } from "./flow";
import { riddleMissions } from "./riddle";
import { rng } from "./rng";
import { usesGraph, type Mission, type MissionSet } from "./types";

export * from "./types";

/**
 * A graph that cannot support a kind of mission (no entry points, no
 * summaries, nothing depended on) simply gets none of that kind.
 */
export function buildMissions(model: WorldModel, tour: TourPlan, seed: string): MissionSet {
  const graph = usesGraph(model);
  // One generator per kind: adding a riddle never reshuffles the flows.
  const list: Mission[] = [
    ...flowMissions(model, graph, rng(`${seed}:flow`)),
    ...riddleMissions(model, rng(`${seed}:riddle`)),
    ...blastMissions(model, graph, rng(`${seed}:blast`)),
  ];
  return {
    list,
    byId: new Map(list.map((mission) => [mission.id, mission])),
    checkpoints: checkpoints(model, graph, tour, rng(`${seed}:checkpoint`)),
  };
}

export interface DistrictProgress {
  total: number;
  done: number;
}

/** Missions done and on offer per district. A district without missions is not listed. */
export function districtProgress(set: MissionSet, done: Readonly<Record<string, number>>): Map<string, DistrictProgress> {
  const progress = new Map<string, DistrictProgress>();
  for (const mission of set.list) {
    const entry = progress.get(mission.districtId) ?? { total: 0, done: 0 };
    entry.total++;
    if (mission.id in done) entry.done++;
    progress.set(mission.districtId, entry);
  }
  return progress;
}

/** A district is complete when it has missions and all of them are done. */
export const districtComplete = (progress: DistrictProgress | undefined): boolean =>
  progress !== undefined && progress.total > 0 && progress.done >= progress.total;

/** The next mission to offer: one not done yet, from this district first. */
export function nextMission(set: MissionSet, done: Readonly<Record<string, number>>, after: Mission | null): Mission | null {
  const open = set.list.filter((mission) => !(mission.id in done) && mission.id !== after?.id);
  return open.find((mission) => mission.districtId === after?.districtId) ?? open[0] ?? null;
}
