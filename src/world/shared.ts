// Uniforms and shader snippets shared by every world material, so fog and
// time stay in step across the city, the ground and the beacons.
import * as THREE from "three";
import { SKY } from "./palette";

export const sharedUniforms = {
  uTime: { value: 0 },
  uFogColor: { value: new THREE.Color(SKY.fog) },
  /** Set per frame by the camera rig: thinner haze the higher the view. */
  uFogDensity: { value: 0.0005 },
};

export const FOG_PARS = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  vec3 applyFog(vec3 color, vec3 worldPos) {
    float d = distance(cameraPosition, worldPos) * uFogDensity;
    // Clamped so one stray pixel can never flood the bloom pass.
    return mix(uFogColor, clamp(color, 0.0, 8.0), exp(-d * d));
  }
`;

export const HASH = /* glsl */ `
  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
`;

/** Output stage: lets three apply tone mapping and colour space when needed. */
export const OUTPUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;
