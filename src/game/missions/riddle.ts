// Riddle missions: a building's summary with its name blanked out. The player
// has to find the building it describes.
import { importance } from "../../graph/connections";
import type { Building, WorldModel } from "../../graph/model";
import type { GraphNode } from "../../graph/types";
import { shuffled, type Random } from "./rng";
import type { RiddleMission } from "./types";

export const RIDDLE = {
  perDistrict: 2,
  max: 14,
  /** A clue needs at least this many letters left after blanking the name. */
  minClue: 40,
  /** Riddles are picked among this many of a district's most connected buildings. */
  pool: 10,
};

/** Stands where the name was. Plain underscores, so it reads as a blank in any font; the HUD draws it as a chip. */
export const BLANK = "_____";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A summary with everything that names the node blanked out: its id, path,
 * file name, and the name without its extension (also with spaces for
 * underscores and dashes, as summaries often write it).
 */
export function redact(summary: string, node: GraphNode): string {
  const stem = node.name.replace(/(\.[A-Za-z0-9]+)+$/, "");
  const words = stem.replace(/[_-]+/g, " ");
  const names = [node.id, node.filePath ?? "", node.name, stem, words, words.replace(/ /g, "")]
    .filter((name) => name.length >= 3)
    .sort((a, b) => b.length - a.length);
  let text = summary;
  for (const name of new Set(names)) {
    // A short name ("api", "main") is blanked only as a whole word, not inside others.
    const pattern = name.length < 6 ? `(?<![A-Za-z0-9])${escape(name)}(?![A-Za-z0-9])` : escape(name);
    text = text.replace(new RegExp(pattern, "gi"), BLANK);
  }
  return text.replace(new RegExp(`${BLANK}(\\s*${BLANK})+`, "g"), BLANK).trim();
}

/** Letters left in a clue once the blanks are taken out. */
export const clueLength = (clue: string): number => clue.split(BLANK).join("").replace(/\s+/g, " ").trim().length;

/** A building's clue, or null when its summary says too little without the name. */
export function clueOf(building: Building): string | null {
  const clue = redact(building.node.summary, building.node);
  return clueLength(clue) >= RIDDLE.minClue ? clue : null;
}

export function riddleMissions(model: WorldModel, random: Random): RiddleMission[] {
  // A summary shared by several buildings cannot single one out.
  const count = new Map<string, number>();
  for (const b of model.buildings.values()) count.set(b.node.summary, (count.get(b.node.summary) ?? 0) + 1);
  const missions: RiddleMission[] = [];
  for (const district of model.districts) {
    const candidates = district.blocks
      .flatMap((block) => block.buildingIds)
      .map((id) => model.buildings.get(id)!)
      .filter((b) => b.role !== "docs" && count.get(b.node.summary) === 1 && clueOf(b) !== null)
      .sort((a, b) => importance(b) - importance(a) || a.id.localeCompare(b.id))
      .slice(0, RIDDLE.pool);
    for (const building of shuffled(candidates, random).slice(0, RIDDLE.perDistrict)) {
      missions.push({
        kind: "riddle",
        id: `riddle:${building.id}`,
        districtId: district.id,
        targetId: building.id,
        clue: clueOf(building)!,
      });
    }
  }
  return missions.slice(0, RIDDLE.max);
}
