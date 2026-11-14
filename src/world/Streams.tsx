// Data traffic: one ribbon per link, arcing from roof to roof. Normally only
// the light pulses travelling along it are visible; the ribbon itself glows
// when its building is selected, stood at, ridden from or pinged. All motion
// happens in the shader, so the whole network costs one draw call.
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useGame, type LoadedWorld } from "../game/store";
import { OUTPUT, sharedUniforms } from "./shared";
import { PING, pingFrom } from "./streamNet";

const SEGMENTS = 40;
const NEVER = 1e9;

const vertexShader = /* glsl */ `
  attribute vec3 aStart;
  attribute vec3 aEnd;
  /** x: rise of the arc, y: its length, z: random 0..1. */
  attribute vec3 aShape;
  attribute vec3 aColor;
  /** Steady glow, set while the stream's building is in focus. */
  attribute float aGlow;
  /** Start and end time of a sonar highlight. */
  attribute vec2 aPing;
  uniform float uTime;
  varying float vT;
  varying float vSide;
  varying vec3 vColor;
  varying vec3 vShape;
  varying float vGlow;
  varying float vFog;

  void main() {
    // position.x runs along the arc, position.y across the ribbon.
    float t = position.x;
    vec3 p = mix(aStart, aEnd, t);
    p.y += 4.0 * aShape.x * t * (1.0 - t);
    vec3 tangent = aEnd - aStart;
    tangent.y += 4.0 * aShape.x * (1.0 - 2.0 * t);
    vec3 toCamera = cameraPosition - p;
    float range = length(toCamera);
    float sonar = smoothstep(aPing.x, aPing.x + 0.4, uTime) * (1.0 - smoothstep(aPing.y, aPing.y + 1.5, uTime));
    float glow = max(aGlow, sonar);
    // Wide enough to stay a couple of pixels across from any height.
    float width = max(0.14, range * 0.001) * (1.0 + glow * 0.8);
    p += normalize(cross(tangent, toCamera)) * position.y * width;

    vT = t;
    vSide = position.y;
    vColor = aColor;
    vShape = aShape;
    vGlow = glow;
    vFog = range;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uFogDensity;
  varying float vT;
  varying float vSide;
  varying vec3 vColor;
  varying vec3 vShape;
  varying float vGlow;
  varying float vFog;

  void main() {
    float len = vShape.y;
    // Ambient traffic: a pulse leaves the source, runs the arc, then the link rests.
    float travel = len / 85.0;
    float cycle = travel + 5.0 + 22.0 * fract(vShape.z * 7.31);
    float head = mod(uTime + vShape.z * cycle, cycle) / travel;
    float behind = (head - vT) * len;
    float pulse = behind > 0.0 ? exp(-behind / 12.0) : exp(behind / 1.2);

    // In focus: the whole ribbon shows, with dashes flowing towards the target.
    float flow = pow(fract(uTime * 1.6 - vT * len / 26.0), 3.0);
    float line = vGlow * (0.35 + 1.1 * flow);

    float across = 1.0 - abs(vSide);
    float ends = smoothstep(0.0, 0.02, vT) * smoothstep(1.0, 0.98, vT);
    float strength = (pulse * 1.2 + line) * across * ends;
    if (strength < 0.004) discard;
    vec3 color = mix(vColor, vec3(1.0), 0.35 * pulse + 0.2 * vGlow * flow) * strength;
    float d = vFog * uFogDensity;
    gl_FragColor = vec4(color * exp(-d * d), 1.0);
    ${OUTPUT}
  }
`;

interface StreamMesh {
  mesh: THREE.Mesh;
  glow: THREE.InstancedBufferAttribute;
  ping: THREE.InstancedBufferAttribute;
}

function buildMesh(world: LoadedWorld): StreamMesh {
  const { list } = world.streams;
  // A strip of quads: x is the position along the arc, y the side.
  const strip: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    strip.push(i / SEGMENTS, -1, 0, i / SEGMENTS, 1, 0);
    if (i < SEGMENTS) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(strip, 3));
  geometry.setIndex(indices);
  geometry.instanceCount = list.length;

  const start = new Float32Array(list.length * 3);
  const end = new Float32Array(list.length * 3);
  const shape = new Float32Array(list.length * 3);
  const colors = new Float32Array(list.length * 3);
  const color = new THREE.Color();
  list.forEach((stream, i) => {
    start.set([stream.from.x, stream.from.y, stream.from.z], i * 3);
    end.set([stream.to.x, stream.to.y, stream.to.z], i * 3);
    // Golden-ratio spacing spreads the pulses evenly in time.
    shape.set([stream.rise, stream.length, (i * 0.618034) % 1], i * 3);
    color.set(stream.color);
    colors.set([color.r, color.g, color.b], i * 3);
  });
  const glow = new THREE.InstancedBufferAttribute(new Float32Array(list.length), 1);
  const ping = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 2).fill(NEVER), 2);
  geometry.setAttribute("aStart", new THREE.InstancedBufferAttribute(start, 3));
  geometry.setAttribute("aEnd", new THREE.InstancedBufferAttribute(end, 3));
  geometry.setAttribute("aShape", new THREE.InstancedBufferAttribute(shape, 3));
  geometry.setAttribute("aColor", new THREE.InstancedBufferAttribute(colors, 3));
  geometry.setAttribute("aGlow", glow);
  geometry.setAttribute("aPing", ping);

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: { uTime: sharedUniforms.uTime, uFogDensity: sharedUniforms.uFogDensity },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  // The vertices are placed in the shader, so the bounds mean nothing.
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.renderOrder = 5;
  return { mesh, glow, ping };
}

