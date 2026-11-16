import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { useGame } from "../src/game/store";
import { buildingParts } from "../src/world/buildings";
import { arcPoint } from "../src/world/RideTags";
import { codebaseGraph, largeGraph } from "./fixtures";

describe("picking a stream", () => {
  it("samples the same arc the stream shader draws: roof to roof, highest in the middle", () => {
    useGame.getState().openGraph("shop", codebaseGraph);
    const stream = useGame.getState().world!.streams.list[0];
    const p = new THREE.Vector3();
    expect(arcPoint(stream, 0, p).distanceTo(new THREE.Vector3(stream.from.x, stream.from.y, stream.from.z))).toBeLessThan(1e-9);
    expect(arcPoint(stream, 1, p).distanceTo(new THREE.Vector3(stream.to.x, stream.to.y, stream.to.z))).toBeLessThan(1e-9);
    const mid = arcPoint(stream, 0.5, p).y;
    expect(mid).toBeCloseTo((stream.from.y + stream.to.y) / 2 + stream.rise);
  });
});

describe("up to the roof", () => {
  it("flies to the top part of the building", () => {
    useGame.getState().openGraph("large", largeGraph(60));
    const { world } = useGame.getState();
    for (const building of [...world!.model.buildings.values()].slice(0, 30)) {
      useGame.getState().toRoof(building.id);
      const travel = useGame.getState().travel!;
      const lot = world!.layout.lots.get(building.id)!;
      const parts = buildingParts(lot, building.complexity, building.role);
      const top = Math.max(...parts.map((part) => part.y + part.h));
      const under = parts.filter(
        (part) => Math.abs(travel.x - part.cx) <= part.w / 2 && Math.abs(travel.z - part.cz) <= part.d / 2,
      );
      expect(Math.max(...under.map((part) => part.y + part.h))).toBe(top);
    }
  });
});

describe("where beams start and end", () => {
  it("sits every end on top of a part of its building, never in the air between parts", () => {
    useGame.getState().openGraph("large", largeGraph(200));
    const { world } = useGame.getState();
    for (const stream of world!.streams.list) {
      for (const [end, id] of [[stream.from, stream.link.source], [stream.to, stream.link.target]] as const) {
        const building = world!.model.buildings.get(id)!;
        const parts = buildingParts(world!.layout.lots.get(id)!, building.complexity, building.role);
        const under = parts.filter((part) => Math.abs(end.x - part.cx) <= part.w / 2 && Math.abs(end.z - part.cz) <= part.d / 2);
        expect(Math.max(...under.map((part) => part.y + part.h))).toBeCloseTo(end.y);
      }
    }
  });
});
