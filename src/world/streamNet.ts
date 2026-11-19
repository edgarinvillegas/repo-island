// Data streams: every link between two buildings is an arc through the air
// from the roof of the source to the roof of the target. This file holds the
// geometry and the rules (which stream to ride, what a sonar ping reaches).
// Pure functions; Streams.tsx draws them and PlayerRig.tsx rides them.
import { roofTop } from "./buildings";
import { linkedBuildings, otherEnd } from "../graph/connections";
import type { Link, LinkKind, WorldModel } from "../graph/model";
import { hashString, LAYOUT, type Lot, type WorldLayout } from "./layout";
import { LINK_COLORS, NEON, districtHue } from "./palette";

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

export interface Stream {
  index: number;
  link: Link;
  /** The edge type most of the underlying edges have. */
  type: string;
  /** All the edge types, for showing as text ("imports, calls"). */
  types: string;
  kind: LinkKind;
  /** Colour of the traffic: the source building's district. */
  color: string;
  /** Roof centres of the source and target buildings. */
  from: Point3;
  to: Point3;
  /** Height of the arc's peak above the straight line between the roofs. */
  rise: number;
  /** Length of the arc in metres. */
  length: number;
}

export interface StreamNetwork {
  list: Stream[];
  /** Building id to the indices of the streams leaving it. */
  out: Map<string, number[]>;
  /** Building id to the indices of the streams arriving at it. */
  in: Map<string, number[]>;
  /** Link to the index of its stream. */
  byLink: Map<Link, number>;
}

/** Colours for the common edge types; any other type gets a stable palette colour. */
// Kept for edge types shown on their own; the beams use direction colours.
const EDGE_COLORS: Record<string, string> = {
  imports: "#00e5ff",
  calls: "#ff2bd6",
  depends_on: "#ffe52b",
  exports: "#8dff2b",
  documents: "#7a5cff",
  configures: "#ff8a1f",
  implements: "#2bffb3",
  related: "#ff7ad9",
};

export const edgeColor = (type: string): string =>
  EDGE_COLORS[type] ?? NEON[hashString(type) % NEON.length];

/** Order in which tied edge types are named: the most specific meaning first. */
const TYPE_ORDER = ["imports", "calls", "depends_on", "implements", "exports"];
const typeRank = (type: string) => {
  const i = TYPE_ORDER.indexOf(type);
  return i < 0 ? TYPE_ORDER.length : i;
};
const byTypeOrder = (a: string, b: string) => typeRank(a) - typeRank(b) || a.localeCompare(b);

/** The edge types of a link as text, in a stable order: "imports, calls". */
export const typesText = (link: Link): string => Object.keys(link.types).sort(byTypeOrder).join(", ");

/** The most frequent edge type of a link; ties go to imports, then calls, then by name. */
export function dominantType(link: Link): string {
  let best = "";
  let count = -1;
  for (const type of Object.keys(link.types).sort(byTypeOrder)) {
    if (link.types[type] > count) {
      best = type;
      count = link.types[type];
    }
  }
  return best;
}

/** Point on a stream's arc, `t` from 0 (source roof) to 1 (target roof). */
export function arcPoint(stream: Pick<Stream, "from" | "to" | "rise">, t: number): Point3 {
  const { from, to, rise } = stream;
  // Weighted so both ends land exactly on the roof centres.
  const s = 1 - t;
  return {
    x: from.x * s + to.x * t,
    y: from.y * s + to.y * t + 4 * rise * t * s,
    z: from.z * s + to.z * t,
  };
}

const ARC_SAMPLES = 16;
/** Clearance an arc keeps over the roofs it passes. */
const CLEARANCE = 6;
const MAX_RISE = 320;
const GRID = 40;

/** Lots bucketed on a coarse grid, for asking "how tall is it here?". */
export interface HeightGrid {
  cells: Map<string, Lot[]>;
}

