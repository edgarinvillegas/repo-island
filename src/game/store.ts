// UI/game state shared by the 3D scene and the HUD.
import { create } from "zustand";
import { parseGraph } from "../graph/load";
import { buildModel, type WorldModel } from "../graph/model";
import { planInterior, type InteriorPlan } from "../world/interiorPlan";
import { roofTop } from "../world/buildings";
import { LAYOUT, layoutWorld, type WorldLayout } from "../world/layout";
import { buildFlows, type FlowNetwork } from "../world/flowNet";
import { buildStreams, type StreamNetwork } from "../world/streamNet";
import { bus } from "./events";
import {
  emptySave,
  loadSave,
  mark,
  markMode,
  markTourStep,
  writeSave,
  type KeyValueStore,
  type PlayMode,
  type SaveData,
} from "./progress";
import { buildTour, clampTourStep, tourAdvance, type TourPlan, type TourPosition } from "./tour";

export interface WorldInfo {
  name: string;
  path: string;
  available: boolean;
  /** The project's source files can be read. */
  hasSource?: boolean;
}

export interface LoadedWorld {
  name: string;
  model: WorldModel;
  layout: WorldLayout;
  streams: StreamNetwork;
  /** Flows of dependencies between districts, for the map. */
  flows: FlowNetwork;
  tour: TourPlan;
  warnings: string[];
  /** The project's source files can be read through the dev server. */
  hasSource: boolean;
}

/** The file open in the code viewer, and the function or class to show in it. */
export interface CodeRequest {
  buildingId: string;
  nodeId: string | null;
}

/**
 * Where the guided tour stands. "offer": waiting to be started. "on": flying
 * from stop to stop. "done": the last stop was passed. "off": put away.
 */
export type TourMode = "offer" | "on" | "done" | "off";

/** A request to ride a stream. `seq` makes repeats distinct. */
export interface RideRequest {
  seq: number;
  stream: number;
  /** Ride from the stream's target back to its source ("used by" links). */
  reverse: boolean;
}

/** The stream of the ride list being pointed at. */
export interface RideFocus {
  stream: number;
  /** The camera should swing towards the stream's far end. */
  turn: boolean;
}

