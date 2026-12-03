import { afterEach, describe, expect, it, vi } from "vitest";
import { codebaseGraph } from "./fixtures";
import { EventBus } from "../src/game/events";
import {
  emptySave,
  loadSave,
  mark,
  NOTE_MAX,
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
      notes: {},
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
      notes: {},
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
      notes: {},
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

describe("Notes", () => {
  const cart = "file:app/services/cart.py";
  const routes = "file:app/api/routes.py";

  async function openShop(store: KeyValueStore, name = "notes-shop", graph: unknown = codebaseGraph) {
    vi.stubGlobal("localStorage", store);
    const { useGame } = await import("../src/game/store");
    useGame.getState().openGraph(name, graph);
    return useGame;
  }

  afterEach(() => vi.unstubAllGlobals());

  it("pins a Note to a Building", async () => {
    const useGame = await openShop(memoryStore());
    useGame.getState().setNote(cart, "auth tokens get refreshed here");
    expect(useGame.getState().notes).toEqual({ [cart]: "auth tokens get refreshed here" });
  });

  it("stores a Note set while the player is inside a Building for that Building", async () => {
    const useGame = await openShop(memoryStore());
    useGame.getState().enter(cart);
    expect(useGame.getState().interior?.buildingId).toBe(cart);
    useGame.getState().setNote(cart, "seen from inside");
    expect(useGame.getState().notes).toEqual({ [cart]: "seen from inside" });
    useGame.getState().leave();
    expect(useGame.getState().notes).toEqual({ [cart]: "seen from inside" });
  });

  it("replaces a Building's Note on save, trimmed, and removes it when blank", async () => {
    const useGame = await openShop(memoryStore());
    useGame.getState().setNote(cart, "fragile");
    useGame.getState().setNote(routes, "entry point");
    useGame.getState().setNote(cart, "  touch carefully  ");
    expect(useGame.getState().notes).toEqual({ [cart]: "touch carefully", [routes]: "entry point" });
    useGame.getState().setNote(cart, "   \n\t ");
    expect(useGame.getState().notes).toEqual({ [routes]: "entry point" });
  });

  it("caps a Note at 280 characters", async () => {
    const useGame = await openShop(memoryStore());
    useGame.getState().setNote(cart, "a".repeat(NOTE_MAX + 20));
    expect(useGame.getState().notes[cart]).toBe("a".repeat(NOTE_MAX));
  });

  it("ignores ids that are not Buildings of the open World", async () => {
    const useGame = await openShop(memoryStore());
    useGame.getState().setNote("class:app/services/cart.py:Cart", "a room");
    useGame.getState().setNote("file:nowhere.py", "unknown");
    expect(useGame.getState().notes).toEqual({});
  });

  it("keeps Notes when the same World is opened again, and only in that World", async () => {
    const store = memoryStore();
    let useGame = await openShop(store, "notes-a");
    useGame.getState().setNote(cart, "ask Ana about this");
    useGame = await openShop(store, "notes-b");
    expect(useGame.getState().notes).toEqual({});
    useGame = await openShop(store, "notes-a");
    expect(useGame.getState().notes).toEqual({ [cart]: "ask Ana about this" });
  });

  it("drops only the Notes of Buildings gone after re-analysis", async () => {
    const store = memoryStore();
    let useGame = await openShop(store, "notes-reanalysed");
    useGame.getState().setNote(cart, "fragile");
    useGame.getState().setNote(routes, "entry point");
    const withoutCart = {
      ...codebaseGraph,
      nodes: codebaseGraph.nodes.filter((n) => !n.id.includes("cart.py")),
      edges: codebaseGraph.edges.filter((e) => !e.source.includes("cart.py") && !e.target.includes("cart.py")),
    };
    useGame = await openShop(store, "notes-reanalysed", withoutCart);
    expect(useGame.getState().world!.model.buildings.has(cart)).toBe(false);
    expect(useGame.getState().notes).toEqual({ [routes]: "entry point" });
  });

  it("loads a version 2 save from before Notes with its progress and no Notes", async () => {
    const store = memoryStore();
    const old = { version: 2, world: "notes-old", seen: [cart], understood: [], read: [], tourStep: 0, mode: "missions", missions: {}, streak: 2, bestStreak: 5 };
    store.setItem(saveKey("notes-old"), JSON.stringify(old));
    const useGame = await openShop(store, "notes-old");
    expect([...useGame.getState().seen]).toEqual([cart]);
    expect(useGame.getState().mode).toBe("missions");
    expect(useGame.getState().bestStreak).toBe(5);
    expect(useGame.getState().notes).toEqual({});
    store.setItem(saveKey("notes-old"), JSON.stringify({ ...old, notes: ["not", "a", "map"] }));
    expect((await openShop(store, "notes-old")).getState().notes).toEqual({});
    // Stored entries that are not text or are blank are dropped; over-long text is cut.
    const notes = { [cart]: 7, [routes]: "b".repeat(NOTE_MAX + 5), "file:app/db/models.py": "   " };
    store.setItem(saveKey("notes-old"), JSON.stringify({ ...old, notes }));
    expect((await openShop(store, "notes-old")).getState().notes).toEqual({ [routes]: "b".repeat(NOTE_MAX) });
  });

  it("leaves Notes alone on the mission/score reset, and Notes leave scores alone", async () => {
    const store = memoryStore();
    const useGame = await openShop(store, "notes-reset");
    useGame.getState().setMode("missions");
    useGame.getState().setNote(cart, "fragile");
    const { missionScores, streak, bestStreak } = useGame.getState();
    useGame.getState().setNote(routes, "entry point");
    useGame.getState().setNote(cart, "");
    expect(useGame.getState()).toMatchObject({ missionScores, streak, bestStreak });
    useGame.getState().resetMissions();
    expect(useGame.getState().notes).toEqual({ [routes]: "entry point" });
    expect((await openShop(store, "notes-reset")).getState().notes).toEqual({ [routes]: "entry point" });
  });

  it("keeps Notes when the lights are reset", async () => {
    const store = memoryStore();
    const useGame = await openShop(store, "notes-lights");
    useGame.getState().setNote(cart, "fragile");
    useGame.getState().resetProgress();
    expect(useGame.getState().notes).toEqual({ [cart]: "fragile" });
    expect((await openShop(store, "notes-lights")).getState().notes).toEqual({ [cart]: "fragile" });
  });
});
