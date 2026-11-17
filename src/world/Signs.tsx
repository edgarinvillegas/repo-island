// File names on the buildings: a neon sign on each wall near the street and
// the name laid flat on the roof for the view from above. All names are drawn
// once into one texture; every sign is an instance of one quad. Signs fade out
// when they would be too small to read, which also keeps the map uncluttered.
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { importance } from "../graph/connections";
import type { LoadedWorld } from "../game/store";
import { buildingParts } from "./buildings";
import { districtHue, paletteTheme } from "./palette";
import { DAY_PARS, FOG_PARS, HASH, OUTPUT, sharedUniforms } from "./shared";

const ATLAS = { width: 4096, height: 4096, cellW: 512, cellH: 64 };
/** Buildings that get a sign: what fits in the texture. The most important come first. */
export const MAX_SIGNS = (ATLAS.width / ATLAS.cellW) * (ATLAS.height / ATLAS.cellH);

const vertexShader = /* glsl */ `
  /** Corner of the label in the texture (uv) and its size. */
  attribute vec4 aCell;
  attribute vec3 aColor;
  /** 1 for a roof sign, 0 for a wall sign. */
  attribute float aRoof;
  varying vec2 vUv;
  varying vec3 vColor;
  varying vec3 vWorld;
  varying float vFade;

  void main() {
    vUv = aCell.xy + uv * aCell.zw;
    vColor = aColor;
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec3 centre = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    float textHeight = length(instanceMatrix[1].xyz);
    float away = distance(cameraPosition, centre);
    // Shown while the letters are tall enough on screen to be read.
    float readable = 1.0 - smoothstep(70.0, 110.0, away / textHeight);
    // Roof names are for the view from above: hidden until the camera is over the roofs.
    float above = smoothstep(25.0, 70.0, cameraPosition.y - centre.y);
    vFade = readable * mix(1.0, above, aRoof);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uAtlas;
  varying vec2 vUv;
  varying vec3 vColor;
  varying vec3 vWorld;
  varying float vFade;
  ${FOG_PARS}

  void main() {
    if (vFade < 0.02) discard;
    float ink = texture2D(uAtlas, vUv).r;
    // A dark plate behind the letters keeps them readable over lit windows.
    vec3 color = mix(vec3(0.01, 0.014, 0.03), mix(vColor, vec3(1.0), 0.45) * 1.05, ink);
    gl_FragColor = vec4(applyFog(color, vWorld), mix(0.8, 1.0, ink) * vFade);
    ${OUTPUT}
  }
`;

interface Label {
  /** Cell rectangle in uv space: x, y of the lower-left corner, width, height. */
  cell: [number, number, number, number];
  /** Width of the text over its height. */
  aspect: number;
}

/** Draws every label into one canvas, one cell each, shrinking long names to fit. */
function drawAtlas(labels: string[]): { canvas: HTMLCanvasElement; cells: Label[] } {
  const canvas = document.createElement("canvas");
  canvas.width = ATLAS.width;
  canvas.height = ATLAS.height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "middle";
  const columns = ATLAS.width / ATLAS.cellW;
  const pad = 12;
  const cells = labels.map((text, i) => {
    const x = (i % columns) * ATLAS.cellW;
    const y = Math.floor(i / columns) * ATLAS.cellH;
    let size = 44;
    ctx.font = `600 ${size}px ui-monospace, Menlo, Consolas, monospace`;
    let width = ctx.measureText(text).width;
    const room = ATLAS.cellW - 2 * pad;
    if (width > room) {
      size = Math.max(22, Math.floor((size * room) / width));
      ctx.font = `600 ${size}px ui-monospace, Menlo, Consolas, monospace`;
      width = ctx.measureText(text).width;
    }
    // Still too long at the smallest size: keep the end, which holds the file name.
    let shown = text;
    while (width > room && shown.length > 4) {
      shown = `…${shown.slice(2)}`;
      width = ctx.measureText(shown).width;
    }
    ctx.fillText(shown, x + pad, y + ATLAS.cellH / 2 + 2);
    const used = Math.min(ATLAS.cellW, width + 2 * pad);
    return {
      // The texture is flipped vertically on upload, so v counts from the bottom.
      cell: [x / ATLAS.width, 1 - (y + ATLAS.cellH) / ATLAS.height, used / ATLAS.width, ATLAS.cellH / ATLAS.height],
      aspect: used / ATLAS.cellH,
    } satisfies Label;
  });
  return { canvas, cells };
}

