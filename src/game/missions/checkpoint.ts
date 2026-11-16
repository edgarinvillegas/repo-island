// Tour checkpoints: one multiple-choice question at the end of each tour
// step, built from the buildings the step visits.
import type { WorldModel } from "../../graph/model";
import type { TourPlan } from "../tour";
import { distractors } from "./flow";
import { clueOf } from "./riddle";
import { shuffled, type Random } from "./rng";
import { usesLink, usesText, type Checkpoint, type UsesGraph } from "./types";

const OPTIONS = 4;

export function checkpoints(model: WorldModel, graph: UsesGraph, tour: TourPlan, random: Random): Map<number, Checkpoint> {
  const result = new Map<number, Checkpoint>();
  const toured = [...new Set(tour.steps.flatMap((step) => step.stops.map((stop) => stop.buildingId)))].sort();
  tour.steps.forEach((step, index) => {
    const stops = shuffled(step.stops.map((stop) => model.buildings.get(stop.buildingId)!), random);
    const described = stops.find((b) => clueOf(b) !== null);
    const user = stops.find((b) => (graph.out.get(b.id)?.length ?? 0) > 0);
    const id = `checkpoint:${index}`;

    // "Which of these does X use?", when the step's place uses something.
    const usesQuestion = (): Checkpoint | null => {
      if (!user) return null;
      const answerId = shuffled(graph.out.get(user.id)!, random)[0];
      const wrong = distractors(model, graph, user.id, answerId, random, OPTIONS - 1);
      if (wrong.length === 0) return null;
      const answer = model.buildings.get(answerId)!;
      return {
        id,
        step: index,
        question: `Which of these does ${user.label} use directly?`,
        clue: null,
        options: shuffled([answerId, ...wrong], random),
        answerId,
        why: `${user.label} uses ${answer.label} (${usesText(usesLink(graph, user.id, answerId))}).`,
      };
    };

    // "Which file is this?", told apart from other places of the tour.
    const describeQuestion = (): Checkpoint | null => {
      if (!described) return null;
      const labels = new Set([described.label]);
      const wrong: string[] = [];
      const others = [
        ...shuffled(toured.filter((other) => !step.stops.some((stop) => stop.buildingId === other)), random),
        ...distractors(model, graph, described.id, described.id, random, OPTIONS - 1),
      ];
      for (const other of others) {
        const label = model.buildings.get(other)!.label;
        if (wrong.length >= OPTIONS - 1 || other === described.id || labels.has(label)) continue;
        labels.add(label);
        wrong.push(other);
      }
      if (wrong.length === 0) return null;
      return {
        id,
        step: index,
        question: "Which file does this describe?",
        clue: clueOf(described),
        options: shuffled([described.id, ...wrong], random),
        answerId: described.id,
        why: `${described.label}: ${described.node.summary}`,
      };
    };

    // Both kinds are asked across a tour, when the step allows both.
    const first = random() < 0.5 ? describeQuestion : usesQuestion;
    const second = first === describeQuestion ? usesQuestion : describeQuestion;
    const checkpoint = first() ?? second();
    if (checkpoint) result.set(index, checkpoint);
  });
  return result;
}