export function Streams({ world }: { world: LoadedWorld }) {
  const streams = useMemo(() => buildMesh(world), [world]);
  const selectedId = useGame((s) => s.selectedId);
  const atBuildingId = useGame((s) => s.atBuildingId);
  const rideStream = useGame((s) => s.rideStream);
  const ridingStream = useGame((s) => s.ridingStream);
  const mapView = useGame((s) => s.mapView);
  const ping = useGame((s) => s.ping);

  useEffect(
    () => () => {
      streams.mesh.geometry.dispose();
      (streams.mesh.material as THREE.Material).dispose();
    },
    [streams],
  );

  useEffect(() => {
    const { out, in: into } = world.streams;
    const values = streams.glow.array as Float32Array;
    values.fill(0);
    const raise = (indices: number[] | undefined, level: number) => {
      for (const index of indices ?? []) values[index] = Math.max(values[index], level);
    };
    if (selectedId) {
      raise(out.get(selectedId), 0.55);
      raise(into.get(selectedId), 0.55);
    }
    // At a building, the streams that can be ridden from it show up.
    if (atBuildingId && !mapView) raise(out.get(atBuildingId), 0.3);
    if (rideStream !== null && !mapView) raise([rideStream], 1);
    if (ridingStream !== null) raise([ridingStream], 1.2);
    streams.glow.needsUpdate = true;
  }, [streams, world, selectedId, atBuildingId, rideStream, ridingStream, mapView]);

  useEffect(() => {
    const result = ping ? pingFrom(world.streams, world.layout, ping.buildingId) : null;
    if (!result) return;
    const now = sharedUniforms.uTime.value;
    const values = streams.ping.array as Float32Array;
    values.fill(NEVER);
    for (const index of result.streams) values.set([now, now + PING.hold], index * 2);
    streams.ping.needsUpdate = true;
  }, [streams, world, ping]);

  return <primitive object={streams.mesh} />;
}

const ringVertex = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const ringFragment = /* glsl */ `
  uniform float uTime;
  uniform float uStart;
  uniform float uSpeed;
  uniform float uReach;
  uniform vec2 uCentre;
  varying vec3 vWorld;

  void main() {
    float age = uTime - uStart;
    float radius = age * uSpeed;
    float d = distance(vWorld.xz, uCentre);
    float thickness = 1.5 + radius * 0.012;
    float ring = exp(-abs(d - radius) / thickness);
    // A fainter wake inside the ring.
    float wake = smoothstep(radius - 60.0, radius, d) * step(d, radius) * 0.15;
    float life = 1.0 - smoothstep(uReach * 0.85, uReach * 1.15 + 40.0, radius);
    float strength = (ring + wake) * life * step(0.0, age);
    if (strength < 0.01) discard;
    gl_FragColor = vec4(vec3(0.55, 0.95, 1.0) * strength * 1.6, 1.0);
    ${OUTPUT}
  }
`;

/** The sonar ring spreading over the ground from the pinged building. */
export function PingRing({ world }: { world: LoadedWorld }) {
  const ping = useGame((s) => s.ping);
  const mesh = useMemo(() => {
    const b = world.layout.bounds;
    const geometry = new THREE.PlaneGeometry(b.w * 1.3, b.d * 1.3).rotateX(-Math.PI / 2);
    const material = new THREE.ShaderMaterial({
      vertexShader: ringVertex,
      fragmentShader: ringFragment,
      uniforms: {
        uTime: sharedUniforms.uTime,
        uStart: { value: -NEVER },
        uSpeed: { value: PING.speed },
        uReach: { value: 0 },
        uCentre: { value: new THREE.Vector2() },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const plane = new THREE.Mesh(geometry, material);
    plane.position.set(b.x + b.w / 2, 0.4, b.z + b.d / 2);
    plane.raycast = () => {};
    plane.visible = false;
    return plane;
  }, [world]);

  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    },
    [mesh],
  );

  useEffect(() => {
    const result = ping ? pingFrom(world.streams, world.layout, ping.buildingId) : null;
    const lot = result && world.layout.lots.get(result.sourceId);
    if (!result || !lot) return;
    const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
    uniforms.uStart.value = sharedUniforms.uTime.value;
    // A building with no connections still gets a short ring, so the key responds.
    uniforms.uReach.value = Math.max(80, result.reach);
    uniforms.uCentre.value.set(lot.x + lot.w / 2, lot.z + lot.d / 2);
    mesh.visible = true;
    const seconds = (uniforms.uReach.value * 1.15 + 40) / PING.speed + 0.5;
    const timer = setTimeout(() => (mesh.visible = false), seconds * 1000);
    return () => clearTimeout(timer);
  }, [mesh, world, ping]);

  return <primitive object={mesh} />;
}
