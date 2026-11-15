// Per-world save data, kept in the browser. Framework-free so it can be
// tested and later wrapped by a UI store.

export interface SaveData {
  version: 1;
  world: string;
  /** Visited node ids (buildings and rooms). */
  visited: string[];
  /** Index of the tour step the player is on. */
  tourStep: number;
  /** How the world is played: free roam, or with missions. */
  mode: PlayMode;
}

/** "explore": free roam, nothing asked of the player. "missions": the game layer on top. */
export type PlayMode = "explore" | "missions";

/** The slice of the Web Storage API the save system needs. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const saveKey = (world: string) => `ua-game:save:${world}`;

export function emptySave(world: string): SaveData {
  return { version: 1, world, visited: [], tourStep: 0, mode: "explore" };
}

/**
 * Reads a save, tolerating missing, corrupt or foreign data. When `knownIds`
 * is given, visited ids that no longer exist in the graph are dropped, so a
 * save survives the project being re-analysed.
 */
export function parseSave(text: string | null, world: string, knownIds?: Set<string>): SaveData {
  if (!text) return emptySave(world);
  try {
    const raw = JSON.parse(text) as Partial<SaveData>;
    if (raw.version !== 1 || !Array.isArray(raw.visited)) return emptySave(world);
    const visited = [...new Set(raw.visited.filter((id) => typeof id === "string"))].filter(
      (id) => !knownIds || knownIds.has(id),
    );
    const tourStep =
      typeof raw.tourStep === "number" && raw.tourStep >= 0 ? Math.floor(raw.tourStep) : 0;
    return { version: 1, world, visited, tourStep, mode: raw.mode === "missions" ? "missions" : "explore" };
  } catch {
    return emptySave(world);
  }
}

export function loadSave(store: KeyValueStore, world: string, knownIds?: Set<string>): SaveData {
  return parseSave(store.getItem(saveKey(world)), world, knownIds);
}

export function writeSave(store: KeyValueStore, save: SaveData): void {
  store.setItem(saveKey(save.world), JSON.stringify(save));
}

/** Returns a new save with the node marked visited (same object if it already was). */
export function markVisited(save: SaveData, nodeId: string): SaveData {
  return save.visited.includes(nodeId) ? save : { ...save, visited: [...save.visited, nodeId] };
}

/** Returns a new save with this play mode (same object if it already was). */
export function markMode(save: SaveData, mode: PlayMode): SaveData {
  return save.mode === mode ? save : { ...save, mode };
}

/** Returns a new save with the tour at this step (same object if it already was). */
export function markTourStep(save: SaveData, step: number): SaveData {
  return save.tourStep === step ? save : { ...save, tourStep: step };
}
