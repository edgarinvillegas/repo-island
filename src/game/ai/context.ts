// What the AI is told. Pure functions over the city model: the oracle's
// briefing for a question, the outline of a file for its lesson, and the list
// of files from which change missions are invented.
import { connectionsOf, importance, otherEnd } from "../../graph/connections";
import type { Building, WorldModel } from "../../graph/model";
import type { Role } from "../../graph/role";
import { searchWorld } from "../search";
import type { ChangeRequest, LessonRequest } from "./types";

/** Where the player is and what they are looking at when they ask. */
export interface OracleFocus {
  selectedId: string | null;
  /** The building the player is inside, and the pad they stand on. */
  insideId: string | null;
  padId: string | null;
  districtId: string | null;
}

export interface OracleContext {
  system: string;
  /** Paths of the files whose source should go with the question. */
  files: string[];
}

export const CONTEXT = {
  /** Links listed per direction for the building in front of the player. */
  links: 16,
  rooms: 24,
  /** Other files found by searching the graph for the question's words. */
  related: 8,
  /** Files whose source is sent: the one in front of the player, then the best matches. */
  sources: 3,
  summary: 220,
  /** Files offered for change missions. */
  changeFiles: 300,
};

/**
 * What the oracle knows about the game itself, so "how do I get on the roof?"
 * gets an answer. A short form of the README's status and controls: when a
 * key or a rule changes there, change it here.
 */
export const GAME_GUIDE = `The city: every file is a building, a directory is a block, a layer of the project is a district, functions and classes are rooms inside. Height is lines and complexity. Shape is the kind of file: tower code, spire on a wide base an entry point, gate of two pillars an API route, glass block UI, four tanks data, core in scaffolding a test, low stepped library docs, low bunker config, plant with chimneys infrastructure. A mast with a blinking light marks a file most of the project uses. Colour is the district.
Lights: a building starts dark. Coming close makes it "seen" (outline, a few windows). Reading its code or going inside makes it "understood" (fully lit). "Lights out" in the top bar clears this.
Looks (Settings in the top bar): "Sunny city" is daylight, where an unseen building is a pale model, a seen one has grey walls and glass, and an understood one is painted in its district's colour from the street up; beams there are orange for what a file uses and blue for what uses it. "Neon night" is the dark city of lights described above. In the sunny city Settings also has the time of day (morning to night, or a day that passes) and "Miniature", which blurs the top and bottom of the view.
Beams of an inspected building: orange is what it uses, cyan is what uses it, violet is tests, docs, setup and related links. Light pulses on the streets run from the file that uses to the file that is used.
Keys outside: WASD or arrows move, Shift walks (boosts in the air). Space jumps, again double jumps, held is the jetpack; let go high up to glide; C drops fast. Click a building or press F to inspect it; G flies to it. V reads its code. Enter goes inside the building you stand at. T lists streams to ride, then 1 to 9 or a click on a beam rides one. R goes up to the roof of the building you stand next to (or the inspected one), and from a roof back down to the street. B opens the file tree. / searches. N starts the tour and goes to its next stop, P goes back. M or scrolling out opens the satellite map. Esc closes panels and frees the mouse.
On the map: drag moves, right-drag rotates, click inspects, double-click or a district name dives there.
Inside a building: the floor is a diagram of the file. Each function or class is a pad; stand on one to read its code. Orange paths are calls. A white bar marks a room other files can reach. Portals in the back wall ride to the files this one uses. Enter or the door leaves; R leaves and lands on the roof.
Explore and Missions (switch in the top bar): Explore asks nothing. Missions adds a board (J) with flows (pick the next file a file uses, 1 to 4), riddles (find the file a description fits; Y says "this one", H is a hint), blast radius (Y tags every file that breaks when one is deleted) and change missions (Y tags the files a change would edit). Wrong picks and hints cost points; the tour ends each step with a question.
With AI on: O opens the oracle (you). L inside a building plays "how it works, in five steps". With the voice on (Settings in the top bar): hold X to ask aloud and let go to send; answers, the tour and lessons are read aloud; X also stops the voice.`;

const STOP_WORDS = new Set(
  "the and for are was what which where when who why how does this that with from into have has not you your can use uses used file files code about there their them then than its it's work works working get got make made one all any out per via but too yet".split(
    " ",
  ),
);

