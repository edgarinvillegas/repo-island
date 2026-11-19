// What furnishes the sunny hall: where its plants and benches stand, and the
// shaders of the code screens on the pads, the inlaid call paths and the
// doorways to other files. Placement is pure; nothing here is solid.
import type { InteriorPlan } from "../interiorPlan";
import { INTERIOR } from "../interiorPlan";
import { DAY_PARS, HASH, OUTPUT } from "../shared";

export interface Furnishing {
  x: number;
  z: number;
  /** Angle about the vertical: a bench faces into the hall. */
  turn: number;
  kind: "plant" | "bench";
}

/** Bay of the wall's pilasters (same as in atrium.ts): furniture stands between them. */
const BAY = 4.8;

/**
 * Plants and benches along the long walls, one per bay, alternating, kept
 * clear of the pads, the door end and the portals.
 */
export function furnishHall(plan: InteriorPlan): Furnishing[] {
  const r = plan.rect;
  const out: Furnishing[] = [];
  const clear = (x: number, z: number, margin: number) =>
    !plan.pads.some((p) => Math.abs(x - p.x) < p.w / 2 + margin && Math.abs(z - p.z) < p.d / 2 + margin);
  const from = r.z + INTERIOR.filePadAt - 2;
  const to = r.z + r.d - INTERIOR.tail;
  for (const side of [-1, 1] as const) {
    const x = side < 0 ? r.x + 0.9 : r.x + r.w - 0.9;
    let n = 0;
    for (let z = Math.ceil(r.z / BAY) * BAY + BAY / 2; z < to; z += BAY) {
      if (z < from) continue;
      if (!clear(x, z, 0.8)) continue;
      const kind = (n + (side > 0 ? 1 : 0)) % 2 === 0 ? "plant" : "bench";
      out.push({ x, z, turn: side < 0 ? Math.PI / 2 : -Math.PI / 2, kind });
      n++;
    }
  }
  return out;
}

/** A screen on a stand: lines of code in the pad's colour, scrolling slowly. */
export const screenFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uLevel;
  uniform float uTime;
  uniform float uSeed;
  varying vec2 vUv;

  float h(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 uv = vUv;
    // A bezel round the glass.
    float bezel = step(uv.x, 0.04) + step(0.96, uv.x) + step(uv.y, 0.06) + step(0.94, uv.y);
    float rows = 11.0;
    float y = uv.y * rows + uTime * 0.25 + uSeed * 37.0;
    float row = floor(y);
    float indent = floor(h(vec2(row, uSeed)) * 4.0) * 0.06;
    float len = 0.25 + 0.6 * h(vec2(row, uSeed + 3.0));
    float x = (uv.x - 0.08 - indent) / 0.84;
    float on = step(0.0, x) * step(x, len) * step(0.25, fract(y)) * step(fract(y), 0.75) * step(0.15, h(vec2(row, uSeed + 9.0)));
    // Words: gaps along a line.
    on *= step(0.18, fract(x * 7.0 + h(vec2(row, 5.0))));
    vec3 glass = vec3(0.05, 0.06, 0.08);
    vec3 ink = mix(vec3(0.75, 0.85, 0.95), uColor, 0.6) * (0.8 + 0.6 * clamp(uLevel - 0.5, 0.0, 1.5));
    vec3 color = mix(glass + ink * on, vec3(0.12, 0.12, 0.13), clamp(bezel, 0.0, 1.0));
    gl_FragColor = vec4(color, 1.0);
    ${OUTPUT}
  }
`;

/** A call as an inlay in the floor: a strip of colour between brass lines, chevrons running to the callee. */
export const inlayFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uLevel;
  varying float vAlong;
  varying vec2 vUv;

  void main() {
    float across = abs(vUv.y - 0.5) * 2.0;
    float brass = smoothstep(0.72, 0.78, across);
    float chevron = step(0.55, fract((vAlong - across * 0.35) / 0.9 - uTime * 0.9));
    vec3 inlay = uColor * mix(0.65, 1.0, chevron) * (0.75 + 0.35 * clamp(uLevel, 0.0, 1.5));
    vec3 color = mix(inlay, vec3(0.72, 0.58, 0.3), brass);
    float alpha = clamp(0.35 + 0.5 * uLevel, 0.2, 1.0);
    gl_FragColor = vec4(color, alpha);
    ${OUTPUT}
  }
`;

/** The view through a doorway: daylight outside a pair of glass doors. Unlit. */
export const doorwayFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uLit;
  varying vec2 vUv;
  ${HASH}
  ${DAY_PARS}

  void main() {
    vec2 uv = vUv;
    // Outside: sky over a pale street, seen through the glass.
    vec3 sky = mix(uSkyHorizon * 1.1, uSkyZenith * 1.6 + 0.1, smoothstep(0.35, 1.0, uv.y));
    vec3 street = vec3(0.7, 0.68, 0.64) * (uSunColor * 0.45 + uAmbient * 0.6);
    vec3 view = mix(street, sky, smoothstep(0.24, 0.27, uv.y));
    // The two leaves of the door: frames, a handle each.
    float leaf = abs(fract(uv.x * 2.0) - 0.5);
    float frame = step(0.44, leaf) + step(uv.y, 0.03) + step(0.97, uv.y);
    float handle = step(abs(uv.y - 0.45), 0.08) * step(abs(abs(uv.x - 0.5) - 0.06), 0.012);
    vec3 glass = mix(view, uColor, 0.12 + 0.35 * uLit);
    vec3 color = mix(glass, vec3(0.16, 0.17, 0.19), clamp(frame + handle, 0.0, 1.0));
    gl_FragColor = vec4(color * (1.0 + 0.4 * uLit), 1.0);
    ${OUTPUT}
  }
`;
