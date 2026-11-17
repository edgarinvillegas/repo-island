// The ground of the sunny look: sea, an island of grass with a beach, and the
// streets. Same flat instanced pads as the neon ground. A block's pad is
// grown by half a street and a district's by half an avenue; each paints its
// own half of the road around it, so two neighbours make a whole marked
// street with no extra geometry.
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { LoadedWorld } from "../../game/store";
import { useGame } from "../../game/store";
import { LAYOUT, type Rect } from "../layout";
import { districtHue } from "../palette";
import { DAY_PARS, HASH, OUTPUT, sharedUniforms } from "../shared";
import { SHADOW_PARS } from "./shadow";

/** Grass and beach around the districts, in metres beyond the outer avenue. */
export const SHORE = 46;

const vertexShader = /* glsl */ `
  attribute vec3 aHue;
  /** x: 0 sea, 1 island, 2 district, 3 block. y: width of the road ring inside the pad's edge. */
  attribute vec2 aKind;
  varying vec3 vWorld;
  varying vec2 vLocal;
  varying vec2 vHalf;
  varying vec3 vHue;
  varying vec2 vKind;

  void main() {
    vHalf = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz)) * 0.5;
    vLocal = position.xz * vHalf * 2.0;
    vHue = aHue;
    vKind = aKind;
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vWorld;
  varying vec2 vLocal;
  varying vec2 vHalf;
  varying vec3 vHue;
  varying vec2 vKind;
  /** The island: centre (xy) and half size (zw), on the ground plane. */
  uniform vec4 uIsland;
  ${HASH}
  ${DAY_PARS}
  ${SHADOW_PARS}

  /** Distance inside a rectangle with rounded corners (negative outside). */
  float inside(vec2 p, vec2 halfSize, float radius) {
    vec2 q = abs(p) - halfSize + radius;
    return -(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius);
  }

  /** Fine detail fades out once it is smaller than a pixel. */
  float fine(float size) {
    return 1.0 - smoothstep(size * 0.25, size * 0.9, max(fwidth(vWorld.x), fwidth(vWorld.z)));
  }

  vec3 asphalt() {
    float speck = mix(0.5, vnoise(vWorld.xz * 14.0), fine(0.2));
    float worn = vnoise(vWorld.xz * 0.11) * 0.6 + vnoise(vWorld.xz * 0.9) * 0.4;
    return vec3(0.17, 0.17, 0.185) * (0.86 + 0.14 * speck + 0.22 * worn);
  }

  /** A line painted on the road: 1 on a stripe "width" wide at distance "at" from the pad's edge. */
  float stripe(float edge, float at, float width) {
    float aa = fwidth(edge) * 0.75;
    float line = 1.0 - smoothstep(width * 0.5 - aa, width * 0.5 + aa, abs(edge - at));
    return line * (1.0 - smoothstep(0.15, 0.6, fwidth(edge)));
  }

  void main() {
    float kind = vKind.x;
    float ring = vKind.y;
    vec2 toEdge = vHalf - abs(vLocal);
    float edge = min(toEdge.x, toEdge.y);
    // Along the nearer edge: the direction a road marking runs in.
    float along = toEdge.x < toEdge.y ? vLocal.y : vLocal.x;
    // Where two roads cross, both edges are near: no markings there.
    float crossing = 1.0 - smoothstep(ring, ring + 2.0, max(toEdge.x, toEdge.y));
    vec3 normal = vec3(0.0, 1.0, 0.0);
    vec3 albedo;
    vec3 shine = vec3(0.0);

    if (kind < 0.5) {
      // Sea: ripples mirror the sky; shallow and foaming at the shore.
      float shore = -inside(vWorld.xz - uIsland.xy, uIsland.zw, 60.0);
      vec2 p = vWorld.xz * 0.045;
      float t = uTime * 0.35;
      float e = 0.35;
      float h0 = vnoise(p + vec2(t, t * 0.6)) + 0.5 * vnoise(p * 2.7 - vec2(t * 1.3, t));
      float hx = vnoise(p + vec2(e, 0.0) + vec2(t, t * 0.6)) + 0.5 * vnoise((p + vec2(e, 0.0)) * 2.7 - vec2(t * 1.3, t));
      float hz = vnoise(p + vec2(0.0, e) + vec2(t, t * 0.6)) + 0.5 * vnoise((p + vec2(0.0, e)) * 2.7 - vec2(t * 1.3, t));
      float calm = smoothstep(200.0, 2500.0, distance(cameraPosition, vWorld));
      normal = normalize(vec3((h0 - hx) * 0.55, 1.0, (h0 - hz) * 0.55) * vec3(1.0 - 0.8 * calm, 1.0, 1.0 - 0.8 * calm));
      vec3 view = normalize(vWorld - cameraPosition);
      vec3 r = reflect(view, normal);
      r.y = abs(r.y);
      float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(-view, normal), 0.0), 5.0);
      vec3 deep = vec3(0.012, 0.09, 0.14);
      vec3 shallow = vec3(0.08, 0.42, 0.42);
      vec3 body = mix(shallow, deep, smoothstep(0.0, 90.0, shore)) * (uSunColor * 0.5 * max(uSunDir.y, 0.0) + uAmbient * 0.9);
      float lit = cloudShade(vWorld);
      vec3 color = mix(body, skyColor(r), fresnel);
      color += uSunColor * pow(max(dot(r, uSunDir), 0.0), 380.0) * 14.0 * lit;
      color += uSunColor * pow(max(dot(r, uSunDir), 0.0), 24.0) * 0.12 * lit;
      // Foam where the water meets the sand, breathing in and out.
      float wave = sin(shore * 0.55 - uTime * 1.2 + vnoise(vWorld.xz * 0.08) * 6.0);
      float foam = smoothstep(7.0, 0.0, shore) * smoothstep(0.1, 0.9, wave * 0.5 + 0.5 + vnoise(vWorld.xz * 0.7) * 0.5 - 0.3);
      foam = max(foam, smoothstep(1.6, 0.0, shore));
      color = mix(color, dayLight(vec3(0.92), vec3(0.0, 1.0, 0.0), lit, 1.0), foam * 0.85);
      gl_FragColor = vec4(applyFog(color, vWorld), 1.0);
      ${OUTPUT}
      return;
    }

    if (kind < 1.5) {
      // The island: a beach round the rim, grass inside.
      float in_ = inside(vLocal, vHalf, 60.0);
      if (in_ < 0.0) discard;
      float blades = mix(0.5, vnoise(vWorld.xz * 7.0) * 0.6 + vnoise(vWorld.xz * 19.0) * 0.4, fine(0.2));
      float meadow = vnoise(vWorld.xz * 0.045) * 0.65 + vnoise(vWorld.xz * 0.31) * 0.35;
      vec3 grass = mix(vec3(0.17, 0.36, 0.1), vec3(0.34, 0.47, 0.14), meadow) * (0.85 + 0.3 * blades);
      vec3 sand = vec3(0.82, 0.74, 0.55) * (0.92 + 0.16 * blades);
      float beach = smoothstep(13.0, 17.0, in_ + (vnoise(vWorld.xz * 0.09) - 0.5) * 7.0);
      albedo = mix(sand, grass, beach);
      // Wet sand at the water's edge.
      albedo *= mix(0.72, 1.0, smoothstep(0.0, 4.0, in_));
    } else if (kind < 2.5) {
      // A district: its half of the avenue around it. Inside, the blocks cover it.
      albedo = asphalt();
      float marks = (stripe(edge, 0.3, 0.16) + stripe(edge, 0.75, 0.16)) * (1.0 - crossing);
      albedo = mix(albedo, vec3(0.85, 0.63, 0.1), marks * 0.9);
      // The lane line where the avenue meets the street round the block.
      float dash = step(0.45, fract(along / 9.0));
      albedo = mix(albedo, vec3(0.86), stripe(edge, ring, 0.16) * dash * (1.0 - crossing) * 0.85);
    } else {
      // A block: pavement, a kerb, then its half of the street with a dashed centre line.
      float road = 1.0 - smoothstep(ring - 0.02, ring + 0.02 + fwidth(edge), edge);
      vec2 slab = abs(fract(vWorld.xz / 2.0) - 0.5);
      float joint = (1.0 - smoothstep(0.0, 0.02 + fwidth(vWorld.x) * 0.5, 0.5 - max(slab.x, slab.y))) * fine(2.0);
      float speck = mix(0.5, vnoise(vWorld.xz * 11.0), fine(0.2));
      vec3 paving = mix(vec3(0.66, 0.65, 0.62), vHue, 0.1) * (0.9 + 0.14 * speck + 0.1 * vnoise(vWorld.xz * 0.2));
      paving *= 1.0 - 0.22 * joint;
      // The kerb: a pale stone edge with the district's colour along it.
      float kerb = stripe(edge, ring + 0.2, 0.4);
      float band = stripe(edge, ring + 0.75, 0.5);
      paving = mix(paving, mix(vHue, vec3(0.85), 0.25), band * 0.85);
      paving = mix(paving, vec3(0.8, 0.79, 0.76), kerb);
      vec3 street = asphalt();
      float dash = step(0.5, fract(along / 6.0));
      street = mix(street, vec3(0.86), stripe(edge, 0.0, 0.3) * dash * (1.0 - crossing) * 0.85);
      // A gutter's shade against the kerb.
      street *= 1.0 - 0.25 * smoothstep(ring - 0.8, ring, edge);
      albedo = mix(paving, street, road);
    }

    float lit = sunShadow(vWorld, normal) * cloudShade(vWorld);
    vec3 color = dayLight(albedo, normal, lit, 1.0) + shine;
    gl_FragColor = vec4(applyFog(color, vWorld), 1.0);
    ${OUTPUT}
  }
`;

