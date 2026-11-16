// Change missions: "you are asked to make this change, tag the files you
// would touch". The task and its files come from AI; the graph decides where
// the mission belongs and which other files are close enough not to count as
// wrong.
import type { WorldModel } from "../../graph/model";
import type { ChangeTask } from "../ai/types";
import { seedOf } from "./rng";
import type { ChangeMission, UsesGraph } from "./types";

/** Ids of change missions start with this; their scores survive a reload before the missions are fetched again. */
export const CHANGE_PREFIX = "change:";

export function changeMissions(model: WorldModel, graph: UsesGraph, tasks: readonly ChangeTask[]): ChangeMission[] {
  const byPath = new Map<string, string>();
  for (const b of model.buildings.values()) if (b.node.filePath) byPath.set(b.node.filePath, b.id);
  const missions: ChangeMission[] = [];
  for (const task of tasks) {
    const why: Record<string, string> = {};
    for (const file of task.files) {
      const id = byPath.get(file.path);
      if (id && !(id in why)) why[id] = file.why;
    }
    const touch = Object.keys(why).sort();
    const id = `${CHANGE_PREFIX}${seedOf(task.task).toString(36)}`;
    if (touch.length < 2 || missions.some((m) => m.id === id)) continue;
    // Files that use a touched file, or are used by one: a careful developer would look at them.
    const near = new Set<string>();
    for (const t of touch) {
      for (const other of [...(graph.out.get(t) ?? []), ...(graph.in.get(t) ?? [])]) if (!(other in why)) near.add(other);
    }
    // The mission belongs to the district most of its files are in.
    const count = new Map<string, number>();
    for (const t of touch) {
      const district = model.buildings.get(t)!.districtId;
      count.set(district, (count.get(district) ?? 0) + 1);
    }
    const districtId = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    missions.push({ kind: "change", id, districtId, task: task.task, touch, near: [...near].sort(), why });
  }
  return missions;
}
