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
