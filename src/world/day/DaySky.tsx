// The daytime sky: a dome with the sun, the glow around it and drifting
// clouds. It also hands the light of the hour to every daylight shader.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { DAY_PARS, HASH, OUTPUT, sharedUniforms } from "../shared";
import { useRef } from "react";
import { useGame } from "../../game/store";
import { useTheme } from "../../game/theme";
import { advanceHour, sunAt, TIMES, type SunState } from "./sun";

/** Writes the light of an hour into the uniforms every daylight material shares. */
export function applySun(state: SunState): void {
  sharedUniforms.uSunDir.value.set(...state.dir);
  sharedUniforms.uSunColor.value.setRGB(...state.sun);
  sharedUniforms.uAmbient.value.setRGB(...state.ambient);
  sharedUniforms.uSkyZenith.value.setRGB(...state.zenith);
  sharedUniforms.uSkyHorizon.value.setRGB(...state.horizon);
  sharedUniforms.uSunGlow.value.setRGB(...state.glow);
  sharedUniforms.uNight.value = state.night;
}

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    // Rotate with the camera but never move, and sit on the far plane.
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = clip.xyww;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vDir;
  ${HASH}
  ${DAY_PARS}

  void main() {
    vec3 dir = normalize(vDir);
    vec3 color = skyColor(dir);

    // The sun's disc, far brighter than anything else so it blooms.
    float toSun = dot(dir, uSunDir);
    color += uSunColor * 24.0 * smoothstep(0.99972, 0.99986, toSun) * (1.0 - smoothstep(0.1, 0.45, uNight));
    // At night the same light is the moon, and the stars are out.
    float dark = smoothstep(0.6, 1.0, uNight);
    color += vec3(0.85, 0.9, 1.0) * 2.2 * smoothstep(0.99962, 0.99974, toSun) * dark;
    vec2 starUv = vec2(atan(dir.z, dir.x), asin(clamp(dir.y, -1.0, 1.0))) * 90.0;
    vec2 starCell = floor(starUv);
    float chance = hash21(starCell);
    vec2 offset = vec2(hash21(starCell + 7.0), hash21(starCell + 19.0)) - 0.5;
    float star = smoothstep(0.12, 0.0, length(fract(starUv) - 0.5 - offset * 0.6));
    color += vec3(0.8, 0.9, 1.0) * star * step(0.9, chance) * (0.7 + 0.3 * sin(uTime * 2.0 + chance * 60.0)) * smoothstep(0.05, 0.4, dir.y) * dark;

    // Clouds: one layer, seen where the view ray meets it.
    if (dir.y > 0.0) {
      vec2 p = (cameraPosition.xz + dir.xz / max(dir.y, 0.05) * CLOUD_HEIGHT) / CLOUD_SCALE;
      float cover = cloudCover(p);
      // Thinner towards the sun means that side of the cloud is lit.
      float towards = cloudCover(p + normalize(uSunDir.xz + 0.0001) * 0.05);
      float lit = clamp(0.55 + (cover - towards) * 1.6, 0.0, 1.0);
      vec3 shade = uAmbient * 0.95 + uSkyHorizon * 0.25;
      vec3 bright = uSunColor * 0.78 + uAmbient * 0.6;
      // Near the sun the light shines through the thin edges.
      float through = pow(max(toSun, 0.0), 12.0) * (1.0 - cover);
      vec3 cloud = mix(shade, bright, lit) + uSunGlow * through * 0.8;
      float far = smoothstep(0.015, 0.2, dir.y);
      color = mix(color, mix(skyColor(dir), cloud, 0.35 + 0.65 * far), cover * smoothstep(0.0, 0.06, dir.y));
      // Clouds hide the stars behind them (the moon shows through, as a glow).
    }

    gl_FragColor = vec4(color, 1.0);
    ${OUTPUT}
  }
`;

/** Sun and sky as lights, for the few things drawn with stock materials (the penguin). */
export function DayLights() {
  const sun = useMemo(() => new THREE.DirectionalLight(), []);
  const sky = useMemo(() => new THREE.HemisphereLight(), []);
  useFrame(() => {
    const u = sharedUniforms;
    sun.position.copy(u.uSunDir.value).multiplyScalar(100);
    // Stock materials divide by pi; the daylight shaders do not.
    sun.color.copy(u.uSunColor.value);
    sun.intensity = Math.PI;
    sky.color.copy(u.uAmbient.value);
    const bounce = u.uSunColor.value;
    const air = u.uAmbient.value;
    sky.groundColor.setRGB(bounce.r * 0.16 + air.r * 0.3, bounce.g * 0.16 + air.g * 0.3, bounce.b * 0.16 + air.b * 0.3);
    sky.intensity = Math.PI;
  });
  return (
    <>
      <primitive object={sun} />
      <primitive object={sky} />
    </>
  );
}

export function DaySky() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: sharedUniforms,
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  // The hour shown glides to the one chosen; with "day passes" it keeps moving.
  const hour = useRef<number | null>(null);
  useFrame((_, delta) => {
    const chosen = useTheme.getState().timeOfDay;
    const dt = Math.min(delta, 0.1);
    if (hour.current === null) hour.current = chosen === "cycle" ? TIMES.afternoon : TIMES[chosen];
    else if (chosen === "cycle") hour.current = advanceHour(hour.current, dt);
    else hour.current += (TIMES[chosen] - hour.current) * (1 - Math.exp(-dt * 2.2));
    // Indoors it is always afternoon: the hall is lit the same at any hour.
    applySun(sunAt(useGame.getState().interior ? TIMES.afternoon : hour.current));
  });
  return (
    <mesh material={material} frustumCulled={false} renderOrder={-20} raycast={() => null}>
      <sphereGeometry args={[1, 32, 16]} />
    </mesh>
  );
}