/** The words of a question worth searching the graph for, in order, without repeats. */
export function questionTerms(question: string): string[] {
  const terms: string[] = [];
  for (const token of question.toLowerCase().match(/[a-z0-9_./[\]-]+/g) ?? []) {
    const word = token.replace(/^[./-]+|[./-]+$/g, "");
    // A path or a dotted name is also searched by its pieces.
    for (const term of [word, ...word.split(/[./]/)]) {
      if (term.length >= 3 && !STOP_WORDS.has(term) && !terms.includes(term)) terms.push(term);
    }
  }
  return terms.slice(0, 12);
}

/** Buildings the question seems to be about, best first: graph search over each of its words. */
export function relatedBuildings(model: WorldModel, question: string, limit = CONTEXT.related): Building[] {
  const scores = new Map<string, number>();
  for (const term of questionTerms(question)) {
    for (const hit of searchWorld(model, term, 6)) {
      if (hit.kind === "district") continue;
      scores.set(hit.id, (scores.get(hit.id) ?? 0) + hit.score);
    }
  }
  return [...scores]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([id]) => model.buildings.get(id)!);
}

const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const pathOf = (b: Building): string => b.node.filePath ?? b.node.name;

const SECTION_NAMES: Record<string, string> = {
  "uses-out": "It uses",
  "uses-in": "It is used by",
  "tests-out": "It is tested by",
  "tests-in": "It tests",
  "docs-in": "It is documented by",
  "docs-out": "It documents",
  "ops-in": "It is set up by",
  "ops-out": "It sets up",
  "related-both": "Related to",
};

function describeBuilding(model: WorldModel, building: Building, padId: string | null): string {
  const district = model.districts.find((d) => d.id === building.districtId);
  const lines = [
    `Path: \`${pathOf(building)}\``,
    `Kind: ${building.node.type}, role ${building.role}, ${building.complexity}${building.lines > 0 ? `, ${building.lines} lines` : ""}, district ${district?.name ?? "?"}`,
  ];
  if (building.node.summary) lines.push(`Summary: ${building.node.summary}`);
  if (building.node.tags.length > 0) lines.push(`Tags: ${building.node.tags.join(", ")}`);
  if (building.rooms.length > 0) {
    lines.push("Functions and classes:");
    for (const room of building.rooms.slice(0, CONTEXT.rooms)) {
      const range = room.node.lineRange ? `, lines ${room.node.lineRange[0]}-${room.node.lineRange[1]}` : "";
      const here = room.node.id === padId ? " (the player is standing on this one)" : "";
      lines.push(`- ${room.node.name} (${room.node.type}${range})${here}: ${cut(room.node.summary, CONTEXT.summary)}`);
    }
    if (building.rooms.length > CONTEXT.rooms) lines.push(`- and ${building.rooms.length - CONTEXT.rooms} more`);
  }
  for (const section of connectionsOf(model, building.id)) {
    const names = section.links.slice(0, CONTEXT.links).map((link) => {
      const types = Object.keys(link.types).sort().join(", ");
      return `\`${pathOf(model.buildings.get(otherEnd(link, building.id))!)}\` (${types})`;
    });
    const more = section.links.length > names.length ? `, and ${section.links.length - names.length} more` : "";
    lines.push(`${SECTION_NAMES[section.key] ?? section.title}: ${names.join(", ")}${more}`);
  }
  return lines.join("\n");
}

/**
 * The oracle's briefing: the project, its districts, the building in front of
 * the player with its links, and the files a graph search finds for the
 * question. The server adds the source of `files`.
 */
