// The ground: ocean, island, district pads and block pavements as instanced
// flat rectangles. Streets and avenues are the dark gaps left between them,
// edged by the neon borders of the pads.
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { LoadedWorld } from "../game/store";
import { useGame } from "../game/store";
import { LAYOUT, type Rect } from "./layout";
import { districtHue } from "./palette";
import { FOG_PARS, OUTPUT, sharedUniforms } from "./shared";

const vertexShader = /* glsl */ `
  attribute vec3 aFill;
  attribute vec3 aEdge;
  /** x: border width in metres, y: grid line strength. */
  attribute vec2 aStyle;
  varying vec3 vWorld;
  varying vec2 vLocal;
  varying vec2 vHalf;
  varying vec3 vFill;
  varying vec3 vEdge;
  varying vec2 vStyle;

  void main() {
    vHalf = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz)) * 0.5;
    vLocal = position.xz * vHalf * 2.0;
    vFill = aFill;
    vEdge = aEdge;
    vStyle = aStyle;
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vWorld;
  varying vec2 vLocal;
  varying vec2 vHalf;
  varying vec3 vFill;
  varying vec3 vEdge;
  varying vec2 vStyle;
  ${FOG_PARS}

  float gridLine(vec2 p, float size) {
    vec2 g = abs(fract(p / size - 0.5) - 0.5) * size;
    vec2 aa = fwidth(p);
    vec2 line = 1.0 - smoothstep(vec2(0.0), aa * 1.5 + 0.15, g);
    // Fade out once the lines are thinner than a pixel.
    float fade = 1.0 - smoothstep(size * 0.08, size * 0.4, max(aa.x, aa.y));
    return max(line.x, line.y) * fade;
  }

  void main() {
    float edge = min(vHalf.x - abs(vLocal.x), vHalf.y - abs(vLocal.y));
    float aa = fwidth(edge);
    // Keep borders at least about a pixel wide so they survive at orbit.
    float width = max(vStyle.x, aa * 1.2);
    float border = (1.0 - smoothstep(width, width + aa + 0.05, edge)) * step(0.001, vStyle.x);
    float glow = exp(-edge / max(vStyle.x * 4.0, 0.001)) * 0.25 * step(0.001, vStyle.x);
    vec3 color = vFill + vEdge * (border * 1.5 + glow);
    color += (vEdge + vFill) * gridLine(vWorld.xz, 24.0) * vStyle.y;
    gl_FragColor = vec4(applyFog(color, vWorld), 1.0);
    ${OUTPUT}
  }
`;

interface Pad {
  rect: Rect;
  fill: THREE.Color;
  edge: THREE.Color;
  border: number;
  grid: number;
}

function grow(rect: Rect, by: number): Rect {
  return { x: rect.x - by, z: rect.z - by, w: rect.w + 2 * by, d: rect.d + 2 * by };
}

function buildGround(world: LoadedWorld): THREE.InstancedMesh {
  const { bounds, districts } = world.layout;
  const span = Math.max(bounds.w, bounds.d);
  const pads: Pad[] = [];

  // Painted back to front: ocean, island, districts, blocks.
  pads.push({
    rect: grow(bounds, span * 20),
    fill: new THREE.Color("#02040d"),
    edge: new THREE.Color("#1a2a6c"),
    border: 0,
    grid: 0.35,
  });
  pads.push({
    rect: grow(bounds, LAYOUT.avenue),
    fill: new THREE.Color("#05060f"),
    edge: new THREE.Color("#6a4cff"),
    border: 1.6,
    grid: 0,
  });
  for (const district of districts) {
    const neon = new THREE.Color(districtHue(district.colorIndex));
    pads.push({
      rect: district.rect,
      fill: neon.clone().multiplyScalar(0.012).add(new THREE.Color("#04050b")),
      edge: neon.clone().multiplyScalar(0.9),
      border: 0.9,
      grid: 0,
    });
    for (const block of district.blocks) {
      pads.push({
        rect: block.rect,
        fill: neon.clone().multiplyScalar(0.035).add(new THREE.Color("#090b16")),
        edge: neon.clone().multiplyScalar(0.45),
        border: 0.4,
        grid: 0,
      });
    }
  }

  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const attr = (items: number[], size: number) =>
    new THREE.InstancedBufferAttribute(new Float32Array(items), size);
  geometry.setAttribute("aFill", attr(pads.flatMap((p) => p.fill.toArray()), 3));
  geometry.setAttribute("aEdge", attr(pads.flatMap((p) => p.edge.toArray()), 3));
  geometry.setAttribute("aStyle", attr(pads.flatMap((p) => [p.border, p.grid]), 2));

  // Instances draw in order with no depth writes, so later pads sit on top
  // without z-fighting; buildings are drawn afterwards.
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: sharedUniforms,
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

export function Streets({ world }: { world: LoadedWorld }) {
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
