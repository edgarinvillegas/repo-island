// The sun's shadows, shared by every daylight material: one depth picture of
// the city taken from the sun (see Shadows.tsx), looked up by each surface.

/** Layer of the things that cast a shadow: the shadow pass draws only these. */
export const CASTER_LAYER = 1;

/** GLSL: sunShadow(worldPos, normal) is 1 in the sun and 0 in shadow. */
export const SHADOW_PARS = /* glsl */ `
  uniform sampler2D uShadowMap;
  uniform mat4 uShadowMatrix;
  /** x: one texel of the map in uv, y: its size on the ground in metres, z: 1 when there is a map. */
  uniform vec3 uShadowTexel;

  float shadowTap(vec2 uv, float depth) {
    return step(depth, texture2D(uShadowMap, uv).r);
  }

  float sunShadow(vec3 worldPos, vec3 normal) {
    if (uShadowTexel.z < 0.5) return 1.0;
    // Looked up a little off the surface, so a wall does not shade itself.
    vec4 p = uShadowMatrix * vec4(worldPos + normal * uShadowTexel.y * 1.6, 1.0);
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
    float depth = p.z - 0.00035;
    float t = uShadowTexel.x;
    float sum = 0.0;
    // A soft edge: nine taps in a ring-and-centre pattern, about two texels wide.
    sum += shadowTap(p.xy, depth) * 2.0;
    sum += shadowTap(p.xy + vec2(t, 0.0) * 1.5, depth);
    sum += shadowTap(p.xy - vec2(t, 0.0) * 1.5, depth);
    sum += shadowTap(p.xy + vec2(0.0, t) * 1.5, depth);
    sum += shadowTap(p.xy - vec2(0.0, t) * 1.5, depth);
    sum += shadowTap(p.xy + vec2(t, t), depth);
    sum += shadowTap(p.xy + vec2(-t, t), depth);
    sum += shadowTap(p.xy + vec2(t, -t), depth);
    sum += shadowTap(p.xy - vec2(t, t), depth);
    return sum / 10.0;
  }
`;
