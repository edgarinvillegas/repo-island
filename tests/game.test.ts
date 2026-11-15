import { describe, expect, it, vi } from "vitest";
import { EventBus } from "../src/game/events";
import {
  emptySave,
  loadSave,
  markVisited,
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
    const save = markVisited(markVisited(emptySave("shop"), "a"), "b");
    writeSave(store, { ...save, tourStep: 3 });
    writeSave(store, markVisited(emptySave("wiki"), "z"));
    expect([...store.data.keys()]).toEqual([saveKey("shop"), saveKey("wiki")]);
    expect(loadSave(store, "shop")).toEqual({
      version: 1,
      world: "shop",
      visited: ["a", "b"],
      tourStep: 3,
      mode: "explore",
    });
  });

  it("does not duplicate a visited node", () => {
    const save = markVisited(emptySave("shop"), "a");
    expect(markVisited(save, "a")).toBe(save);
  });

  it("drops visited ids that no longer exist in the graph", () => {
    const text = JSON.stringify({ version: 1, world: "shop", visited: ["a", "gone", "a"], tourStep: 1 });
    expect(parseSave(text, "shop", new Set(["a"])).visited).toEqual(["a"]);
  });

  it("starts fresh on missing, corrupt or foreign data", () => {
    const fresh = emptySave("shop");
    expect(parseSave(null, "shop")).toEqual(fresh);
    expect(parseSave("{not json", "shop")).toEqual(fresh);
    expect(parseSave(JSON.stringify({ version: 9, visited: [] }), "shop")).toEqual(fresh);
    expect(parseSave(JSON.stringify({ version: 1, visited: "x" }), "shop")).toEqual(fresh);
  });
});
