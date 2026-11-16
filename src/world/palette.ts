// Neon district colours. Districts cycle through the list by layout index.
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

export const neonColor = (index: number): string => NEON[index % NEON.length];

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
export const LINK_COLORS = {
  out: "#ff9445",
  in: "#3fe3ff",
  both: "#fff1d6",
  other: "#9b8cff",
} as const;

/**
 * Colours of the marks a mission puts on buildings, shared by the city and
 * the mission card. "target", "hit" and "missed" buildings also go dark.
 */
export const MARK_COLORS = {
  /** A building offered as an answer. */
  option: "#c9a6ff",
  /** Tagged by the player as broken. */
  tagged: "#ffc233",
  /** The deleted file of a blast radius mission. */
  target: "#ff3355",
  /** Broken, and the player tagged it. */
  hit: "#49ff9a",
  /** Broken, and the player did not tag it. */
  missed: "#ff3355",
  /** Tagged, but it does not break. */
  wrong: "#ffc233",
  /** The answer of a solved riddle, or a file of a change the player found. */
  found: "#49ff9a",
  /** A file of a change the player did not tag. Unlike "missed", it stays lit. */
  skipped: "#ff3355",
} as const;
