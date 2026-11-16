import { describe, expect, it } from "vitest";
import { buildMissions, districtComplete, districtProgress, nextMission, usesGraph, type MissionSet } from "../src/game/missions";
import { BLAST, breakPath, dependents } from "../src/game/missions/blast";
import { FLOW } from "../src/game/missions/flow";
import {
  blastReveal,
  blastToggle,
  cleanAnswer,
  flowPick,
  flowTrail,
  marksOf,
  riddleGuess,
  riddleHint,
  riddleHints,
  riddleWorth,
  SCORE,
  secretOf,
  startPlay,
  whyNot,
  type BlastPlay,
  type FlowPlay,
  type RiddlePlay,
} from "../src/game/missions/play";
import { BLANK, clueLength, redact, RIDDLE } from "../src/game/missions/riddle";
import { rng, seedOf, shuffled } from "../src/game/missions/rng";
import { emptySave, markMission, markStreak, parseSave, totalScore } from "../src/game/progress";
import { buildTour } from "../src/game/tour";
import { parseGraph } from "../src/graph/load";
import { buildModel, type WorldModel } from "../src/graph/model";
import { codebaseGraph, diagramGraph, knowledgeGraph, largeGraph, missionGraph, noLayersGraph, tinyGraph } from "./fixtures";

const world = (raw: unknown, name: string): { model: WorldModel; set: MissionSet } => {
  const model = buildModel(parseGraph(raw, name).graph);
  return { model, set: buildMissions(model, buildTour(model), name) };
};

const fixtures: [string, unknown][] = [
  ["shop", codebaseGraph],
  ["no-layers", noLayersGraph],
  ["wiki", knowledgeGraph],
  ["diagram", diagramGraph],
  ["tiny", tinyGraph],
  ["large", largeGraph(300)],
  ["orders", missionGraph],
];

const f = (path: string) => `file:${path}`;

