// What the voice says and what it is told. Pure functions: turning text meant
// for the screen into text for the ear, the saved voice setting, and the hint
// that helps the transcription spell the project's names.
import type { WorldModel } from "../../graph/model";
import { TIMES, type TimeOfDay } from "../../world/day/sun";
import type { Theme } from "../../world/palette";

export interface Settings {
  /** The voice is on: push-to-talk, spoken answers and narration. Off by default. */
  voice: boolean;
  /** AI may be used when the dev server has a key. On by default; off hides all of it and sends nothing. */
  ai: boolean;
  /** The look of the world: a sunny city, unless the neon night was chosen. */
  theme: Theme;
  /** The sunny city seen as a miniature: the top and bottom of the view are blurred. */
  miniature: boolean;
  /** The hour the sunny city is shown at, or "cycle" for a day that passes. */
  timeOfDay: TimeOfDay | "cycle";
}

export const DEFAULT_SETTINGS: Settings = { voice: false, ai: true, theme: "city", miniature: false, timeOfDay: "afternoon" };

/** The settings saved in the browser; anything unreadable gives the defaults. */
export function parseSettings(raw: string | null | undefined): Settings {
  try {
    const data = raw ? (JSON.parse(raw) as { voice?: unknown; ai?: unknown; theme?: unknown; miniature?: unknown; timeOfDay?: unknown } | null) : null;
    const time = data?.timeOfDay;
    return {
      voice: data?.voice === true,
      ai: data?.ai !== false,
      theme: data?.theme === "neon" ? "neon" : "city",
      miniature: data?.miniature === true,
      timeOfDay: time === "cycle" || (typeof time === "string" && Object.hasOwn(TIMES, time)) ? (time as TimeOfDay | "cycle") : "afternoon",
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** A recording shorter than this is a tap of the key, not a question. */
export const MIN_TALK_MS = 400;
/** A recording stops by itself after this long. */
export const MAX_TALK_MS = 60_000;

const PATH_LINE = /(?:^|\n)[ \t]*PATH:[ \t]*([^\n]*)\s*$/;

/** A path read aloud is its file's name: "src/app/cart.py" is said "cart.py". */
function spokenName(code: string): string {
  const text = code.trim().replace(/\(\)$/, "");
  if (!/^[\w@.[\]-]+(\/[\w@.[\]() -]+)+$/.test(text)) return text;
  const pieces = text.split("/");
  const last = pieces[pieces.length - 1];
  // "app/page.tsx" names a hundred files: its folder says which one.
  return /^(index|page|route|layout|main|mod|__init__)\.\w+$/.test(last) && pieces.length > 1 ? `${pieces[pieces.length - 2]} ${last}` : last;
}

/**
 * An oracle answer as it should be read aloud: the path line becomes a
 * sentence, paths become file names, and marks meant for the eye are dropped.
 */
export function speakable(answer: string): string {
  let body = answer;
  let path = "";
  const line = PATH_LINE.exec(body);
  if (line) {
    body = body.slice(0, line.index);
    const names = line[1]
      .split(/->|→|=>/)
      .map((piece) => spokenName(piece.replace(/[`*]/g, "")))
      .filter(Boolean);
    if (names.length >= 2) path = ` The path goes from ${names.join(", to ")}.`;
  }
  body = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`\n]+)`/g, (_, code: string) => spokenName(code))
    .replace(/\*\*|__/g, "")
    .replace(/^[ \t]*(?:[-*•]|#{1,6})[ \t]+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return `${body}${path}`.trim();
}

/** A tour step or a lesson step as one thing to say: its title, then its text. */
export function narration(title: string, text: string): string {
  const head = title.trim().replace(/[.:!?]+$/, "");
  return speakable([head && `${head}.`, text.trim()].filter(Boolean).join(" "));
}

/**
 * Text cut into pieces a browser's voice can say one after the other: whole
 * sentences, none longer than `max` (some browsers stop in the middle of a long one).
 */
export function sentences(text: string, max = 220): string[] {
  const out: string[] = [];
  for (const sentence of text.match(/[^.!?]+[.!?]*\s*/g) ?? []) {
    let rest = sentence.trim();
    while (rest.length > max) {
      const at = rest.lastIndexOf(" ", max);
      const cut = at > max / 2 ? at : max;
      out.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (!rest) continue;
    const last = out[out.length - 1];
    // Short sentences ride together, so the voice does not pause after each.
    if (last && last.length + rest.length + 1 <= max && /[.!?]$/.test(last)) out[out.length - 1] = `${last} ${rest}`;
    else out.push(rest);
  }
  return out;
}

/**
 * Names the transcription is likely to hear: the project, the building in
 * front of the player and its functions, and the districts. At most 500 characters.
 */
export function listenHint(model: WorldModel, focusId: string | null): string {
  const building = focusId ? model.buildings.get(focusId) : undefined;
  const names = [
    ...(building ? [building.node.name, ...building.rooms.slice(0, 8).map((room) => room.node.name)] : []),
    ...model.districts.map((d) => d.name),
  ];
  const seen = new Set<string>();
  let hint = `A question about the software project ${model.name}.`;
  let list = "";
  for (const name of names) {
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const next = list ? `${list}, ${name}` : name;
    if (hint.length + next.length + 30 > 500) break;
    list = next;
  }
  if (list) hint += ` Names that may come up: ${list}.`;
  return hint;
}
