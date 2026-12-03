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
import { buildMissions, nextMission, type ChangeMission, type Checkpoint, type MissionSet } from "./missions";
import {
  blastReveal,
  blastToggle,
  changeReveal,
  changeToggle,
  cleanAnswer,
  flowPick,
  marksOf,
  riddleGuess,
  riddleHint,
  SCORE,
  secretOf,
  startPlay,
  type Mark,
  type Play,
} from "./missions/play";
import {
  emptySave,
  loadSave,
  markNote,
  mark,
  markMission,
  markMode,
  markStreak,
  markTourStep,
  saveKey,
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
  /** The missions made from the graph, and the tour's checkpoint questions. */
  missions: MissionSet;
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

/** The question at the end of a tour step, and what the player answered (null: not yet). */
export interface CheckpointState {
  step: number;
  picked: string | null;
}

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
  /**
   * Where to land instead when the flight starts from a roof: the top of the
   * target's roof. A flight keeps its level, like a ride.
   */
  roofX?: number;
  roofZ?: number;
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
  /** A new world was opened: the player is asked how to play it. */
  askMode: boolean;
  /** The mission board is open. */
  boardOpen: boolean;
  /** The mission being played, or just finished and still on its card. */
  play: Play | null;
  /** Buildings the city marks for the mission being played. */
  marks: ReadonlyMap<string, Mark>;
  /** Missions and checkpoints done: id to the best score. */
  missionScores: Readonly<Record<string, number>>;
  streak: number;
  bestStreak: number;
  /** The tour's question being asked. */
  checkpoint: CheckpointState | null;
  /** Buildings of a path the oracle lit, in order: their beams and edges glow. */
  pathIds: readonly string[];
  /** Counts changes to the world's mission list (change missions arrive after the world opens). */
  missionRev: number;
  /** The player's Notes in this World: Building id to its Note's text. */
  notes: Readonly<Record<string, string>>;

  fetchWorlds(): Promise<void>;
  openWorld(name: string): Promise<void>;
  openGraph(name: string, raw: unknown, hasSource?: boolean): void;
  closeWorld(): void;
  /** Inspects a building: marks it as the waypoint, opens its details and pings it. */
  select(buildingId: string | null): void;
  hover(buildingId: string | null): void;
  /** Flies the player to a building: the street in front of it, or its roof when starting from a roof. */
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
  /** Answers the question a new world opens with. */
  chooseMode(mode: PlayMode): void;
  toggleBoard(open?: boolean): void;
  /** Starts a mission and takes the player to where it begins. */
  startMission(missionId: string): void;
  /** Puts the mission card away; an unfinished mission is given up. */
  quitMission(): void;
  /** Starts the next mission not done yet, from the same district first. */
  startNextMission(): void;
  /** Flow: picks the building the current one uses next. */
  flowAnswer(buildingId: string): void;
  riddleHint(): void;
  /** Riddle: "it is this building" (the inspected one by default). */
  riddleGuess(buildingId?: string): void;
  /** Blast radius: tags a building as broken, or untags it (the inspected one by default). */
  blastTag(buildingId?: string): void;
  blastReveal(): void;
  /** Change mission: tags a building as one to edit, or untags it (the inspected one by default). */
  changeTag(buildingId?: string): void;
  changeReveal(): void;
  /** Puts the change missions made with AI on the board, in place of any that were there. */
  setChangeMissions(missions: ChangeMission[]): void;
  /** Counts the answer to a lesson's question; a right one is kept like a tour question. */
  answerLesson(id: string, buildingId: string, correct: boolean): void;
  /** Lights a path through these buildings, in order; an empty list puts it out. */
  showPath(buildingIds: string[]): void;
  /** Answers the tour's question. */
  answerCheckpoint(buildingId: string): void;
  /** Pins a Note to a Building, replacing its old one; blank text removes it. */
  setNote(buildingId: string, text: string): void;
  /** Forgets every mission score and the streak. */
  resetMissions(): void;
  /** Rides a stream from wherever the player is; `reverse` goes target to source. */
  rideStreamFrom(stream: number, reverse: boolean): void;
  focusDistrict(districtId: string | null): void;
  /** Forgets every visit in this world: the city goes dark again. */
  resetProgress(): void;
  /** Goes inside a building, from wherever the player is. */
  enter(buildingId: string): void;
  /** Back out to the street in front of the building. */
  leave(): void;
  /** Leaves the building and flies up onto its roof. */
  leaveToRoof(): void;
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
  boardOpen: false,
  play: null,
  marks: new Map<string, Mark>(),
  checkpoint: null,
  pathIds: [] as readonly string[],
};

