// UI/game state shared by the 3D scene and the HUD.
import { create } from "zustand";
import { parseGraph } from "../graph/load";
import { buildModel, type WorldModel } from "../graph/model";
import { LAYOUT, layoutWorld, type WorldLayout } from "../world/layout";
import { buildStreams, type StreamNetwork } from "../world/streamNet";
import { bus } from "./events";
import { emptySave, loadSave, markVisited, writeSave, type KeyValueStore, type SaveData } from "./progress";

export interface WorldInfo {
  name: string;
  path: string;
  available: boolean;
}

export interface LoadedWorld {
  name: string;
  model: WorldModel;
  layout: WorldLayout;
  streams: StreamNetwork;
  warnings: string[];
}

/** A request to ride a stream. `seq` makes repeats distinct. */
export interface RideRequest {
  seq: number;
  stream: number;
}

/** A sonar ping sent out from a building. */
export interface PingRequest {
  seq: number;
  buildingId: string;
}

/** A request for the player to fly somewhere. `seq` makes repeats distinct. */
export interface TravelRequest {
  seq: number;
  x: number;
  z: number;
  /** Ground point to face on arrival. */
  lookX?: number;
  lookZ?: number;
}

/** A request to zoom the view. Infinity means the satellite view. */
export interface ZoomRequest {
  seq: number;
  distance: number;
}

interface GameState {
  worlds: WorldInfo[] | null;
  world: LoadedWorld | null;
  loading: string | null;
  error: string | null;
  selectedId: string | null;
  hoveredId: string | null;
  /** District the player is in (the last one entered while crossing avenues). */
  districtId: string | null;
  /** The view is zoomed out far enough to act as a map. */
  mapView: boolean;
  /** The mouse is captured for looking around. */
  locked: boolean;
  travel: TravelRequest | null;
  zoom: ZoomRequest | null;
  /** Counts inspect attempts that found no building, so the HUD can say so. */
  aimMisses: number;
  /** Buildings the player has been to: their lights are on. */
  visited: ReadonlySet<string>;
  /** Building the player is standing at or on. */
  atBuildingId: string | null;
  /** Index of the outgoing stream the player is facing there, if any. */
  rideStream: number | null;
  ride: RideRequest | null;
  /** Index of the stream being ridden right now. */
  ridingStream: number | null;
  ping: PingRequest | null;

  fetchWorlds(): Promise<void>;
  openWorld(name: string): Promise<void>;
  openGraph(name: string, raw: unknown): void;
  closeWorld(): void;
  /** Marks a building as the waypoint and opens its details. */
  select(buildingId: string | null): void;
  hover(buildingId: string | null): void;
  /** Flies the player to the street in front of a building. */
  goToBuilding(buildingId: string): void;
  goToDistrict(districtId: string): void;
  zoomTo(distance: number): void;
  enterDistrict(districtId: string): void;
  missAim(): void;
  /** Switches the lights on in buildings the player has reached. */
  visit(buildingIds: string[]): void;
  arriveAt(buildingId: string | null): void;
  setRideStream(stream: number | null): void;
  /** Rides the stream the player is facing. */
  rideNow(): void;
  pingFrom(buildingId: string): void;
  /** Forgets every visit in this world: the city goes dark again. */
  resetProgress(): void;
}

/** Browser storage, or null where there is none (tests, private modes that throw). */
function storage(): KeyValueStore | null {
  try {
    return (globalThis as { localStorage?: KeyValueStore }).localStorage ?? null;
  } catch {
    return null;
  }
}

function persist(data: SaveData): void {
  try {
    const store = storage();
    if (store) writeSave(store, data);
  } catch {
    /* storage full or blocked: the session still works, it just is not saved */
  }
}

let save: SaveData = emptySave("");

let seq = 0;
const fresh = {
  selectedId: null,
  hoveredId: null,
  districtId: null,
  mapView: false,
  locked: false,
  travel: null,
  zoom: null,
  aimMisses: 0,
  atBuildingId: null,
  rideStream: null,
  ride: null,
  ridingStream: null,
  ping: null,
};

