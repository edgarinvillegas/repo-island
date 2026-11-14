// Data streams: every link between two buildings is an arc through the air
// from the roof of the source to the roof of the target. This file holds the
// geometry and the rules (which stream to ride, what a sonar ping reaches).
// Pure functions; Streams.tsx draws them and PlayerRig.tsx rides them.
import type { Link, WorldModel } from "../graph/model";
import { hashString, type WorldLayout } from "./layout";
import { NEON } from "./palette";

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
}

/** Colours for the common edge types; any other type gets a stable palette colour. */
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

/** The most frequent edge type of a link; ties go to the alphabetically first. */
export function dominantType(link: Link): string {
  let best = "";
  let count = -1;
  for (const type of Object.keys(link.types).sort()) {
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

export function buildStreams(model: WorldModel, layout: WorldLayout): StreamNetwork {
  const list: Stream[] = [];
  const out = new Map<string, number[]>();
  const into = new Map<string, number[]>();
  const push = (map: Map<string, number[]>, key: string, index: number) => {
    const entry = map.get(key);
    if (entry) entry.push(index);
    else map.set(key, [index]);
  };
  for (const link of model.links) {
    const a = layout.lots.get(link.source);
    const b = layout.lots.get(link.target);
    if (!a || !b) continue;
    const from = { x: a.x + a.w / 2, y: a.h, z: a.z + a.d / 2 };
    const to = { x: b.x + b.w / 2, y: b.h, z: b.z + b.d / 2 };
    const flat = Math.hypot(to.x - from.x, to.z - from.z);
    // Long hauls climb higher, so they clear the towers in between. Between
    // roofs of very different heights the arc is steep enough to leave the
    // source upwards and come down onto the target from above.
    const rise = Math.max(Math.min(140, 8 + flat * 0.2), Math.abs(to.y - from.y) * 0.3);
    let length = 0;
    let previous = from;
    for (let i = 1; i <= ARC_SAMPLES; i++) {
      const point = arcPoint({ from, to, rise }, i / ARC_SAMPLES);
      length += Math.hypot(point.x - previous.x, point.y - previous.y, point.z - previous.z);
      previous = point;
    }
    const type = dominantType(link);
    const index = list.push({ index: list.length, link, type, color: edgeColor(type), from, to, rise, length }) - 1;
    push(out, link.source, index);
    push(into, link.target, index);
  }
  return { list, out, in: into };
}

/**
 * Of the candidate streams, the one whose target lies closest to the
 * direction (dirX, dirZ) seen from (x, z): the stream the player is facing.
 */
export function pickStream(
  list: Stream[],
  candidates: number[],
  x: number,
  z: number,
  dirX: number,
  dirZ: number,
): number | null {
  let best: number | null = null;
  let bestDot = -Infinity;
  for (const index of candidates) {
    const { to } = list[index];
    const dx = to.x - x;
    const dz = to.z - z;
    const distance = Math.hypot(dx, dz);
    const dot = distance < 1e-6 ? 0 : (dx * dirX + dz * dirZ) / distance;
    if (dot > bestDot) {
      bestDot = dot;
      best = index;
    }
  }
  return best;
}

export const RIDE = {
  speed: 65,
  minSeconds: 1.6,
  maxSeconds: 7,
  /** The rider is set down this far short of the roof centre. */
  stopShort: 1.6,
};

export const rideDuration = (stream: Stream): number =>
  Math.min(RIDE.maxSeconds, Math.max(RIDE.minSeconds, stream.length / RIDE.speed));

const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/**
 * Position of a rider, `s` from 0 to 1. The rider is lifted from where they
 * stand onto the arc during the first third, then follows it to the target roof.
 */
export function ridePoint(stream: Stream, start: Point3, s: number): Point3 {
  const t = Math.min(1, Math.max(0, s));
  const flat = Math.hypot(stream.to.x - stream.from.x, stream.to.z - stream.from.z);
  // Stop a little before the centre, clear of a landmark's spire.
  const end = flat > 0 ? 1 - Math.min(0.4, RIDE.stopShort / flat) : 1;
  const e = smoother(t);
  // Height follows the whole arc, so the ride ends level with the roof.
  const on = { ...arcPoint(stream, e * end), y: arcPoint(stream, e).y };
  const u = Math.min(1, t / 0.33);
  const join = 1 - u * u * (3 - 2 * u);
  return {
    x: on.x + (start.x - stream.from.x) * join,
    y: on.y + (start.y - stream.from.y) * join,
    z: on.z + (start.z - stream.from.z) * join,
  };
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
  /** Connections per edge type, most frequent first. */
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
    // A building linked both ways keeps the colour of what the source uses.
    if (!arrivals.has(otherId)) arrivals.set(otherId, { delay: distance / PING.speed, color: stream.color });
    const count = types.get(stream.type) ?? { type: stream.type, color: stream.color, out: 0, in: 0 };
    count[direction]++;
    types.set(stream.type, count);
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