export function heightGrid(layout: WorldLayout): HeightGrid {
  const cells = new Map<string, Lot[]>();
  for (const lot of layout.lots.values()) {
    for (let gx = Math.floor(lot.x / GRID); gx <= Math.floor((lot.x + lot.w) / GRID); gx++) {
      for (let gz = Math.floor(lot.z / GRID); gz <= Math.floor((lot.z + lot.d) / GRID); gz++) {
        const key = `${gx},${gz}`;
        const list = cells.get(key);
        if (list) list.push(lot);
        else cells.set(key, [lot]);
      }
    }
  }
  return { cells };
}

/** Tallest roof within `margin` of a ground point, leaving out the given buildings. */
export function roofAt(grid: HeightGrid, x: number, z: number, margin: number, skip: (id: string) => boolean): number {
  let top = 0;
  for (const lot of grid.cells.get(`${Math.floor(x / GRID)},${Math.floor(z / GRID)}`) ?? []) {
    if (lot.h <= top || skip(lot.buildingId)) continue;
    if (x >= lot.x - margin && x <= lot.x + lot.w + margin && z >= lot.z - margin && z <= lot.z + lot.d + margin) top = lot.h;
  }
  return top;
}

/**
 * Height the arc between two points must rise to pass over every building in
 * between, given the rise it would like. The very ends are left out: there
 * the arc is leaving or landing on a roof.
 */
export function clearRise(
  grid: HeightGrid,
  from: Point3,
  to: Point3,
  wanted: number,
  skip: (id: string) => boolean,
): number {
  let rise = wanted;
  const samples = 24;
  for (let i = 2; i < samples - 1; i++) {
    const t = i / samples;
    const x = from.x + (to.x - from.x) * t;
    const z = from.z + (to.z - from.z) * t;
    const roof = roofAt(grid, x, z, 2, skip);
    if (roof === 0) continue;
    const line = from.y + (to.y - from.y) * t;
    rise = Math.max(rise, (roof + CLEARANCE - line) / (4 * t * (1 - t)));
  }
  return Math.min(rise, MAX_RISE);
}

function arcLength(stream: Pick<Stream, "from" | "to" | "rise">): number {
  let length = 0;
  let previous = stream.from;
  for (let i = 1; i <= ARC_SAMPLES; i++) {
    const point = arcPoint(stream, i / ARC_SAMPLES);
    length += Math.hypot(point.x - previous.x, point.y - previous.y, point.z - previous.z);
    previous = point;
  }
  return length;
}

export function buildStreams(model: WorldModel, layout: WorldLayout): StreamNetwork {
  const list: Stream[] = [];
  const out = new Map<string, number[]>();
  const into = new Map<string, number[]>();
  const byLink = new Map<Link, number>();
  const grid = heightGrid(layout);
  const districtColor = new Map(layout.districts.map((d) => [d.id, districtHue(d.colorIndex)]));
  const push = (map: Map<string, number[]>, key: string, index: number) => {
    const entry = map.get(key);
    if (entry) entry.push(index);
    else map.set(key, [index]);
  };
  for (const link of model.links) {
    const a = layout.lots.get(link.source);
    const b = layout.lots.get(link.target);
    if (!a || !b) continue;
    // Each end sits on the building's highest roof, not the middle of its lot:
    // for tanks, pillars or a scaffolded core the middle may be empty air.
    const source = model.buildings.get(link.source)!;
    const target = model.buildings.get(link.target)!;
    const from = roofTop(a, source.complexity, source.role);
    const to = roofTop(b, target.complexity, target.role);
    const flat = Math.hypot(to.x - from.x, to.z - from.z);
    // Long hauls climb higher. Between roofs of very different heights the
    // arc is steep enough to leave the source upwards and come down onto the
    // target from above. Then it is raised further over any tower in the way.
    const wanted = Math.max(Math.min(140, 8 + flat * 0.2), Math.abs(to.y - from.y) * 0.3);
    const ends = (id: string) => id === link.source || id === link.target;
    const rise = clearRise(grid, from, to, wanted, ends);
    const index = list.length;
    list.push({
      index,
      link,
      type: dominantType(link),
      types: typesText(link),
      kind: link.kind,
      color: districtColor.get(a.districtId) ?? "#ffffff",
      from,
      to,
      rise,
      length: arcLength({ from, to, rise }),
    });
    byLink.set(link, index);
    push(out, link.source, index);
    push(into, link.target, index);
  }
  return { list, out, in: into, byLink };
}