/** The sonar ring sent out when a building is inspected. */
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
  /** District whose name the pointer is over on the map: only its flows show. */
  focusDistrictId: string | null;
  /** The view is zoomed out far enough to act as a map. */
  mapView: boolean;
  /** The mouse is captured for looking around. */
  locked: boolean;
  travel: TravelRequest | null;
  zoom: ZoomRequest | null;
  /** Counts inspect attempts that found no building, so the HUD can say so. */
  aimMisses: number;
  /** Buildings the player came close to: a faint outline and a few windows. */
  seen: ReadonlySet<string>;
  /** Buildings whose code or diagram the player opened: full lights. */
  understood: ReadonlySet<string>;
  /** Directory block the player is in. */
  blockId: string | null;
  /** Building the player is standing at or on. */
  atBuildingId: string | null;
  /** The list of streams to ride is open. */
  rideMenu: boolean;
  /** The stream of the list being pointed at: its beam and tag stand out. */
  rideFocus: RideFocus | null;
  ride: RideRequest | null;
  /** Index of the stream being ridden right now. */
  ridingStream: number | null;
  ping: PingRequest | null;
  /** The building the player is inside, laid out; null out in the city. */
  interior: InteriorPlan | null;
  /** Node id of the pad the player is standing on indoors. */
  padId: string | null;
  /** Rooms (functions, classes) whose pad the player has stood on. */
  read: ReadonlySet<string>;
  tourMode: TourMode;
  tourAt: TourPosition;
  /** Free roam, or the game layer with missions. Saved per world. */
  mode: PlayMode;
  code: CodeRequest | null;
  /** The file tree panel is open. */
  filesOpen: boolean;
  /** The legend of building shapes is open. */
  legendOpen: boolean;

  fetchWorlds(): Promise<void>;
  openWorld(name: string): Promise<void>;
  openGraph(name: string, raw: unknown, hasSource?: boolean): void;
  closeWorld(): void;
  /** Inspects a building: marks it as the waypoint, opens its details and pings it. */
  select(buildingId: string | null): void;
  hover(buildingId: string | null): void;
  /** Flies the player to the street in front of a building. */
  goToBuilding(buildingId: string): void;
  /** Flies the player onto the highest roof of a building. */
  toRoof(buildingId: string): void;
  /** Flies the player down to the street in front of a building. */
  toStreet(buildingId: string): void;
  goToDistrict(districtId: string): void;
  zoomTo(distance: number): void;
  enterDistrict(districtId: string): void;
  missAim(): void;
  /** Marks buildings the player has come close to as seen. */
  see(buildingIds: string[]): void;
  /** Marks a building as understood: its code or its diagram was opened. */
  understand(buildingId: string): void;
  arriveAt(buildingId: string | null): void;
  enterBlock(blockId: string | null): void;
  /** Opens or closes the numbered list of streams to ride. */
  toggleRideMenu(open?: boolean): void;
  /** Points at a stream of the ride list, or at none. `turn` swings the camera towards it. */
  focusRide(stream: number | null, turn?: boolean): void;
  setMode(mode: PlayMode): void;
  /** Opens a building's source in the code viewer, at a function or class if given. */
  openCode(buildingId: string, nodeId?: string | null): void;
  closeCode(): void;
  toggleFiles(): void;
  toggleLegend(): void;
  /** Rides a stream from wherever the player is; `reverse` goes target to source. */
  rideStreamFrom(stream: number, reverse: boolean): void;
  focusDistrict(districtId: string | null): void;
  /** Forgets every visit in this world: the city goes dark again. */
  resetProgress(): void;
  /** Goes inside a building, from wherever the player is. */
  enter(buildingId: string): void;
  /** Back out to the street in front of the building. */
  leave(): void;
  /** Sets the pad the player stands on, and marks its room read. */
  atPad(nodeId: string | null): void;
  /** Leaves through a portal: rides the stream to a building this one uses. */
  takePortal(buildingId: string): void;
  /** Starts the tour, or carries on from the saved step. */
  tourStart(): void;
  /** Moves one stop forward or back and flies there. */
  tourMove(delta: 1 | -1): void;
  /** Flies to a stop of the current step. */
  tourStop(stop: number): void;
  tourRestart(): void;
  /** Puts the tour away, or brings its card back. */
  tourToggle(): void;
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
  focusDistrictId: null,
  mapView: false,
  locked: false,
  travel: null,
  zoom: null,
  aimMisses: 0,
  blockId: null,
  atBuildingId: null,
  rideMenu: false,
  rideFocus: null,
  code: null,
  ride: null,
  ridingStream: null,
  ping: null,
  interior: null,
  padId: null,
};

const TOUR_BEGIN: TourPosition = { step: 0, stop: 0 };

/** A flight to the street in front of a building, facing it. */
function travelTo(buildingId: string): TravelRequest | null {
  const lot = useGame.getState().world?.layout.lots.get(buildingId);
  if (!lot) return null;
  const x = lot.x + lot.w / 2;
  return { seq: ++seq, x, z: lot.z - LAYOUT.alley / 2, lookX: x, lookZ: lot.z + lot.d / 2 };
}

/** Moves the tour to a stop, saves the step and flies the player there. */
function flyToStop(at: TourPosition): void {
  const { world } = useGame.getState();
  const step = world?.tour.steps[at.step];
  if (!step) return;
  const stop = step.stops[at.stop];
  save = markTourStep(save, at.step);
  persist(save);
  const travel = stop ? travelTo(stop.buildingId) : null;
  // The stop is inspected, so its beams and name tags show on arrival.
  if (stop && useGame.getState().selectedId !== stop.buildingId) useGame.getState().select(stop.buildingId);
  useGame.setState(travel ? { tourAt: at, travel } : { tourAt: at });
  bus.emit("tour-step", { step: at.step, stop: at.stop, title: step.title, buildingId: stop?.buildingId ?? null });
}

