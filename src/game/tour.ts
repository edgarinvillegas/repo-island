// The guided tour: the graph's own tour steps turned into places to fly to.
// A graph without a tour still gets one, a stop at the key building of each
// district. Pure functions; the store keeps the position and the rig flies.
import type { WorldModel } from "../graph/model";

export interface TourStop {
  buildingId: string;
  /** Rooms of this building the step points at (functions, classes). */
  roomIds: string[];
}

export interface TourStepPlan {
  title: string;
  description: string;
  stops: TourStop[];
}

export interface TourPlan {
  steps: TourStepPlan[];
  /** True when the graph had no tour and this one was made from the districts. */
  generated: boolean;
}

/** A position in the tour: which step, and which of its stops. */
export interface TourPosition {
  step: number;
  stop: number;
}

function generatedTour(model: WorldModel): TourPlan {
  const steps: TourStepPlan[] = [];
  for (const district of model.districts) {
    const buildings = district.blocks
      .flatMap((block) => block.buildingIds)
      .map((id) => model.buildings.get(id)!)
      .sort((a, b) => b.fanIn - a.fanIn || b.rooms.length - a.rooms.length || a.id.localeCompare(b.id));
    const key = buildings[0];
    if (!key) continue;
    const count = `${district.buildingCount} building${district.buildingCount === 1 ? "" : "s"}`;
    const lead = district.description ? `${district.description} ` : "";
    steps.push({
      title: district.name,
      description: `${lead}${count} here. This stop is ${key.node.name}${key.fanIn > 0 ? ", the one most of the others use" : ""}.`,
      stops: [{ buildingId: key.id, roomIds: [] }],
    });
  }
  return { steps, generated: true };
}

export function buildTour(model: WorldModel): TourPlan {
  if (model.tour.length === 0) return generatedTour(model);
  const steps = [...model.tour]
    .sort((a, b) => a.order - b.order)
    .map((step) => {
      // Several nodes of one file are one stop; unknown ids are skipped.
      const stops = new Map<string, TourStop>();
      for (const nodeId of step.nodeIds) {
        const buildingId = model.buildingOf.get(nodeId);
        if (!buildingId || !model.buildings.has(buildingId)) continue;
        let stop = stops.get(buildingId);
        if (!stop) {
          stop = { buildingId, roomIds: [] };
          stops.set(buildingId, stop);
        }
        if (nodeId !== buildingId && !stop.roomIds.includes(nodeId)) stop.roomIds.push(nodeId);
      }
      return { title: step.title, description: step.description, stops: [...stops.values()] };
    });
  return { steps, generated: false };
}

/** Total number of stops, counting a step without places as one. */
export const tourLength = (tour: TourPlan): number =>
  tour.steps.reduce((sum, step) => sum + Math.max(1, step.stops.length), 0);

/**
 * The position after (`delta` 1) or before (-1) this one, going through every
 * stop of a step before moving to the next step. Null past either end.
 */
export function tourAdvance(tour: TourPlan, at: TourPosition, delta: 1 | -1): TourPosition | null {
  const step = tour.steps[at.step];
  if (!step) return null;
  const stop = at.stop + delta;
  if (stop >= 0 && stop < step.stops.length) return { step: at.step, stop };
  const next = tour.steps[at.step + delta];
  if (!next) return null;
  return { step: at.step + delta, stop: delta > 0 ? 0 : Math.max(0, next.stops.length - 1) };
}

/** A saved step index made safe for this tour. */
export const clampTourStep = (tour: TourPlan, step: number): number =>
  Math.min(Math.max(0, Math.floor(step) || 0), Math.max(0, tour.steps.length - 1));
