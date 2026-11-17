// Night sky dome with a glowing horizon and stars, plus the light beams that
// mark landmark towers.
import { roofTop } from "./buildings";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { LoadedWorld } from "../game/store";
import { districtHue, SKY } from "./palette";
import { FOG_PARS, HASH, OUTPUT, OVERLAY, overlayBlending, sharedUniforms } from "./shared";

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    // Rotate with the camera but never move, and sit on the far plane.
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = clip.xyww;
  }
`;

const skyFragment = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uFogColor;
  uniform float uTime;
  varying vec3 vDir;
  ${HASH}

  void main() {
    vec3 dir = normalize(vDir);
    float up = max(dir.y, 0.0);
    vec3 color = mix(uHorizon, uZenith, pow(up, 0.45));
    color = mix(color, uFogColor, smoothstep(0.08, 0.0, dir.y));

    // Stars: one candidate per cell of a grid wrapped around the dome.
    vec2 uv = vec2(atan(dir.z, dir.x), asin(clamp(dir.y, -1.0, 1.0))) * 90.0;
    vec2 cell = floor(uv);
    float chance = hash21(cell);
    vec2 offset = vec2(hash21(cell + 7.0), hash21(cell + 19.0)) - 0.5;
    float star = smoothstep(0.12, 0.0, length(fract(uv) - 0.5 - offset * 0.6));
    float twinkle = 0.7 + 0.3 * sin(uTime * 2.0 + chance * 60.0);
    color += vec3(0.8, 0.9, 1.0) * star * step(0.9, chance) * twinkle * smoothstep(0.05, 0.4, dir.y);

    gl_FragColor = vec4(color, 1.0);
    ${OUTPUT}
  }
`;

export function Sky() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        uniforms: {
          uTime: sharedUniforms.uTime,
          uFogColor: sharedUniforms.uFogColor,
          uZenith: { value: new THREE.Color(SKY.zenith) },
          uHorizon: { value: new THREE.Color(SKY.horizon) },
        },
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh material={material} frustumCulled={false} renderOrder={-20} raycast={() => null}>
      <sphereGeometry args={[1, 32, 16]} />
    </mesh>
  );
}

const beaconVertex = /* glsl */ `
  attribute vec3 aColor;
  varying vec3 vColor;
  varying vec3 vWorld;
  varying float vHeight;
  void main() {
    vColor = aColor;
    vHeight = position.y;
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const beaconFragment = /* glsl */ `
  uniform float uTime;
  varying vec3 vColor;
  varying vec3 vWorld;
  varying float vHeight;
  ${FOG_PARS}
  ${OVERLAY}
  void main() {
    float fade = pow(clamp(1.0 - vHeight, 0.0, 1.0), 1.6);
    float pulse = 0.8 + 0.2 * sin(uTime * 2.5 + vWorld.x * 0.05);
    vec3 color = mix(vColor, vec3(1.0), 0.45);
    // Fog only dims it. By day it is a faint column, not a light.
    float d = distance(cameraPosition, vWorld) * uFogDensity;
    gl_FragColor = overlay(color, fade * pulse * exp(-d * d) * mix(1.4, 0.5, uDay));
    ${OUTPUT}
  }
`;

const BEAM_WIDTH = 2.4;

/** A beam of light above each landmark, so key files are visible from anywhere. */
export function Beacons({ world }: { world: LoadedWorld }) {
  const mesh = useMemo(() => {
    const { layout } = world;
    const lots = [...layout.lots.values()].filter((lot) => lot.landmark);
    // Beam length follows the skyline so it suits a village as well as a metropolis.
    const beamHeight = Math.max(50, layout.maxHeight * 1.4);
    const colorIndex = new Map(layout.districts.map((d) => [d.id, d.colorIndex]));
    const geometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const colors = lots.flatMap((lot) =>
      new THREE.Color(districtHue(colorIndex.get(lot.districtId) ?? 0)).toArray(),
    );
    geometry.setAttribute("aColor", new THREE.InstancedBufferAttribute(new Float32Array(colors), 3));
    const material = new THREE.ShaderMaterial({
      vertexShader: beaconVertex,
      fragmentShader: beaconFragment,
      uniforms: sharedUniforms,
      transparent: true,
      blending: overlayBlending(),
      depthWrite: false,
    });
    const instanced = new THREE.InstancedMesh(geometry, material, lots.length);
    const matrix = new THREE.Matrix4();
    lots.forEach((lot, i) => {
      // From the highest part, like the mast and the streams.
      const b = world.model.buildings.get(lot.buildingId)!;
      const top = roofTop(lot, b.complexity, b.role);
      matrix.makeScale(BEAM_WIDTH, beamHeight, BEAM_WIDTH).setPosition(top.x, top.y, top.z);
      instanced.setMatrixAt(i, matrix);
    });
    instanced.instanceMatrix.needsUpdate = true;
    instanced.frustumCulled = false;
    // Beams are decoration: they must not block picking the building below.
    instanced.raycast = () => {};
    return instanced;
  }, [world]);

  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    },
    [mesh],
  );
  return <primitive object={mesh} />;
}
