// The map's view of the architecture: one broad arc per flow of dependencies
// from one district to another, as wide as the number of links behind it.
// Pure geometry; DistrictFlows.tsx draws it.
import { districtFlows, strongFlows, type DistrictFlow } from "../graph/connections";
import type { WorldModel } from "../graph/model";
import type { WorldLayout } from "./layout";
import { districtHue } from "./palette";
import { arcPoint, type Point3 } from "./streamNet";

export interface FlowArc {
  flow: DistrictFlow;
  from: Point3;
  to: Point3;
  rise: number;
  /**
   * Unit vector on the ground, to the right of the direction of travel. Each
   * arc bows that way, so A to B and B to A sit side by side.
   */
  side: { x: number; z: number };
  /** How far the middle of the arc bows sideways. */
  bow: number;
  /** Ribbon width in metres. */
  width: number;
  fromColor: string;
  toColor: string;
  /** Shown on the map without pointing at a district. */
  strong: boolean;
}

export interface FlowNetwork {
  arcs: FlowArc[];
  /** District id to the indices of the arcs leaving or reaching it. */
  byDistrict: Map<string, number[]>;
}

/** Point on a flow arc, `t` from 0 (source district) to 1 (target district). */
export function flowPoint(arc: Pick<FlowArc, "from" | "to" | "rise" | "side" | "bow">, t: number): Point3 {
  const p = arcPoint(arc, t);
  const b = 4 * t * (1 - t) * arc.bow;
  return { x: p.x + arc.side.x * b, y: p.y, z: p.z + arc.side.z * b };
}

export function buildFlows(model: WorldModel, layout: WorldLayout): FlowNetwork {
  const flows = districtFlows(model);
  const strong = new Set(strongFlows(flows));
  const largest = flows[0]?.count ?? 1;
  const span = Math.max(layout.bounds.w, layout.bounds.d, 200);
  const anchor = new Map<string, Point3>();
  const color = new Map<string, string>();
  for (const district of layout.districts) {
    let roof = 0;
    for (const block of district.blocks) {
      for (const id of block.lotIds) roof = Math.max(roof, layout.lots.get(id)!.h);
    }
    const { rect } = district;
    anchor.set(district.id, { x: rect.x + rect.w / 2, y: roof + 12, z: rect.z + rect.d / 2 });
    color.set(district.id, districtHue(district.colorIndex));
  }

  const arcs: FlowArc[] = [];
  const byDistrict = new Map<string, number[]>();
  const index = (districtId: string, i: number) => byDistrict.set(districtId, [...(byDistrict.get(districtId) ?? []), i]);
  for (const flow of flows) {
    const from = anchor.get(flow.source);
    const to = anchor.get(flow.target);
    if (!from || !to) continue;
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const flat = Math.hypot(dx, dz) || 1;
    const i = arcs.length;
    arcs.push({
      flow,
      from,
      to,
      rise: 20 + flat * 0.22,
      // Right of the direction of travel, seen from above (y up, z towards the viewer).
      side: { x: -dz / flat, z: dx / flat },
      bow: Math.min(60, flat * 0.12),
      width: span * (0.002 + 0.01 * Math.sqrt(flow.count / largest)),
      fromColor: color.get(flow.source)!,
      toColor: color.get(flow.target)!,
      strong: strong.has(flow),
    });
    index(flow.source, i);
    index(flow.target, i);
  }
  return { arcs, byDistrict };
}

/**
 * How visible each arc is. Pointing at a district shows all its flows and
 * hides the rest; inspecting a building lets the flows step back for its own
 * beams; otherwise the strong flows show.
 */
export function flowVisibility(network: FlowNetwork, focusDistrictId: string | null, inspecting: boolean): number[] {
  if (focusDistrictId) {
    const mine = new Set(network.byDistrict.get(focusDistrictId) ?? []);
    return network.arcs.map((_, i) => (mine.has(i) ? 1 : 0));
  }
  return network.arcs.map((arc) => (arc.strong ? (inspecting ? 0.12 : 1) : 0));
}