export const useGame = create<GameState>((set, get) => ({
  worlds: null,
  world: null,
  loading: null,
  error: null,
  visited: new Set<string>(),
  ...fresh,

  async fetchWorlds() {
    try {
      const response = await fetch("/api/worlds");
      set({ worlds: (await response.json()) as WorldInfo[] });
    } catch {
      set({ worlds: [], error: "Could not reach the world list. Is the dev server running?" });
    }
  },

  async openWorld(name) {
    set({ loading: name, error: null });
    try {
      const response = await fetch(`/api/worlds/${encodeURIComponent(name)}/graph`);
      if (!response.ok) throw new Error(`No knowledge graph found for "${name}"`);
      get().openGraph(name, await response.json());
    } catch (error) {
      set({ loading: null, error: error instanceof Error ? error.message : String(error) });
    }
  },

  openGraph(name, raw) {
    try {
      const { graph, warnings } = parseGraph(raw, name);
      const model = buildModel(graph);
      const layout = layoutWorld(model);
      for (const warning of warnings) console.warn(`[${name}] ${warning}`);
      const store = storage();
      // Ids from an older analysis of the project are dropped on load.
      save = store ? loadSave(store, name, new Set(model.buildingOf.keys())) : emptySave(name);
      set({
        world: { name, model, layout, streams: buildStreams(model, layout), warnings },
        loading: null,
        error: null,
        visited: new Set(save.visited.filter((id) => model.buildings.has(id))),
        ...fresh,
      });
    } catch (error) {
      set({ loading: null, error: error instanceof Error ? error.message : String(error) });
    }
  },

  closeWorld() {
    set({ world: null, visited: new Set<string>(), ...fresh });
  },

  visit(buildingIds) {
    const { visited, world } = get();
    const added = buildingIds.filter((id) => !visited.has(id) && world?.model.buildings.has(id));
    if (added.length === 0) return;
    for (const id of added) save = markVisited(save, id);
    persist(save);
    set({ visited: new Set([...visited, ...added]) });
    for (const id of added) bus.emit("visited-node", { nodeId: id, buildingId: id });
  },

  arriveAt(buildingId) {
    if (get().atBuildingId === buildingId) return;
    set({ atBuildingId: buildingId });
    if (buildingId) bus.emit("entered-building", { buildingId });
  },

  setRideStream(stream) {
    if (get().rideStream !== stream) set({ rideStream: stream });
  },

  rideNow() {
    const { rideStream, ridingStream } = get();
    if (rideStream !== null && ridingStream === null) set({ ride: { seq: ++seq, stream: rideStream } });
  },

  pingFrom(buildingId) {
    if (!get().world?.layout.lots.has(buildingId)) return;
    set({ ping: { seq: ++seq, buildingId } });
    bus.emit("pinged-building", { buildingId });
  },

  resetProgress() {
    const { world } = get();
    if (!world) return;
    save = emptySave(world.name);
    persist(save);
    set({ visited: new Set<string>() });
  },

  select(buildingId) {
    set({ selectedId: buildingId });
  },

  hover(buildingId) {
    if (get().hoveredId !== buildingId) set({ hoveredId: buildingId });
  },

  goToBuilding(buildingId) {
    const lot = get().world?.layout.lots.get(buildingId);
    if (!lot) return;
    const x = lot.x + lot.w / 2;
    set({
      selectedId: buildingId,
      travel: { seq: ++seq, x, z: lot.z - LAYOUT.alley / 2, lookX: x, lookZ: lot.z + lot.d / 2 },
    });
  },

  goToDistrict(districtId) {
    const rect = get().world?.layout.districts.find((d) => d.id === districtId)?.rect;
    if (rect) set({ travel: { seq: ++seq, x: rect.x + rect.w / 2, z: rect.z + rect.d / 2 } });
  },

  zoomTo(distance) {
    set({ zoom: { seq: ++seq, distance } });
  },

  missAim() {
    set({ aimMisses: get().aimMisses + 1 });
  },

  enterDistrict(districtId) {
    if (get().districtId === districtId) return;
    set({ districtId });
    bus.emit("entered-district", { districtId });
  },
}));
