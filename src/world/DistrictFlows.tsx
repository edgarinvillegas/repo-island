// Map view of the architecture: broad arcs from district to district, as
// wide as the number of dependencies behind them, with dashes flowing from
// the district that uses to the one that is used. Only on the map; pointing
// at a district name isolates its flows.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useGame, type LoadedWorld } from "../game/store";
import { live } from "../player/live";
import { flowVisibility } from "./flowNet";
import { OUTPUT, OVERLAY, overlayBlending, sharedUniforms } from "./shared";

const SEGMENTS = 48;

const vertexShader = /* glsl */ `
  attribute vec3 aStart;
  attribute vec3 aEnd;
  /** x: rise, y: bow, z: width. */
  attribute vec3 aShape;
  attribute vec2 aSide;
  attribute vec3 aFromColor;
  attribute vec3 aToColor;
  attribute float aShown;
  varying float vT;
  varying float vSide;
  varying vec3 vColor;
  varying float vShown;
  varying float vLength;

  vec3 at(float t) {
    vec3 p = mix(aStart, aEnd, t);
    float hump = 4.0 * t * (1.0 - t);
    p.y += hump * aShape.x;
    p.xz += aSide * hump * aShape.y;
    return p;
  }

  void main() {
    float t = position.x;
    vec3 p = at(t);
    vec3 tangent = at(min(1.0, t + 0.01)) - at(max(0.0, t - 0.01));
    vec3 toCamera = cameraPosition - p;
    p += normalize(cross(tangent, toCamera)) * position.y * aShape.z * 0.5;
    vT = t;
    vSide = position.y;
    vColor = mix(aFromColor, aToColor, smoothstep(0.15, 0.85, t));
    vShown = aShown;
    vLength = length(aEnd - aStart);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uMap;
  varying float vT;
  varying float vSide;
  varying vec3 vColor;
  varying float vShown;
  varying float vLength;
  ${OVERLAY}

  void main() {
    float across = 1.0 - abs(vSide);
    // Dashes flow towards the district that is used.
    float dash = pow(fract(uTime * 0.5 - vT * vLength / 60.0), 2.5);
    float ends = smoothstep(0.0, 0.06, vT) * smoothstep(1.0, 0.94, vT);
    float strength = (0.28 + 0.9 * dash) * (0.35 + 0.65 * across) * ends * vShown * uMap;
    if (strength < 0.004) discard;
    gl_FragColor = overlay(mix(vColor, vec3(1.0), 0.15 * dash), strength * mix(1.0, 1.3, uDay));
    ${OUTPUT}
  }
`;

export function DistrictFlows({ world }: { world: LoadedWorld }) {
  const { arcs } = world.flows;
  const built = useMemo(() => {
    const strip: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= SEGMENTS; i++) {
      strip.push(i / SEGMENTS, -1, 0, i / SEGMENTS, 1, 0);
      if (i < SEGMENTS) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(strip, 3));
    geometry.setIndex(indices);
    geometry.instanceCount = arcs.length;
    const n = arcs.length;
    const start = new Float32Array(n * 3);
    const end = new Float32Array(n * 3);
    const shape = new Float32Array(n * 3);
    const side = new Float32Array(n * 2);
    const fromColor = new Float32Array(n * 3);
    const toColor = new Float32Array(n * 3);
    const color = new THREE.Color();
    arcs.forEach((arc, i) => {
      start.set([arc.from.x, arc.from.y, arc.from.z], i * 3);
      end.set([arc.to.x, arc.to.y, arc.to.z], i * 3);
      shape.set([arc.rise, arc.bow, arc.width], i * 3);
      side.set([arc.side.x, arc.side.z], i * 2);
      color.set(arc.fromColor);
      fromColor.set([color.r, color.g, color.b], i * 3);
      color.set(arc.toColor);
      toColor.set([color.r, color.g, color.b], i * 3);
    });
    const shown = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    geometry.setAttribute("aStart", new THREE.InstancedBufferAttribute(start, 3));
    geometry.setAttribute("aEnd", new THREE.InstancedBufferAttribute(end, 3));
    geometry.setAttribute("aShape", new THREE.InstancedBufferAttribute(shape, 3));
    geometry.setAttribute("aSide", new THREE.InstancedBufferAttribute(side, 2));
    geometry.setAttribute("aFromColor", new THREE.InstancedBufferAttribute(fromColor, 3));
    geometry.setAttribute("aToColor", new THREE.InstancedBufferAttribute(toColor, 3));
    geometry.setAttribute("aShown", shown);
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { uTime: sharedUniforms.uTime, uDay: sharedUniforms.uDay, uMap: { value: 0 } },
      transparent: true,
      blending: overlayBlending(),
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    mesh.renderOrder = 6;
    return { mesh, material, shown, goal: new Float32Array(n) };
  }, [arcs]);

  useEffect(
    () => () => {
      built.mesh.geometry.dispose();
      built.material.dispose();
    },
    [built],
  );

  const focusDistrictId = useGame((s) => s.focusDistrictId);
  const inspecting = useGame((s) => s.selectedId !== null);
  useEffect(() => {
    built.goal.set(flowVisibility(world.flows, focusDistrictId, inspecting));
  }, [built, world, focusDistrictId, inspecting]);

  useFrame((_, delta) => {
    // Fades in as the view becomes the map; each arc eases to its visibility.
    built.material.uniforms.uMap.value = THREE.MathUtils.smoothstep(live.map, 0.35, 0.8);
    const values = built.shown.array as Float32Array;
    const k = 1 - Math.exp(-delta * 6);
    let changed = false;
    for (let i = 0; i < values.length; i++) {
      const next = values[i] + (built.goal[i] - values[i]) * k;
      if (Math.abs(next - values[i]) > 1e-4) changed = true;
      values[i] = next;
    }
    if (changed) built.shown.needsUpdate = true;
  });

  return <primitive object={built.mesh} />;
}
