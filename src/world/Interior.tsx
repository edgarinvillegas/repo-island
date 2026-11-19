// Draws the inside of one building: the hall, a pad for every function and
// class with its name over it, the calls between them as paths on the floor,
// the portals to the files this one uses and the list of who uses it.
// Mounted only while the player is indoors. In the neon look it is a dark hall
// of light; in the sunny look a bright atrium open to the sky, with painted
// platforms and coloured boards. The sunny hall is lit the same at any hour.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { lessonRoomOf, useAi } from "../game/ai/store";
import { useGame, type LoadedWorld } from "../game/store";
import { INTERIOR, padLinks, surfaceAt, type InteriorPlan, type Pad } from "./interiorPlan";
import { LINK_COLORS, districtHue, paletteTheme } from "./palette";
import { FOG_PARS, OUTPUT, OVERLAY, overlayBlending, sharedUniforms } from "./shared";

const hallVertex = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  void main() {
    vNormal = normal;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const hallFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uGlow;
  varying vec3 vWorld;
  varying vec3 vNormal;
  ${FOG_PARS}

  void main() {
    // A neon grid on every surface, two metres to a square.
    vec2 plane = abs(vNormal.y) > 0.5 ? vWorld.xz : (abs(vNormal.x) > 0.5 ? vWorld.zy : vWorld.xy);
    vec2 q = plane / 2.0;
    vec2 d = abs(fract(q - 0.5) - 0.5) / max(fwidth(q), 1e-4);
    float line = 1.0 - min(min(d.x, d.y), 1.0);
    float up = step(0.5, vNormal.y);
    vec3 color = vec3(0.012, 0.016, 0.03) + uColor * 0.02 * (1.0 + up);
    color += uColor * line * mix(0.25, 0.4, up) * uGlow;
    gl_FragColor = vec4(applyFog(color, vWorld), 1.0);
    ${OUTPUT}
  }
`;

/** The sunny hall: a polished floor, pale walls with a band of the district's colour, tile joints. */
const dayHallFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uGlow;
  varying vec3 vWorld;
  varying vec3 vNormal;

  void main() {
    vec2 plane = abs(vNormal.y) > 0.5 ? vWorld.xz : (abs(vNormal.x) > 0.5 ? vWorld.zy : vWorld.xy);
    vec2 q = plane / 2.0;
    vec2 d = abs(fract(q - 0.5) - 0.5) / max(fwidth(q), 1e-4);
    float joint = 1.0 - min(min(d.x, d.y), 1.0);
    float up = step(0.5, vNormal.y);
    // Walls: lighter towards the open top, the two directions a shade apart.
    vec3 wall = vec3(0.9, 0.89, 0.86) * (abs(vNormal.x) > 0.5 ? 0.88 : 1.0) * mix(0.8, 1.0, smoothstep(0.0, 7.0, vWorld.y));
    float band = 1.0 - smoothstep(1.0, 1.04, vWorld.y);
    wall = mix(wall, mix(uColor, vec3(0.85), 0.25) * 0.9, band);
    wall = mix(wall, vec3(0.3), (1.0 - smoothstep(0.12, 0.14, vWorld.y)) * 0.8);
    vec3 ground = mix(vec3(0.6, 0.59, 0.57), uColor, 0.07);
    // A soft sheen across the floor, as from the sky above.
    ground *= 0.94 + 0.1 * sin(vWorld.x * 0.21 + vWorld.z * 0.13);
    vec3 color = mix(wall, ground, up) * (1.0 - joint * mix(0.07, 0.16, up));
    gl_FragColor = vec4(color, 1.0);
    ${OUTPUT}
  }
`;

function hallMaterial(color: THREE.Color, glow: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: hallVertex,
    fragmentShader: paletteTheme() === "city" ? dayHallFragment : hallFragment,
    uniforms: { ...sharedUniforms, uColor: { value: color }, uGlow: { value: glow } },
  });
}

