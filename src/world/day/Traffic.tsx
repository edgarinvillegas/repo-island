// Cars on the streets and birds over the roofs of the sunny look. Both are
// moved in the vertex shader from the time alone, so they cost one draw each.
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { LoadedWorld } from "../../game/store";
import { sharedUniforms } from "../shared";
import { painted, propFragmentShader } from "./DayProps";
import { planTraffic } from "./trafficPlan";

const carVertex = /* glsl */ `
  attribute vec3 aPaint;
  /** 1 on the bodywork, which takes the car's own paint. */
  attribute float aLeaf;
  /** Centre (xy) and half size (zw) of the loop driven. */
  attribute vec4 aLoop;
  /** x: start 0..1, y: metres per second. */
  attribute vec2 aRun;
  attribute vec3 aTint;
  uniform float uTime;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vPaint;
  varying float vLeaf;
  varying float vHeight;

  void main() {
    float hw = aLoop.z;
    float hd = aLoop.w;
    float perimeter = 4.0 * (hw + hd);
    float s = fract(aRun.x + uTime * aRun.y / perimeter) * perimeter;
    // Round the rectangle with the kerb on the right.
    vec2 at;
    vec2 dir;
    if (s < 2.0 * hw) { at = vec2(-hw + s, -hd); dir = vec2(1.0, 0.0); }
    else if (s < 2.0 * hw + 2.0 * hd) { at = vec2(hw, -hd + s - 2.0 * hw); dir = vec2(0.0, 1.0); }
    else if (s < 4.0 * hw + 2.0 * hd) { at = vec2(hw - (s - 2.0 * hw - 2.0 * hd), hd); dir = vec2(-1.0, 0.0); }
    else { at = vec2(-hw, hd - (s - 4.0 * hw - 2.0 * hd)); dir = vec2(0.0, -1.0); }
    vec2 side = vec2(-dir.y, dir.x);
    // The model faces +x.
    vec2 ground = aLoop.xy + at + dir * position.x + side * position.z;
    vWorld = vec3(ground.x, position.y, ground.y);
    vec2 n = dir * normal.x + side * normal.z;
    vNormal = vec3(n.x, normal.y, n.y);
    vPaint = aPaint * mix(vec3(1.0), aTint, aLeaf);
    vLeaf = 0.0;
    vHeight = position.y;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const birdVertex = /* glsl */ `
  /** Centre (xy), radius and height of the circle flown. */
  attribute vec4 aCircle;
  /** x: angle at the start, y: a 0..1 seed. */
  attribute vec2 aBird;
  uniform float uTime;
  varying vec3 vWorld;

  void main() {
    float seed = aBird.y;
    float angle = aBird.x + uTime * (9.0 + 2.0 * seed) / aCircle.z;
    vec2 out_ = vec2(cos(angle), sin(angle));
    vec2 dir = vec2(-out_.y, out_.x);
    // Wings beat, and now and then are held still to glide.
    float beat = sin(uTime * (7.0 + 3.0 * seed) + seed * 40.0) * smoothstep(-0.2, 0.3, sin(uTime * 0.6 + seed * 20.0));
    vec3 p = position;
    p.y += abs(p.z) * beat * 0.55;
    vec2 ground = aCircle.xy + out_ * (aCircle.z + (seed - 0.5) * 16.0) + dir * p.x + out_ * p.z;
    vWorld = vec3(ground.x, aCircle.w + (seed - 0.5) * 9.0 + sin(uTime * 0.4 + seed * 9.0) * 2.0 + p.y, ground.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const birdFragment = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    gl_FragColor = vec4(vec3(0.06, 0.065, 0.08), 1.0);
  }
`;

/** A car facing +x, in metres: bodywork, a cabin of dark glass, wheels, lights and the shade under it. */
function carGeometry(): THREE.BufferGeometry {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, body = 0) =>
    painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color, body);
  return mergeGeometries([
    box(4.2, 0.72, 1.8, 0, 0.66, 0, "#ffffff", 1),
    box(2.3, 0.56, 1.62, -0.25, 1.3, 0, "#3c4a59"),
    box(2.1, 0.06, 1.5, -0.25, 1.6, 0, "#ffffff", 1),
    box(0.72, 0.62, 1.86, 1.25, 0.34, 0, "#222327"),
    box(0.72, 0.62, 1.86, -1.3, 0.34, 0, "#222327"),
    box(0.06, 0.16, 1.5, 2.1, 0.78, 0, "#fff6d8"),
    box(0.06, 0.14, 1.5, -2.1, 0.8, 0, "#a31515"),
    box(4.9, 0.03, 2.4, 0, 0.03, 0, "#08090b"),
  ]);
}

const PAINTS = ["#f2f2f0", "#c9ccd1", "#2a2d33", "#b3261e", "#1f4e9c", "#e9b10e", "#5c6b73", "#f2f2f0", "#8c2f39", "#2e6f4e"];

export function Traffic({ world }: { world: LoadedWorld }) {
  const scene = useMemo(() => {
    const plan = planTraffic(world.layout);
    const cars = carGeometry();
    const count = plan.cars.length;
    const loops = new Float32Array(count * 4);
    const runs = new Float32Array(count * 2);
    const tints = new Float32Array(count * 3);
    const color = new THREE.Color();
    plan.cars.forEach((car, i) => {
      loops.set([car.cx, car.cz, car.hw, car.hd], i * 4);
      runs.set([car.phase, car.speed], i * 2);
      color.set(PAINTS[Math.floor(car.paint * PAINTS.length) % PAINTS.length]);
      tints.set([color.r, color.g, color.b], i * 3);
    });
    const carMesh = new THREE.InstancedMesh(
      cars,
      new THREE.ShaderMaterial({ vertexShader: carVertex, fragmentShader: propFragmentShader, uniforms: { ...sharedUniforms, uLampGlow: { value: 1 } } }),
      count,
    );
    cars.setAttribute("aLoop", new THREE.InstancedBufferAttribute(loops, 4));
    cars.setAttribute("aRun", new THREE.InstancedBufferAttribute(runs, 2));
    cars.setAttribute("aTint", new THREE.InstancedBufferAttribute(tints, 3));

    // A bird: two wings meeting at the body, flying along +x.
    const bird = new THREE.BufferGeometry();
    bird.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0.35, 0, 0, -0.3, 0, 0, -0.1, 0, 0.95, 0.35, 0, 0, -0.1, 0, -0.95, -0.3, 0, 0]), 3));
    const total = plan.flocks.reduce((sum, flock) => sum + flock.birds, 0);
    const circles = new Float32Array(total * 4);
    const each = new Float32Array(total * 2);
    let at = 0;
    for (const flock of plan.flocks) {
      for (let i = 0; i < flock.birds; i++, at++) {
        circles.set([flock.x, flock.z, flock.radius, flock.height], at * 4);
        // The flock keeps together: a short arc of the circle.
        each.set([flock.phase + (i * 7) / flock.radius + ((i * 37) % 11) * 0.004, ((i * 61) % 17) / 17], at * 2);
      }
    }
    bird.setAttribute("aCircle", new THREE.InstancedBufferAttribute(circles, 4));
    bird.setAttribute("aBird", new THREE.InstancedBufferAttribute(each, 2));
    const birdMesh = new THREE.InstancedMesh(
      bird,
      new THREE.ShaderMaterial({ vertexShader: birdVertex, fragmentShader: birdFragment, uniforms: { uTime: sharedUniforms.uTime }, side: THREE.DoubleSide }),
      total,
    );
    for (const mesh of [carMesh, birdMesh]) {
      // Placed in the shader: the bounds mean nothing, and nothing here can be pointed at.
      mesh.frustumCulled = false;
      mesh.raycast = () => {};
    }
    return { carMesh, birdMesh };
  }, [world]);

  useEffect(
    () => () => {
      for (const mesh of [scene.carMesh, scene.birdMesh]) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        mesh.dispose();
      }
    },
    [scene],
  );
  return (
    <>
      <primitive object={scene.carMesh} />
      <primitive object={scene.birdMesh} />
    </>
  );
}
