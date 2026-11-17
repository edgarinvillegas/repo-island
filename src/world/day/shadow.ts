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
    // The more a surface is side-on to the sun, the further off: there one
    // texel of the picture is stretched over a long strip of wall.
    float side = 1.0 - clamp(dot(normal, uSunDir), 0.0, 1.0);
    vec4 p = uShadowMatrix * vec4(worldPos + normal * uShadowTexel.y * (1.6 + 7.0 * side * side), 1.0);
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
    float depth = p.z - 0.00035;
    // Softer on side-on walls, where the picture's texels show as steps.
    float t = uShadowTexel.x * (1.0 + 2.5 * side * side);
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
    // Past the edge of the picture there are no shadows: fade out before it.
    float rim = max(abs(p.x - 0.5), abs(p.y - 0.5));
    return mix(sum / 10.0, 1.0, smoothstep(0.44, 0.5, rim));
  }
`;