const TOUR_BEGIN: TourPosition = { step: 0, stop: 0 };

/** A flight to the street in front of a building, facing it. */
function travelTo(buildingId: string): TravelRequest | null {
  const lot = useGame.getState().world?.layout.lots.get(buildingId);
  if (!lot) return null;
  const x = lot.x + lot.w / 2;
  return { seq: ++seq, x, z: lot.z - LAYOUT.alley / 2, lookX: x, lookZ: lot.z + lot.d / 2 };
}

/**
 * A flight to a building that keeps the player's level: to the street in
 * front of it, or onto its roof when the player is standing on one.
 */
function flightTo(buildingId: string): TravelRequest | null {
  const travel = travelTo(buildingId);
  const world = useGame.getState().world;
  const building = world?.model.buildings.get(buildingId);
  const lot = world?.layout.lots.get(buildingId);
  if (!travel || !building || !lot) return travel;
  const top = roofTop(lot, building.complexity, building.role);
  return { ...travel, roofX: top.x, roofZ: top.z };
}

/** Sets the mission being played, and the marks the city shows for it. */
function setPlay(play: Play | null): void {
  const mission = play ? useGame.getState().world?.missions.byId.get(play.missionId) : undefined;
  // A mission's marks take the place of a path the oracle lit.
  useGame.setState({ play: mission ? play : null, marks: mission && play ? marksOf(mission, play) : new Map(), pathIds: [] });
}

/** Counts an answer towards the streak. */
function countAnswer(clean: boolean): void {
  save = markStreak(save, clean);
  persist(save);
  useGame.setState({ streak: save.streak, bestStreak: save.bestStreak });
}

/** Keeps a finished mission's score (the best one) and says so. */
function finish(missionId: string, kind: string, score: number): void {
  save = markMission(save, missionId, score);
  persist(save);
  useGame.setState({ missionScores: save.missions });
  bus.emit("mission-done", { missionId, kind, score });
}

/** Applies an answer to the mission being played: streak, events, score. */
function advance(next: Play): void {
  const { play } = useGame.getState();
  if (!play || next === play) return;
  const clean = cleanAnswer(play, next);
  if (clean !== null) {
    countAnswer(clean);
    bus.emit("mission-step", { missionId: next.missionId, correct: next.note?.ok ?? clean });
  }
  setPlay(next);
  if (next.done && !play.done) finish(next.missionId, next.kind, next.earned);
}

/** The question of the tour step the player is on, when it is still to be answered. */
function openCheckpoint(): Checkpoint | null {
  const { world, mode, tourAt, missionScores } = useGame.getState();
  const checkpoint = world?.missions.checkpoints.get(tourAt.step);
  const lastStop = tourAt.stop >= (world?.tour.steps[tourAt.step]?.stops.length ?? 0) - 1;
  return mode === "missions" && checkpoint && lastStop && !(checkpoint.id in missionScores) ? checkpoint : null;
}

