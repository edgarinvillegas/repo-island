// Playing a mission: what the player has answered so far and what it is
// worth. Pure functions; the store keeps the state and moves the player.
import type { WorldModel } from "../../graph/model";
import {
  usesGraph,
  type BlastMission,
  type ChangeMission,
  type FlowMission,
  type Mission,
  type RiddleMission,
  type UsesGraph,
} from "./types";

export const SCORE = {
  /** A hop of a flow picked right at the first try. */
  hop: 100,
  /** Taken off a hop for each wrong pick, down to `hopFloor`. */
  hopMiss: 40,
  hopFloor: 20,
  riddle: 300,
  /** Taken off a riddle for each hint and for each wrong guess, down to `riddleFloor`. */
  hint: 100,
  guess: 75,
  riddleFloor: 50,
  /** Per building tagged right in a blast radius; `wrongTag` off per building tagged wrong. */
  hit: 50,
  wrongTag: 30,
  /** For tagging everything that breaks and nothing else. */
  perfect: 100,
  checkpoint: 100,
  /** Per file of a change tagged right; a wrong tag and a perfect answer count as in a blast radius. */
  touch: 60,
};

/** What the game says back after an answer. */
export interface Note {
  ok: boolean;
  text: string;
}

export interface FlowPlay {
  kind: "flow";
  missionId: string;
  /** Index of the hop being asked; equals the number of hops when done. */
  hop: number;
  /** Wrong picks at this hop. */
  wrong: string[];
  /** Hops answered without a wrong pick. */
  clean: number;
  earned: number;
  note: Note | null;
  done: boolean;
}

export interface RiddlePlay {
  kind: "riddle";
  missionId: string;
  /** 0: none. 1: the district is told. 2: the directory too. */
  hints: number;
  wrong: string[];
  earned: number;
  note: Note | null;
  done: boolean;
}

export interface BlastResult {
  hits: string[];
  missed: string[];
  wrong: string[];
}

export interface BlastPlay {
  kind: "blast";
  missionId: string;
  tagged: string[];
  result: BlastResult | null;
  earned: number;
  note: Note | null;
  done: boolean;
}

export interface ChangeResult extends BlastResult {
  /** Tagged, not edited by the change, but linked to a file that is: not counted either way. */
  near: string[];
}

export interface ChangePlay {
  kind: "change";
  missionId: string;
  tagged: string[];
  result: ChangeResult | null;
  earned: number;
  note: Note | null;
  done: boolean;
}

export type Play = FlowPlay | RiddlePlay | BlastPlay | ChangePlay;

export function startPlay(mission: Mission): Play {
  const base = { missionId: mission.id, earned: 0, note: null, done: false };
  if (mission.kind === "flow") return { kind: "flow", hop: 0, wrong: [], clean: 0, ...base };
  if (mission.kind === "riddle") return { kind: "riddle", hints: 0, wrong: [], ...base };
  if (mission.kind === "change") return { kind: "change", tagged: [], result: null, ...base };
  return { kind: "blast", tagged: [], result: null, ...base };
}

const names = (model: WorldModel, ids: string[], max = 3): string => {
  const labels = ids.slice(0, max).map((id) => model.buildings.get(id)?.label ?? id);
  return ids.length > max ? `${labels.join(", ")} and ${ids.length - max} more` : labels.join(", ");
};

/** Why `pickedId` is not something `fromId` uses, in words about the real project. */
export function whyNot(model: WorldModel, graph: UsesGraph, fromId: string, pickedId: string): string {
  const from = model.buildings.get(fromId)?.label ?? fromId;
  const picked = model.buildings.get(pickedId)?.label ?? pickedId;
  if (graph.out.get(pickedId)?.includes(fromId)) {
    return `It is the other way round: ${picked} uses ${from}.`;
  }
  const users = graph.in.get(pickedId) ?? [];
  if (users.length > 0) return `${from} never touches ${picked}. It is used by ${names(model, users)}.`;
  const used = graph.out.get(pickedId) ?? [];
  if (used.length > 0) return `${from} never touches ${picked}. Nothing uses it; it uses ${names(model, used)}.`;
  return `${from} never touches ${picked}.`;
}

