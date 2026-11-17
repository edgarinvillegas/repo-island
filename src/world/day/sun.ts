// The sun and the sky for a time of day. Pure: hours in, light out. Colours
// are linear light, in the units the shaders use (a sunlit white wall comes
// out a little above 1).

export type Rgb = [number, number, number];

export interface SunState {
  /** Unit vector towards the sun (or the moon at night). */
  dir: [number, number, number];
  /** Direct light. */
  sun: Rgb;
  /** Light from the whole sky on a surface facing up. */
  ambient: Rgb;
  zenith: Rgb;
  horizon: Rgb;
  /** The bright air around the sun. */
  glow: Rgb;
  /** 0 by day, 1 at night. */
  night: number;
}

interface Key {
  hour: number;
  /** Height of the light above the horizon, in degrees. */
  elevation: number;
  sun: Rgb;
  ambient: Rgb;
  zenith: Rgb;
  horizon: Rgb;
  glow: Rgb;
  night: number;
}

/** The named times offered in the settings, as hours. */
export const TIMES = {
  morning: 8.5,
  midday: 12.5,
  afternoon: 16.5,
  sunset: 19,
  night: 23,
} as const;

export type TimeOfDay = keyof typeof TIMES;

const KEYS: Key[] = [
  { hour: 0, elevation: 38, sun: [0.1, 0.14, 0.24], ambient: [0.035, 0.05, 0.1], zenith: [0.004, 0.008, 0.026], horizon: [0.03, 0.045, 0.1], glow: [0.05, 0.07, 0.12], night: 1 },
  { hour: 5, elevation: 20, sun: [0.1, 0.14, 0.24], ambient: [0.035, 0.05, 0.1], zenith: [0.004, 0.008, 0.026], horizon: [0.03, 0.045, 0.1], glow: [0.05, 0.07, 0.12], night: 1 },
  { hour: 6.5, elevation: 3, sun: [1.2, 0.5, 0.2], ambient: [0.2, 0.22, 0.34], zenith: [0.06, 0.13, 0.36], horizon: [0.7, 0.45, 0.3], glow: [1.3, 0.55, 0.2], night: 0.5 },
  { hour: 8.5, elevation: 24, sun: [1.4, 1.16, 0.9], ambient: [0.33, 0.43, 0.6], zenith: [0.09, 0.26, 0.62], horizon: [0.6, 0.74, 0.88], glow: [0.9, 0.75, 0.5], night: 0 },
  { hour: 12.5, elevation: 62, sun: [1.5, 1.42, 1.3], ambient: [0.36, 0.48, 0.68], zenith: [0.07, 0.24, 0.66], horizon: [0.56, 0.74, 0.92], glow: [0.7, 0.7, 0.65], night: 0 },
  { hour: 16.5, elevation: 27, sun: [1.5, 1.2, 0.86], ambient: [0.34, 0.43, 0.6], zenith: [0.085, 0.25, 0.6], horizon: [0.66, 0.75, 0.84], glow: [1.0, 0.76, 0.46], night: 0 },
  { hour: 19, elevation: 5, sun: [1.35, 0.62, 0.26], ambient: [0.26, 0.26, 0.38], zenith: [0.07, 0.14, 0.4], horizon: [0.85, 0.5, 0.3], glow: [1.5, 0.6, 0.22], night: 0.25 },
  { hour: 20.5, elevation: 12, sun: [0.1, 0.14, 0.24], ambient: [0.05, 0.065, 0.13], zenith: [0.01, 0.018, 0.06], horizon: [0.12, 0.1, 0.16], glow: [0.1, 0.09, 0.12], night: 1 },
  { hour: 24, elevation: 38, sun: [0.1, 0.14, 0.24], ambient: [0.035, 0.05, 0.1], zenith: [0.004, 0.008, 0.026], horizon: [0.03, 0.045, 0.1], glow: [0.05, 0.07, 0.12], night: 1 },
];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** The light at an hour of the day (0 to 24, wrapping). */
export function sunAt(hour: number): SunState {
  const h = ((hour % 24) + 24) % 24;
  let i = KEYS.findIndex((key) => key.hour > h) - 1;
  if (i < 0) i = KEYS.length - 2;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const linear = (h - a.hour) / (b.hour - a.hour);
  const t = linear * linear * (3 - 2 * linear);
  const elevation = (mix(a.elevation, b.elevation, t) * Math.PI) / 180;
  // The light swings round the city through the day, and never lines up with
  // the streets for long: both sides of a corner are lit differently.
  const azimuth = ((38 + (h - 12) * 15) * Math.PI) / 180;
  return {
    dir: [Math.cos(elevation) * Math.sin(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.cos(azimuth)],
    sun: mixRgb(a.sun, b.sun, t),
    ambient: mixRgb(a.ambient, b.ambient, t),
    zenith: mixRgb(a.zenith, b.zenith, t),
    horizon: mixRgb(a.horizon, b.horizon, t),
    glow: mixRgb(a.glow, b.glow, t),
    night: mix(a.night, b.night, t),
  };
}