export function oracleContext(model: WorldModel, focus: OracleFocus, question: string, spoken = false): OracleContext {
  const focusId = focus.insideId ?? focus.selectedId;
  const building = focusId ? model.buildings.get(focusId) : undefined;
  const related = relatedBuildings(model, question).filter((b) => b.id !== building?.id);
  const district = model.districts.find((d) => d.id === focus.districtId);

  const parts = [
    `You are the oracle of a code city: a game that shows the software project "${model.name}" as a city where every file is a building. A player who is learning the project asks you about it.`,
    [
      "Rules:",
      "- Answer from the facts below and the source code you are given. When they do not tell, say so. Never invent files, functions or behaviour.",
      "- Be short: at most 150 words unless asked for more. Plain words, no headings.",
      "- Name a file by its full path in backticks, like `src/app.ts`. The game turns it into a link to its building. Use only paths that appear below.",
      "- When the answer is a chain of files, one using the next (how a request travels, what calls what), end with one last line: PATH: `first/path` -> `second/path` -> `third/path`, with 2 to 6 files in order. The game lights that path in the city. Leave the line out otherwise.",
      "- The player may also ask about the game itself: a key, what a shape, a colour or a light means, how something is scored. Answer those from \"The game\" below, and only from it.",
      "- Answer in the language of the question.",
      ...(spoken
        ? ["- This question was spoken and your answer is read aloud: at most 70 words, in whole sentences, with no lists and no code. Still name files by their path in backticks, and still end with the PATH line when it applies; neither is read out as written."]
        : []),
    ].join("\n"),
    `# Project\n${model.name}${model.description ? `: ${model.description}` : ""}\n${model.buildings.size} files in ${model.districts.length} districts.`,
    `# Districts\n${model.districts.map((d) => `- ${d.name} (${d.buildingCount} files)${d.description ? `: ${d.description}` : ""}`).join("\n")}`,
  ];
  const where = [
    district && `The player is in the district ${district.name}.`,
    building && (focus.insideId ? `They are inside the building of \`${pathOf(building)}\`.` : `They are inspecting \`${pathOf(building)}\`.`),
  ].filter(Boolean);
  if (where.length > 0) parts.push(`# Where the player is\n${where.join(" ")} "This file" or "this building" in a question means that one.`);
  if (building) parts.push(`# The building in front of the player\n${describeBuilding(model, building, focus.padId)}`);
  if (related.length > 0) {
    const list = related.map((b) => {
      const name = model.districts.find((d) => d.id === b.districtId)?.name ?? "?";
      return `- \`${pathOf(b)}\` [${name}]${b.node.summary ? `: ${cut(b.node.summary, CONTEXT.summary)}` : ""}`;
    });
    parts.push(`# Files the question may be about\n${list.join("\n")}`);
  }

  parts.push(`# The game\n${GAME_GUIDE}`);

  const files: string[] = [];
  for (const b of [building, ...related]) {
    if (b?.node.filePath && !files.includes(b.node.filePath) && files.length < CONTEXT.sources) files.push(b.node.filePath);
  }
  return { system: parts.join("\n\n"), files };
}

/** The outline of a file sent with a lesson request. Null for a building without a file. */
export function lessonRequest(world: string, model: WorldModel, building: Building): LessonRequest | null {
  const path = building.node.filePath;
  if (!path) return null;
  const linked = (direction: "out" | "in") =>
    connectionsOf(model, building.id)
      .filter((section) => section.kind === "uses" && section.direction === direction)
      .flatMap((section) => section.links)
      .slice(0, 12)
      .map((link) => pathOf(model.buildings.get(otherEnd(link, building.id))!));
  return {
    world,
    path,
    name: building.node.name,
    summary: building.node.summary,
    rooms: [...building.rooms]
      .sort((a, b) => (a.node.lineRange?.[0] ?? 0) - (b.node.lineRange?.[0] ?? 0) || a.node.id.localeCompare(b.node.id))
      .map((room) => ({
        id: room.node.id,
        name: room.node.name,
        type: room.node.type,
        lines: room.node.lineRange ?? null,
        summary: cut(room.node.summary, CONTEXT.summary),
      })),
    uses: linked("out"),
    usedBy: linked("in"),
  };
}

/** Roles whose files a change request would not usually edit. */
const NOT_EDITED: ReadonlySet<Role> = new Set<Role>(["docs", "infra"]);

/**
 * The files change missions are invented from: the ones with a path and a
 * summary, most connected first when there are too many, listed by path so
 * the same project always gives the same request (and the same cache key).
 */
export function changeRequest(world: string, model: WorldModel): ChangeRequest {
  const files = [...model.buildings.values()]
    .filter((b) => b.node.filePath && b.node.summary && !NOT_EDITED.has(b.role))
    .sort((a, b) => importance(b) - importance(a) || a.id.localeCompare(b.id))
    .slice(0, CONTEXT.changeFiles)
    .map((b) => ({
      path: b.node.filePath!,
      summary: cut(b.node.summary, 160),
      district: model.districts.find((d) => d.id === b.districtId)?.name ?? "?",
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
  return { world, project: model.name, description: model.description, files };
}