/** Picks the next building of a flow. */
export function flowPick(model: WorldModel, mission: FlowMission, play: FlowPlay, pickedId: string): FlowPlay {
  const hop = mission.hops[play.hop];
  if (play.done || !hop || !hop.options.includes(pickedId) || play.wrong.includes(pickedId)) return play;
  if (pickedId !== hop.answerId) {
    return {
      ...play,
      wrong: [...play.wrong, pickedId],
      note: { ok: false, text: whyNot(model, usesGraph(model), hop.fromId, pickedId) },
    };
  }
  const from = model.buildings.get(hop.fromId)?.label ?? hop.fromId;
  const answer = model.buildings.get(hop.answerId)?.label ?? hop.answerId;
  const next = play.hop + 1;
  return {
    ...play,
    hop: next,
    wrong: [],
    clean: play.clean + (play.wrong.length === 0 ? 1 : 0),
    earned: play.earned + Math.max(SCORE.hopFloor, SCORE.hop - SCORE.hopMiss * play.wrong.length),
    note: { ok: true, text: `Right: ${from} uses ${answer} (${hop.types}).` },
    done: next >= mission.hops.length,
  };
}

/** The buildings of a flow in order, as far as the player has got. */
export function flowTrail(mission: FlowMission, play: FlowPlay): string[] {
  return [mission.startId, ...mission.hops.slice(0, play.hop).map((hop) => hop.answerId)];
}

/** What a riddle is worth right now. */
export const riddleWorth = (play: RiddlePlay): number =>
  Math.max(SCORE.riddleFloor, SCORE.riddle - SCORE.hint * play.hints - SCORE.guess * play.wrong.length);

export function riddleHint(play: RiddlePlay): RiddlePlay {
  return play.done || play.hints >= 2 ? play : { ...play, hints: play.hints + 1, note: null };
}

/** The hints given so far, in words: the district, then the directory. */
export function riddleHints(model: WorldModel, mission: RiddleMission, play: RiddlePlay): string[] {
  const target = model.buildings.get(mission.targetId)!;
  const district = model.districts.find((d) => d.id === target.districtId);
  const block = district?.blocks.find((b) => b.id === target.blockId);
  return [`It is in the district ${district?.name ?? "?"}.`, `It is in the directory ${block?.name ?? "?"}/.`].slice(0, play.hints);
}

/** Says "this is the one" about a building. */
export function riddleGuess(model: WorldModel, mission: RiddleMission, play: RiddlePlay, buildingId: string): RiddlePlay {
  const guessed = model.buildings.get(buildingId);
  if (play.done || !guessed || play.wrong.includes(buildingId)) return play;
  if (buildingId === mission.targetId) {
    return { ...play, done: true, earned: riddleWorth(play), note: { ok: true, text: `Yes: it is ${guessed.label}.` } };
  }
  const about = guessed.node.summary ? ` ${guessed.label} is: ${guessed.node.summary}` : "";
  return { ...play, wrong: [...play.wrong, buildingId], note: { ok: false, text: `Not ${guessed.label}.${about}` } };
}

/** Tags a building as broken, or takes the tag off. The deleted file itself cannot be tagged. */
export function blastToggle(mission: BlastMission, play: BlastPlay, buildingId: string): BlastPlay {
  if (play.done || buildingId === mission.targetId) return play;
  const tagged = play.tagged.includes(buildingId)
    ? play.tagged.filter((id) => id !== buildingId)
    : [...play.tagged, buildingId];
  return { ...play, tagged, note: null };
}

/** Ends a blast radius mission: what was tagged is compared with what really breaks. */
export function blastReveal(mission: BlastMission, play: BlastPlay): BlastPlay {
  if (play.done) return play;
  const breaks = new Set(mission.breaks);
  const hits = play.tagged.filter((id) => breaks.has(id));
  const wrong = play.tagged.filter((id) => !breaks.has(id));
  const missed = mission.breaks.filter((id) => !play.tagged.includes(id));
  const perfect = missed.length === 0 && wrong.length === 0;
  const earned = Math.max(0, SCORE.hit * hits.length - SCORE.wrongTag * wrong.length) + (perfect ? SCORE.perfect : 0);
  const text = perfect
    ? `All ${hits.length} found, nothing tagged wrong.`
    : `${hits.length} of ${mission.breaks.length} found, ${missed.length} missed, ${wrong.length} tagged wrong.`;
  return { ...play, done: true, result: { hits, missed, wrong }, earned, note: { ok: perfect, text } };
}

