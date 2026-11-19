// Data traffic: one ribbon per link, arcing from roof to roof. Normally only
// the light pulses travelling along "uses" links show, and only around the
// player at street level; on the map the district flows take over. The
// ribbon itself glows when its building is inspected, stood at or ridden,
// coloured by direction: warm for what the building uses, cool for what uses
// it. All motion happens in the shader, so the whole network costs one draw call.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useGame, type LoadedWorld } from "../game/store";
import { live } from "../player/live";
import { LINK_COLORS } from "./palette";
import { OUTPUT, OVERLAY, overlayBlending, sharedUniforms } from "./shared";
import { rideOptionsOf } from "./RideTags";
import { beamStreams, PING, pingFrom, RIDE_OPTIONS } from "./streamNet";

/** Ambient traffic shows within this distance of the player and fades out beyond. */
export const TRAFFIC = { near: 260, far: 480 };

const SEGMENTS = 40;
const NEVER = 1e9;

const vertexShader = /* glsl */ `
  attribute vec3 aStart;
  attribute vec3 aEnd;
  /** x: rise of the arc, y: its length, z: random 0..1. */
  attribute vec3 aShape;
  attribute vec3 aColor;
  /** 1 for "uses" links, which carry ambient traffic; 0 for the rest. */
  attribute float aTraffic;
  /** Colour while in focus, by direction. */
  attribute vec3 aFocusColor;
  /** Steady glow, set while the stream's building is in focus. */
  attribute float aGlow;
  /** Start and end time of a sonar highlight. */
  attribute vec2 aPing;
  uniform float uTime;
  uniform vec3 uPlayer;
  /** 0 at street level, 1 on the map. */
  uniform float uMap;
  /** 1 while a building is inspected: the rest of the traffic steps back. */
  uniform float uFocus;
  varying float vT;
  varying float vSide;
  varying vec3 vColor;
  varying vec3 vFocusColor;
  varying vec3 vShape;
  varying float vGlow;
  varying float vAmbient;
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
    vFocusColor = aFocusColor;
    float near = 1.0 - smoothstep(${TRAFFIC.near.toFixed(1)}, ${TRAFFIC.far.toFixed(1)}, distance(p.xz, uPlayer.xz));
    vAmbient = aTraffic * near * (1.0 - uMap) * (1.0 - 0.6 * uFocus);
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
  varying vec3 vFocusColor;
  varying vec3 vShape;
  varying float vGlow;
  varying float vAmbient;
  varying float vFog;
  ${OVERLAY}

  void main() {
    float len = vShape.y;
    // Ambient traffic: a pulse leaves the source, runs the arc, then the link rests.
    float travel = len / 85.0;
    float cycle = travel + 5.0 + 22.0 * fract(vShape.z * 7.31);
    float head = mod(uTime + vShape.z * cycle, cycle) / travel;
    float behind = (head - vT) * len;
    float pulse = (behind > 0.0 ? exp(-behind / 12.0) : exp(behind / 1.2)) * vAmbient;

    // In focus: the whole ribbon shows, with dashes flowing towards the target.
    float flow = pow(fract(uTime * 1.6 - vT * len / 26.0), 3.0);
    float line = vGlow * (0.35 + 1.1 * flow);

    float across = 1.0 - abs(vSide);
    float ends = smoothstep(0.0, 0.02, vT) * smoothstep(1.0, 0.98, vT);
    float strength = (pulse * 1.2 + line) * across * ends;
    if (strength < 0.004) discard;
    vec3 hue = mix(vColor, vFocusColor, step(0.01, vGlow));
    vec3 color = mix(hue, vec3(1.0), 0.35 * pulse + 0.2 * vGlow * flow);
    float d = vFog * uFogDensity;
    // By day a dark edge keeps the ribbon apart from a pale wall or the sky.
    color *= mix(1.0, smoothstep(0.0, 0.45, across) * 0.75 + 0.25, uDay);
    gl_FragColor = overlay(color, strength * exp(-d * d) * mix(1.0, 1.5, uDay));
    ${OUTPUT}
  }
`;

interface StreamMesh {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  glow: THREE.InstancedBufferAttribute;
  focusColor: THREE.InstancedBufferAttribute;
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
  const traffic = new Float32Array(list.length);
  const color = new THREE.Color();
  list.forEach((stream, i) => {
    start.set([stream.from.x, stream.from.y, stream.from.z], i * 3);
    end.set([stream.to.x, stream.to.y, stream.to.z], i * 3);
    // Golden-ratio spacing spreads the pulses evenly in time.
    shape.set([stream.rise, stream.length, (i * 0.618034) % 1], i * 3);
    color.set(stream.color);
    colors.set([color.r, color.g, color.b], i * 3);
    traffic[i] = stream.kind === "uses" ? 1 : 0;
  });
  const glow = new THREE.InstancedBufferAttribute(new Float32Array(list.length), 1);
  const focusColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
  const ping = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 2).fill(NEVER), 2);
  geometry.setAttribute("aStart", new THREE.InstancedBufferAttribute(start, 3));
  geometry.setAttribute("aEnd", new THREE.InstancedBufferAttribute(end, 3));
  geometry.setAttribute("aShape", new THREE.InstancedBufferAttribute(shape, 3));
  geometry.setAttribute("aColor", new THREE.InstancedBufferAttribute(colors, 3));
  geometry.setAttribute("aTraffic", new THREE.InstancedBufferAttribute(traffic, 1));
  geometry.setAttribute("aFocusColor", focusColor);
  geometry.setAttribute("aGlow", glow);
  geometry.setAttribute("aPing", ping);

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime: sharedUniforms.uTime,
      uFogDensity: sharedUniforms.uFogDensity,
      uDay: sharedUniforms.uDay,
      uPlayer: { value: new THREE.Vector3() },
      uMap: { value: 0 },
      uFocus: { value: 0 },
    },
    transparent: true,
    blending: overlayBlending(),
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  // The vertices are placed in the shader, so the bounds mean nothing.
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.renderOrder = 5;
  return { mesh, material, glow, focusColor, ping };
}

