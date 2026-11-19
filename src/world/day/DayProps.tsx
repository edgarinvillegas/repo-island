// Trees, lamp posts and roof equipment: one instanced mesh per kind, lit and
// shaded like everything else in the sunny look. Leaves sway a little.
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { LoadedWorld } from "../../game/store";
import { DAY_PARS, HASH, OUTPUT, sharedUniforms } from "../shared";
import { placeProps } from "./propPlan";
import { CASTER_LAYER, SHADOW_PARS } from "./shadow";

export const propVertexShader = /* glsl */ `
  /** Colour of this part of the model, and 1 where it is leaves. */
  attribute vec3 aPaint;
  attribute float aLeaf;
  /** Per instance: a tint, and a 0..1 seed. */
  attribute vec4 aTint;
  uniform float uTime;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vPaint;
  varying float vLeaf;
  varying float vHeight;

  void main() {
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    // Leaves move with the wind, more at the top of the crown.
    float sway = aLeaf * position.y * 0.02;
    world.x += sin(uTime * 1.3 + world.z * 0.4 + aTint.a * 40.0) * sway;
    world.z += sin(uTime * 1.1 + world.x * 0.35 + aTint.a * 17.0) * sway;
    vWorld = world.xyz;
    vNormal = normalize(mat3(instanceMatrix) * normal);
    vPaint = aPaint * mix(vec3(1.0), aTint.rgb, aLeaf);
    vLeaf = aLeaf;
    vHeight = position.y;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const propFragmentShader = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vPaint;
  varying float vLeaf;
  varying float vHeight;
  /** Brightness of things that are lamps: only at night. */
  uniform float uLampGlow;
  ${HASH}
  ${DAY_PARS}
  ${SHADOW_PARS}

  void main() {
    vec3 N = normalize(vNormal);
    float lit = sunShadow(vWorld, vLeaf > 0.5 ? uSunDir : N) * cloudShade(vWorld);
    vec3 albedo = vPaint;
    vec3 color;
    if (vLeaf > 0.5) {
      // A crown is lit all round a little: light comes through the leaves.
      float sun = (0.35 + 0.65 * max(dot(N, uSunDir), 0.0)) * lit;
      float dapple = 0.82 + 0.36 * vnoise(vWorld.xz * 2.3 + vWorld.y * 1.7);
      // Darker inside and underneath.
      float depth = mix(0.55, 1.0, smoothstep(-0.5, 0.5, N.y));
      color = albedo * dapple * (uSunColor * sun + (uAmbient * 0.9 + uSunColor * 0.08) * depth);
    } else {
      color = dayLight(albedo, N, lit, 1.0);
    }
    // The pale head of a lamp post shines at night.
    color += vPaint * uLampGlow * uNight * step(0.9, vPaint.r) * step(0.5, vPaint.g) * 6.0;
    // Tail lights.
    color += vPaint * uLampGlow * uNight * step(0.3, vPaint.r) * step(vPaint.g, 0.01) * 5.0;
    gl_FragColor = vec4(applyFog(color, vWorld), 1.0);
    ${OUTPUT}
  }
`;

/** The pool of light a lamp post throws on the ground at night. */
const poolVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const poolFragment = /* glsl */ `
  uniform float uNight;
  uniform float uFogDensity;
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float pool = pow(max(1.0 - r, 0.0), 1.8) * smoothstep(0.35, 0.9, uNight);
    if (pool < 0.003) discard;
    float d = distance(cameraPosition, vWorld) * uFogDensity * 0.3;
    gl_FragColor = vec4(vec3(1.0, 0.8, 0.5) * pool * 0.42 * exp(-d * d), 1.0);
    ${OUTPUT}
  }
`;

/** Paints a geometry one colour and marks it as leaves or not, ready to be merged. */
export function painted(geometry: THREE.BufferGeometry, color: string, leaf: number): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const count = g.getAttribute("position").count;
  const c = new THREE.Color(color);
  const paint = new Float32Array(count * 3);
  const leaves = new Float32Array(count).fill(leaf);
  for (let i = 0; i < count; i++) paint.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("aPaint", new THREE.BufferAttribute(paint, 3));
  g.setAttribute("aLeaf", new THREE.BufferAttribute(leaves, 1));
  g.deleteAttribute("uv");
  return g;
}

/** A tree one unit tall: a trunk and a crown of three lumps. */
export function treeGeometry(): THREE.BufferGeometry {
  const lump = (x: number, y: number, z: number, r: number, squash: number) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    // Knock the lump out of round, so no two faces catch the light alike.
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const k = 1 + 0.16 * Math.sin(p.getX(i) * 31 + p.getY(i) * 17 + p.getZ(i) * 23);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * squash, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    return painted(g.translate(x, y, z), "#3d7526", 1);
  };
  return mergeGeometries([
    painted(new THREE.CylinderGeometry(0.035, 0.055, 0.5, 6).translate(0, 0.25, 0), "#5a4030", 0),
    lump(0, 0.66, 0, 0.3, 0.95),
    lump(0.17, 0.56, 0.08, 0.2, 0.9),
    lump(-0.15, 0.6, -0.1, 0.21, 0.9),
    lump(0.02, 0.86, -0.03, 0.17, 0.9),
  ]);
}

