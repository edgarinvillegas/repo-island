// UI/game state shared by the 3D scene and the HUD.
import { create } from "zustand";
import { parseGraph } from "../graph/load";
import { buildModel, type WorldModel } from "../graph/model";
import { LAYOUT, layoutWorld, type WorldLayout } from "../world/layout";
import { bus } from "./events";

export interface WorldInfo {
  name: string;
  path: string;
  available: boolean;
}

export interface LoadedWorld {
  name: string;
  model: WorldModel;
  layout: WorldLayout;
  warnings: string[];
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
}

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
};

export const useGame = create<GameState>((set, get) => ({
  worlds: null,
  world: null,
  loading: null,
  error: null,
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
      set({
        world: { name, model, layout, warnings },
        loading: null,
        error: null,
        ...fresh,
      });
    } catch (error) {
      set({ loading: null, error: error instanceof Error ? error.message : String(error) });
    }
  },

  closeWorld() {
    set({ world: null, ...fresh });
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