/** Moves the tour to a stop, saves the step and flies the player there. */
function flyToStop(at: TourPosition): void {
  const { world } = useGame.getState();
  const step = world?.tour.steps[at.step];
  if (!step) return;
  const stop = step.stops[at.stop];
  save = markTourStep(save, at.step);
  persist(save);
  const travel = stop ? flightTo(stop.buildingId) : null;
  // The stop is inspected, so its beams and name tags show on arrival.
  if (stop && useGame.getState().selectedId !== stop.buildingId) useGame.getState().select(stop.buildingId);
  useGame.setState(travel ? { tourAt: at, travel, checkpoint: null } : { tourAt: at, checkpoint: null });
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
  askMode: false,
  missionScores: {},
  streak: 0,
  bestStreak: 0,
  missionRev: 0,
  notes: {},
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
      const tour = buildTour(model);
      const missions = buildMissions(model, tour, name);
      // A world never opened before: the player is asked how to play it.
      let firstOpen = false;
      try {
        firstOpen = store !== null && store.getItem(saveKey(name)) === null;
      } catch {
        /* storage blocked */
      }
      // Ids from an older analysis of the project are dropped on load.
      save = store
        ? loadSave(store, name, {
            nodes: new Set(model.buildingOf.keys()),
            buildings: new Set(model.buildings.keys()),
            missions: new Set([...missions.byId.keys(), ...[...missions.checkpoints.values()].map((c) => c.id)]),
          })
        : emptySave(name);
      set({
        world: {
          name,
          model,
          layout,
          streams: buildStreams(model, layout),
          flows: buildFlows(model, layout),
          tour,
          missions,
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
        askMode: firstOpen,
        missionScores: save.missions,
        streak: save.streak,
        bestStreak: save.bestStreak,
        notes: save.notes,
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
      askMode: false,
      missionScores: {},
      streak: 0,
      bestStreak: 0,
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
    // A flow mission asks what this building uses: its ride list would answer for the player.
    const { play, world, atBuildingId, selectedId } = get();
    const secret = secretOf(play ? world?.missions.byId.get(play.missionId) : null, play);
    if (next && secret !== null && secret === (atBuildingId ?? selectedId)) return;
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
    // Nothing of the missions stays on screen in Explore.
    setPlay(null);
    set({ mode, boardOpen: false, checkpoint: null });
  },

  chooseMode(mode) {
    get().setMode(mode);
    // Written even when the mode did not change, so the question is asked once.
    persist(save);
    set({ askMode: false, boardOpen: mode === "missions" && (get().world?.missions.list.length ?? 0) > 0 });
  },

  toggleBoard(open) {
    const next = open ?? !get().boardOpen;
    if (next === get().boardOpen || (next && get().mode !== "missions")) return;
    if (next && typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock();
    set({ boardOpen: next });
  },

  startMission(missionId) {
    const { world, mode } = get();
    const mission = world?.missions.byId.get(missionId);
    if (!mission || mode !== "missions") return;
    set({ boardOpen: false, rideMenu: false, rideFocus: null });
    setPlay(startPlay(mission));
    bus.emit("mission-started", { missionId, kind: mission.kind });
    // A riddle or a change starts wherever the player is: finding the places is the mission.
    if (mission.kind === "flow") get().goToBuilding(mission.startId);
    else if (mission.kind === "blast") get().goToBuilding(mission.targetId);
  },

  quitMission() {
    if (get().play) setPlay(null);
  },

  startNextMission() {
    const { world, play, missionScores } = get();
    if (!world) return;
    const next = nextMission(world.missions, missionScores, play ? (world.missions.byId.get(play.missionId) ?? null) : null);
    if (next) get().startMission(next.id);
    else get().toggleBoard(true);
  },

  flowAnswer(buildingId) {
    const { world, play } = get();
    const mission = play && world?.missions.byId.get(play.missionId);
    // One hop at a time: the next question waits for the ride to land.
    if (!world || !mission || mission.kind !== "flow" || play?.kind !== "flow" || get().ridingStream !== null) return;
    const hop = mission.hops[play.hop];
    const next = flowPick(world.model, mission, play, buildingId);
    if (next === play) return;
    advance(next);
    if (next.hop === play.hop) return;
    // Right: the answer is understood, and the player rides the stream to it.
    get().understand(hop.fromId);
    get().understand(hop.answerId);
    get().select(hop.answerId);
    const stream = world.streams.list.findIndex((s) => s.link.source === hop.fromId && s.link.target === hop.answerId);
    if (stream >= 0) get().rideStreamFrom(stream, false);
    else get().goToBuilding(hop.answerId);
  },

  riddleHint() {
    const { play } = get();
    if (play?.kind === "riddle") advance(riddleHint(play));
  },

  riddleGuess(buildingId) {
    const { world, play, selectedId } = get();
    const mission = play && world?.missions.byId.get(play.missionId);
    const id = buildingId ?? selectedId;
    if (!world || !id || mission?.kind !== "riddle" || play?.kind !== "riddle") return;
    const next = riddleGuess(world.model, mission, play, id);
    advance(next);
    if (next.done && !play.done) get().understand(mission.targetId);
  },

  blastTag(buildingId) {
    const { world, play, selectedId } = get();
    const mission = play && world?.missions.byId.get(play.missionId);
    const id = buildingId ?? selectedId;
    if (!world || !id || !world.model.buildings.has(id) || mission?.kind !== "blast" || play?.kind !== "blast") return;
    advance(blastToggle(mission, play, id));
  },

  blastReveal() {
    const { world, play } = get();
    const mission = play && world?.missions.byId.get(play.missionId);
    if (mission?.kind !== "blast" || play?.kind !== "blast" || play.done) return;
    advance(blastReveal(mission, play));
    get().understand(mission.targetId);
    // The map is where the damage shows: the deleted file and what went dark with it.
    get().select(mission.targetId);
  },

  changeTag(buildingId) {
    const { world, play, selectedId } = get();
    const id = buildingId ?? selectedId;
    if (!world || !id || !world.model.buildings.has(id) || play?.kind !== "change") return;
    advance(changeToggle(play, id));
  },

  changeReveal() {
    const { world, play } = get();
    const mission = play && world?.missions.byId.get(play.missionId);
    if (mission?.kind !== "change" || play?.kind !== "change" || play.done) return;
    advance(changeReveal(mission, play));
    for (const id of mission.touch) get().understand(id);
  },

  setChangeMissions(missions) {
    const { world, play } = get();
    if (!world) return;
    // The list is changed in place: a new world object would rebuild the whole city.
    const set = world.missions;
    if (play?.kind === "change" && !missions.some((m) => m.id === play.missionId)) setPlay(null);
    for (const mission of set.list) if (mission.kind === "change") set.byId.delete(mission.id);
    set.list = [...set.list.filter((mission) => mission.kind !== "change"), ...missions];
    for (const mission of missions) set.byId.set(mission.id, mission);
    useGame.setState({ missionRev: get().missionRev + 1 });
  },

  answerLesson(id, buildingId, correct) {
    if (get().mode !== "missions") return;
    countAnswer(correct);
    bus.emit("mission-step", { missionId: id, correct });
    if (!correct) return;
    get().understand(buildingId);
    finish(id, "lesson", SCORE.checkpoint);
  },

  showPath(buildingIds) {
    const { world, play } = get();
    const ids = buildingIds.filter((id) => world?.model.buildings.has(id));
    // While a mission is played the city's marks are the mission's.
    if (play) set({ pathIds: ids });
    else set({ pathIds: ids, marks: new Map(ids.map((id) => [id, "option" as Mark])) });
  },

  answerCheckpoint(buildingId) {
    const { checkpoint } = get();
    const question = openCheckpoint();
    if (!question || !checkpoint || checkpoint.picked !== null || !question.options.includes(buildingId)) return;
    const correct = buildingId === question.answerId;
    set({ checkpoint: { ...checkpoint, picked: buildingId } });
    countAnswer(correct);
    bus.emit("mission-step", { missionId: question.id, correct });
    // A wrong answer is not kept, so the question comes back on the next tour.
    if (!correct) return;
    get().understand(question.answerId);
    finish(question.id, "checkpoint", SCORE.checkpoint);
  },

  setNote(buildingId, text) {
    if (!get().world?.model.buildings.has(buildingId)) return;
    const next = markNote(save, buildingId, text);
    if (next === save) return;
    save = next;
    persist(save);
    set({ notes: save.notes });
  },

  resetMissions() {
    save = { ...save, missions: {}, streak: 0, bestStreak: 0 };
    persist(save);
    setPlay(null);
    set({ missionScores: {}, streak: 0, bestStreak: 0, checkpoint: null });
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
    // Lights only: mission scores have their own reset on the board, and Notes are the player's own writing.
    save = { ...emptySave(world.name), mode: save.mode, missions: save.missions, streak: save.streak, bestStreak: save.bestStreak, notes: save.notes };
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

  leaveToRoof() {
    const { interior } = get();
    if (!interior) return;
    get().leave();
    get().toRoof(interior.buildingId);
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
    // In Missions mode a step ends with a question; a second "next" skips it.
    const question = delta > 0 ? openCheckpoint() : null;
    if (question && get().checkpoint?.step !== tourAt.step) {
      if (typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock();
      // The details panel of the stop would read the answer out: it closes.
      set({ checkpoint: { step: tourAt.step, picked: null }, selectedId: null });
      return;
    }
    const next = tourAdvance(world.tour, tourAt, delta);
    if (next) flyToStop(next);
    else if (delta > 0) set({ tourMode: "done", checkpoint: null });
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
    const travel = flightTo(buildingId);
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

/** The building whose "uses" list is kept back while a flow mission asks about it. */
export const useSecretId = (world: LoadedWorld): string | null =>
  useGame((s) => secretOf(s.play ? world.missions.byId.get(s.play.missionId) : null, s.play));