const padVertex = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec2 vSize;
  void main() {
    vNormal = normal;
    vUv = uv;
    vSize = vec2(length(modelMatrix[0].xyz), length(modelMatrix[2].xyz));
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const padFragment = /* glsl */ `
  uniform vec3 uColor;
  /** How bright the pad is: about 1 at rest. */
  uniform float uLevel;
  /** 1 for a pad the rest of the project can reach: a bright bar on its door side. */
  uniform float uExported;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec2 vSize;
  ${FOG_PARS}

  void main() {
    vec3 color;
    if (vNormal.y > 0.5) {
      // Top: a dim fill inside a bright border, the same width whatever the pad's size.
      vec2 edge = min(vUv, 1.0 - vUv) * vSize;
      float border = 1.0 - smoothstep(0.12, 0.2, min(edge.x, edge.y));
      // The box's top face has v = 1 towards -z, which is the door side.
      float bar = uExported * step((1.0 - vUv.y) * vSize.y, 0.5) * step(0.2, edge.x);
      color = uColor * (0.07 + 0.11 * uLevel) + uColor * border * 0.9 * uLevel + vec3(1.0) * bar * 0.55 * uLevel;
    } else {
      color = uColor * 0.35 * uLevel;
    }
    gl_FragColor = vec4(applyFog(color, vWorld), 1.0);
    ${OUTPUT}
  }
`;

/** A pad of the sunny hall: a painted platform, paler inside a border of its colour. */
const dayPadFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uLevel;
  uniform float uExported;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec2 vUv;
  varying vec2 vSize;

  void main() {
    vec3 color;
    // A brighter pad is a stronger colour, and past 1 it starts to glow.
    float strong = clamp(uLevel, 0.0, 1.0);
    vec3 paint = uColor * (0.75 + 0.45 * uLevel);
    if (vNormal.y > 0.5) {
      vec2 edge = min(vUv, 1.0 - vUv) * vSize;
      float border = 1.0 - smoothstep(0.14, 0.2, min(edge.x, edge.y));
      float bar = uExported * step((1.0 - vUv.y) * vSize.y, 0.5) * step(0.2, edge.x);
      vec3 fill = mix(vec3(0.7, 0.69, 0.67), mix(vec3(0.95), uColor, 0.4), 0.35 + 0.65 * strong);
      color = mix(fill, paint, border);
      color = mix(color, vec3(0.12, 0.14, 0.2), bar * 0.85);
    } else {
      // Sides: the two directions a shade apart, so the platform reads as solid.
      color = paint * (abs(vNormal.x) > 0.5 ? 0.6 : 0.74) * mix(0.6, 1.0, strong);
    }
    gl_FragColor = vec4(color, 1.0);
    ${OUTPUT}
  }
`;

const pathVertex = /* glsl */ `
  attribute float aAlong;
  varying float vAlong;
  varying vec2 vUv;
  void main() {
    vAlong = aAlong;
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  }
`;

const pathFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uLevel;
  varying float vAlong;
  varying vec2 vUv;
  ${OVERLAY}

  void main() {
    // Dashes run from the caller to the callee.
    float dash = smoothstep(0.35, 0.5, fract(vAlong / 1.4 - uTime * 1.3));
    float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
    float strength = (0.3 + 0.9 * dash) * smoothstep(0.0, 0.5, across) * uLevel;
    gl_FragColor = overlay(uColor, strength);
    ${OUTPUT}
  }
`;

const FONT = "ui-monospace, Menlo, Consolas, monospace";

interface TextLine {
  text: string;
  size: number;
  weight?: number;
  alpha?: number;
}

/**
 * Text painted on a canvas and tinted by the material: white on near-black in
 * the neon look (letters of light), dark on white in the sunny one (a board
 * in the material's colour).
 */
function labelTexture(width: number, height: number, lines: TextLine[], frame = true): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const day = paletteTheme() === "city";
  const ink = day ? "16, 21, 34" : "255, 255, 255";
  ctx.fillStyle = day ? "rgba(255, 255, 255, 0.97)" : "rgba(20, 24, 40, 0.92)";
  ctx.fillRect(0, 0, width, height);
  if (frame) {
    ctx.strokeStyle = `rgb(${ink})`;
    ctx.lineWidth = Math.max(3, Math.min(width, height) * 0.03);
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, width - ctx.lineWidth, height - ctx.lineWidth);
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const total = lines.reduce((sum, line) => sum + line.size * 1.3, 0);
  let y = (height - total) / 2;
  for (const line of lines) {
    let size = line.size;
    ctx.font = `${line.weight ?? 600} ${size}px ${FONT}`;
    // Long names shrink to fit, down to a floor, then are cut.
    const room = width * 0.9;
    const measured = ctx.measureText(line.text).width;
    if (measured > room) size = Math.max(line.size * 0.5, (size * room * 0.98) / measured);
    ctx.font = `${line.weight ?? 600} ${size}px ${FONT}`;
    let text = line.text;
    while (text.length > 4 && ctx.measureText(text).width > room) text = `${text.slice(0, -2)}…`;
    ctx.fillStyle = `rgba(${ink}, ${line.alpha ?? 1})`;
    ctx.fillText(text, width / 2, y + (line.size * 1.3) / 2);
    y += line.size * 1.3;
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** The glow of a portal: bright at the floor, fading upwards, inside a frame. Tinted by the material. */
function portalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const fade = ctx.createLinearGradient(0, 128, 0, 0);
  fade.addColorStop(0, "rgba(255, 255, 255, 0.75)");
  fade.addColorStop(0.6, "rgba(255, 255, 255, 0.22)");
  fade.addColorStop(1, "rgba(255, 255, 255, 0.1)");
  const day = paletteTheme() === "city";
  // By day: a doorway in the material's colour, brightest at the floor, in a darker frame.
  ctx.fillStyle = day ? "#8a8a8a" : "#04050c";
  ctx.fillRect(0, 0, 96, 128);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 96, 128);
  ctx.strokeStyle = day ? "#4a4a4a" : "#ffffff";
  ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, 91, 123);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const kindLabel = (pad: Pad): string => {
  const range = pad.node.lineRange;
  if (pad.kind === "file") return "this file";
  const reach = pad.exported ? " · exported" : "";
  return range ? `${pad.node.type} · lines ${range[0]}–${range[1]}${reach}` : `${pad.node.type}${reach}`;
};

