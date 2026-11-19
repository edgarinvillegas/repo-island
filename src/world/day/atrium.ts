// Shaders for the inside of a building in the sunny look: a hall under a
// glass roof, lit by the same sun as the city. The sun falls through the
// roof, so the floor carries the shadow of the roof's grid as well as the
// shadows of the walls and the pads (from the shadow picture). Lit the same
// at any hour: indoors the sky is held at afternoon (see DaySky.tsx).
import { DAY_PARS, HASH, OUTPUT } from "../shared";
import { SHADOW_PARS } from "./shadow";

/** Size of a pane of the glass roof, and of the main beams, in metres. */
export const ROOF_GRID = { pane: 3, beam: 6 };

/** GLSL shared by the hall's surfaces: the roof's grid, where its shadow falls, and light in corners. */
const ATRIUM_PARS = /* glsl */ `
  /** The hall's floor: min x, min z, max x, max z. */
  uniform vec4 uRect;
  /** Height of the glass roof. */
  uniform float uRoof;

  /** 1 on a bar of the roof's frame at a point of the roof plane, 0 on glass. */
  float roofFrame(vec2 p) {
    vec2 pane = abs(fract(p / ${ROOF_GRID.pane.toFixed(1)} - 0.5) - 0.5) * ${ROOF_GRID.pane.toFixed(1)};
    vec2 beam = abs(fract(p / ${ROOF_GRID.beam.toFixed(1)} - 0.5) - 0.5) * ${ROOF_GRID.beam.toFixed(1)};
    float thin = 1.0 - smoothstep(0.05, 0.09, min(pane.x, pane.y));
    float thick = 1.0 - smoothstep(0.16, 0.22, min(beam.x, beam.y));
    return max(thin, thick);
  }

  /** Sunlight let through the roof onto a point: the frame's bars cast thin shadows. */
  float throughRoof(vec3 p) {
    if (p.y >= uRoof - 0.01) return 1.0;
    vec2 at = p.xz + uSunDir.xz / max(uSunDir.y, 0.05) * (uRoof - p.y);
    // Softer the farther the bar is from where its shadow lands.
    float frame = roofFrame(at);
    return 1.0 - frame * mix(0.85, 0.55, smoothstep(0.0, 9.0, uRoof - p.y));
  }

  /** Sunlight bounced round a closed hall: warm, and reaching the shaded parts too. */
  vec3 bounce(vec3 albedo, float open) {
    return albedo * (uSunColor * 0.2 + vec3(0.04, 0.03, 0.01)) * open;
  }

  /** Distance from a point on the floor to the nearest wall. */
  float toWall(vec2 p) {
    return min(min(p.x - uRect.x, uRect.z - p.x), min(p.y - uRect.y, uRect.w - p.y));
  }
`;

export const atriumVertex = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  void main() {
    vNormal = normalize(mat3(modelMatrix) * normal);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/** Floor and walls of the hall. */
export const atriumHallFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uGlow;
  varying vec3 vWorld;
  varying vec3 vNormal;
  ${HASH}
  ${DAY_PARS}
  ${SHADOW_PARS}
  ${ATRIUM_PARS}

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vWorld - cameraPosition);
    float lit = sunShadow(vWorld, N) * throughRoof(vWorld) * cloudShade(vWorld);
    vec3 color;

    if (N.y > 0.5) {
      // Polished stone in big slabs, with faint veins.
      vec2 p = vWorld.xz;
      vec2 slab = abs(fract(p / 1.6 - 0.5) - 0.5) * 1.6;
      float joint = 1.0 - smoothstep(0.004, 0.012 + fwidth(p.x) * 0.6, min(slab.x, slab.y));
      vec2 id = floor(p / 1.6);
      float vein = smoothstep(0.47, 0.5, abs(fbm(p * 0.35 + id * 3.1) - 0.5) * 0.5 + 0.25);
      vec3 stone = mix(vec3(0.84, 0.79, 0.71), vec3(0.76, 0.71, 0.63), hash21(id)) * (0.96 + 0.08 * vnoise(p * 1.3));
      stone = mix(stone, vec3(0.55, 0.53, 0.5), vein * 0.35);
      stone *= 1.0 - 0.3 * joint;
      // Less sky reaches the floor along the walls.
      float wall = toWall(p);
      float open = mix(0.55, 1.0, smoothstep(0.0, 2.2, wall));
      color = dayLight(stone, N, lit, open) + bounce(stone, open);
      // A polished floor mirrors the roof: glass and its frame, softly.
      vec3 r = reflect(V, N);
      vec2 hit = p + r.xz / max(r.y, 0.05) * (uRoof - vWorld.y);
      vec3 above = mix(skyColor(normalize(r)) * 0.9, vec3(0.2, 0.21, 0.23) * (uAmbient + uSunColor * 0.2), roofFrame(hit) * 0.9);
      float fresnel = 0.02 + 0.3 * pow(1.0 - max(dot(-V, N), 0.0), 5.0);
      color = mix(color, above, fresnel * (1.0 - joint));
      // The sun's patch on polished stone glints.
      color += uSunColor * pow(max(dot(r, uSunDir), 0.0), 160.0) * 1.6 * lit;
    } else if (N.y < -0.5) {
      color = vec3(0.25) * uAmbient;
    } else {
      // Plaster walls with pilasters, a skirting board, a band of the district's
      // colour, and tall windows on the long sides.
      bool sideWall = abs(N.x) > 0.5;
      float u = sideWall ? vWorld.z : vWorld.x;
      float y = vWorld.y;
      vec3 plaster = vec3(0.9, 0.88, 0.84) * (0.97 + 0.05 * vnoise(vec2(u, y) * 2.0));
      float bay = 4.8;
      float f = fract(u / bay);
      float pilaster = 1.0 - smoothstep(0.06, 0.075, min(f, 1.0 - f));
      vec3 albedo = mix(plaster, plaster * 0.93, pilaster);
      float skirting = 1.0 - smoothstep(0.24, 0.26, y);
      albedo = mix(albedo, vec3(0.32, 0.24, 0.18), skirting);
      float band = (smoothstep(1.02, 1.04, y) - smoothstep(1.18, 1.2, y));
      albedo = mix(albedo, mix(uColor, vec3(0.8), 0.25), band);
      float cornice = smoothstep(uRoof - 0.45, uRoof - 0.42, y);
      albedo = mix(albedo, vec3(0.95, 0.94, 0.9), cornice);
      // Corners and the foot of a wall get less sky.
      float corner = sideWall ? min(vWorld.z - uRect.y, uRect.w - vWorld.z) : min(vWorld.x - uRect.x, uRect.z - vWorld.x);
      float open = mix(0.5, 1.0, smoothstep(0.0, 1.5, corner)) * mix(0.62, 1.0, smoothstep(0.0, 1.6, y));
      color = dayLight(albedo, N, lit, open) + bounce(albedo, open);
      // Windows between the pilasters on the side walls: frosted glass bright with daylight.
      if (sideWall) {
        float wx = smoothstep(0.2, 0.22, f) * (1.0 - smoothstep(0.78, 0.8, f));
        float wy = smoothstep(1.6, 1.64, y) * (1.0 - smoothstep(uRoof - 1.3, uRoof - 1.26, y));
        float mullion = 1.0 - smoothstep(0.008, 0.014, abs(f - 0.5));
        float transom = smoothstep(0.475, 0.49, abs(fract((y - 1.6) / 1.9) - 0.5));
        float bars = max(mullion, transom);
        vec3 outside = skyColor(normalize(vec3(-N.x, 0.25, 0.0))) * 1.15 + uSunColor * 0.12;
        vec3 window = mix(outside, vec3(0.18, 0.19, 0.2) * (uAmbient + 0.2), bars);
        color = mix(color, window, wx * wy);
      }
    }
    gl_FragColor = vec4(color, 1.0);
    ${OUTPUT}
  }
