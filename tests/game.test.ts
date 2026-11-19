import { describe, expect, it, vi } from "vitest";
import { EventBus } from "../src/game/events";
import {
  emptySave,
  loadSave,
  mark,
  parseSave,
  saveKey,
  writeSave,
  type KeyValueStore,
} from "../src/game/progress";

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

describe("EventBus", () => {
  it("delivers events to subscribers until they unsubscribe", () => {
    const bus = new EventBus();
    const handler = vi.fn();
    const off = bus.on("entered-district", handler);
    bus.emit("entered-district", { districtId: "d1" });
    bus.emit("entered-building", { buildingId: "b1" });
    off();
    bus.emit("entered-district", { districtId: "d2" });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ districtId: "d1" });
  });
});

describe("progress", () => {
  it("round-trips a save per world", () => {
    const store = memoryStore();
    const save = mark(mark(mark(emptySave("shop"), "seen", "a"), "seen", "b"), "understood", "b");
    writeSave(store, { ...mark(save, "read", "a.f"), tourStep: 3 });
    writeSave(store, mark(emptySave("wiki"), "seen", "z"));
    expect([...store.data.keys()]).toEqual([saveKey("shop"), saveKey("wiki")]);
    expect(loadSave(store, "shop")).toEqual({
      version: 2,
      world: "shop",
      seen: ["a", "b"],
      understood: ["b"],
      read: ["a.f"],
      tourStep: 3,
      mode: "explore",
      missions: {},
      streak: 0,
      bestStreak: 0,
    });
  });

  it("does not duplicate a marked node", () => {
    const save = mark(emptySave("shop"), "seen", "a");
    expect(mark(save, "seen", "a")).toBe(save);
    expect(mark(save, "understood", "a")).not.toBe(save);
  });

  it("drops ids that no longer exist in the graph, and keeps each list to its kind", () => {
    const known = { nodes: new Set(["a", "b", "a.f"]), buildings: new Set(["a", "b"]) };
    const text = JSON.stringify({
      version: 2,
      world: "shop",
      seen: ["a", "gone", "a", "a.f"],
      understood: ["b", "gone", "a.f"],
      read: ["a.f", "a", "gone.f"],
      tourStep: 1,
    });
    // An understood building counts as seen too.
    expect(parseSave(text, "shop", known)).toEqual({
      version: 2,
      world: "shop",
      seen: ["a", "b"],
      understood: ["b"],
      read: ["a.f"],
      tourStep: 1,
      mode: "explore",
      missions: {},
      streak: 0,
      bestStreak: 0,
    });
  });

  it("migrates a version 1 save: visited buildings are seen, visited rooms are read", () => {
    const old = JSON.stringify({ version: 1, world: "shop", visited: ["a", "a.f", "gone", "b"], tourStep: 4, mode: "missions" });
    const known = { nodes: new Set(["a", "b", "a.f"]), buildings: new Set(["a", "b"]) };
    expect(parseSave(old, "shop", known)).toEqual({
      version: 2,
      world: "shop",
      seen: ["a", "b"],
      understood: [],
      read: ["a.f"],
      tourStep: 4,
      mode: "missions",
      missions: {},
      streak: 0,
      bestStreak: 0,
    });
    // Without the graph nothing can be told apart yet: everything is kept as seen.
    expect(parseSave(old, "shop").seen).toEqual(["a", "a.f", "gone", "b"]);
    expect(parseSave(old, "shop").understood).toEqual([]);
    // Written back, it is a version 2 save.
    const store = memoryStore();
    writeSave(store, parseSave(old, "shop", known));
    expect(JSON.parse(store.data.get(saveKey("shop"))!).version).toBe(2);
  });

  it("starts fresh on missing, corrupt or foreign data", () => {
    const fresh = emptySave("shop");
    expect(parseSave(null, "shop")).toEqual(fresh);
    expect(parseSave("{not json", "shop")).toEqual(fresh);
    expect(parseSave(JSON.stringify({ version: 9, seen: [] }), "shop")).toEqual(fresh);
    expect(parseSave(JSON.stringify({ version: 1, visited: "x" }), "shop")).toEqual(fresh);
    expect(parseSave(JSON.stringify({ version: 2, seen: [], understood: 3, read: [] }), "shop")).toEqual(fresh);
  });
});

describe("R inside a building", () => {
  it("leaves and flies up onto the roof", async () => {
    const { useGame } = await import("../src/game/store");
    const { parseGraph } = await import("../src/graph/load");
    const { codebaseGraph } = await import("./fixtures");
    useGame.getState().openGraph("r-test", parseGraph(codebaseGraph, "r-test").graph);
    const world = useGame.getState().world!;
    const id = [...world.model.buildings.values()].find((b) => b.rooms.length > 0)!.id;
    useGame.getState().enter(id);
    expect(useGame.getState().interior?.buildingId).toBe(id);
    const before = useGame.getState().travel;
    useGame.getState().leaveToRoof();
    expect(useGame.getState().interior).toBeNull();
    expect(useGame.getState().travel).not.toBe(before);
    expect(useGame.getState().travel).not.toBeNull();
  });
});
