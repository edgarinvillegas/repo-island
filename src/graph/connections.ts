// How buildings and districts connect, in the shapes the game shows them:
// the sections of the details panel, the buildings worth a label when one is
// inspected, and the flows between districts for the map. Pure functions.
import type { Building, Link, LinkKind, WorldModel } from "./model";

/** Which way a connection goes, seen from the inspected building. */
export type Direction = "out" | "in";

export interface ConnectionSection {
  key: string;
  title: string;
  kind: LinkKind;
  /** "out": the inspected building is the source. Related links list both ways. */
  direction: Direction | "both";
  links: Link[];
}

const SECTIONS: { kind: LinkKind; direction: Direction | "both"; title: string }[] = [
  { kind: "uses", direction: "out", title: "Uses" },
  { kind: "uses", direction: "in", title: "Used by" },
  { kind: "tests", direction: "out", title: "Tested by" },
  { kind: "tests", direction: "in", title: "Tests" },
  { kind: "docs", direction: "in", title: "Documented by" },
  { kind: "docs", direction: "out", title: "Documents" },
  { kind: "ops", direction: "in", title: "Set up by" },
  { kind: "ops", direction: "out", title: "Sets up" },
  { kind: "related", direction: "both", title: "Related" },
];

/** The other end of a link, seen from `id`. */
export const otherEnd = (link: Link, id: string): string => (link.source === id ? link.target : link.source);

/** How much of the project leans on a building: used-by counts double. */
export const importance = (b: Building): number => 2 * b.fanIn + b.fanOut;

const byImportance = (model: WorldModel, id: string) => (a: Link, b: Link) => {
  const x = model.buildings.get(otherEnd(a, id))!;
  const y = model.buildings.get(otherEnd(b, id))!;
  return importance(y) - importance(x) || b.weight - a.weight || x.label.localeCompare(y.label);
};

/** Every connection of a building, in panel order; empty sections are left out. */
export function connectionsOf(model: WorldModel, id: string): ConnectionSection[] {
  const sort = byImportance(model, id);
  const sections: ConnectionSection[] = [];
  for (const spec of SECTIONS) {
    const links = model.links
      .filter((l) => l.kind === spec.kind)
      .filter((l) =>
        spec.direction === "out" ? l.source === id : spec.direction === "in" ? l.target === id : l.source === id || l.target === id,
      )
      .sort(sort);
    if (links.length > 0) sections.push({ key: `${spec.kind}-${spec.direction}`, ...spec, links });
  }
  return sections;
}

export interface DistrictGroup {
  districtId: string;
  links: Link[];
}

/** Links grouped by the district at their other end, biggest group first. */
export function groupByDistrict(model: WorldModel, id: string, links: Link[]): DistrictGroup[] {
  const groups = new Map<string, Link[]>();
  for (const link of links) {
    const districtId = model.buildings.get(otherEnd(link, id))!.districtId;
    groups.set(districtId, [...(groups.get(districtId) ?? []), link]);
  }
  const order = new Map(model.districts.map((d, i) => [d.id, i]));
  return [...groups]
    .map(([districtId, list]) => ({ districtId, links: list }))
    .sort((a, b) => b.links.length - a.links.length || order.get(a.districtId)! - order.get(b.districtId)!);
}

export interface LinkedBuilding {
  id: string;
  /** "out": the inspected building uses it. "in": it uses the inspected building. */
  direction: Direction | "both";
}

/**
 * Buildings at the other end of a building's "uses" links, the most important
 * first. The first few get a label in the world; all of them a dot on the radar.
 */
export function linkedBuildings(model: WorldModel, id: string): LinkedBuilding[] {
  const found = new Map<string, LinkedBuilding>();
  for (const link of model.links) {
    if (link.kind !== "uses") continue;
    const direction = link.source === id ? "out" : link.target === id ? "in" : null;
    if (!direction) continue;
    const other = otherEnd(link, id);
    const seen = found.get(other);
    found.set(other, { id: other, direction: seen && seen.direction !== direction ? "both" : direction });
  }
  return [...found.values()].sort((a, b) => {
    const x = model.buildings.get(a.id)!;
    const y = model.buildings.get(b.id)!;
    return importance(y) - importance(x) || x.label.localeCompare(y.label);
  });
}

/** "Uses" links from one district to another, summed. */
export interface DistrictFlow {
  source: string;
  target: string;
  /** Number of building-to-building links behind it. */
  count: number;
}

/** Every flow between two different districts, the biggest first. */
export function districtFlows(model: WorldModel): DistrictFlow[] {
  const flows = new Map<string, DistrictFlow>();
  for (const link of model.links) {
    if (link.kind !== "uses") continue;
    const source = model.buildings.get(link.source)!.districtId;
    const target = model.buildings.get(link.target)!.districtId;
    if (source === target) continue;
    const key = `${source}\u0000${target}`;
    const flow = flows.get(key) ?? { source, target, count: 0 };
    flow.count++;
    flows.set(key, flow);
  }
  return [...flows.values()].sort(
    (a, b) => b.count - a.count || a.source.localeCompare(b.source) || a.target.localeCompare(b.target),
  );
}

/**
 * The flows shown on the map: the biggest ones, enough to cover most of the
 * links between districts without drawing every thin one.
 */
export function strongFlows(flows: DistrictFlow[], max = 14, share = 0.85): DistrictFlow[] {
  const total = flows.reduce((sum, f) => sum + f.count, 0);
  const shown: DistrictFlow[] = [];
  let covered = 0;
  for (const flow of flows) {
    if (shown.length >= max || covered >= total * share) break;
    shown.push(flow);
    covered += flow.count;
  }
  return shown;
}