`;

/** A pad: a plinth of dark wood with a pale stone top, inlaid with its colour. */
export const atriumPadFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uLevel;
  uniform float uExported;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec2 vSize;
  ${HASH}
  ${DAY_PARS}
  ${SHADOW_PARS}
  ${ATRIUM_PARS}

  void main() {
    vec3 N = normalize(vNormal);
    float lit = sunShadow(vWorld, N) * throughRoof(vWorld) * cloudShade(vWorld);
    float strong = clamp(uLevel, 0.0, 1.0);
    vec3 albedo;
    float open = 1.0;
    if (N.y > 0.5) {
      vec2 edge = min(vUv, 1.0 - vUv) * vSize;
      float d = min(edge.x, edge.y);
      float aa = fwidth(d) + 0.004;
      // A brass-edged inlay of the pad's colour round a pale terrazzo top.
      float lip = 1.0 - smoothstep(0.05 - aa, 0.05 + aa, d);
      float inlay = (1.0 - smoothstep(0.2 - aa, 0.2 + aa, d)) * (1.0 - lip);
      float speck = hash21(floor(vWorld.xz * 40.0));
      vec3 top = vec3(0.86, 0.85, 0.82) * (0.95 + 0.08 * speck);
      top = mix(top, mix(top, uColor, 0.18), strong);
      albedo = mix(top, uColor * (0.75 + 0.3 * strong), inlay);
      albedo = mix(albedo, vec3(0.62, 0.5, 0.28), lip);
      // Exported: a white marble strip along the door side, inside the inlay.
      float door = (1.0 - vUv.y) * vSize.y;
      float bar = uExported * step(0.24, door) * step(door, 0.42) * step(0.24, edge.x);
      albedo = mix(albedo, vec3(0.97, 0.97, 0.95), bar);
    } else {
      // Walnut sides with the grain running along them.
      float along = abs(N.x) > 0.5 ? vWorld.z : vWorld.x;
      float grain = vnoise(vec2(along * 1.5, vWorld.y * 40.0)) * 0.6 + vnoise(vec2(along * 6.0, vWorld.y * 90.0)) * 0.4;
      albedo = vec3(0.3, 0.19, 0.11) * (0.8 + 0.4 * grain);
      open = 0.75;
    }
    vec3 color = dayLight(albedo, N, lit, open) + bounce(albedo, open);
    // Past full strength a pad shines: the one stood on, the gold of a lesson, the links.
    color += uColor * max(uLevel - 1.0, 0.0) * 0.9 * step(0.5, N.y);
    gl_FragColor = vec4(color, 1.0);
    ${OUTPUT}
  }
`;

/** The glass roof seen from inside: sky through glass, and the frame. Gone when the camera is above it. */
export const atriumRoofFragment = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  ${HASH}
  ${DAY_PARS}
  ${ATRIUM_PARS}

  void main() {
    if (cameraPosition.y > uRoof - 0.05) discard;
    vec3 V = normalize(vWorld - cameraPosition);
    float frame = roofFrame(vWorld.xz);
    vec3 glass = skyColor(V) * 0.92 + vec3(0.02, 0.03, 0.03);
    // The sun seen through the glass.
    glass += uSunColor * 6.0 * smoothstep(0.9996, 0.9999, dot(V, uSunDir));
    vec3 steel = vec3(0.22, 0.23, 0.25) * (uAmbient * 0.9 + uSunColor * 0.12);
    gl_FragColor = vec4(mix(glass, steel, frame), 1.0);
    ${OUTPUT}
  }
`;