/** A lamp post in metres: a pole, an arm over the road and a head. */
function lampGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    painted(new THREE.CylinderGeometry(0.07, 0.1, 7, 6).translate(0, 3.5, 0), "#3b4046", 0),
    painted(new THREE.BoxGeometry(0.09, 0.09, 2.0).translate(0, 6.95, 0.95), "#3b4046", 0),
    painted(new THREE.BoxGeometry(0.34, 0.12, 0.7).translate(0, 6.88, 1.85), "#fffbe8", 0),
  ]);
}

/** A unit box standing on its base: an air conditioning unit or a tank, by its tint. */
function boxGeometry(): THREE.BufferGeometry {
  return painted(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), "#ffffff", 1);
}

export function DayProps({ world }: { world: LoadedWorld }) {
  const meshes = useMemo(() => {
    const props = placeProps(world.layout, (id) => world.model.buildings.get(id)!);
    const material = new THREE.ShaderMaterial({
      vertexShader: propVertexShader,
      fragmentShader: propFragmentShader,
      uniforms: { ...sharedUniforms, uLampGlow: { value: 0 } },
    });
    const lampMaterial = material.clone();
    lampMaterial.uniforms = { ...sharedUniforms, uLampGlow: { value: 1 } };
    const boxMaterial = new THREE.ShaderMaterial({
      vertexShader: propVertexShader.replace("float sway = aLeaf * position.y * 0.02;", "float sway = 0.0;").replace("vLeaf = aLeaf;", "vLeaf = 0.0;"),
      fragmentShader: propFragmentShader,
      uniforms: { ...sharedUniforms, uLampGlow: { value: 0 } },
    });
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const make = <T,>(
      geometry: THREE.BufferGeometry,
      mat: THREE.ShaderMaterial,
      items: T[],
      place: (item: T) => { x: number; y: number; z: number; sx: number; sy: number; sz: number; turn: number; tint: [number, number, number, number] },
    ) => {
      const mesh = new THREE.InstancedMesh(geometry, mat, items.length);
      const tints = new Float32Array(items.length * 4);
      items.forEach((item, i) => {
        const p = place(item);
        turn.setFromAxisAngle(up, p.turn);
        matrix.compose(new THREE.Vector3(p.x, p.y, p.z), turn, new THREE.Vector3(p.sx, p.sy, p.sz));
        mesh.setMatrixAt(i, matrix);
        tints.set(p.tint, i * 4);
      });
      geometry.setAttribute("aTint", new THREE.InstancedBufferAttribute(tints, 4));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.layers.enable(CASTER_LAYER);
      // Decoration: never in the way of pointing at a building.
      mesh.raycast = () => {};
      return mesh;
    };
    const trees = make(treeGeometry(), material, props.trees, (t) => ({
      x: t.x,
      y: 0,
      z: t.z,
      sx: t.size * (0.85 + 0.3 * t.seed),
      sy: t.size,
      sz: t.size * (0.85 + 0.3 * t.seed),
      turn: t.seed * Math.PI * 2,
      // From yellow-green to a deeper blue-green.
      tint: [0.75 + 0.45 * t.seed, 0.85 + 0.2 * ((t.seed * 7) % 1), 0.7 + 0.4 * ((t.seed * 13) % 1), t.seed],
    }));
    const lamps = make(lampGeometry(), lampMaterial, props.lamps, (l) => ({ x: l.x, y: 0, z: l.z, sx: 1, sy: 1, sz: 1, turn: l.turn, tint: [1, 1, 1, 0] }));
    const boxes = make(boxGeometry(), boxMaterial, props.roofBoxes, (b) => ({
      x: b.x,
      y: b.y,
      z: b.z,
      sx: b.w,
      sy: b.h,
      sz: b.d,
      turn: 0,
      tint: b.kind === 1 ? [0.5, 0.36, 0.26, 0] : [0.74, 0.75, 0.76, 0],
    }));
    // Light on the ground under each lamp's head, added to whatever is there.
    const poolMaterial = new THREE.ShaderMaterial({
      vertexShader: poolVertex,
      fragmentShader: poolFragment,
      uniforms: { uNight: sharedUniforms.uNight, uFogDensity: sharedUniforms.uFogDensity },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), poolMaterial, props.lamps.length);
    props.lamps.forEach((lamp, i) => {
      matrix.makeScale(19, 1, 19).setPosition(lamp.x + Math.sin(lamp.turn) * 1.85, 0.07, lamp.z + Math.cos(lamp.turn) * 1.85);
      pools.setMatrixAt(i, matrix);
    });
    pools.instanceMatrix.needsUpdate = true;
    pools.frustumCulled = false;
    pools.raycast = () => {};
    pools.renderOrder = -5;
    return { trees, lamps, boxes, pools, materials: [material, lampMaterial, boxMaterial, poolMaterial] };
  }, [world]);

  useEffect(
    () => () => {
      for (const mesh of [meshes.trees, meshes.lamps, meshes.boxes, meshes.pools]) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      for (const material of meshes.materials) material.dispose();
    },
    [meshes],
  );
  return (
    <>
      <primitive object={meshes.trees} />
      <primitive object={meshes.lamps} />
      <primitive object={meshes.boxes} />
      <primitive object={meshes.pools} />
    </>
  );
}