/** The same arc travelled the other way: from the target back to the source. */
export const reversed = (stream: Stream): Stream => ({ ...stream, from: stream.to, to: stream.from });

/** One line of the ride list: a stream and which way to take it. */
export interface RideOption {
  stream: number;
  /** Ride from the stream's target back to its source: a "used by" link. */
  reverse: boolean;
  /** The building at the far end. */
  otherId: string;
}

/** Most the ride list holds: one per number key. */
export const RIDE_OPTIONS = 9;

/**
 * The streams offered for riding from a building: its "uses" links, the most
 * important buildings first. What it uses fills up to two thirds of the list
 * and what uses it the rest, so both directions are always on offer.
 */
export function rideOptions(
  network: StreamNetwork,
  rank: (buildingId: string) => number,
  id: string,
  max = RIDE_OPTIONS,
): RideOption[] {
  const side = (indices: number[] | undefined, reverse: boolean): RideOption[] =>
    (indices ?? [])
      .filter((index) => network.list[index].kind === "uses")
      .map((index) => {
        const { link } = network.list[index];
        return { stream: index, reverse, otherId: reverse ? link.source : link.target };
      })
      .sort((x, y) => rank(y.otherId) - rank(x.otherId) || x.otherId.localeCompare(y.otherId));
  const out = side(network.out.get(id), false);
  const back = side(network.in.get(id), true);
  const outShare = Math.max(Math.ceil((max * 2) / 3), max - back.length);
  const first = out.slice(0, outShare);
  return [...first, ...back.slice(0, max - first.length)];
}

/**
 * Every stream of a building, for the full ride list: the numbered options of
 * `rideOptions` first, then the rest of what it uses, the rest of what uses
 * it, then tests, docs, setup and other links, each group most important first.
 */
export function rideList(network: StreamNetwork, rank: (buildingId: string) => number, id: string): RideOption[] {
  const first = rideOptions(network, rank, id);
  const shown = new Set(first.map((option) => option.stream));
  const rest = (indices: number[] | undefined, reverse: boolean, uses: boolean): RideOption[] =>
    (indices ?? [])
      .filter((index) => !shown.has(index) && (network.list[index].kind === "uses") === uses)
      .map((index) => {
        const { link } = network.list[index];
        return { stream: index, reverse, otherId: reverse ? link.source : link.target };
      })
      .sort((x, y) => rank(y.otherId) - rank(x.otherId) || x.otherId.localeCompare(y.otherId));
  const out = network.out.get(id);
  const into = network.in.get(id);
  const others = [...rest(out, false, false), ...rest(into, true, false)].sort(
    (x, y) => rank(y.otherId) - rank(x.otherId) || x.otherId.localeCompare(y.otherId),
  );
  return [...first, ...rest(out, false, true), ...rest(into, true, true), ...others];
}

export const RIDE = {
  speed: 65,
  minSeconds: 1.6,
  maxSeconds: 7,
  /** The arc is left this far short of the target's roof centre. */
  stopShort: 1.6,
  /** Getting onto a stream from far away goes faster than the ride itself. */
  joinSpeed: 220,
  /** Within this distance of the stream's start the rider just steps on. */
  stepOn: 40,
  /** Speed of the last part: across the roof and down to the street. */
  landSpeed: 45,
};

export const rideDuration = (stream: Stream): number =>
  Math.min(RIDE.maxSeconds, Math.max(RIDE.minSeconds, stream.length / RIDE.speed));

