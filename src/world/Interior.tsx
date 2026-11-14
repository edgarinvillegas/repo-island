// Draws the inside of one building: the terraced hall, a screen over every
// terminal and the signs. Mounted only while the player is indoors.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useGame, type LoadedWorld } from "../game/store";
import { INTERIOR, type InteriorPlan, type Terminal } from "./interiorPlan";
import { neonColor } from "./palette";
import { FOG_PARS, OUTPUT, sharedUniforms } from "./shared";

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
    vec3 color = vec3(0.012, 0.016, 0.03) + uColor * 0.025 * (1.0 + up);
    color += uColor * line * mix(0.3, 0.75, up) * uGlow;
    gl_FragColor = vec4(applyFog(color, vWorld), 1.0);
    ${OUTPUT}
  }
`;

function hallMaterial(color: THREE.Color, glow: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: hallVertex,
    fragmentShader: hallFragment,
    uniforms: { ...sharedUniforms, uColor: { value: color }, uGlow: { value: glow } },
  });
}

const FONT = "ui-monospace, Menlo, Consolas, monospace";

/** Text painted on a canvas: white on near-black, tinted by the material. */
function labelTexture(
  width: number,
  height: number,
  lines: Array<{ text: string; size: number; weight?: number; alpha?: number }>,
  frame = true,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(20, 24, 40, 0.92)";
  ctx.fillRect(0, 0, width, height);
  if (frame) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(3, height * 0.03);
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
    ctx.fillStyle = `rgba(255, 255, 255, ${line.alpha ?? 1})`;
    ctx.fillText(text, width / 2, y + (line.size * 1.3) / 2);
    y += line.size * 1.3;
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

const lineLabel = (terminal: Terminal): string => {
  const range = terminal.node.lineRange;
  if (terminal.kind === "desk") return "front desk";
  return range ? `${terminal.node.type} · lines ${range[0]}–${range[1]}` : terminal.node.type;
};

const READ = new THREE.Color("#8dffc4");
const GOLD = new THREE.Color("#ffd24a");

interface Built {
  group: THREE.Group;
  screens: Map<string, THREE.MeshBasicMaterial>;
  dispose: () => void;
}

function buildHall(world: LoadedWorld, plan: InteriorPlan): Built {
  const I = INTERIOR;
  const district = world.layout.districts.find(
    (d) => d.id === world.model.buildings.get(plan.buildingId)?.districtId,
  );
  const neon = new THREE.Color(neonColor(district?.colorIndex ?? 0));
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Unit box standing on the ground plane, as in the city.
  const box = keep(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
  const quad = keep(new THREE.PlaneGeometry(1, 1));
  const floorMaterial = keep(hallMaterial(neon, 1));
  const wallMaterial = keep(hallMaterial(neon, 0.45));
  const stepMaterial = keep(hallMaterial(new THREE.Color("#ffffff").lerp(neon, 0.5), 1.4));
  const pedestalMaterial = keep(new THREE.MeshBasicMaterial({ color: "#0b1024" }));

  const addBox = (
    material: THREE.Material,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    base: number,
    top: number,
  ) => {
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
  // The lobby floor is a slab sunk into the ground.
  addBox(floorMaterial, r.x - I.wall, r.x + r.w + I.wall, r.z - I.wall, r.z + r.d + I.wall, -0.5, 0);
  for (const b of plan.boxes) {
    if (b.kind === "terminal") {
      // A pedestal on the floor the terminal belongs to.
      addBox(pedestalMaterial, b.minX, b.maxX, b.minZ, b.maxZ, b.top - I.terminalHeight, b.top);
    } else {
      const material = b.kind === "wall" ? wallMaterial : b.kind === "step" ? stepMaterial : floorMaterial;
      addBox(material, b.minX, b.maxX, b.minZ, b.maxZ, 0, b.top);
    }
  }

  // A screen over every terminal, readable from both sides.
  const screens = new Map<string, THREE.MeshBasicMaterial>();
  for (const terminal of plan.terminals) {
    const texture = keep(
      labelTexture(384, 192, [
        { text: lineLabel(terminal), size: 22, weight: 500, alpha: 0.75 },
        { text: terminal.node.name, size: 44, weight: 700 },
      ]),
    );
    // Above head height, so the player's own body never hides the name.
    const y = terminal.y + I.terminalHeight + 1.2;
    const material = addSign(texture, neon.clone(), terminal.x, y, terminal.z - 0.03, 1.7, 0.85, -1);
    const back = new THREE.Mesh(quad, material);
    back.position.set(terminal.x, y, terminal.z + 0.03);
    back.scale.set(1.7, 0.85, 1);
    group.add(back);
    screens.set(terminal.node.id, material);
  }

  // Each terrace has its name on the riser, on both sides of the steps.
  for (const floor of plan.floors.slice(1)) {
    const texture = keep(
      labelTexture(
        768,
        192,
        [
          { text: `floor ${floor.index} · ${floor.node?.type ?? "group"}`, size: 26, weight: 500, alpha: 0.7 },
          { text: floor.title, size: 64, weight: 700 },
        ],
        false,
      ),
    );
    const w = Math.min(6.4, r.w / 2 - I.stairWidth / 2 - 0.8);
    const offset = I.stairWidth / 2 + 0.4 + w / 2;
    for (const side of [-1, 1]) {
      addSign(texture, neon.clone().multiplyScalar(1.3), cx + side * offset, floor.y - I.rise / 2, floor.rect.z - 0.03, w, w / 4, -1);
    }
  }

  // The building's name is on the far wall; the way out glows behind the player.
  const building = world.model.buildings.get(plan.buildingId)!;
  const rooms = building.rooms.length;
  const banner = keep(
    labelTexture(1024, 256, [
      { text: building.node.name, size: 96, weight: 700 },
      {
        text: `${rooms} room${rooms === 1 ? "" : "s"} · ${plan.floors.length} floor${plan.floors.length === 1 ? "" : "s"}`,
        size: 34,
        weight: 500,
        alpha: 0.75,
      },
    ]),
  );
  // High on the back wall, where it is in view from the door and from every floor.
  const bannerWidth = Math.min(14, r.w - 2);
  addSign(banner, neon.clone().multiplyScalar(1.5), cx, plan.height - 0.6 - bannerWidth / 8, r.z + r.d - 0.03, bannerWidth, bannerWidth / 4, -1);
  const exit = keep(labelTexture(256, 256, [{ text: "EXIT", size: 70, weight: 700 }, { text: "to the street", size: 24, weight: 500, alpha: 0.8 }]));
  addSign(exit, new THREE.Color("#ffffff").multiplyScalar(1.4), cx, 1.5, r.z + 0.03, plan.door.w, 3, 1);

  return { group, screens, dispose: () => disposables.forEach((item) => item.dispose()) };
}

export function Interior({ world, plan }: { world: LoadedWorld; plan: InteriorPlan }) {
  const hall = useMemo(() => buildHall(world, plan), [world, plan]);
  useEffect(() => hall.dispose, [hall]);

  const seen = useGame((s) => s.seen);
  const terminalId = useGame((s) => s.terminalId);
  const tourMode = useGame((s) => s.tourMode);
  const tourAt = useGame((s) => s.tourAt);
  /** Rooms the current tour step points at: their screens turn gold. */
  const wanted = useMemo(() => {
    const step = tourMode === "on" ? world.tour.steps[tourAt.step] : undefined;
    return new Set(step?.stops.flatMap((stop) => stop.roomIds) ?? []);
  }, [world, tourMode, tourAt]);

  const base = useMemo(() => {
    const district = world.layout.districts.find(
      (d) => d.id === world.model.buildings.get(plan.buildingId)?.districtId,
    );
    return new THREE.Color(neonColor(district?.colorIndex ?? 0));
  }, [world, plan]);

  useFrame(() => {
    const pulse = 1.1 + 0.5 * Math.sin(sharedUniforms.uTime.value * 5);
    for (const [id, material] of hall.screens) {
      if (wanted.has(id) && !seen.has(id)) material.color.copy(GOLD).multiplyScalar(pulse);
      else if (id === terminalId) material.color.set("#ffffff").multiplyScalar(1.7);
      else if (seen.has(id)) material.color.copy(READ).multiplyScalar(0.55);
      else material.color.copy(base).multiplyScalar(id === plan.buildingId ? 1.5 : 1.15);
    }
  });

  return <primitive object={hall.group} />;
}