describe("seeded randomness", () => {
  it("repeats for the same seed and differs for another", () => {
    const a = rng("orders");
    const b = rng("orders");
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect(first.every((n) => n >= 0 && n < 1)).toBe(true);
    expect(seedOf("orders")).not.toBe(seedOf("orderz"));
    expect(shuffled([1, 2, 3, 4, 5], rng("x")).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("mission generators on every fixture", () => {
  it.each(fixtures)("%s: the same world always gets the same missions", (name, raw) => {
    const a = world(raw, name).set;
    const b = world(raw, name).set;
    expect(b.list).toEqual(a.list);
    expect([...b.checkpoints]).toEqual([...a.checkpoints]);
    expect(new Set(a.list.map((m) => m.id)).size).toBe(a.list.length);
  });

  it.each(fixtures)("%s: every mission can be solved from the graph", (name, raw) => {
    const { model, set } = world(raw, name);
    const graph = usesGraph(model);
    for (const mission of set.list) {
      expect(model.districts.some((d) => d.id === mission.districtId)).toBe(true);
      if (mission.kind === "flow") {
        expect(mission.hops.length).toBeGreaterThanOrEqual(FLOW.minHops);
        expect(mission.hops.length).toBeLessThanOrEqual(FLOW.maxHops);
        expect(mission.hops[0].fromId).toBe(mission.startId);
        mission.hops.forEach((hop, i) => {
          if (i > 0) expect(hop.fromId).toBe(mission.hops[i - 1].answerId);
          // Exactly one option is something the building uses.
          expect(hop.options).toContain(hop.answerId);
          expect(hop.options.length).toBeGreaterThanOrEqual(2);
          expect(hop.options.filter((id) => graph.out.get(hop.fromId)?.includes(id))).toEqual([hop.answerId]);
          expect(new Set(hop.options.map((id) => model.buildings.get(id)!.label)).size).toBe(hop.options.length);
        });
        // A flow never comes back to a building.
        const trail = [mission.startId, ...mission.hops.map((hop) => hop.answerId)];
        expect(new Set(trail).size).toBe(trail.length);
      } else if (mission.kind === "riddle") {
        const target = model.buildings.get(mission.targetId)!;
        expect(clueLength(mission.clue)).toBeGreaterThanOrEqual(RIDDLE.minClue);
        expect(mission.clue.toLowerCase()).not.toContain(target.node.name.toLowerCase());
        expect(target.districtId).toBe(mission.districtId);
      } else if (mission.kind === "blast") {
        expect(mission.breaks.length).toBeGreaterThanOrEqual(BLAST.min);
        expect(mission.breaks.length).toBeLessThanOrEqual(BLAST.max);
        expect(mission.breaks).not.toContain(mission.targetId);
        expect(mission.breaks).toEqual(dependents(graph, mission.targetId));
      }
    }
    for (const [step, checkpoint] of set.checkpoints) {
      expect(checkpoint.step).toBe(step);
      expect(checkpoint.options).toContain(checkpoint.answerId);
      expect(checkpoint.options.length).toBeGreaterThanOrEqual(2);
      expect(new Set(checkpoint.options).size).toBe(checkpoint.options.length);
      for (const id of checkpoint.options) expect(model.buildings.has(id)).toBe(true);
    }
  });

  it("gives nothing rather than a bad mission when the graph cannot support it", () => {
    // A knowledge graph: no chain long enough, one-line summaries, but a topic others hang on.
    expect(world(knowledgeGraph, "wiki").set.list.map((m) => m.id)).toEqual(["blast:topic:pricing"]);
    expect(world(tinyGraph, "tiny").set.list).toEqual([]);
    expect(world(tinyGraph, "tiny").set.checkpoints.size).toBe(0);
    // Chains of two hops are too short for a flow; placeholder summaries make no riddle.
    const shop = world(codebaseGraph, "shop").set.list;
    expect(shop.filter((m) => m.kind === "flow")).toEqual([]);
    expect(shop.filter((m) => m.kind === "riddle")).toEqual([]);
    // A big graph without descriptions still has flows and blast radii.
    const kinds = new Set(world(largeGraph(300), "large").set.list.map((m) => m.kind));
    expect([...kinds].sort()).toEqual(["blast", "flow"]);
  });

  it("makes all three kinds, and tour questions, for a described app", () => {
    const { set } = world(missionGraph, "orders");
    expect(new Set(set.list.map((m) => m.kind))).toEqual(new Set(["flow", "riddle", "blast"]));
    const flow = set.list.find((m) => m.kind === "flow")!;
    expect(flow.kind === "flow" && flow.startId).toBe(f("src/main.ts"));
    // Steps with places get a question; the step without any does not.
    expect([...set.checkpoints.keys()].sort()).toEqual([0, 1]);
  });

  it("falls back to buildings nothing uses when no entry point is marked", () => {
    const raw = { ...missionGraph, nodes: missionGraph.nodes.map((n) => ({ ...n, tags: [] })) };
    const flows = world(raw, "orders").set.list.filter((m) => m.kind === "flow");
    expect(flows.map((m) => m.kind === "flow" && m.startId)).toEqual([f("src/main.ts")]);
  });
});

describe("riddle clues", () => {
  const node = { id: "file:src/session_store.py", type: "file", name: "session_store.py", filePath: "src/session_store.py", summary: "", tags: [], complexity: "simple" as const };

  it("blanks every way a summary names the file", () => {
    const clue = redact("session_store.py: the Session Store keeps tokens; see src/session_store.py and SessionStore.", node);
    expect(clue).toBe(`${BLANK}: the ${BLANK} keeps tokens; see ${BLANK} and ${BLANK}.`);
  });

  it("blanks a short name only as a whole word", () => {
    const api = { ...node, id: "file:api.ts", name: "api.ts", filePath: "api.ts" };
    expect(redact("The api module is rapid.", api)).toBe(`The ${BLANK} module is rapid.`);
  });

  it("does not count the blanks as clue", () => {
    expect(clueLength(`Summary of ${BLANK}`)).toBeLessThan(RIDDLE.minClue);
  });
});

describe("blast radius", () => {
  const { model } = world(missionGraph, "orders");
  const graph = usesGraph(model);

  it("finds everything that uses a file, directly or through others", () => {
    expect(dependents(graph, f("src/pool.ts"))).toEqual(["src/main.ts", "src/orders.ts", "src/routes.ts", "src/store.ts"].map(f));
    expect(dependents(graph, f("src/main.ts"))).toEqual([]);
  });

  it("explains how a building depends on the deleted one", () => {
    expect(breakPath(graph, f("src/pool.ts"), f("src/store.ts"))).toEqual([f("src/store.ts"), f("src/pool.ts")]);
    expect(breakPath(graph, f("src/pool.ts"), f("src/routes.ts"))).toEqual(
      ["src/routes.ts", "src/orders.ts", "src/store.ts", "src/pool.ts"].map(f),
    );
    expect(breakPath(graph, f("src/pool.ts"), f("web/api.ts"))).toBeNull();
  });
});

describe("playing a mission", () => {
  const { model, set } = world(missionGraph, "orders");
  const graph = usesGraph(model);
  const flow = set.list.find((m) => m.kind === "flow")!;
  const riddle = set.list.find((m) => m.kind === "riddle")!;
  const blast = set.list.find((m) => m.kind === "blast")!;
  if (flow.kind !== "flow" || riddle.kind !== "riddle" || blast.kind !== "blast") throw new Error("fixture");

  it("scores a flow hop by hop, and a wrong pick costs and says why", () => {
    let play = startPlay(flow) as FlowPlay;
    expect(secretOf(flow, play)).toBe(flow.startId);
    expect([...marksOf(flow, play).keys()].sort()).toEqual([...flow.hops[0].options].sort());

    const wrongId = flow.hops[0].options.find((id) => id !== flow.hops[0].answerId)!;
    const missed = flowPick(model, flow, play, wrongId);
    expect(missed.hop).toBe(0);
    expect(missed.wrong).toEqual([wrongId]);
    expect(missed.note).toEqual({ ok: false, text: whyNot(model, graph, flow.startId, wrongId) });
    expect(cleanAnswer(play, missed)).toBe(false);
    // The same wrong pick twice changes nothing, and it is no longer marked as a choice.
    expect(flowPick(model, flow, missed, wrongId)).toBe(missed);
    expect(marksOf(flow, missed).has(wrongId)).toBe(false);

    play = flowPick(model, flow, missed, flow.hops[0].answerId);
    expect(play.hop).toBe(1);
    expect(play.earned).toBe(SCORE.hop - SCORE.hopMiss);
    expect(cleanAnswer(missed, play)).toBe(false);
    expect(flowTrail(flow, play)).toEqual([flow.startId, flow.hops[0].answerId]);
    // Something that is not on offer is ignored.
    expect(flowPick(model, flow, play, "nope")).toBe(play);

    for (let i = 1; i < flow.hops.length; i++) {
      const before = play;
      play = flowPick(model, flow, play, flow.hops[i].answerId);
      expect(cleanAnswer(before, play)).toBe(true);
    }
    expect(play.done).toBe(true);
    expect(play.earned).toBe(SCORE.hop * flow.hops.length - SCORE.hopMiss);
    expect(secretOf(flow, play)).toBeNull();
    expect(marksOf(flow, play).size).toBe(0);
  });

  it("never lets a hop fall below its floor", () => {
    let play = startPlay(flow) as FlowPlay;
    for (const id of flow.hops[0].options) play = flowPick(model, flow, play, id === flow.hops[0].answerId ? "skip" : id);
    play = flowPick(model, flow, play, flow.hops[0].answerId);
    expect(play.earned).toBe(Math.max(SCORE.hopFloor, SCORE.hop - SCORE.hopMiss * (flow.hops[0].options.length - 1)));
  });

  it("says why a pick is wrong in words about the project", () => {
    expect(whyNot(model, graph, f("src/routes.ts"), f("src/main.ts"))).toBe("It is the other way round: main.ts uses routes.ts.");
    expect(whyNot(model, graph, f("src/main.ts"), f("src/driver.ts"))).toBe("main.ts never touches driver.ts. It is used by pool.ts.");
    expect(whyNot(model, graph, f("src/main.ts"), f("web/cart.tsx"))).toBe(
      "main.ts never touches cart.tsx. Nothing uses it; it uses api.ts.",
    );
  });

  it("scores a riddle down for hints and wrong guesses", () => {
    let play = startPlay(riddle) as RiddlePlay;
    expect(riddleWorth(play)).toBe(SCORE.riddle);
    play = riddleHint(play);
    expect(riddleHints(model, riddle, play)).toHaveLength(1);
    play = riddleHint(riddleHint(play));
    expect(play.hints).toBe(2);
    expect(riddleHints(model, riddle, play)[1]).toContain("directory");

    const other = [...model.buildings.keys()].find((id) => id !== riddle.targetId)!;
    const missed = riddleGuess(model, riddle, play, other);
    expect(missed.done).toBe(false);
    expect(missed.note?.ok).toBe(false);
    expect(missed.note?.text).toContain(model.buildings.get(other)!.node.summary);
    expect(cleanAnswer(play, missed)).toBe(false);
    expect(riddleGuess(model, riddle, missed, other)).toBe(missed);

    const solved = riddleGuess(model, riddle, missed, riddle.targetId);
    expect(solved.done).toBe(true);
    expect(solved.earned).toBe(Math.max(SCORE.riddleFloor, SCORE.riddle - 2 * SCORE.hint - SCORE.guess));
    expect(marksOf(riddle, solved).get(riddle.targetId)).toBe("found");
    // Straight to the answer, no hints: full score and a clean answer.
    const fresh = startPlay(riddle) as RiddlePlay;
    const straight = riddleGuess(model, riddle, fresh, riddle.targetId);
    expect(straight.earned).toBe(SCORE.riddle);
    expect(cleanAnswer(fresh, straight)).toBe(true);
  });

  it("scores a blast radius by hits, misses and wrong tags", () => {
    let play = startPlay(blast) as BlastPlay;
    // The deleted file itself cannot be tagged; a tag toggles.
    expect(blastToggle(blast, play, blast.targetId)).toBe(play);
    const outsider = [...model.buildings.keys()].find((id) => id !== blast.targetId && !blast.breaks.includes(id))!;
    play = blastToggle(blast, play, outsider);
    play = blastToggle(blast, play, blast.breaks[0]);
    expect(marksOf(blast, play).get(blast.targetId)).toBe("target");
    expect(marksOf(blast, play).get(outsider)).toBe("tagged");
    expect(blastToggle(blast, blastToggle(blast, play, "x"), "x").tagged).toEqual(play.tagged);

    const revealed = blastReveal(blast, play);
    expect(revealed.result).toEqual({ hits: [blast.breaks[0]], missed: blast.breaks.slice(1), wrong: [outsider] });
    expect(revealed.earned).toBe(SCORE.hit - SCORE.wrongTag);
    expect(cleanAnswer(play, revealed)).toBe(false);
    const marks = marksOf(blast, revealed);
    expect(marks.get(blast.breaks[0])).toBe("hit");
    expect(marks.get(blast.breaks[1])).toBe("missed");
    expect(marks.get(outsider)).toBe("wrong");
    // Nothing changes after the reveal.
    expect(blastToggle(blast, revealed, blast.breaks[1])).toBe(revealed);
    expect(blastReveal(blast, revealed)).toBe(revealed);

    let perfect = startPlay(blast) as BlastPlay;
    for (const id of blast.breaks) perfect = blastToggle(blast, perfect, id);
    const done = blastReveal(blast, perfect);
    expect(done.earned).toBe(SCORE.hit * blast.breaks.length + SCORE.perfect);
    expect(cleanAnswer(perfect, done)).toBe(true);
  });
});

describe("district completion", () => {
  const { set } = world(missionGraph, "orders");

  it("counts missions per district and completes one when all are done", () => {
    const none = districtProgress(set, {});
    expect([...none.values()].reduce((sum, p) => sum + p.total, 0)).toBe(set.list.length);
    expect([...none.values()].every((p) => p.done === 0 && !districtComplete(p))).toBe(true);
    const districtId = set.list[0].districtId;
    const done = Object.fromEntries(set.list.filter((m) => m.districtId === districtId).map((m) => [m.id, 10]));
    const progress = districtProgress(set, done);
    expect(districtComplete(progress.get(districtId))).toBe(true);
    expect(districtComplete(undefined)).toBe(false);
  });

  it("offers the next open mission, from the same district first", () => {
    const first = set.list[0];
    const next = nextMission(set, { [first.id]: 100 }, first);
    expect(next).not.toBeNull();
    expect(next!.id).not.toBe(first.id);
    const sameDistrict = set.list.some((m) => m.id !== first.id && m.districtId === first.districtId);
    if (sameDistrict) expect(next!.districtId).toBe(first.districtId);
    const all = Object.fromEntries(set.list.map((m) => [m.id, 1]));
    expect(nextMission(set, all, first)).toBeNull();
  });
});

describe("mission scores in the save", () => {
  it("keeps the best score of a mission and counts the streak", () => {
    let save = markMission(emptySave("orders"), "flow:a", 200);
    expect(markMission(save, "flow:a", 150)).toBe(save);
    save = markMission(save, "flow:a", 260);
    save = markMission(save, "riddle:b", 300);
    expect(totalScore(save.missions)).toBe(560);

    save = markStreak(markStreak(save, true), true);
    expect([save.streak, save.bestStreak]).toEqual([2, 2]);
    save = markStreak(save, false);
    expect([save.streak, save.bestStreak]).toEqual([0, 2]);
    expect(markStreak(save, false)).toBe(save);
  });

  it("reads scores back, dropping broken values and missions the world no longer has", () => {
    const text = JSON.stringify({
      version: 2,
      seen: [],
      understood: [],
      read: [],
      mode: "missions",
      missions: { "flow:a": 260, "flow:gone": 100, "riddle:b": "x", "blast:c": -5 },
      streak: 3,
      bestStreak: 1,
    });
    const known = { nodes: new Set<string>(), buildings: new Set<string>(), missions: new Set(["flow:a", "riddle:b", "blast:c"]) };
    const save = parseSave(text, "orders", known);
    expect(save.missions).toEqual({ "flow:a": 260 });
    expect([save.streak, save.bestStreak]).toEqual([3, 3]);
    // A save from before missions has none.
    const old = parseSave(JSON.stringify({ version: 2, seen: [], understood: [], read: [] }), "orders");
    expect([old.missions, old.streak, old.bestStreak]).toEqual([{}, 0, 0]);
  });
});