const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const distance3 = (a: Point3, b: Point3) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

/** A planned ride: where the rider is at progress `s` (0 to 1), and for how long. */
export interface RidePlan {
  duration: number;
  point: (s: number) => Point3;
  /** Where the rider is set down: the street in front of the target building. */
  drop: Point3;
  /** Roof centre of the target, to face on arrival. */
  face: Point3;
}

/** Street point in front of a building, where flights and rides set the player down. */
export function frontOf(lot: Lot): Point3 {
  return { x: lot.x + lot.w / 2, y: 0, z: lot.z - LAYOUT.alley / 2 };
}

/**
 * A ride along a stream, from wherever the player is. Three parts: getting
 * on (stepping up when close, a fast hop over the roofs when far), the arc
 * itself, and the landing: across the target's roof and down to the street
 * in front of it, or, given `roof`, onto that point of the target's roof.
 */
export function planRide(stream: Stream, start: Point3, targetLot: Lot, grid?: HeightGrid, roof?: Point3): RidePlan {
  const flat = Math.hypot(stream.to.x - stream.from.x, stream.to.z - stream.from.z);
  // Leave the arc a little before the roof centre, clear of a landmark's spire.
  const end = flat > 0 ? 1 - Math.min(0.4, RIDE.stopShort / flat) : 1;
  const arcEnd = { ...arcPoint(stream, end), y: stream.to.y };
  const drop = roof ?? frontOf(targetLot);
  // On a roof, keep looking the way the ride went; on the street, face the building.
  const face = roof
    ? { x: drop.x + (stream.to.x - stream.from.x), y: drop.y, z: drop.z + (stream.to.z - stream.from.z) }
    : stream.to;

  // Getting on.
  const gap = distance3(start, stream.from);
  const far = gap > RIDE.stepOn;
  const hopRise = far && grid
    ? clearRise(grid, start, stream.from, Math.min(120, 10 + gap * 0.15), (id) => id === stream.link.source || id === stream.link.target)
    : 0;
  const hop = { from: start, to: stream.from, rise: hopRise };
  const joinSeconds = far ? Math.min(3.5, Math.max(1, gap / RIDE.joinSpeed)) : 0;
  const arcSeconds = rideDuration(stream);
  // Landing: across the roof at roof height, then straight down to the street.
  const across = Math.hypot(drop.x - arcEnd.x, drop.z - arcEnd.z);
  const down = Math.max(0, arcEnd.y - drop.y);
  const landSeconds = Math.min(3, Math.max(0.8, (across + down) / RIDE.landSpeed));
  const total = joinSeconds + arcSeconds + landSeconds;
  const j = joinSeconds / total;
  const a = arcSeconds / total;

  const point = (s: number): Point3 => {
    const t = clamp01(s);
    if (t < j) return arcPoint(hop, smoother(t / j));
    if (t < j + a) {
      const u = (t - j) / a;
      const e = smoother(u);
      // Height follows the whole arc, so the arc part ends level with the roof.
      const on = { ...arcPoint(stream, e * end), y: arcPoint(stream, e).y };
      if (far) return on;
      // Close by: blend from where the rider stands onto the arc in the first third.
      const k = Math.min(1, u / 0.33);
      const join = 1 - k * k * (3 - 2 * k);
      return {
        x: on.x + (start.x - stream.from.x) * join,
        y: on.y + (start.y - stream.from.y) * join,
        z: on.z + (start.z - stream.from.z) * join,
      };
    }
    const q = (t - j - a) / (1 - j - a);
    // Over the roof edge first, then down: the rider never cuts through a wall.
    // Onto a higher part of a roof it is the other way round: up first, then across.
    const rising = drop.y > arcEnd.y;
    const h = smoother(clamp01(rising ? (q - 0.45) / 0.55 : q / 0.55));
    const v = smoother(clamp01(rising ? q / 0.45 : (q - 0.55) / 0.45));
    return {
      x: arcEnd.x + (drop.x - arcEnd.x) * h,
      y: arcEnd.y + (drop.y - arcEnd.y) * v,
      z: arcEnd.z + (drop.z - arcEnd.z) * h,
    };
  };
  return { duration: total, point, drop, face };
}

