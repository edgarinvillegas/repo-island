import { describe, expect, it } from "vitest";
import { parseGraph } from "../src/graph/load";
import { buildModel } from "../src/graph/model";
import { buildColliders, buildingsNear } from "../src/player/physics";
import { layoutWorld } from "../src/world/layout";
import { LINK_COLORS } from "../src/world/palette";
import { linkedBuildings } from "../src/graph/connections";
import {
  arcPoint,
  BEAM_CAP,
  beamStreams,
  buildStreams,
  dominantType,
  edgeColor,
  frontOf,
  heightGrid,
  PING,
  pingFrom,
  planRide,
  RIDE,
  rideDuration,
  rideOptions,
  reversed,
  roofAt,
  typesText,
} from "../src/world/streamNet";
import { codebaseGraph, knowledgeGraph, largeGraph, tinyGraph } from "./fixtures";

const expectNear = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => {
  expect(a.x).toBeCloseTo(b.x);
  expect(a.y).toBeCloseTo(b.y);
  expect(a.z).toBeCloseTo(b.z);
};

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

  it("names a stream by its edge types, the most frequent first", () => {
    const link = { source: "a", target: "b", weight: 3, types: { imports: 1, calls: 2 }, kind: "uses" as const };
    expect(dominantType(link)).toBe("calls");
    // Ties go to the most specific meaning, not the alphabet.
    expect(dominantType({ ...link, types: { imports: 1, calls: 1 } })).toBe("imports");
    expect(typesText({ ...link, types: { calls: 1, documents: 1, imports: 1 } })).toBe("imports, calls, documents");
    expect(edgeColor("imports")).not.toBe(edgeColor("calls"));
    // Unknown types still get a stable colour.
    expect(edgeColor("teleports")).toMatch(/^#[0-9a-f]{6}$/);
    expect(edgeColor("teleports")).toBe(edgeColor("teleports"));
    const { streams } = worldOf(codebaseGraph);
    const merged = streams.list.find((s) => s.link.source === ROUTES && s.link.target === CART)!;
    expect(merged.link.types).toEqual({ calls: 1, imports: 1 });
    expect(merged.types).toBe("imports, calls");
    expect(merged.kind).toBe("uses");
    expect(streams.byLink.get(merged.link)).toBe(merged.index);
  });

  it("raises an arc over the towers between its two roofs", () => {
    const { layout, streams } = worldOf(largeGraph(300));
    const grid = heightGrid(layout);
    let raised = 0;
    for (const stream of streams.list) {
      const { source, target } = stream.link;
      const skip = (id: string) => id === source || id === target;
      const flat = Math.hypot(stream.to.x - stream.from.x, stream.to.z - stream.from.z);
      if (stream.rise > Math.max(Math.min(140, 8 + flat * 0.2), Math.abs(stream.to.y - stream.from.y) * 0.3) + 1e-6) raised++;
      if (stream.rise >= 320) continue;
      for (let i = 2; i < 23; i++) {
        const t = i / 24;
        const p = arcPoint(stream, t);
        expect(p.y).toBeGreaterThan(roofAt(grid, p.x, p.z, 2, skip) + 5.9 - 1e-6);
      }
    }
    expect(raised).toBeGreaterThan(0);
  });

  it("offers a building's streams for riding, both directions, the most important first", () => {
    const stream = (index: number, source: string, target: string, kind = "uses") =>
      ({ index, kind, link: { source, target } }) as ReturnType<typeof buildStreams>["list"][number];
    const list = [
      stream(0, "hub", "a"),
      stream(1, "hub", "b"),
      stream(2, "hub", "readme", "docs"),
      stream(3, "x", "hub"),
      stream(4, "y", "hub"),
      stream(5, "hub", "c"),
    ];
    const network = {
      list,
      out: new Map([["hub", [0, 1, 2, 5]]]),
      in: new Map([["hub", [3, 4]]]),
      byLink: new Map(),
    };
    const rank = (id: string) => ({ a: 1, b: 5, c: 3, x: 2, y: 9 })[id] ?? 0;
    // Only "uses" links; what the building uses first, then what uses it.
    expect(rideOptions(network, rank, "hub")).toEqual([
      { stream: 1, reverse: false, otherId: "b" },
      { stream: 5, reverse: false, otherId: "c" },
      { stream: 0, reverse: false, otherId: "a" },
      { stream: 4, reverse: true, otherId: "y" },
      { stream: 3, reverse: true, otherId: "x" },
    ]);
    // A short list keeps room for the other direction.
    expect(rideOptions(network, rank, "hub", 3).map((o) => o.otherId)).toEqual(["b", "c", "y"]);
    expect(rideOptions(network, rank, "nobody")).toEqual([]);
  });

  it("carries a rider along the stream and sets them down on the street in front of the target", () => {
    const { layout, streams } = worldOf(largeGraph(120));
    const grid = heightGrid(layout);
    for (const stream of streams.list.slice(0, 40)) {
      const lot = layout.lots.get(stream.link.target)!;
      const start = { x: stream.from.x + 6, y: stream.from.y, z: stream.from.z - 9 };
      const ride = planRide(stream, start, lot, grid);
      expect(ride.point(0)).toEqual(start);
      expectNear(ride.point(1), frontOf(lot));
      expect(ride.drop).toEqual(frontOf(lot));
      // No jumps, and never inside the target building on the way down.
      let previous = start;
      for (let i = 1; i <= 400; i++) {
        const point = ride.point(i / 400);
        const step = Math.hypot(point.x - previous.x, point.y - previous.y, point.z - previous.z);
        expect(step).toBeLessThan((stream.length + lot.h + 80) * 0.02);
        const over = point.x > lot.x && point.x < lot.x + lot.w && point.z > lot.z && point.z < lot.z + lot.d;
        if (over && i > 300) expect(point.y).toBeGreaterThanOrEqual(lot.h - 1e-6);
        previous = point;
      }
      expect(ride.duration).toBeGreaterThanOrEqual(rideDuration(stream));
      expect(rideDuration(stream)).toBeGreaterThanOrEqual(RIDE.minSeconds);
      expect(rideDuration(stream)).toBeLessThanOrEqual(RIDE.maxSeconds);
    }
  });

  it("lands on the target's roof when asked, rising onto a higher part first", () => {
    const { layout, streams } = worldOf(largeGraph(120));
    const grid = heightGrid(layout);
    for (const stream of streams.list.slice(0, 40)) {
      const lot = layout.lots.get(stream.link.target)!;
      const roof = { x: lot.x + lot.w / 2, y: lot.h + 3, z: lot.z + lot.d / 2 };
      const ride = planRide(stream, stream.from, lot, grid, roof);
      expectNear(ride.point(1), roof);
      expect(ride.drop).toEqual(roof);
      // Never below the roof once over it: it rises before it moves across.
      for (let i = 300; i <= 400; i++) {
        const point = ride.point(i / 400);
        const over = point.x > lot.x && point.x < lot.x + lot.w && point.z > lot.z && point.z < lot.z + lot.d;
        if (over) expect(point.y).toBeGreaterThanOrEqual(lot.h - 1e-6);
      }
      // Facing on along the stream, not back at the roof just landed on.
      expect(Math.hypot(ride.face.x - roof.x, ride.face.z - roof.z)).toBeGreaterThan(0.5);
    }
  });

  it("joins a stream from far away with a fast hop, and rides it backwards", () => {
    const { layout, streams } = worldOf(largeGraph(120));
    const grid = heightGrid(layout);
    const stream = streams.list.find((s) => Math.hypot(s.to.x - s.from.x, s.to.z - s.from.z) > 60)!;
    const far = { x: layout.bounds.x, y: 0, z: layout.bounds.z };
    const ride = planRide(stream, far, layout.lots.get(stream.link.target)!, grid);
    expect(ride.point(0)).toEqual(far);
    expect(ride.duration).toBeGreaterThan(rideDuration(stream) + 0.9);
    // Riding back: the "used by" direction, ending in front of the source.
    const back = reversed(stream);
    expect(back.from).toEqual(stream.to);
    expect(arcPoint(back, 0.3).y).toBeCloseTo(arcPoint(stream, 0.7).y);
    const source = layout.lots.get(stream.link.source)!;
    expectNear(planRide(back, stream.to, source, grid).point(1), frontOf(source));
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
    // routes -> cart is both an import and a call: it counts for each type.
    expect(ping.types.reduce((sum, t) => sum + t.out + t.in, 0)).toBe(4);
    // Arrivals are coloured by direction: what cart uses, and what uses it.
    expect(ping.arrivals.get(MODELS)!.color).toBe(LINK_COLORS.out);
    expect(ping.arrivals.get(ROUTES)!.color).toBe(LINK_COLORS.in);
    expect(pingFrom(streams, layout, ROUTES)!.arrivals.get(README)!.color).toBe(LINK_COLORS.other);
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
    const colliders = buildColliders(layout, (id) => model.buildings.get(id)!);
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

describe("beams of an inspected building", () => {
  it("draws every link of an ordinary building, and caps a hub at its most important ones", () => {
    const { model, streams } = worldOf(largeGraph(300));
    const hub = "file:pkg0/sub0/file0.ts";
    const all = (streams.out.get(hub)?.length ?? 0) + (streams.in.get(hub)?.length ?? 0);
    expect(all).toBeGreaterThan(BEAM_CAP);
    const beams = beamStreams(streams, model, hub);
    expect(beams.size).toBe(BEAM_CAP);
    const top = linkedBuildings(model, hub)[0].id;
    expect([...beams].some((i) => streams.list[i].link.source === top || streams.list[i].link.target === top)).toBe(true);
    const ordinary = "file:pkg3/sub3/file3.ts";
    const own = [...(streams.out.get(ordinary) ?? []), ...(streams.in.get(ordinary) ?? [])];
    expect([...beamStreams(streams, model, ordinary)].sort()).toEqual(own.sort());
  });
});

describe("the full ride list", () => {
  it("lists every stream of a building once: the numbered options first, then the rest of uses, used by, and other links", async () => {
    const { rideList, rideOptions } = await import("../src/world/streamNet");
    const stream = (index: number, source: string, target: string, kind = "uses") => ({ index, kind, link: { source, target } }) as never;
    const list = [
      stream(0, "hub", "a"),
      stream(1, "hub", "b"),
      stream(2, "hub", "readme", "docs"),
      stream(3, "x", "hub"),
      stream(4, "y", "hub"),
      stream(5, "hub", "c"),
      stream(6, "spec", "hub", "tests"),
    ];
    const network = { list, out: new Map([["hub", [0, 1, 2, 5]]]), in: new Map([["hub", [3, 4, 6]]]), byLink: new Map() };
    const rank = (id: string) => ({ a: 1, b: 5, c: 3, x: 2, y: 9, readme: 4, spec: 1 })[id] ?? 0;
    const full = rideList(network, rank, "hub");
    expect(full.map((o) => o.stream).sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(full.slice(0, 5)).toEqual(rideOptions(network, rank, "hub"));
    expect(full.slice(5).map((o) => o.otherId)).toEqual(["readme", "spec"]);
    expect(full.find((o) => o.otherId === "spec")!.reverse).toBe(true);
    expect(rideList(network, rank, "nobody")).toEqual([]);
  });
});
