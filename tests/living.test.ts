import { describe, expect, it } from "vitest";
import { parseGraph } from "../src/graph/load";
import { buildModel } from "../src/graph/model";
import { buildColliders, buildingsNear } from "../src/player/physics";
import { layoutWorld } from "../src/world/layout";
import {
  arcPoint,
  buildStreams,
  dominantType,
  edgeColor,
  pickStream,
  PING,
  pingFrom,
  RIDE,
  rideDuration,
  ridePoint,
} from "../src/world/streamNet";
import { codebaseGraph, knowledgeGraph, largeGraph, tinyGraph } from "./fixtures";

function worldOf(raw: unknown) {
  const model = buildModel(parseGraph(raw, "test").graph);
  const layout = layoutWorld(model);
  return { model, layout, streams: buildStreams(model, layout) };
}

const ROUTES = "file:app/api/routes.py";
const CART = "file:app/services/cart.py";
const MODELS = "file:app/db/models.py";
const PRICING = "file:app/services/pricing.py";
const README = "document:README.md";

describe("streams", () => {
  it("makes one stream per link, from roof centre to roof centre", () => {
    const { model, layout, streams } = worldOf(codebaseGraph);
    expect(streams.list).toHaveLength(model.links.length);
    for (const stream of streams.list) {
      const from = layout.lots.get(stream.link.source)!;
      const to = layout.lots.get(stream.link.target)!;
      expect(stream.from).toEqual({ x: from.x + from.w / 2, y: from.h, z: from.z + from.d / 2 });
      expect(arcPoint(stream, 0)).toEqual(stream.from);
      expect(arcPoint(stream, 1)).toEqual({ x: to.x + to.w / 2, y: to.h, z: to.z + to.d / 2 });
      // The arc rises above the straight line and is longer than it.
      expect(arcPoint(stream, 0.5).y).toBeCloseTo((stream.from.y + stream.to.y) / 2 + stream.rise);
      const chord = Math.hypot(stream.to.x - stream.from.x, stream.to.y - stream.from.y, stream.to.z - stream.from.z);
      expect(stream.length).toBeGreaterThan(chord);
    }
  });

  it("indexes streams by the buildings they leave and reach", () => {
    const { streams } = worldOf(codebaseGraph);
    const targets = (id: string) => (streams.out.get(id) ?? []).map((i) => streams.list[i].link.target).sort();
    const sources = (id: string) => (streams.in.get(id) ?? []).map((i) => streams.list[i].link.source).sort();
    expect(targets(ROUTES)).toEqual([CART]);
    expect(sources(CART)).toEqual([ROUTES, PRICING].sort());
    expect(targets(MODELS)).toEqual([]);
  });

  it("colours a stream by its most frequent edge type", () => {
    const link = { source: "a", target: "b", weight: 3, types: { imports: 1, calls: 2 } };
    expect(dominantType(link)).toBe("calls");
    expect(dominantType({ ...link, types: { imports: 1, calls: 1 } })).toBe("calls");
    expect(edgeColor("imports")).not.toBe(edgeColor("calls"));
    // Unknown types still get a stable colour.
    expect(edgeColor("teleports")).toMatch(/^#[0-9a-f]{6}$/);
    expect(edgeColor("teleports")).toBe(edgeColor("teleports"));
    const { streams } = worldOf(codebaseGraph);
    const merged = streams.list.find((s) => s.link.source === ROUTES && s.link.target === CART)!;
    expect(merged.link.types).toEqual({ calls: 1, imports: 1 });
    expect(merged.color).toBe(edgeColor("calls"));
  });

  it("picks the stream the player is facing", () => {
    const stream = (index: number, x: number, z: number) =>
      ({ index, to: { x, y: 0, z } }) as ReturnType<typeof buildStreams>["list"][number];
    const list = [stream(0, 100, 0), stream(1, 0, 100), stream(2, -100, 0)];
    expect(pickStream(list, [0, 1, 2], 0, 0, 1, 0)).toBe(0);
    expect(pickStream(list, [0, 1, 2], 0, 0, 0, 1)).toBe(1);
    expect(pickStream(list, [0, 1, 2], 0, 0, -0.9, 0.1)).toBe(2);
    // Only candidates count, and there is always an answer when there are any.
    expect(pickStream(list, [1, 2], 0, 0, 1, 0.01)).toBe(1);
    expect(pickStream(list, [], 0, 0, 1, 0)).toBeNull();
  });

  it("carries a rider from where they stand to the target roof", () => {
    const { streams } = worldOf(largeGraph(120));
    for (const stream of streams.list.slice(0, 40)) {
      const start = { x: stream.from.x + 6, y: 0, z: stream.from.z - 9 };
      expect(ridePoint(stream, start, 0)).toEqual(start);
      const end = ridePoint(stream, start, 1);
      const short = Math.hypot(end.x - stream.to.x, end.z - stream.to.z);
      expect(short).toBeGreaterThan(0.5);
      expect(short).toBeLessThanOrEqual(RIDE.stopShort + 1e-6);
      expect(end.y).toBeGreaterThanOrEqual(stream.to.y - 1e-6);
      expect(end.y).toBeLessThan(stream.to.y + 12);
      // No jumps along the way.
      let previous = start;
      for (let i = 1; i <= 200; i++) {
        const point = ridePoint(stream, start, i / 200);
        const step = Math.hypot(point.x - previous.x, point.y - previous.y, point.z - previous.z);
        expect(step).toBeLessThan((stream.length + 40) * 0.03);
        previous = point;
      }
      const seconds = rideDuration(stream);
      expect(seconds).toBeGreaterThanOrEqual(RIDE.minSeconds);
      expect(seconds).toBeLessThanOrEqual(RIDE.maxSeconds);
    }
  });

  it("copes with graphs that have few or no links", () => {
    expect(worldOf(tinyGraph).streams.list).toEqual([]);
    const wiki = worldOf(knowledgeGraph);
    expect(wiki.streams.list).toHaveLength(wiki.model.links.length);
    expect(wiki.streams.list.length).toBeGreaterThan(0);
  });
});

describe("sonar ping", () => {
  it("reaches everything connected to the building, in both directions", () => {
    const { streams, layout } = worldOf(codebaseGraph);
    const ping = pingFrom(streams, layout, CART)!;
    expect([...ping.arrivals.keys()].sort()).toEqual([ROUTES, MODELS, PRICING].sort());
    expect(ping.outgoing).toBe(1);
    expect(ping.incoming).toBe(2);
    expect(ping.streams).toHaveLength(3);
    expect(ping.types.reduce((sum, t) => sum + t.out + t.in, 0)).toBe(3);
    // The ring reaches farther buildings later, and the farthest sets the reach.
    const delays = [...ping.arrivals.values()].map((a) => a.delay);
    expect(Math.max(...delays)).toBeCloseTo(ping.reach / PING.speed);
    for (const delay of delays) expect(delay).toBeGreaterThan(0);
  });

  it("answers for a building with no connections and refuses unknown ids", () => {
    const { streams, layout } = worldOf(codebaseGraph);
    const lonely = pingFrom(streams, layout, "config:pyproject.toml")!;
    expect(lonely.streams).toEqual([]);
    expect(lonely.arrivals.size).toBe(0);
    expect(pingFrom(streams, layout, "nope")).toBeNull();
    expect(pingFrom(streams, layout, README)!.outgoing).toBe(1);
  });
});

describe("buildings near the player", () => {
  it("finds what is in range and which is closest", () => {
    const { model, layout } = worldOf(codebaseGraph);
    const colliders = buildColliders(layout, (id) => model.buildings.get(id)!.complexity);
    const lot = layout.lots.get(CART)!;
    const beside = buildingsNear(colliders, lot.x - 2, 0, lot.z + lot.d / 2, 9);
    expect(beside.closest).toBe(CART);
    expect(beside.distance).toBeCloseTo(2);
    expect(beside.ids).toContain(CART);
    expect(new Set(beside.ids).size).toBe(beside.ids.length);
    // On the roof the distance is zero.
    const onRoof = buildingsNear(colliders, lot.x + lot.w / 2, lot.h, lot.z + lot.d / 2, 9);
    expect(onRoof.closest).toBe(CART);
    expect(onRoof.distance).toBe(0);
    // Flying high over it does not count as a visit.
    expect(buildingsNear(colliders, lot.x + lot.w / 2, lot.h + 50, lot.z + lot.d / 2, 9).ids).not.toContain(CART);
    // Out at the shore there is nothing.
    const far = buildingsNear(colliders, layout.bounds.x - 20, 0, layout.bounds.z - 20, 9);
    expect(far).toEqual({ ids: [], closest: null, distance: Infinity });
  });
});
