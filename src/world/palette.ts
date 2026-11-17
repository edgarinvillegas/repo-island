// The colours of the two looks: "neon" (a city at night, lit by its own
// signs) and "city" (a sunny afternoon). Districts cycle through a list of
// hues by layout index. The module holds the current look, so every caller
// gets its colours; whoever switches the look also redraws what uses them.
export type Theme = "city" | "neon";

export const NEON = [
  "#00e5ff", // cyan
  "#ff2bd6", // magenta
  "#8dff2b", // lime
  "#ff8a1f", // orange
  "#7a5cff", // violet
  "#ffe52b", // yellow
  "#2bffb3", // mint
  "#ff3355", // red
  "#2b8cff", // blue
  "#ff7ad9", // pink
  "#b3ff5c", // chartreuse
  "#5ce1ff", // sky
];

/** District hues for daylight: paint, awnings and roofs rather than light. */
export const CITY = [
  "#d6483a", // brick red
  "#2f86d1", // blue
  "#e0a01f", // mustard
  "#35a468", // green
  "#8a5cc9", // violet
  "#e8742a", // orange
  "#17a39c", // teal
  "#d5508f", // rose
  "#7f9a2c", // olive
  "#4666d6", // indigo
  "#b5722f", // ochre
  "#3fb0d8", // sky
];

const HUES: Record<Theme, string[]> = { neon: NEON, city: CITY };
let theme: Theme = "neon";

export const paletteTheme = (): Theme => theme;

export const districtHue = (index: number): string => HUES[theme][index % HUES[theme].length];

export const SKY = {
  /** Haze colour: fog, horizon and far ocean all fade to this. */
  fog: "#0d0620",
  zenith: "#02030c",
  horizon: "#3a0f55",
};

/**
 * Colours of an inspected building's connections, shared by the beams, the
 * labels, the radar and the details panel: warm for what it uses, cool for
 * what uses it. Documentation, setup and loose links share a muted violet.
 */
export interface LinkColors {
  out: string;
  in: string;
  both: string;
  other: string;
}

const LINKS: Record<Theme, LinkColors> = {
  neon: { out: "#ff9445", in: "#3fe3ff", both: "#fff1d6", other: "#9b8cff" },
  // Deeper, so a beam holds against a bright sky and text against a light panel.
  city: { out: "#f26a00", in: "#008fdf", both: "#b40fd0", other: "#6f62c9" },
};

export const LINK_COLORS: LinkColors = { ...LINKS.neon };

/**
 * Colours of the marks a mission puts on buildings, shared by the city and
 * the mission card. "target", "hit" and "missed" buildings also go dark.
 */
export interface MarkColors {
  /** A building offered as an answer. */
  option: string;
  /** Tagged by the player as broken. */
  tagged: string;
  /** The deleted file of a blast radius mission. */
  target: string;
  /** Broken, and the player tagged it. */
  hit: string;
  /** Broken, and the player did not tag it. */
  missed: string;
  /** Tagged, but it does not break. */
  wrong: string;
  /** The answer of a solved riddle, or a file of a change the player found. */
  found: string;
  /** A file of a change the player did not tag. Unlike "missed", it stays lit. */
  skipped: string;
}

const MARKS: Record<Theme, MarkColors> = {
  neon: {
    option: "#c9a6ff",
    tagged: "#ffc233",
    target: "#ff3355",
    hit: "#49ff9a",
    missed: "#ff3355",
    wrong: "#ffc233",
    found: "#49ff9a",
    skipped: "#ff3355",
  },
  city: {
    option: "#8b3dff",
    tagged: "#f5a300",
    target: "#e0182d",
    hit: "#0fb257",
    missed: "#e0182d",
    wrong: "#f5a300",
    found: "#0fb257",
    skipped: "#e0182d",
  },
};

export const MARK_COLORS: MarkColors = { ...MARKS.neon };

/** Switches the look every colour of this module is taken from. */
export function setPaletteTheme(next: Theme): void {
  theme = next;
  Object.assign(LINK_COLORS, LINKS[next]);
  Object.assign(MARK_COLORS, MARKS[next]);
}
