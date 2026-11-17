// Uniforms and shader snippets shared by every world material, so fog and
// time stay in step across the city, the ground and the beacons.
import * as THREE from "three";
import { paletteTheme, SKY } from "./palette";

export const sharedUniforms = {
  uTime: { value: 0 },
  uFogColor: { value: new THREE.Color(SKY.fog) },
  /** Set per frame by the camera rig: thinner haze the higher the view. */
  uFogDensity: { value: 0.0005 },
  /** 1 in the sunny look, 0 in the neon one: how glowing overlays are drawn. */
  uDay: { value: 0 },
  // Daylight, set from the time of day (see day/sun.ts). All colours are linear light.
  /** Unit vector towards the sun. */
  uSunDir: { value: new THREE.Vector3(0.5, 0.5, 0.5).normalize() },
  /** Direct sunlight. */
  uSunColor: { value: new THREE.Color(1, 1, 1) },
  /** Light from the whole sky, as it falls on a surface facing up. */
  uAmbient: { value: new THREE.Color(0.4, 0.5, 0.6) },
  uSkyZenith: { value: new THREE.Color(0.1, 0.3, 0.6) },
  uSkyHorizon: { value: new THREE.Color(0.6, 0.7, 0.8) },
  /** Colour of the bright air around the sun. */
  uSunGlow: { value: new THREE.Color(1, 0.8, 0.5) },
  /** 0 by day, 1 at night: switches lamps and windows on. */
  uNight: { value: 0 },
  // The sun's shadows (see day/Shadows.tsx).
  uShadowMap: { value: null as THREE.Texture | null },
  uShadowMatrix: { value: new THREE.Matrix4() },
  uShadowTexel: { value: new THREE.Vector3(0, 0, 0) },
};

export const FOG_PARS = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  vec3 applyFog(vec3 color, vec3 worldPos) {
    float d = distance(cameraPosition, worldPos) * uFogDensity;
    // Clamped so one stray pixel can never flood the bloom pass.
    return mix(uFogColor, clamp(color, 0.0, 8.0), exp(-d * d));
  }
`;

/**
 * Beams, rings and other things made of light. At night they add their light
 * to what is behind them; against a bright sky that would not show, so by day
 * they are painted over it instead.
 */
export const overlayBlending = (): THREE.Blending => (paletteTheme() === "city" ? THREE.NormalBlending : THREE.AdditiveBlending);

/** GLSL: overlay(hue, strength) gives the fragment colour of such a thing, for either look. */
export const OVERLAY = /* glsl */ `
  uniform float uDay;
  vec4 overlay(vec3 hue, float strength) {
    return uDay > 0.5 ? vec4(hue * 1.45, clamp(strength, 0.0, 1.0) * 0.92) : vec4(hue * strength, 1.0);
  }
`;

export const HASH = /* glsl */ `
  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
`;

/**
 * Daylight for the sunny look: the colour of the sky in any direction (also
 * what glass and water mirror), haze that fades to the horizon's colour, and
 * the light on a surface. Needs HASH.
 */
export const DAY_PARS = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uAmbient;
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSunGlow;
  uniform float uNight;
  uniform float uFogDensity;
  uniform float uTime;

  /** The clear sky, without the sun's disc or clouds. */
  vec3 skyColor(vec3 dir) {
    float up = clamp(dir.y, 0.0, 1.0);
    vec3 color = mix(uSkyHorizon, uSkyZenith, pow(up, 0.42));
    float toSun = max(dot(dir, uSunDir), 0.0);
    // The air glows around the sun, most of all low over the horizon.
    color += uSunGlow * (0.16 * pow(toSun, 5.0) + 0.7 * pow(toSun, 48.0)) * (1.0 - 0.65 * up);
    return color;
  }

  /** Distance fades to the colour of the horizon behind it, so far things join the sky. */
  vec3 applyFog(vec3 color, vec3 worldPos) {
    vec3 ray = worldPos - cameraPosition;
    float d = length(ray) * uFogDensity * 0.3;
    vec3 haze = skyColor(normalize(vec3(ray.x, 0.0, ray.z) + vec3(0.0, 0.02, 0.0) * length(ray.xz)));
    return mix(haze, clamp(color, 0.0, 40.0), exp(-d * d));
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  float fbm(vec2 p) {
    float sum = 0.0;
    float gain = 0.5;
    for (int i = 0; i < 5; i++) {
      sum += gain * vnoise(p);
      p = p * 2.03 + vec2(17.3, 9.1);
      gain *= 0.5;
    }
    return sum;
  }

  /** Height of the cloud layer and the size of one unit of its noise, in metres. */
  const float CLOUD_HEIGHT = 1700.0;
  const float CLOUD_SCALE = 2400.0;

  /** 0..1: how much cloud is over a point of the cloud layer (in noise units). */
  float cloudCover(vec2 p) {
    p += vec2(uTime * 0.0042, uTime * 0.0017);
    float n = fbm(p) + 0.45 * fbm(p * 0.27 + 31.0) - 0.2;
    return smoothstep(0.57, 0.88, n);
  }

  /** 0..1: sunlight left on the ground under the clouds. */
  float cloudShade(vec3 worldPos) {
    vec2 p = (worldPos.xz + uSunDir.xz / max(uSunDir.y, 0.08) * CLOUD_HEIGHT) / CLOUD_SCALE;
    return 1.0 - 0.55 * cloudCover(p);
  }

  /**
   * Light on a matt surface: the sun (cut by "lit", 0 in shadow), the sky on
   * what faces up, and light bounced off the ground on what faces down.
   */
  vec3 dayLight(vec3 albedo, vec3 normal, float lit, float open) {
    float sun = max(dot(normal, uSunDir), 0.0) * lit;
    vec3 bounce = uSunColor * 0.16 * max(uSunDir.y, 0.0) + uAmbient * 0.3;
    vec3 sky = mix(bounce, uAmbient, 0.5 + 0.5 * normal.y);
    return albedo * (uSunColor * sun + sky * open);
  }
`;

/** Output stage: lets three apply tone mapping and colour space when needed. */
export const OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;
