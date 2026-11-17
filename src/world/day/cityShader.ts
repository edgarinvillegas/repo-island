// The buildings of the sunny look. Same boxes and the same per-building
// values as the neon shader in City.tsx; only the surface differs. A building
// never seen is a pale model, a seen one gets grey walls and glass, and an
// understood one is painted from the street up in its real materials and its
// district's colour.
import { DAY_PARS, HASH, OUTPUT } from "../shared";
import { SHADOW_PARS } from "./shadow";

export const dayFragmentShader = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vLocal;
  varying vec3 vSize;
  varying vec3 vColor;
  varying vec4 vInfo;
  varying float vSelected;
  varying float vHovered;
  varying float vLitAge;
  varying float vSeen;
  varying vec4 vPing;
  varying float vLinked;
  varying float vRole;
  varying vec4 vMark;
  /** 0..1: how far the buildings not connected to the inspected one step back. */
  uniform float uDim;
  ${HASH}
  ${DAY_PARS}
  ${SHADOW_PARS}

  float luma(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }

  /** 1 inside the rectangle lo..hi of a cell, with edges "aa" wide. */
  float box(vec2 f, vec2 lo, vec2 hi, vec2 aa) {
    vec2 a = smoothstep(lo - aa, lo + aa, f) * (1.0 - smoothstep(hi - aa, hi + aa, f));
    return a.x * a.y;
  }

  /** What a window mirrors: the sky with its clouds, the buildings across the street, the street. */
  vec3 mirrored(vec3 r) {
    vec3 sky = skyColor(normalize(vec3(r.x, max(r.y, 0.0), r.z)));
    // Clouds, coarser than the real ones: a mirror this small shows no more.
    vec2 p = (cameraPosition.xz + r.xz / max(r.y, 0.06) * CLOUD_HEIGHT) / CLOUD_SCALE + vec2(uTime * 0.0042, uTime * 0.0017);
    float cover = smoothstep(0.57, 0.88, vnoise(p) * 0.55 + vnoise(p * 2.03 + 17.3) * 0.3 + vnoise(p * 4.1 + 5.0) * 0.15 + 0.45 * vnoise(p * 0.27 + 31.0) - 0.2);
    sky = mix(sky, uSunColor * 0.7 + uAmbient * 0.6, cover * 0.85 * smoothstep(0.0, 0.15, r.y));
    // A skyline of other buildings, lower or higher by direction.
    float turn = atan(r.z, r.x);
    float block = hash21(vec2(floor(turn * 7.0), 3.0));
    float tower = 0.03 + 0.42 * block * hash21(vec2(floor(turn * 19.0), 7.0));
    vec3 facade = (uSunColor * 0.4 * step(0.5, block) + uAmbient * 0.75) * vec3(0.5, 0.48, 0.46) * (0.6 + 0.7 * hash21(vec2(floor(turn * 19.0), 11.0)));
    vec3 street = (uSunColor * 0.22 + uAmbient * 0.5) * vec3(0.3, 0.3, 0.32);
    vec3 above = mix(facade, sky, smoothstep(tower - 0.012, tower + 0.012, r.y));
    return mix(street, above, smoothstep(-0.05, 0.0, r.y));
  }

  void main() {
    float seed = vInfo.x;
    float landmark = min(vInfo.z, 1.0);
    bool spire = vInfo.z > 1.5;
    vec3 N = vNormal;
    vec3 V = normalize(vWorld - cameraPosition);
    vec3 hue = vColor;

    // The paint climbs from the street when the building is understood.
    float sweep = vLitAge * 70.0 - vWorld.y;
    float paint = max(clamp(sweep / 10.0, 0.0, 1.0), landmark);
    float front = exp(-abs(sweep) / 2.5) * step(0.0, vLitAge) * step(vLitAge, 8.0);
    // Windows, frames and ledges: there once the building was seen.
    float detail = max(vSeen, paint);

    float sunlit = sunShadow(vWorld, N) * cloudShade(vWorld);
    vec3 clay = vec3(0.7, 0.7, 0.71);
    vec3 albedo = clay;
    /** How much of this pixel is glass, and what the glass is like. */
    float glass = 0.0;
    vec3 glassTint = vec3(1.0);
    float blinds = 0.0;
    /** How much of a mirror the glass is, seen straight on. */
    float mirror = 0.4;
    vec2 paneId = vec2(0.0);
    /** Sky a surface sees: less in corners and at the foot of a wall. */
    float open = 1.0;
    vec3 glow = vec3(0.0);
    /** 1 on the outline of the building: roof edge and the band under it. */
    float outline = 0.0;
    float roofFill = 0.0;

    if (spire) {
      // Landmark mast: red and white bands, with a blinking light at the tip.
      float band = step(0.5, fract(vLocal.y / 3.0));
      albedo = mix(vec3(0.9), vec3(0.8, 0.12, 0.08), band);
      float tip = smoothstep(vSize.y - 2.2, vSize.y - 1.8, vLocal.y);
      float blink = step(0.5, fract(uTime * 0.7 + seed));
      glow = vec3(3.5, 0.3, 0.2) * tip * (0.3 + blink);
    } else if (N.y > 0.5) {
      // Roof: a parapet round a flat deck. An understood roof is painted in
      // the district's colour, so the map tells the three states apart.
      vec2 halfSize = vSize.xz * 0.5;
      float edge = min(halfSize.x - abs(vLocal.x), halfSize.y - abs(vLocal.z));
      float aa = fwidth(edge);
      float rimWidth = 0.6 + landmark * 0.5;
      float rim = 1.0 - smoothstep(rimWidth, rimWidth + aa * 1.5 + 0.05, edge);
      float grain = mix(vnoise(vWorld.xz * 5.0), 0.5, smoothstep(0.15, 0.6, fwidth(vWorld.x) * 2.5));
      vec2 tile = abs(fract(vWorld.xz / 5.0) - 0.5);
      float joint = (1.0 - smoothstep(0.0, 0.03 + fwidth(vWorld.x) * 0.4, 0.5 - max(tile.x, tile.y))) * (1.0 - smoothstep(0.1, 0.5, fwidth(vWorld.x)));
      vec3 deck = vec3(0.5, 0.5, 0.49) * (0.9 + 0.2 * grain);
      vec3 painted = mix(hue, vec3(luma(hue)), 0.08) * (0.8 + 0.35 * vInfo.w) * (0.94 + 0.12 * grain);
      vec3 full = mix(painted, painted * 0.8, joint);
      vec3 parapet = mix(vec3(0.86, 0.85, 0.82), vec3(1.0, 0.78, 0.3), landmark);
      vec3 seenRoof = mix(deck * (1.0 - 0.15 * joint), vec3(0.78), rim);
      albedo = mix(mix(clay * (1.0 - 0.12 * rim), seenRoof, detail), mix(full, parapet, rim), paint);
      // The deck sits a little below the parapet: its inner edge is in shade.
      open = 1.0 - 0.3 * (1.0 - smoothstep(rimWidth, rimWidth + 1.4, edge)) * (1.0 - rim);
      outline = rim;
      roofFill = 1.0;
    } else if (N.y < -0.5) {
      albedo = vec3(0.2);
      open = 0.4;
    } else {
      bool alongZ = abs(N.x) > 0.5;
      float u = alongZ ? vLocal.z : vLocal.x;
      float width = alongZ ? vSize.z : vSize.x;
      float y = vWorld.y;
      // Wall style by role: 1 test, 2 docs, 3 config, 4 api, 5 ui, 6 data, 7 infra, 8 entry.
      bool isTest = abs(vRole - 1.0) < 0.5;
      bool isDocs = abs(vRole - 2.0) < 0.5;
      bool isConfig = abs(vRole - 3.0) < 0.5;
      bool isApi = abs(vRole - 4.0) < 0.5;
      bool isUi = abs(vRole - 5.0) < 0.5;
      bool isData = abs(vRole - 6.0) < 0.5;
      bool isInfra = abs(vRole - 7.0) < 0.5;
      bool isEntry = abs(vRole - 8.0) < 0.5;
      bool curtain = isUi || isEntry;

      float face = alongZ ? 17.0 : 53.0;
      float pick = hash21(vec2(seed * 91.0, 3.0));
      float paneWidth = curtain ? 2.6 : isApi ? 1.7 : isDocs ? 4.6 : 3.0;
      float floorHeight = curtain ? 3.8 : isDocs ? 4.8 : 3.4;
      float columns = max(1.0, floor(width / paneWidth));
      vec2 grid = vec2((u / width + 0.5) * columns, y / floorHeight);
      vec2 cell = floor(grid);
      vec2 f = fract(grid);
      vec2 aa = fwidth(grid) * 0.75 + 0.004;
      float lod = max(fwidth(grid.x), fwidth(grid.y));
      // Past this the windows are smaller than a pixel and become an average.
      float blur = smoothstep(0.35, 1.1, lod);

      // The opening of a window in its cell, per role.
      vec2 lo = vec2(0.2, 0.3);
      vec2 hi = vec2(0.8, 0.84);
      if (curtain) { lo = vec2(0.035, 0.05); hi = vec2(0.965, 0.95); }
      else if (isApi) { lo = vec2(0.34, 0.2); hi = vec2(0.66, 0.86); }
      else if (isDocs) { lo = vec2(0.2, 0.16); hi = vec2(0.8, 0.9); }
      else if (isConfig) { lo = vec2(0.2, 0.62); hi = vec2(0.8, 0.8); }
      else if (isInfra) { lo = vec2(0.12, 0.5); hi = vec2(0.88, 0.86); }
      float share = (hi.x - lo.x) * (hi.y - lo.y);
      float pane = isData ? 0.0 : mix(box(f, lo, hi, aa), share, blur);
      float frame = isData ? 0.0 : (box(f, lo - 0.035, hi + 0.035, aa) - box(f, lo, hi, aa)) * (1.0 - blur);
      // A bunker has a slit only here and there.
      if (isConfig) { float has = step(0.6, hash21(cell + face)); pane *= has; frame *= has; }

      // The wall itself.
      vec3 wall;
      float stain = vnoise(vec2(u * 0.16 + seed * 50.0, y * 0.06)) * 0.6 + vnoise(vec2(u * 1.4 + seed * 9.0, y * 0.045)) * 0.4;
      if (isData) {
        // Steel tanks: plates, hoops and a sheen.
        wall = vec3(0.7, 0.73, 0.76);
        float hoop = smoothstep(0.1, 0.0, abs(fract(y / 4.5) - 0.5));
        float seam = smoothstep(0.03, 0.0, abs(fract(u / 2.4) - 0.5)) * (1.0 - blur);
        wall = mix(wall, mix(hue, vec3(0.45), 0.25), hoop * 0.9);
        wall *= 1.0 - 0.25 * seam;
      } else if (isDocs) {
        // Sandstone with pilasters between the tall windows.
        wall = vec3(0.82, 0.72, 0.53);
        float pilaster = smoothstep(0.16, 0.1, abs(f.x - 0.0)) + smoothstep(0.84, 0.9, f.x);
        wall *= 1.0 + 0.12 * pilaster * (1.0 - blur);
      } else if (isConfig) {
        wall = vec3(0.5, 0.5, 0.49);
      } else if (isInfra) {
        wall = vec3(0.6, 0.32, 0.24);
      } else if (isApi) {
        wall = vec3(0.78, 0.74, 0.66);
      } else if (curtain) {
        // Mullions of a glass front.
        wall = mix(vec3(0.3, 0.32, 0.35), vec3(0.85), step(0.5, pick));
      } else if (pick < 0.3) {
        wall = vec3(0.7, 0.69, 0.66);
      } else if (pick < 0.55) {
        wall = vec3(0.58, 0.3, 0.22);
      } else if (pick < 0.8) {
        wall = vec3(0.8, 0.75, 0.65);
      } else {
        wall = mix(vec3(0.87, 0.86, 0.83), hue, 0.22);
      }
      bool brick = isInfra || (!isData && !isDocs && !isConfig && !isApi && !curtain && pick >= 0.3 && pick < 0.55);
      if (brick) {
        vec2 b = vec2(u / 0.7 + 0.5 * mod(floor(y / 0.3), 2.0), y / 0.3);
        vec2 bf = abs(fract(b) - 0.5);
        float fine = 1.0 - smoothstep(0.2, 0.7, max(fwidth(b.x), fwidth(b.y)));
        float mortar = smoothstep(0.42, 0.5, max(bf.x * 0.5 + 0.25, bf.y)) * fine;
        wall *= 1.0 + (hash21(floor(b)) - 0.5) * 0.22 * fine;
        wall = mix(wall, vec3(0.72, 0.68, 0.62), mortar * 0.8);
      }
      wall *= 0.86 + 0.24 * stain;
      // Floor slabs show as a thin ledge, and panels as a joint.
      float ledge = (1.0 - smoothstep(0.0, 0.05 + aa.y, f.y)) * (1.0 - blur);
      if (!isData && !curtain) wall *= 1.0 + 0.14 * ledge - 0.1 * (1.0 - smoothstep(0.05, 0.1 + aa.y, f.y)) * (1.0 - ledge) * (1.0 - blur);
      // A spandrel in the district's colour under the windows of rendered walls.
      if (!brick && !isData && !isDocs && !isConfig && !isApi && !curtain && pick >= 0.8) {
        wall = mix(wall, mix(hue, vec3(1.0), 0.15), box(f, vec2(lo.x, 0.06), vec2(hi.x, 0.24), aa) * (1.0 - blur) * 0.9);
      }
      wall = mix(wall, wall * 0.55, frame * (curtain ? 0.0 : 1.0));

      // Role marks, painted.
      float fineMarks = 1.0 - smoothstep(0.2, 0.9, fwidth(u) + fwidth(y));
      if (isConfig || isInfra) {
        float stripe = step(0.5, fract((u + y) / 0.9));
        wall = mix(wall, mix(vec3(0.9, 0.68, 0.1), vec3(0.14), stripe), (1.0 - smoothstep(0.85, 0.9, y)) * fineMarks);
      }
      if (isTest) {
        // Scaffolding: tubes crossing the front.
        float brace = min(abs(fract((u + y) / 6.0) - 0.5), abs(fract((u - y) / 6.0) - 0.5));
        float tube = smoothstep(0.03 + fwidth((u + y) / 6.0), 0.012, brace) * fineMarks;
        float rail = smoothstep(0.06, 0.02, abs(fract(y / 3.4) - 0.5)) * fineMarks;
        wall = mix(wall, mix(hue, vec3(0.9, 0.9, 0.92), 0.35), max(tube, rail * 0.8));
        pane *= 1.0 - max(tube, rail);
      }
      if (isEntry) wall = mix(wall, hue, smoothstep(0.09, 0.05, abs(u / width)));

      // The band under the roof edge: the district's colour, gold on a landmark.
      float cornice = smoothstep(vSize.y - 1.3, vSize.y - 1.2, vLocal.y);
      vec3 corniceColor = mix(mix(hue, vec3(1.0), 0.1), vec3(1.0, 0.78, 0.3), landmark * 0.7);
      wall = mix(wall, corniceColor, cornice);
      pane *= 1.0 - cornice;

      // The ground floor: shop fronts under an awning in the district's colour.
      float ground = (1.0 - smoothstep(4.3, 4.35, y)) * step(vWorld.y - vLocal.y, 0.5);
      if (ground > 0.0 && !isData && !isConfig && !isInfra) {
        float bays = max(1.0, floor(width / 4.2));
        vec2 g = vec2((u / width + 0.5) * bays, y / 4.3);
        vec2 gf = fract(g);
        vec2 gaa = fwidth(g) * 0.75 + 0.004;
        float gblur = smoothstep(0.35, 1.1, max(fwidth(g.x), fwidth(g.y)));
        float front = mix(box(gf, vec2(0.07, 0.1), vec2(0.93, 0.74), gaa), 0.55, gblur);
        float awning = box(gf, vec2(0.02, 0.78), vec2(0.98, 0.95), gaa) * (1.0 - gblur);
        float door = step(0.5, hash21(vec2(floor(g.x), seed * 7.0 + face))) * box(gf, vec2(0.36, 0.0), vec2(0.64, 0.72), gaa) * (1.0 - gblur);
        float stripes = 0.85 + 0.15 * step(0.5, fract(gf.x * 9.0));
        wall = mix(wall, mix(wall * 0.75, mix(hue, vec3(1.0), 0.1) * stripes, awning), ground);
        pane = mix(pane, front * (1.0 - door), ground);
        wall = mix(wall, vec3(0.16, 0.14, 0.12), door * ground);
        cell = mix(cell, vec2(floor(g.x), -3.0), ground);
      }

      // Unseen: no windows, only a hint of where they go. Seen: grey. Understood: the real thing.
      vec3 grey = vec3(luma(wall)) * 0.5 + 0.38;
      albedo = mix(clay * (1.0 - 0.05 * pane - 0.04 * ledge), mix(grey, wall, paint), detail);
      glass = pane * detail;
      paneId = cell + seed * 97.0 + face;
      glassTint = mix(vec3(0.9, 0.95, 1.0), mix(vec3(1.0), hue, curtain ? 0.28 : 0.1), paint);
      blinds = step(0.62, hash21(paneId + 3.7)) * (curtain ? 0.25 : 1.0);
      mirror = curtain ? 0.7 : 0.4;
      // Less sky reaches the foot of a wall and the underside of a ledge.
      open = mix(0.6, 1.0, smoothstep(0.0, 7.0, y));
      outline = cornice;
      // Tanks and steel catch the sun.
      if (isData) {
        // Tanks are drawn as boxes but lit as drums: the normal swings across each face.
        float across = clamp(u / width * 2.0, -1.0, 1.0);
        vec3 tangent = alongZ ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
        N = normalize(N * sqrt(1.0 - 0.72 * across * across) + tangent * across * 0.85);
        glow = uSunColor * pow(max(dot(reflect(V, N), uSunDir), 0.0), 18.0) * 0.6 * sunlit * detail;
      }
    }

    vec3 color = dayLight(albedo, N, sunlit, open) + glow;

    if (glass > 0.001) {
      // Each pane is tilted a hair differently, as real glass is.
      vec3 tilt = vec3(hash21(paneId) - 0.5, hash21(paneId + 11.0) - 0.5, hash21(paneId + 23.0) - 0.5) * 0.05;
      vec3 r = reflect(V, normalize(N + tilt));
      float fresnel = 0.1 + 0.9 * pow(1.0 - max(dot(-V, N), 0.0), 5.0);
      // Inside: dark rooms, some with blinds drawn.
      vec3 room = mix(vec3(0.03, 0.04, 0.05), vec3(0.62, 0.6, 0.55) * (0.6 + 0.4 * hash21(paneId + 5.0)), blinds);
      room = dayLight(room, N, sunlit * 0.7, 0.8);
      vec3 pane = mix(room, mirrored(r) * glassTint, clamp(fresnel + mirror, 0.0, 1.0) * (1.0 - 0.5 * blinds));
      // The sun itself, flashing off the panes that face it.
      pane += uSunColor * pow(max(dot(r, uSunDir), 0.0), 220.0) * 7.0 * sunlit;
      // At night an understood building has people in.
      float on = step(0.45, hash21(paneId + 41.0)) * mix(0.25 * vSeen, 1.0, paint);
      vec3 lamp = mix(vec3(1.0, 0.68, 0.32), vec3(0.7, 0.86, 1.0), step(0.82, hash21(paneId + 61.0)));
      pane += lamp * (0.45 + 1.5 * hash21(paneId + 51.0)) * on * smoothstep(0.3, 0.9, uNight);
      color = mix(color, pane, glass);
    }

    // The edge of the wet paint as it climbs.
    color += hue * front * 1.4;

    // Pointing at a building lifts it a little; the inspected one pulses at its edges.
    color = mix(color, color * 1.18 + 0.05, vHovered);
    float pulse = 0.75 + 0.25 * sin(uTime * 4.0);
    float near = distance(cameraPosition, vWorld);
    float wash = roofFill > 0.5 ? 0.45 * smoothstep(30.0, 220.0, near) : 0.06;
    color = mix(color, vec3(1.25) * pulse + hue * 0.5, vSelected * max(wash, outline * 0.9));

    // Sonar flare: the roof edge and the band under it light up.
    color += vPing.rgb * vPing.a * (outline * 2.6 + roofFill * 0.3 + 0.12) * (0.7 + 0.3 * sin(uTime * 6.0));

    // On the map, buildings not linked to the inspected one fade into pale haze.
    float back = 0.8 * uDim * (1.0 - vLinked) * (1.0 - step(0.5, vMark.a));
    color = mix(color, vec3(luma(color)) * 0.35 + uSkyHorizon * 0.5, back);

    // Mission marks: the building is washed in the mark's colour and its
    // edges glow; "broken" buildings are burnt out first.
    if (vMark.a > 0.5 && !spire) {
      if (vMark.a > 1.5) color = vec3(min(luma(color), 0.8)) * 0.12;
      float beat = 0.75 + 0.25 * sin(uTime * 5.0);
      color = mix(color, vMark.rgb * (0.35 + 0.65 * luma(color)), vMark.a > 1.5 ? 0.25 : 0.5);
      color += vMark.rgb * (outline * 2.2 + roofFill * 0.25) * beat;
    }

    gl_FragColor = vec4(applyFog(color, vWorld), 1.0);
    ${OUTPUT}
  }
`;