const READ = new THREE.Color("#8dffc4");
const GOLD = new THREE.Color("#ffd24a");
const WHITE = new THREE.Color("#ffffff");
// Link colours differ per look, so they are read when a hall is built, not here.
const CALLS = new THREE.Color();
const CALLERS = new THREE.Color();

interface PadLook {
  pad: Pad;
  slab: THREE.ShaderMaterial;
  sign: THREE.MeshBasicMaterial;
}

interface PathLook {
  from: string;
  to: string;
  material: THREE.ShaderMaterial;
}

interface PortalLook {
  buildingId: string;
  frame: THREE.MeshBasicMaterial;
  sign: THREE.MeshBasicMaterial;
}

interface Built {
  group: THREE.Group;
  pads: PadLook[];
  paths: PathLook[];
  portals: PortalLook[];
  dispose: () => void;
}

/** Where the straight line from one pad's centre to another's leaves the first pad. */
function edgePoint(pad: Pad, towardX: number, towardZ: number): { x: number; z: number } {
  const dx = towardX - pad.x;
  const dz = towardZ - pad.z;
  const scale = Math.min(
    Math.abs(dx) > 1e-6 ? pad.w / 2 / Math.abs(dx) : Infinity,
    Math.abs(dz) > 1e-6 ? pad.d / 2 / Math.abs(dz) : Infinity,
    1,
  );
  // Start a little inside the border, so the path visibly leaves the pad.
  return { x: pad.x + dx * scale * 0.8, z: pad.z + dz * scale * 0.8 };
}