/** Most beams an inspected building shows; a hub used by hundreds of files would white out the view. */
export const BEAM_CAP = 48;

/**
 * The streams drawn as beams when a building is inspected: all of them, or
 * for a hub, those to its most important linked buildings (the same ranking
 * as the name tags) plus up to the cap of its other links.
 */
export function beamStreams(network: StreamNetwork, model: WorldModel, id: string, cap = BEAM_CAP): Set<number> {
  const all = [...(network.out.get(id) ?? []), ...(network.in.get(id) ?? [])];
  if (all.length <= cap) return new Set(all);
  const keep = new Set(linkedBuildings(model, id).slice(0, cap).map((l) => l.id));
  const chosen = new Set<number>();
  for (const index of all) if (keep.has(otherEnd(network.list[index].link, id))) chosen.add(index);
  for (const index of all) {
    if (chosen.size >= cap) break;
    if (network.list[index].kind !== "uses") chosen.add(index);
  }
  return chosen;
}

export const PING = {
  /** How fast the sonar ring spreads, metres per second. */
  speed: 240,
  /** Seconds the pinged connections stay lit. */
  hold: 12,
};

export interface PingTypeCount {
  type: string;
  color: string;
  out: number;
  in: number;
}

export interface PingResult {
  sourceId: string;
  /** Indices of the streams touching the source. */
  streams: number[];
  /** Connected building id to when the ring reaches it and the colour it lights in. */
  arrivals: Map<string, { delay: number; color: string }>;
  /** Distance to the farthest connected building. */
  reach: number;
  outgoing: number;
  incoming: number;
  /** Connected buildings per edge type, most frequent first. A link with two types counts for both. */
  types: PingTypeCount[];
}

/** Everything a sonar ping from a building lights up. */
export function pingFrom(network: StreamNetwork, layout: WorldLayout, sourceId: string): PingResult | null {
  const lot = layout.lots.get(sourceId);
  if (!lot) return null;
  const cx = lot.x + lot.w / 2;
  const cz = lot.z + lot.d / 2;
  const outgoing = network.out.get(sourceId) ?? [];
  const incoming = network.in.get(sourceId) ?? [];
  const arrivals = new Map<string, { delay: number; color: string }>();
  const types = new Map<string, PingTypeCount>();
  let reach = 0;
  const add = (index: number, direction: "out" | "in") => {
    const stream = network.list[index];
    const other = direction === "out" ? stream.to : stream.from;
    const otherId = direction === "out" ? stream.link.target : stream.link.source;
    const distance = Math.hypot(other.x - cx, other.z - cz);
    reach = Math.max(reach, distance);
    // Connections other than "uses" flare in a muted colour; a building linked
    // both ways keeps the colour of what the source uses.
    const color = stream.kind === "uses" ? LINK_COLORS[direction] : LINK_COLORS.other;
    const previous = arrivals.get(otherId);
    if (!previous || (previous.color === LINK_COLORS.other && color !== LINK_COLORS.other)) {
      arrivals.set(otherId, { delay: distance / PING.speed, color });
    }
    for (const type of Object.keys(stream.link.types)) {
      const count = types.get(type) ?? { type, color: edgeColor(type), out: 0, in: 0 };
      count[direction]++;
      types.set(type, count);
    }
  };
  for (const index of outgoing) add(index, "out");
  for (const index of incoming) add(index, "in");
  return {
    sourceId,
    streams: [...outgoing, ...incoming],
    arrivals,
    reach,
    outgoing: outgoing.length,
    incoming: incoming.length,
    types: [...types.values()].sort((a, b) => b.out + b.in - (a.out + a.in) || a.type.localeCompare(b.type)),
  };
}
