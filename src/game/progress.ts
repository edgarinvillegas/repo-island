// Per-world save data, kept in the browser. Framework-free so it can be
// tested and later wrapped by a UI store.

export interface SaveData {
  version: 2;
  world: string;
  /** Buildings the player came close to: a faint outline and a few windows. */
  seen: string[];
  /** Buildings whose code or diagram the player opened: full lights. */
  understood: string[];
  /** Rooms (functions, classes) whose pad the player stood on indoors. */
  read: string[];
  /** Index of the tour step the player is on. */
  tourStep: number;
  /** How the world is played: free roam, or with missions. */
  mode: PlayMode;
}

/** "explore": free roam, nothing asked of the player. "missions": the game layer on top. */
export type PlayMode = "explore" | "missions";

/** The three lists of node ids a save keeps. */
export type ProgressList = "seen" | "understood" | "read";

/** The slice of the Web Storage API the save system needs. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** What the loader knows about the graph, to tidy a save against it. */
export interface KnownIds {
  /** Every node id of the graph. Ids not in it are dropped from the save. */
  nodes: ReadonlySet<string>;
  /** The ids that are buildings; the rest are rooms. */
  buildings: ReadonlySet<string>;
}

export const saveKey = (world: string) => `ua-game:save:${world}`;

export function emptySave(world: string): SaveData {
  return { version: 2, world, seen: [], understood: [], read: [], tourStep: 0, mode: "explore" };
}

const idList = (value: unknown): string[] | null =>
  Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string"))] : null;

/**
 * Reads a save, tolerating missing, corrupt or foreign data. A version 1 save
 * is migrated: its visited buildings become "seen" (they were only walked
 * past) and its visited rooms become "read". When `known` is given, ids that
 * no longer exist in the graph are dropped, so a save survives the project
 * being re-analysed, and each id is kept only in the lists it belongs to.
 */
export function parseSave(text: string | null, world: string, known?: KnownIds): SaveData {
  if (!text) return emptySave(world);
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    let seen: string[] | null;
    let understood: string[] | null = [];
    let read: string[] | null = [];
    if (raw.version === 1) {
      const visited = idList(raw.visited);
      // Without the graph every id stays in "seen"; the next load with it sorts them out.
      seen = visited && known ? visited.filter((id) => known.buildings.has(id)) : visited;
      read = visited && known ? visited.filter((id) => !known.buildings.has(id)) : [];
    } else if (raw.version === 2) {
      seen = idList(raw.seen);
      understood = idList(raw.understood);
      read = idList(raw.read);
    } else {
      return emptySave(world);
    }
    if (!seen || !understood || !read) return emptySave(world);
    if (known) {
      const building = (id: string) => known.nodes.has(id) && known.buildings.has(id);
      seen = seen.filter(building);
      understood = understood.filter(building);
      read = read.filter((id) => known.nodes.has(id) && !known.buildings.has(id));
    }
    // An understood building is also a seen one.
    seen = [...new Set([...seen, ...understood])];
    const tourStep = typeof raw.tourStep === "number" && raw.tourStep >= 0 ? Math.floor(raw.tourStep) : 0;
    return { version: 2, world, seen, understood, read, tourStep, mode: raw.mode === "missions" ? "missions" : "explore" };
  } catch {
    return emptySave(world);
  }
}

export function loadSave(store: KeyValueStore, world: string, known?: KnownIds): SaveData {
  return parseSave(store.getItem(saveKey(world)), world, known);
}

export function writeSave(store: KeyValueStore, save: SaveData): void {
  store.setItem(saveKey(save.world), JSON.stringify(save));
}

/** Returns a new save with the node added to a list (same object if it already was there). */
export function mark(save: SaveData, list: ProgressList, nodeId: string): SaveData {
  return save[list].includes(nodeId) ? save : { ...save, [list]: [...save[list], nodeId] };
}

/** Returns a new save with this play mode (same object if it already was). */
export function markMode(save: SaveData, mode: PlayMode): SaveData {
  return save.mode === mode ? save : { ...save, mode };
}

/** Returns a new save with the tour at this step (same object if it already was). */
export function markTourStep(save: SaveData, step: number): SaveData {
  return save.tourStep === step ? save : { ...save, tourStep: step };
}