interface Pad {
  rect: Rect;
  hue: THREE.Color;
  kind: number;
  ring: number;
}

function grow(rect: Rect, by: number): Rect {
  return { x: rect.x - by, z: rect.z - by, w: rect.w + 2 * by, d: rect.d + 2 * by };
}

function buildGround(world: LoadedWorld): THREE.InstancedMesh {
  const { bounds, districts } = world.layout;
  const span = Math.max(bounds.w, bounds.d);
  const white = new THREE.Color("#ffffff");
  const island = grow(bounds, LAYOUT.avenue + SHORE);
  const pads: Pad[] = [];

  // Painted back to front: sea, island, districts, blocks.
  pads.push({ rect: grow(bounds, span * 20), hue: white, kind: 0, ring: 0 });
  pads.push({ rect: island, hue: white, kind: 1, ring: 0 });
  for (const district of districts) {
    const hue = new THREE.Color(districtHue(district.colorIndex));
    pads.push({ rect: grow(district.rect, LAYOUT.avenue / 2), hue, kind: 2, ring: LAYOUT.avenue / 2 });
    for (const block of district.blocks) {
      pads.push({ rect: grow(block.rect, LAYOUT.street / 2), hue, kind: 3, ring: LAYOUT.street / 2 });
    }
  }

  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const attr = (items: number[], size: number) => new THREE.InstancedBufferAttribute(new Float32Array(items), size);
  geometry.setAttribute("aHue", attr(pads.flatMap((p) => p.hue.toArray()), 3));
  geometry.setAttribute("aKind", attr(pads.flatMap((p) => [p.kind, p.ring]), 2));

  // Instances draw in order with no depth writes, so later pads sit on top
  // without z-fighting; buildings are drawn afterwards.
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      ...sharedUniforms,
      uIsland: { value: new THREE.Vector4(island.x + island.w / 2, island.z + island.d / 2, island.w / 2, island.d / 2) },
    },
    depthWrite: false,
    depthTest: false,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, pads.length);
  const matrix = new THREE.Matrix4();
  pads.forEach((pad, i) => {
    const r = pad.rect;
    matrix.makeScale(r.w, 1, r.d).setPosition(r.x + r.w / 2, 0, r.z + r.d / 2);
    mesh.setMatrixAt(i, matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

export function DayStreets({ world }: { world: LoadedWorld }) {
  const mesh = useMemo(() => buildGround(world), [world]);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    },
    [mesh],
  );
  return (
    <primitive
      object={mesh}
      // Clicking open ground clears the selection; hovering it clears the tooltip.
      onPointerMove={() => {
        if (!document.pointerLockElement) useGame.getState().hover(null);
      }}
      onClick={(event: { delta: number }) => {
        if (event.delta <= 5 && useGame.getState().mapView) useGame.getState().select(null);
      }}
    />
  );
}
