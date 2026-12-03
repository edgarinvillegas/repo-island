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
  /** Missions and tour checkpoints done: id to the best score earned. */
  missions: Record<string, number>;
  /** Answers given right at the first try in a row, and the longest such run. */
  streak: number;
  bestStreak: number;
  /** The player's Notes: Building id to its Note's text. */
  notes: Record<string, string>;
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
  /** Ids of the missions and checkpoints the world offers. Scores of others are dropped. */
  missions?: ReadonlySet<string>;
}

/** The longest a Note can be, in characters. */
export const NOTE_MAX = 280;

/** A Note's text as kept: trimmed and cut to the limit. Empty means no Note. */
export const cleanNote = (text: string): string => text.trim().slice(0, NOTE_MAX).trimEnd();

export const saveKey = (world: string) => `ua-game:save:${world}`;

/**
 * Scores made with AI: change missions and lesson questions. They are fetched
 * after the world opens, so a save keeps them without knowing them.
 */
export const isAiScore = (id: string): boolean => id.startsWith("change:") || id.startsWith("lesson:");

export function emptySave(world: string): SaveData {
  return {
    version: 2,
    world,
    seen: [],
    understood: [],
    read: [],
    tourStep: 0,
    mode: "explore",
    missions: {},
    streak: 0,
    bestStreak: 0,
    notes: {},
  };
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
    const building = (id: string) => !known || (known.nodes.has(id) && known.buildings.has(id));
    if (known) {
      seen = seen.filter(building);
      understood = understood.filter(building);
      read = read.filter((id) => known.nodes.has(id) && !known.buildings.has(id));
    }
    // An understood building is also a seen one.
    seen = [...new Set([...seen, ...understood])];
    const tourStep = typeof raw.tourStep === "number" && raw.tourStep >= 0 ? Math.floor(raw.tourStep) : 0;
    // Mission scores arrived after version 2 was out: a save without them is still version 2.
    const missions: Record<string, number> = {};
    if (raw.missions && typeof raw.missions === "object" && !Array.isArray(raw.missions)) {
      for (const [id, score] of Object.entries(raw.missions as Record<string, unknown>)) {
        if (typeof score === "number" && score >= 0 && (!known?.missions || known.missions.has(id) || isAiScore(id))) missions[id] = score;
      }
    }
    // Notes, too, arrived after version 2: a save without them has none.
    const notes: Record<string, string> = {};
    if (raw.notes && typeof raw.notes === "object" && !Array.isArray(raw.notes)) {
      for (const [id, text] of Object.entries(raw.notes as Record<string, unknown>)) {
        const note = typeof text === "string" ? cleanNote(text) : "";
        if (note && building(id)) notes[id] = note;
      }
    }
    const count = (value: unknown) => (typeof value === "number" && value >= 0 ? Math.floor(value) : 0);
    const streak = count(raw.streak);
    return {
      version: 2,
      world,
      seen,
      understood,
      read,
      tourStep,
      mode: raw.mode === "missions" ? "missions" : "explore",
      missions,
      streak,
      bestStreak: Math.max(streak, count(raw.bestStreak)),
      notes,
    };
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

/** Returns a new save with a mission's score, keeping the best one (same object if nothing changed). */
export function markMission(save: SaveData, missionId: string, score: number): SaveData {
  const best = save.missions[missionId];
  return best !== undefined && best >= score ? save : { ...save, missions: { ...save.missions, [missionId]: score } };
}

/** Returns a new save with the streak one longer after a clean answer, or back to zero. */
export function markStreak(save: SaveData, clean: boolean): SaveData {
  if (!clean) return save.streak === 0 ? save : { ...save, streak: 0 };
  const streak = save.streak + 1;
  return { ...save, streak, bestStreak: Math.max(save.bestStreak, streak) };
}

/** Returns a new save with a Building's Note set, or removed when the text is blank (same object if nothing changed). */
export function markNote(save: SaveData, buildingId: string, text: string): SaveData {
  const note = cleanNote(text);
  if (note === (save.notes[buildingId] ?? "")) return save;
  const { [buildingId]: _old, ...others } = save.notes;
  return { ...save, notes: note ? { ...others, [buildingId]: note } : others };
}

/** Points earned over every mission and checkpoint. */
export const totalScore = (missions: Readonly<Record<string, number>>): number =>
  Object.values(missions).reduce((sum, score) => sum + score, 0);