export const useGame = create<GameState>((set, get) => ({
  worlds: null,
  world: null,
  loading: null,
  error: null,
  seen: new Set<string>(),
  understood: new Set<string>(),
  read: new Set<string>(),
  tourMode: "off",
  tourAt: TOUR_BEGIN,
  mode: "explore",
  filesOpen: false,
  legendOpen: false,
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
      const hasSource = get().worlds?.find((w) => w.name === name)?.hasSource ?? false;
      get().openGraph(name, await response.json(), hasSource);
    } catch (error) {
      set({ loading: null, error: error instanceof Error ? error.message : String(error) });
    }
  },

  openGraph(name, raw, hasSource = false) {
    try {
      const { graph, warnings } = parseGraph(raw, name);
      const model = buildModel(graph);
      const layout = layoutWorld(model);
      for (const warning of warnings) console.warn(`[${name}] ${warning}`);
      const store = storage();
      // Ids from an older analysis of the project are dropped on load.
      save = store
        ? loadSave(store, name, { nodes: new Set(model.buildingOf.keys()), buildings: new Set(model.buildings.keys()) })
        : emptySave(name);
      const tour = buildTour(model);
      set({
        world: {
          name,
          model,
          layout,
          streams: buildStreams(model, layout),
          flows: buildFlows(model, layout),
          tour,
          warnings,
          hasSource,
        },
        loading: null,
        error: null,
        seen: new Set(save.seen),
        understood: new Set(save.understood),
        read: new Set(save.read),
        // The tour is how a world opens: offered first, from where it was left.
        tourMode: tour.steps.length > 0 ? "offer" : "off",
        tourAt: { step: clampTourStep(tour, save.tourStep), stop: 0 },
        mode: save.mode,
        ...fresh,
      });
    } catch (error) {
      set({ loading: null, error: error instanceof Error ? error.message : String(error) });
    }
  },

  closeWorld() {
    set({
      world: null,
      seen: new Set<string>(),
      understood: new Set<string>(),
      read: new Set<string>(),
      tourMode: "off",
      tourAt: TOUR_BEGIN,
      ...fresh,
    });
  },

  see(buildingIds) {
    const { seen, world } = get();
    const added = buildingIds.filter((id) => !seen.has(id) && world?.model.buildings.has(id));
    if (added.length === 0) return;
    for (const id of added) save = mark(save, "seen", id);
    persist(save);
    set({ seen: new Set([...seen, ...added]) });
    for (const id of added) bus.emit("visited-node", { nodeId: id, buildingId: id });
  },

  understand(buildingId) {
    const { understood, world } = get();
    if (understood.has(buildingId) || !world?.model.buildings.has(buildingId)) return;
    get().see([buildingId]);
    save = mark(save, "understood", buildingId);
    persist(save);
    set({ understood: new Set([...understood, buildingId]) });
    bus.emit("understood-building", { buildingId });
  },

  arriveAt(buildingId) {
    if (get().atBuildingId === buildingId) return;
    set({ atBuildingId: buildingId });
    if (buildingId) bus.emit("entered-building", { buildingId });
  },

  enterBlock(blockId) {
    if (get().blockId !== blockId) set({ blockId });
  },

  toggleRideMenu(open) {
    const next = open ?? !get().rideMenu;
    if (next !== get().rideMenu) set({ rideMenu: next, rideFocus: null });
  },

  focusRide(stream, turn = false) {
    const current = get().rideFocus;
    if (stream === null) {
      if (current) set({ rideFocus: null });
    } else if (current?.stream !== stream || (turn && !current.turn)) {
      set({ rideFocus: { stream, turn } });
    }
  },

  setMode(mode) {
    if (get().mode === mode) return;
    save = markMode(save, mode);
    persist(save);
    set({ mode });
  },

  openCode(buildingId, nodeId = null) {
    if (!get().world?.model.buildings.has(buildingId)) return;
    // The viewer takes the keyboard and the pointer.
    if (typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock();
    set({ code: { buildingId, nodeId }, rideMenu: false, rideFocus: null });
    // Reading a file's code is what lights it fully.
    if (get().world?.hasSource && get().world?.model.buildings.get(buildingId)?.node.filePath) get().understand(buildingId);
  },

  closeCode() {
    if (get().code) set({ code: null });
  },

  toggleFiles() {
    set({ filesOpen: !get().filesOpen });
  },

  toggleLegend() {
    set({ legendOpen: !get().legendOpen });
  },

  rideStreamFrom(stream, reverse) {
    if (get().ridingStream !== null || !get().world?.streams.list[stream]) return;
    // A ride from inside starts at the door.
    if (get().interior) get().leave();
    set({ ride: { seq: ++seq, stream, reverse }, rideMenu: false, rideFocus: null });
  },

  focusDistrict(districtId) {
    if (get().focusDistrictId !== districtId) set({ focusDistrictId: districtId });
  },

  resetProgress() {
    const { world } = get();
    if (!world) return;
    save = { ...emptySave(world.name), mode: save.mode };
    persist(save);
    set({ seen: new Set<string>(), understood: new Set<string>(), read: new Set<string>(), tourAt: TOUR_BEGIN });
  },

  enter(buildingId) {
    const { world, interior } = get();
    const building = world?.model.buildings.get(buildingId);
    const lot = world?.layout.lots.get(buildingId);
    if (!building || !lot || interior?.buildingId === buildingId) return;
    // Walking its diagram is what lights a building fully.
    get().understand(buildingId);
    set({
      // The hall is built where the building stands, so the radar still makes sense.
      interior: planInterior(world!.model, building, lot.x + lot.w / 2, lot.z),
      padId: null,
      atBuildingId: buildingId,
      rideMenu: false,
      rideFocus: null,
      hoveredId: null,
    });
    bus.emit("entered-interior", { buildingId });
  },

  leave() {
    const { interior } = get();
    if (!interior) return;
    set({ interior: null, padId: null });
    bus.emit("left-interior", { buildingId: interior.buildingId });
  },

  atPad(nodeId) {
    const { padId, read, world, interior } = get();
    if (padId === nodeId) return;
    set({ padId: nodeId });
    if (!nodeId || !interior || read.has(nodeId) || world?.model.buildings.has(nodeId)) return;
    save = mark(save, "read", nodeId);
    persist(save);
    set({ read: new Set([...read, nodeId]) });
    bus.emit("visited-node", { nodeId, buildingId: interior.buildingId });
  },

  takePortal(buildingId) {
    const { world, interior } = get();
    if (!world || !interior) return;
    const index = world.streams.list.findIndex(
      (stream) => stream.link.source === interior.buildingId && stream.link.target === buildingId,
    );
    get().select(buildingId);
    if (index >= 0) get().rideStreamFrom(index, false);
    else get().goToBuilding(buildingId);
  },

  tourStart() {
    const { world, tourAt, tourMode } = get();
    if (!world || world.tour.steps.length === 0) return;
    const at = tourMode === "done" ? TOUR_BEGIN : tourAt;
    set({ tourMode: "on" });
    flyToStop(at);
  },

  tourMove(delta) {
    const { world, tourAt, tourMode } = get();
    if (!world || tourMode !== "on") return;
    const next = tourAdvance(world.tour, tourAt, delta);
    if (next) flyToStop(next);
    else if (delta > 0) set({ tourMode: "done" });
  },

  tourStop(stop) {
    const { world, tourAt } = get();
    if (world?.tour.steps[tourAt.step]?.stops[stop]) flyToStop({ step: tourAt.step, stop });
  },

  tourRestart() {
    set({ tourMode: "on" });
    flyToStop(TOUR_BEGIN);
  },

  tourToggle() {
    const { world, tourMode } = get();
    if (!world || world.tour.steps.length === 0) return;
    set({ tourMode: tourMode === "off" ? "offer" : "off" });
  },

  select(buildingId) {
    if (!buildingId || !get().world?.layout.lots.has(buildingId)) {
      set({ selectedId: null });
      return;
    }
    // Inspecting is also the sonar: the ring goes out and the connections flare.
    set({ selectedId: buildingId, ping: { seq: ++seq, buildingId } });
    bus.emit("inspected-building", { buildingId });
  },

  hover(buildingId) {
    if (get().hoveredId !== buildingId) set({ hoveredId: buildingId });
  },

  goToBuilding(buildingId) {
    const travel = travelTo(buildingId);
    if (!travel) return;
    if (get().selectedId !== buildingId) get().select(buildingId);
    set({ travel });
  },

  toRoof(buildingId) {
    const { world, interior } = get();
    const building = world?.model.buildings.get(buildingId);
    const lot = world?.layout.lots.get(buildingId);
    if (!building || !lot || interior) return;
    // The flight lands on whatever is highest under the point: aim at the top part.
    const top = roofTop(lot, building.complexity, building.role);
    set({ travel: { seq: ++seq, x: top.x, z: top.z } });
  },

  toStreet(buildingId) {
    const travel = travelTo(buildingId);
    if (travel && !get().interior) set({ travel });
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