/** Tags a building as one the change would touch, or takes the tag off. */
export function changeToggle(play: ChangePlay, buildingId: string): ChangePlay {
  if (play.done) return play;
  const tagged = play.tagged.includes(buildingId)
    ? play.tagged.filter((id) => id !== buildingId)
    : [...play.tagged, buildingId];
  return { ...play, tagged, note: null };
}

/**
 * Ends a change mission. A tag on a file the change edits is a hit; one on a
 * file linked to an edited file is neither right nor wrong; any other is wrong.
 */
export function changeReveal(mission: ChangeMission, play: ChangePlay): ChangePlay {
  if (play.done) return play;
  const touch = new Set(mission.touch);
  const close = new Set(mission.near);
  const hits = play.tagged.filter((id) => touch.has(id));
  const near = play.tagged.filter((id) => !touch.has(id) && close.has(id));
  const wrong = play.tagged.filter((id) => !touch.has(id) && !close.has(id));
  const missed = mission.touch.filter((id) => !play.tagged.includes(id));
  const perfect = missed.length === 0 && wrong.length === 0;
  const earned = Math.max(0, SCORE.touch * hits.length - SCORE.wrongTag * wrong.length) + (perfect ? SCORE.perfect : 0);
  const text = perfect
    ? `All ${hits.length} files found, nothing tagged wrong.`
    : `${hits.length} of ${mission.touch.length} found, ${missed.length} missed, ${wrong.length} tagged wrong.`;
  return { ...play, done: true, result: { hits, missed, wrong, near }, earned, note: { ok: perfect, text } };
}

/** How a building is marked in the city while a mission is played. */
export type Mark = "option" | "tagged" | "target" | "hit" | "missed" | "wrong" | "found" | "skipped";

/** The buildings the city marks for the mission being played. */
export function marksOf(mission: Mission, play: Play): Map<string, Mark> {
  const marks = new Map<string, Mark>();
  if (mission.kind === "flow" && play.kind === "flow") {
    const hop = mission.hops[play.hop];
    for (const id of hop?.options ?? []) if (!play.wrong.includes(id)) marks.set(id, "option");
  } else if (mission.kind === "riddle" && play.kind === "riddle") {
    if (play.done) marks.set(mission.targetId, "found");
  } else if (mission.kind === "blast" && play.kind === "blast") {
    marks.set(mission.targetId, "target");
    for (const id of play.tagged) marks.set(id, "tagged");
    for (const id of play.result?.hits ?? []) marks.set(id, "hit");
    for (const id of play.result?.missed ?? []) marks.set(id, "missed");
    for (const id of play.result?.wrong ?? []) marks.set(id, "wrong");
  } else if (mission.kind === "change" && play.kind === "change") {
    for (const id of play.tagged) marks.set(id, "tagged");
    // Nothing breaks here, so nothing goes dark: found files turn green, missed ones red.
    for (const id of play.result?.near ?? []) marks.set(id, "option");
    for (const id of play.result?.hits ?? []) marks.set(id, "found");
    for (const id of play.result?.missed ?? []) marks.set(id, "skipped");
    for (const id of play.result?.wrong ?? []) marks.set(id, "wrong");
  }
  return marks;
}

/**
 * The building whose "uses" list the panel keeps to itself: the one a flow is
 * asking about. Its beams still show; reading them, or its code, is the game.
 */
export function secretOf(mission: Mission | null | undefined, play: Play | null): string | null {
  if (!mission || !play || play.done || mission.kind !== "flow" || play.kind !== "flow") return null;
  return mission.hops[play.hop]?.fromId ?? null;
}

/** Whether an answer was right at the first try: what a streak counts. */
export function cleanAnswer(before: Play, after: Play): boolean | null {
  if (after.kind === "flow" && before.kind === "flow") {
    if (after.hop > before.hop) return before.wrong.length === 0;
    return after.wrong.length > before.wrong.length ? false : null;
  }
  if (after.kind === "riddle" && before.kind === "riddle") {
    if (after.done && !before.done) return before.wrong.length === 0 && before.hints === 0;
    return after.wrong.length > before.wrong.length ? false : null;
  }
  if (after.kind === "blast" && before.kind === "blast" && after.done && !before.done) return after.note?.ok ?? false;
  if (after.kind === "change" && before.kind === "change" && after.done && !before.done) return after.note?.ok ?? false;
  return null;
}