export function Streams({ world }: { world: LoadedWorld }) {
  const streams = useMemo(() => buildMesh(world), [world]);
  const selectedId = useGame((s) => s.selectedId);
  const atBuildingId = useGame((s) => s.atBuildingId);
  const rideMenu = useGame((s) => s.rideMenu);
  const rideFocus = useGame((s) => s.rideFocus?.stream ?? null);
  const ridingStream = useGame((s) => s.ridingStream);
  const ridingBack = useGame((s) => s.ride?.reverse ?? false);
  const mapView = useGame((s) => s.mapView);
  const ping = useGame((s) => s.ping);
  const pathIds = useGame((s) => s.pathIds);

  useEffect(
    () => () => {
      streams.mesh.geometry.dispose();
      (streams.mesh.material as THREE.Material).dispose();
    },
    [streams],
  );

  useFrame(() => {
    const u = streams.material.uniforms;
    u.uPlayer.value.set(live.x, live.y, live.z);
    u.uMap.value = live.map;
    const goal = useGame.getState().selectedId ? 1 : 0;
    u.uFocus.value += (goal - u.uFocus.value) * 0.1;
  });

  useEffect(() => {
    const { out, in: into, list } = world.streams;
    const values = streams.glow.array as Float32Array;
    const colors = streams.focusColor.array as Float32Array;
    values.fill(0);
    const color = new THREE.Color();
    const raise = (indices: number[] | undefined, level: number, direction: "out" | "in") => {
      for (const index of indices ?? []) {
        const uses = list[index].kind === "uses";
        // Documentation, setup and loose links stay quieter than real dependencies.
        const wanted = uses ? level : level * 0.55;
        if (wanted <= values[index]) continue;
        values[index] = wanted;
        color.set(uses ? LINK_COLORS[direction] : LINK_COLORS.other);
        colors.set([color.r, color.g, color.b], index * 3);
      }
    };
    // With the ride list open only the streams on offer show, so they can be told apart.
    if (selectedId && !rideMenu) {
      const level = mapView ? 0.8 : 0.55;
      const beams = beamStreams(world.streams, world.model, selectedId);
      raise(out.get(selectedId)?.filter((i) => beams.has(i)), level, "out");
      raise(into.get(selectedId)?.filter((i) => beams.has(i)), level, "in");
    }
    // At a building, the streams that can be ridden from it show up.
    if (atBuildingId && !mapView && !rideMenu) raise(out.get(atBuildingId), 0.3, "out");
    // The numbered ones bright, the rest of the list faint; the one pointed at flares.
    if (rideMenu) {
      rideOptionsOf(world, atBuildingId ?? selectedId).forEach((option, index) => {
        const numbered = index < RIDE_OPTIONS;
        const level = option.stream === rideFocus ? 1.8 : rideFocus === null ? (numbered ? 0.8 : 0.22) : numbered ? 0.3 : 0.14;
        raise([option.stream], level, option.reverse ? "in" : "out");
      });
    }
    if (ridingStream !== null) raise([ridingStream], 1.2, ridingBack ? "in" : "out");
    // A path the oracle lit: the stream of each step, whichever way its link runs.
    for (let i = 1; i < pathIds.length; i++) {
      const [a, b] = [pathIds[i - 1], pathIds[i]];
      const forward = out.get(a)?.filter((index) => list[index].link.target === b) ?? [];
      const back = out.get(b)?.filter((index) => list[index].link.target === a) ?? [];
      raise(forward.length > 0 ? forward : back, 1.4, forward.length > 0 ? "out" : "in");
    }
    streams.glow.needsUpdate = true;
    streams.focusColor.needsUpdate = true;
  }, [streams, world, selectedId, atBuildingId, rideMenu, rideFocus, ridingStream, ridingBack, mapView, pathIds]);

  useEffect(() => {
    const result = ping ? pingFrom(world.streams, world.layout, ping.buildingId) : null;
    if (!result) return;
    const now = sharedUniforms.uTime.value;
    const values = streams.ping.array as Float32Array;
    values.fill(NEVER);
    const beams = beamStreams(world.streams, world.model, result.sourceId);
    for (const index of result.streams) if (beams.has(index)) values.set([now, now + PING.hold], index * 2);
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
  ${OVERLAY}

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
    gl_FragColor = overlay(mix(vec3(0.55, 0.95, 1.0) * 1.6, vec3(0.2, 0.8, 1.0), uDay), strength);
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
        uDay: sharedUniforms.uDay,
      },
      transparent: true,
      blending: overlayBlending(),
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