/** A ribbon lying on the floor from one pad to another, following platforms up and down, with an arrow head. */
function pathGeometry(plan: InteriorPlan, from: Pad, to: Pad): THREE.BufferGeometry {
  const a = edgePoint(from, to.x, to.z);
  const b = edgePoint(to, from.x, from.z);
  const length = Math.max(0.01, Math.hypot(b.x - a.x, b.z - a.z));
  const ux = (b.x - a.x) / length;
  const uz = (b.z - a.z) / length;
  // Right of the direction of travel: two opposite calls lie side by side.
  const rx = -uz;
  const rz = ux;
  const shift = 0.28;
  const half = 0.13;
  const head = Math.min(0.9, length * 0.4);
  const positions: number[] = [];
  const uvs: number[] = [];
  const along: number[] = [];
  const indices: number[] = [];
  const steps = Math.max(2, Math.ceil(length / 0.35));
  for (let i = 0; i <= steps; i++) {
    const s = Math.min(length - head, (i / steps) * (length - head));
    const x = a.x + ux * s + rx * shift;
    const z = a.z + uz * s + rz * shift;
    // Rising edges are taken a step early, so the ribbon never dips into a platform.
    const y = Math.max(surfaceAt(plan, x, z), surfaceAt(plan, x + ux * 0.35, z + uz * 0.35)) + 0.05;
    positions.push(x - rx * half, y, z - rz * half, x + rx * half, y, z + rz * half);
    uvs.push(0, 0, 0, 1);
    along.push(s, s);
    if (i < steps) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  // Arrow head, pointing at the callee.
  const base = positions.length / 3;
  const s = length - head;
  const tipX = b.x + rx * shift;
  const tipZ = b.z + rz * shift;
  const y = surfaceAt(plan, tipX, tipZ) + 0.06;
  const bx = a.x + ux * s + rx * shift;
  const bz = a.z + uz * s + rz * shift;
  positions.push(bx - rx * 0.42, y, bz - rz * 0.42, bx + rx * 0.42, y, bz + rz * 0.42, tipX, y, tipZ);
  uvs.push(0, 0.5, 0, 0.5, 0, 0.5);
  along.push(s, s, length);
  indices.push(base, base + 1, base + 2);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("aAlong", new THREE.Float32BufferAttribute(along, 1));
  geometry.setIndex(indices);
  return geometry;
}

function buildHall(world: LoadedWorld, plan: InteriorPlan): Built {
  const I = INTERIOR;
  const { model } = world;
  const building = model.buildings.get(plan.buildingId)!;
  const district = world.layout.districts.find((d) => d.id === building.districtId);
  const neon = new THREE.Color(districtHue(district?.colorIndex ?? 0));
  CALLS.set(LINK_COLORS.out);
  CALLERS.set(LINK_COLORS.in);
  const day = paletteTheme() === "city";
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Unit box standing on the ground plane, as in the city.
  const box = keep(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
  const quad = keep(new THREE.PlaneGeometry(1, 1));
  const floorMaterial = keep(hallMaterial(neon, 0.55));
  const wallMaterial = keep(hallMaterial(neon, 0.45));

  const addBox = (material: THREE.Material, minX: number, maxX: number, minZ: number, maxZ: number, base: number, top: number) => {
    const mesh = new THREE.Mesh(box, material);
    mesh.position.set((minX + maxX) / 2, base, (minZ + maxZ) / 2);
    mesh.scale.set(maxX - minX, top - base, maxZ - minZ);
    group.add(mesh);
  };
  /** A flat sign. `facing` 1 looks towards +z, -1 towards the door. */
  const addSign = (
    texture: THREE.Texture,
    color: THREE.Color,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    facing: 1 | -1,
  ): THREE.MeshBasicMaterial => {
    const material = keep(new THREE.MeshBasicMaterial({ map: texture, color, toneMapped: false }));
    const mesh = new THREE.Mesh(quad, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, 1);
    if (facing < 0) mesh.rotation.y = Math.PI;
    group.add(mesh);
    return material;
  };

  const r = plan.rect;
  const cx = r.x + r.w / 2;
  const back = r.z + r.d;
  // The hall floor is a slab sunk into the ground.
  addBox(floorMaterial, r.x - I.wall, r.x + r.w + I.wall, r.z - I.wall, back + I.wall, -0.5, 0);
  for (const b of plan.boxes) {
    if (b.kind === "wall") addBox(wallMaterial, b.minX, b.maxX, b.minZ, b.maxZ, 0, b.top);
  }

  // Pads and platforms, each with its own material so it can change colour.
  const pads: PadLook[] = plan.pads.map((pad) => {
    const slab = keep(
      new THREE.ShaderMaterial({
        vertexShader: padVertex,
        fragmentShader: day ? dayPadFragment : padFragment,
        uniforms: {
          ...sharedUniforms,
          uColor: { value: neon.clone() },
          uLevel: { value: 1 },
          uExported: { value: pad.exported ? 1 : 0 },
        },
      }),
    );
    const base = pad.platformId ? I.platformTop : 0;
    addBox(slab, pad.x - pad.w / 2, pad.x + pad.w / 2, pad.z - pad.d / 2, pad.z + pad.d / 2, base, pad.y);

    // The name floats over the pad's far edge, above head height, readable from both sides.
    const big = pad.kind === "class";
    const texture = keep(
      labelTexture(big ? 640 : 384, big ? 240 : 192, [
        { text: kindLabel(pad), size: big ? 26 : 22, weight: 500, alpha: 0.75 },
        { text: pad.node.name, size: big ? 56 : 44, weight: 700 },
      ]),
    );
    const w = big ? 3.2 : 1.9;
    const h = big ? 1.2 : 0.95;
    // A class is named over the front strip of its platform; everything else over its far edge.
    const z = pad.kind === "class" ? pad.z - pad.d / 2 + 0.5 : pad.z + pad.d / 2 - 0.25;
    const y = pad.y + (pad.kind === "class" ? 3.5 : 2.5);
    const sign = addSign(texture, neon.clone(), pad.x, y, z - 0.02, w, h, -1);
    const reverse = new THREE.Mesh(quad, sign);
    reverse.position.set(pad.x, y, z + 0.02);
    reverse.scale.set(w, h, 1);
    group.add(reverse);
    return { pad, slab, sign };
  });

  // Calls between rooms of the file: paths on the floor.
  const padOf = new Map(plan.pads.map((pad) => [pad.node.id, pad]));
  const paths: PathLook[] = plan.calls.map((call) => {
    const material = keep(
      new THREE.ShaderMaterial({
        vertexShader: pathVertex,
        fragmentShader: pathFragment,
        uniforms: { uTime: sharedUniforms.uTime, uDay: sharedUniforms.uDay, uColor: { value: CALLS.clone() }, uLevel: { value: 1 } },
        transparent: true,
        blending: overlayBlending(),
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const mesh = new THREE.Mesh(keep(pathGeometry(plan, padOf.get(call.from)!, padOf.get(call.to)!)), material);
    mesh.renderOrder = 3;
    group.add(mesh);
    return { from: call.from, to: call.to, material };
  });

  // Portals in the back wall: one per file this one uses.
  const out = new THREE.Color(LINK_COLORS.out);
  const glow = keep(portalTexture());
  const portals: PortalLook[] = plan.portals.map((portal) => {
    const target = model.buildings.get(portal.buildingId)!;
    const frame = addSign(glow, out.clone(), portal.x, 2, portal.z - 0.04, portal.w, 4, -1);
    const texture = keep(
      labelTexture(512, 192, [
        { text: "uses · walk in to ride there", size: 22, weight: 500, alpha: 0.75 },
        { text: target.label, size: 46, weight: 700 },
      ]),
    );
    const sign = addSign(texture, out.clone(), portal.x, 4.75, portal.z - 0.05, portal.w + 0.9, 1.4, -1);
    return { buildingId: portal.buildingId, frame, sign };
  });
  if (plan.portals.length === 0 || plan.morePortals > 0) {
    const text =
      plan.portals.length === 0
        ? "This file uses no other file"
        : `and ${plan.morePortals} more file${plan.morePortals === 1 ? "" : "s"}: see the details panel outside`;
    const texture = keep(labelTexture(1024, 96, [{ text, size: 36, weight: 500, alpha: 0.85 }], false));
    const w = Math.min(8.5, r.w - 2);
    addSign(texture, out.clone().multiplyScalar(0.9), cx, plan.portals.length === 0 ? 2.4 : 6, back - 0.04, w, w / 10.67, -1);
  }

  // The building's name is high on the far wall, in view from the door.
  const rooms = building.rooms.length;
  const banner = keep(
    labelTexture(1024, 256, [
      { text: building.node.name, size: 96, weight: 700 },
      {
        text: `${rooms} room${rooms === 1 ? "" : "s"} · ${plan.calls.length} call${plan.calls.length === 1 ? "" : "s"} inside · door to back: callers first`,
        size: 30,
        weight: 500,
        alpha: 0.75,
      },
    ]),
  );
  const bannerWidth = Math.min(10, r.w - 2);
  addSign(banner, neon.clone().multiplyScalar(1.5), cx, plan.height - 0.5 - bannerWidth / 8, back - 0.03, bannerWidth, bannerWidth / 4, -1);

  // The door wall: the way out, and who uses this file on either side of it.
  const exit = keep(labelTexture(256, 256, [{ text: "EXIT", size: 70, weight: 700 }, { text: "to the street", size: 24, weight: 500, alpha: 0.8 }]));
  addSign(exit, WHITE.clone().multiplyScalar(1.4), cx, 1.5, r.z + 0.03, plan.door.w, 3, 1);
  const perBoard = 7;
  const boardWidth = Math.min(6.5, r.w / 2 - plan.door.w / 2 - 1.2);
  const named = plan.users.slice(0, 2 * perBoard);
  const hidden = plan.users.length - named.length;
  const board = (ids: string[], side: -1 | 1, note: string | null) => {
    const lines: TextLine[] = [{ text: side < 0 || named.length <= perBoard ? `used by ${plan.users.length}` : "used by, continued", size: 26, weight: 500, alpha: 0.7 }];
    for (const id of ids) lines.push({ text: model.buildings.get(id)!.label, size: 34, weight: 600 });
    if (note) lines.push({ text: note, size: 24, weight: 500, alpha: 0.7 });
    const texture = keep(labelTexture(512, 448, lines));
    addSign(texture, new THREE.Color(LINK_COLORS.in), cx + side * (plan.door.w / 2 + 0.6 + boardWidth / 2), 2.6, r.z + 0.03, boardWidth, (boardWidth * 448) / 512, 1);
  };
  if (plan.users.length === 0) {
    const texture = keep(labelTexture(512, 448, [{ text: "used by", size: 26, weight: 500, alpha: 0.7 }, { text: "no other file", size: 34 }]));
    addSign(texture, new THREE.Color(LINK_COLORS.in), cx - (plan.door.w / 2 + 0.6 + boardWidth / 2), 2.6, r.z + 0.03, boardWidth, (boardWidth * 448) / 512, 1);
  } else {
    // Seen from inside, the door wall's left is at +x.
    board(named.slice(0, perBoard), 1, named.length <= perBoard && hidden > 0 ? `and ${hidden} more` : null);
    if (named.length > perBoard) board(named.slice(perBoard), -1, hidden > 0 ? `and ${hidden} more` : null);
  }

  return { group, pads, paths, portals, dispose: () => disposables.forEach((item) => item.dispose()) };
}

export function Interior({ world, plan }: { world: LoadedWorld; plan: InteriorPlan }) {
  const hall = useMemo(() => buildHall(world, plan), [world, plan]);
  useEffect(() => hall.dispose, [hall]);

  const read = useGame((s) => s.read);
  const padId = useGame((s) => s.padId);
  const tourMode = useGame((s) => s.tourMode);
  const tourAt = useGame((s) => s.tourAt);
  /** The room the lesson's current step is about: its pad turns gold. */
  const lessonRoom = useAi((s) => lessonRoomOf(s.lesson));
  /** Rooms the current tour step points at: their pads turn gold. */
  const wanted = useMemo(() => {
    const step = tourMode === "on" ? world.tour.steps[tourAt.step] : undefined;
    return new Set(step?.stops.flatMap((stop) => stop.roomIds) ?? []);
  }, [world, tourMode, tourAt]);

  /** What the pad under the player links to: rooms of this file, and other files. */
  const focus = useMemo(() => {
    const room = padId && padId !== plan.buildingId ? padId : null;
    const links = room ? padLinks(plan, room) : { calls: [], callers: [] };
    const outside = room ? (world.model.outside.get(room) ?? []) : [];
    return {
      room,
      calls: new Set(links.calls),
      callers: new Set(links.callers),
      files: new Set(outside.filter((edge) => edge.direction === "out").map((edge) => edge.buildingId)),
    };
  }, [world, plan, padId]);

  const base = useMemo(() => {
    const district = world.layout.districts.find((d) => d.id === world.model.buildings.get(plan.buildingId)?.districtId);
    return new THREE.Color(districtHue(district?.colorIndex ?? 0));
  }, [world, plan]);

  useFrame(() => {
    const time = sharedUniforms.uTime.value;
    const pulse = 1.1 + 0.5 * Math.sin(time * 5);
    for (const { pad, slab, sign } of hall.pads) {
      const id = pad.node.id;
      const color = slab.uniforms.uColor.value as THREE.Color;
      let level = pad.kind === "class" ? 0.55 : 1;
      if (id === lessonRoom || (wanted.has(id) && !read.has(id))) {
        color.copy(GOLD);
        level = pulse;
      } else if (id === padId) {
        color.copy(WHITE);
        level = pad.kind === "class" ? 0.9 : 1.5;
      } else if (focus.calls.has(id)) {
        color.copy(CALLS);
        level = 1.2 + 0.3 * Math.sin(time * 4);
      } else if (focus.callers.has(id)) {
        color.copy(CALLERS);
        level = 1.2;
      } else if (read.has(id)) {
        color.copy(READ);
        level *= focus.room ? 0.45 : 0.7;
      } else {
        color.copy(base);
        level *= focus.room ? 0.5 : 1;
      }
      slab.uniforms.uLevel.value = level;
      sign.color.copy(color).multiplyScalar(Math.min(1.7, 0.5 + level * 0.75));
    }
    for (const path of hall.paths) {
      const color = path.material.uniforms.uColor.value as THREE.Color;
      const leaving = path.from === focus.room;
      const arriving = path.to === focus.room;
      color.copy(arriving ? CALLERS : CALLS);
      path.material.uniforms.uLevel.value = leaving || arriving ? 1.5 : focus.room ? 0.2 : 0.7;
    }
    for (const portal of hall.portals) {
      const lit = focus.files.has(portal.buildingId);
      portal.frame.color.set(LINK_COLORS.out).multiplyScalar(lit ? 1.7 + 0.5 * Math.sin(time * 5) : 0.85 + 0.12 * Math.sin(time * 2));
      portal.sign.color.set(LINK_COLORS.out).multiplyScalar(lit ? 1.7 : 1.05);
    }
  });

  return <primitive object={hall.group} />;
}