function buildSigns(world: LoadedWorld) {
  const { model, layout } = world;
  const chosen = [...model.buildings.values()]
    .sort((a, b) => importance(b) - importance(a) || b.lines - a.lines || a.id.localeCompare(b.id))
    .slice(0, MAX_SIGNS);
  const { canvas, cells } = drawAtlas(chosen.map((b) => b.label));
  const texture = new THREE.CanvasTexture(canvas);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 4;

  const districtColor = new Map(layout.districts.map((d) => [d.id, new THREE.Color(districtHue(d.colorIndex))]));
  const matrices: THREE.Matrix4[] = [];
  const cellData: number[] = [];
  const colors: number[] = [];
  const roofs: number[] = [];
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const normal = new THREE.Vector3();

  chosen.forEach((building, i) => {
    const lot = layout.lots.get(building.id);
    if (!lot) return;
    const label = cells[i];
    const color = districtColor.get(lot.districtId)!;
    const cx = lot.x + lot.w / 2;
    const cz = lot.z + lot.d / 2;
    /** Adds one sign: centre, direction the text runs, direction of its top, width available. */
    const add = (x: number, y: number, z: number, rx: number, rz: number, flat: boolean, room: number, maxHeight: number) => {
      const height = Math.min(maxHeight, room / label.aspect);
      const width = height * label.aspect;
      right.set(rx, 0, rz);
      if (flat) up.set(0, 0, 1);
      else up.set(0, 1, 0);
      normal.crossVectors(right, up);
      matrices.push(
        new THREE.Matrix4()
          .makeBasis(right.clone().multiplyScalar(width), up.clone().multiplyScalar(height), normal.clone())
          .setPosition(x, y, z),
      );
      cellData.push(...label.cell);
      colors.push(color.r, color.g, color.b);
      roofs.push(flat ? 1 : 0);
    };
    // Walls: a band just above head height, on all four sides of the lot.
    const y = Math.max(1.2, Math.min(3.6, lot.h - 1));
    const out = 0.12;
    add(cx, y, lot.z - out, -1, 0, false, lot.w * 0.92, 1.1);
    add(cx, y, lot.z + lot.d + out, 1, 0, false, lot.w * 0.92, 1.1);
    add(lot.x + lot.w + out, y, cz, 0, -1, false, lot.d * 0.92, 1.1);
    add(lot.x - out, y, cz, 0, 1, false, lot.d * 0.92, 1.1);
    // Roof: across the highest part, reading left to right on the default map.
    const parts = buildingParts(lot, building.complexity, building.role);
    const top = parts.reduce((best, p) => (p.y + p.h > best.y + best.h + 1e-6 ? p : best), parts[0]);
    add(top.cx, top.y + top.h + 0.15, top.cz, -1, 0, true, top.w * 0.94, top.d * 0.7);
  });

  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.setAttribute("aCell", new THREE.InstancedBufferAttribute(new Float32Array(cellData), 4));
  geometry.setAttribute("aColor", new THREE.InstancedBufferAttribute(new Float32Array(colors), 3));
  geometry.setAttribute("aRoof", new THREE.InstancedBufferAttribute(new Float32Array(roofs), 1));
  const material = new THREE.ShaderMaterial({
    vertexShader,
    // By day a far sign fades into the haze of the sky, not into the night.
    fragmentShader: paletteTheme() === "city" ? fragmentShader.replace(FOG_PARS, HASH + DAY_PARS) : fragmentShader,
    uniforms: { ...sharedUniforms, uAtlas: { value: texture } },
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.instanceMatrix.needsUpdate = true;
  // Signs are spread over the whole city; culling them as one would hide them all.
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.renderOrder = 3;
  return { mesh, material, geometry, texture };
}

export function Signs({ world }: { world: LoadedWorld }) {
  const signs = useMemo(() => buildSigns(world), [world]);
  useEffect(
    () => () => {
      signs.geometry.dispose();
      signs.material.dispose();
      signs.texture.dispose();
      signs.mesh.dispose();
    },
    [signs],
  );
  return <primitive object={signs.mesh} />;
}
