// UI/game state shared by the 3D scene and the HUD.
import { create } from "zustand";
import { parseGraph } from "../graph/load";
import { buildModel, type WorldModel } from "../graph/model";
import { layoutWorld, type WorldLayout } from "../world/layout";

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

/** A request for the camera to glide somewhere. `seq` makes repeats distinct. */
export interface FlyTo {
  seq: number;
  x?: number;
  z?: number;
  distance?: number;
  /** Zoom in to this distance only if the camera is currently farther out. */
  maxDistance?: number;
}

interface GameState {
  worlds: WorldInfo[] | null;
  world: LoadedWorld | null;
  loading: string | null;
  error: string | null;
  selectedId: string | null;
  hoveredId: string | null;
  flyTo: FlyTo | null;

  fetchWorlds(): Promise<void>;
  openWorld(name: string): Promise<void>;
  openGraph(name: string, raw: unknown): void;
  closeWorld(): void;
  select(buildingId: string | null, fly?: boolean): void;
  hover(buildingId: string | null): void;
  fly(target: Omit<FlyTo, "seq">): void;
}

let flySeq = 0;

export const useGame = create<GameState>((set, get) => ({
  worlds: null,
  world: null,
  loading: null,
  error: null,
  selectedId: null,
  hoveredId: null,
  flyTo: null,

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
        selectedId: null,
        hoveredId: null,
        flyTo: null,
      });
    } catch (error) {
      set({ loading: null, error: error instanceof Error ? error.message : String(error) });
    }
  },

  closeWorld() {
    set({ world: null, selectedId: null, hoveredId: null, flyTo: null });
  },

  select(buildingId, fly = true) {
    set({ selectedId: buildingId });
    const lot = buildingId ? get().world?.layout.lots.get(buildingId) : undefined;
    if (lot && fly) {
      get().fly({
        x: lot.x + lot.w / 2,
        z: lot.z + lot.d / 2,
        maxDistance: Math.max(260, lot.h * 3.2),
      });
    }
  },

  hover(buildingId) {
    if (get().hoveredId !== buildingId) set({ hoveredId: buildingId });
  },

  fly(target) {
    set({ flyTo: { ...target, seq: ++flySeq } });
  },
}));
