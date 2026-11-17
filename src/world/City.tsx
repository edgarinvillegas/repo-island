// Every building in one instanced draw call. A custom shader paints lit
// windows, neon roof trims and the hover/selection glow. A building is dark
// until the player comes close (seen: an outline and a few windows) and fully
// lit once its code or diagram was opened (understood). Inspecting one makes
// connected ones flare, and on the map everything else steps back.
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { ROLES } from "../graph/role";
import type { Mark } from "../game/missions/play";
import { useGame, type LoadedWorld } from "../game/store";
import { live } from "../player/live";
import { buildingParts, roofTop } from "./buildings";
import { dayFragmentShader } from "./day/cityShader";
import { CASTER_LAYER } from "./day/shadow";
import { MARK_COLORS, districtHue, paletteTheme } from "./palette";
import { FOG_PARS, HASH, OUTPUT, sharedUniforms } from "./shared";
import { PING, pingFrom } from "./streamNet";

/** Marks that switch a building's own lights off: what a deleted file takes down. */
const DARK_MARKS: ReadonlySet<Mark> = new Set<Mark>(["target", "hit", "missed"]);

/** Light-up time for a building not yet seen or understood: never. */
const UNLIT = 1e9;
/** Light-up time for one seen or understood in an earlier session: long ago. */
const LIT_BEFORE = -1e4;

const vertexShader = /* glsl */ `
  attribute vec3 aColor;
  /** x: seed 0..1, y: building index, z: 1 for landmarks and 2 for their spires, w: height / tallest. */
  attribute vec4 aInfo;
  /** Time the building was understood: its lights come fully on. */
  attribute float aLitAt;
  /** Time the building was first seen: its outline and a few windows come on. */
  attribute float aSeenAt;
  varying float vSeen;
  /** rgb: colour of the sonar flare, a: time it starts. */
  attribute vec4 aPing;
  /** 1 for the inspected building and those connected to it. */
  attribute float aLinked;
  /** Index of the building's role: picks the wall style. */
  attribute float aRole;
  varying float vRole;
  /** rgb: colour of a mission mark. a: 0 none, 1 glowing, 2 gone dark with a glowing edge. */
  attribute vec4 aMark;
  varying vec4 vMark;
  uniform float uTime;
  uniform float uPingEnd;
  uniform float uSelected;
  uniform float uHovered;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vLocal;
  varying vec3 vSize;
  varying vec3 vColor;
  varying vec4 vInfo;
  varying float vSelected;
  varying float vHovered;
  varying float vLitAge;
  varying vec4 vPing;
  varying float vLinked;

  void main() {
    vLinked = aLinked;
    vRole = aRole;
    vMark = aMark;
    vLitAge = uTime - aLitAt;
    vSeen = clamp((uTime - aSeenAt) / 1.2, 0.0, 1.0);
    float flare = smoothstep(0.0, 0.25, uTime - aPing.a) * (1.0 - smoothstep(uPingEnd, uPingEnd + 1.5, uTime));
    vPing = vec4(aPing.rgb, flare);
    vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vLocal = position * vSize;
    vNormal = normal;
    vColor = aColor;
    vInfo = aInfo;
    vSelected = step(abs(aInfo.y - uSelected), 0.5);
    vHovered = step(abs(aInfo.y - uHovered), 0.5);
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vLocal;
  varying vec3 vSize;
  varying vec3 vColor;
  varying vec4 vInfo;
  varying float vSelected;
  varying float vHovered;
  varying float vLitAge;
  varying float vSeen;
  varying vec4 vPing;
  varying float vLinked;
  varying float vRole;
  varying vec4 vMark;
  /** 0..1: how far the buildings not connected to the inspected one step back. */
  uniform float uDim;
  ${FOG_PARS}
  ${HASH}

  void main() {
    float seed = vInfo.x;
    float landmark = min(vInfo.z, 1.0);
    bool spire = vInfo.z > 1.5;
    vec3 trim = mix(vColor, vec3(1.0, 0.95, 0.8), landmark * 0.6);
    // The lights come on from the street upwards when the player first arrives.
    float sweep = vLitAge * 70.0 - vWorld.y;
    float power = clamp(sweep / 10.0, 0.0, 1.0);
    float near = distance(cameraPosition, vWorld);
    float front = exp(-abs(sweep) / 2.5) * step(0.0, vLitAge) * step(vLitAge, 8.0);
    // Never seen: barely there (landmarks a little clearer). Seen: a clear
    // outline. Understood: full neon.
    float dim = max(mix(0.05, 0.3, landmark), 0.45 * vSeen);
    float neon = mix(dim, 1.0, power);
    vec3 body = mix(vec3(0.012, 0.016, 0.03), vColor * 0.05, 0.3);
    vec3 color;

    if (spire) {
      // Landmark mast: always on, with a blinking warning light at the tip.
      float tip = smoothstep(vSize.y - 2.2, vSize.y - 1.8, vLocal.y);
      float blink = step(0.5, fract(uTime * 0.7 + seed));
      color = trim * (0.9 + 0.5 * sin(vLocal.y * 1.2 - uTime * 5.0));
      color = mix(color, vec3(3.0, 0.25, 0.2) * (0.25 + blink), tip);
    } else if (vNormal.y > 0.5) {
      // Roof: taller buildings get a brighter fill, so height reads from orbit.
      vec2 halfSize = vSize.xz * 0.5;
      float edge = min(halfSize.x - abs(vLocal.x), halfSize.y - abs(vLocal.z));
      float aa = fwidth(edge);
      float rimWidth = 0.7 + landmark * 0.6;
      float rim = 1.0 - smoothstep(rimWidth, rimWidth + aa * 1.5 + 0.05, edge);
      float fill = 0.1 + 0.55 * vInfo.w + landmark * 0.25;
      // Only an understood roof is filled, so the map tells the states apart:
      // dark, outlined, solid.
      color = body * 2.0 + vColor * fill * 0.6 * mix(0.08, 1.0, power) + trim * rim * (1.6 + landmark) * neon;
      // Sonar flare: mostly the roof's edge, so standing on it does not blind.
      color += vPing.rgb * vPing.a * (0.25 + 1.5 * rim) * (0.7 + 0.3 * sin(uTime * 6.0));
    } else if (vNormal.y < -0.5) {
      color = body;
    } else {
      // Walls: a grid of windows, some lit, fading to an average glow far away.
      bool alongZ = abs(vNormal.x) > 0.5;
      float u = alongZ ? vLocal.z : vLocal.x;
      float width = alongZ ? vSize.z : vSize.x;
      // Wall style by role: 1 test, 2 docs, 3 config, 4 api, 5 ui, 6 data, 7 infra, 8 entry.
      bool isTest = abs(vRole - 1.0) < 0.5;
      bool isDocs = abs(vRole - 2.0) < 0.5;
      bool isApi = abs(vRole - 4.0) < 0.5;
      bool isUi = abs(vRole - 5.0) < 0.5;
      bool isData = abs(vRole - 6.0) < 0.5;
      bool isPlant = abs(vRole - 3.0) < 0.5 || abs(vRole - 7.0) < 0.5;
      bool isEntry = abs(vRole - 8.0) < 0.5;
      // UI: big panes. API: narrow slits. Docs: long shelves.
      float paneWidth = isUi ? 5.6 : isApi ? 1.5 : isDocs ? 9.0 : 2.8;
      float paneHeight = isUi ? 5.2 : isDocs ? 2.3 : 3.4;
      float columns = max(1.0, floor(width / paneWidth));
      vec2 grid = vec2((u / width + 0.5) * columns, vWorld.y / paneHeight);
      vec2 cell = floor(grid);
      vec2 f = fract(grid);
      float face = alongZ ? 17.0 : 53.0;
      float random = hash21(cell + seed * 97.0 + face);
      float litShare = mix(0.22, 0.6, hash21(vec2(seed * 31.0, face)));
      // Glass fronts are mostly lit; bunkers, plants and tanks barely have windows.
      litShare = isUi ? 0.85 : isPlant ? litShare * 0.3 : isData ? 0.0 : litShare;
      // A seen building has only a few of its windows on, and dimmer.
      float lit = step(1.0 - litShare * mix(0.22, 1.0, power), random);
      float pane = smoothstep(0.1, 0.2, f.x) * smoothstep(0.9, 0.8, f.x)
                 * smoothstep(0.22, 0.32, f.y) * smoothstep(0.86, 0.76, f.y);
      float detail = max(fwidth(grid.x), fwidth(grid.y));
      float windows = mix(lit * pane, litShare * 0.4, smoothstep(0.3, 1.1, detail));
      vec3 glass = mix(vec3(1.0, 0.8, 0.5), vColor, 0.25 + 0.6 * hash21(cell.yx + seed * 13.0));
      float brightness = 0.5 + 1.5 * hash21(cell + 3.1 + seed);

      float shade = alongZ ? 1.0 : 0.6;
      // Right in front of the camera a lit window would bloom into a white blob.
      float glare = mix(0.4, 1.0, smoothstep(6.0, 70.0, near));
      color = body * (0.6 + shade) + glass * windows * brightness * glare * mix(mix(0.03, 0.45, vSeen), 1.0, power);
      // Neon band under each roof edge and a glow where the building meets the street.
      float band = smoothstep(vSize.y - 1.4, vSize.y - 1.0, vLocal.y);
      color += trim * band * (1.8 + landmark) * neon;
      color += vColor * 0.1 * exp(-vWorld.y * 0.5) * mix(0.3, 1.0, power);
      float mark = mix(0.25, 1.0, power) * glare;
      // Tanks: glowing hoops. Bunkers and plants: hazard stripes along the base.
      if (isData) color += trim * smoothstep(0.12, 0.0, abs(fract(vWorld.y / 4.5) - 0.5)) * 0.6 * mark;
      if (isPlant) {
        float stripe = step(0.5, fract((u + vWorld.y) / 1.6));
        color += vec3(1.0, 0.62, 0.1) * stripe * (1.0 - smoothstep(1.6, 1.9, vWorld.y)) * 0.8 * mark;
      }
      // Tests: cross-bracing. Entry points: a bright stripe up the middle of each wall.
      if (isTest) {
        float brace = min(abs(fract((u + vWorld.y) / 6.0) - 0.5), abs(fract((u - vWorld.y) / 6.0) - 0.5));
        color += trim * smoothstep(0.035, 0.0, brace) * 0.55 * mark;
      }
      if (isEntry) color += trim * smoothstep(0.09, 0.04, abs(u / width)) * 1.4 * mark;
      // Sonar flare on walls: a bright band under the roof.
      color += vPing.rgb * vPing.a * band * 2.5;
    }

    color += trim * front * 1.6;
    // Sonar flare on the walls: only a faint tint.
    color += vPing.rgb * vPing.a * (abs(vNormal.y) < 0.5 ? 0.1 : 0.0);

    // Kept gentle: at street level a hovered wall can fill the whole screen.
    color += (vColor * 0.1 + vec3(0.02)) * vHovered;
    float pulse = 0.75 + 0.25 * sin(uTime * 4.0);
    // Strong on the roof so it reads on the map; light on walls, which fill
    // the screen when the player stands in front of the building.
    // Standing on the roof, the wash fades out so the roof keeps its look.
    float wash = vNormal.y > 0.5 ? 0.4 * smoothstep(30.0, 220.0, near) : 0.1;
    color = mix(color, vec3(1.0) * pulse + vColor * 0.6, vSelected * wash);
    color *= 1.0 - 0.8 * uDim * (1.0 - vLinked) * (1.0 - step(0.5, vMark.a));

    // Mission marks: a glowing edge in the mark's colour; "broken" buildings go dark first.
    if (vMark.a > 0.5 && !spire) {
      float edgeGlow = 0.0;
      if (vNormal.y > 0.5) {
        vec2 halfRoof = vSize.xz * 0.5;
        float inset = min(halfRoof.x - abs(vLocal.x), halfRoof.y - abs(vLocal.z));
        edgeGlow = 0.3 + 1.5 * (1.0 - smoothstep(1.3, 1.8, inset));
      } else if (vNormal.y > -0.5) {
        edgeGlow = 0.1 + 1.6 * smoothstep(vSize.y - 2.4, vSize.y - 1.8, vLocal.y) + 0.6 * exp(-vWorld.y * 0.35);
      }
      if (vMark.a > 1.5) color *= 0.08;
      color += vMark.rgb * edgeGlow * (0.75 + 0.25 * sin(uTime * 5.0));
    }

    gl_FragColor = vec4(applyFog(color, vWorld), 1.0);
    ${OUTPUT}
  }
`;

interface CityMesh {
  mesh: THREE.InstancedMesh;
  material: THREE.ShaderMaterial;
  /** Instance index to building id. */
  owner: string[];
  /** Building id to the index the shader compares against. */
  indexOf: Map<string, number>;
  /** Building id to its instances. */
  instancesOf: Map<string, number[]>;
  litAt: THREE.InstancedBufferAttribute;
  seenAt: THREE.InstancedBufferAttribute;
  ping: THREE.InstancedBufferAttribute;
  linked: THREE.InstancedBufferAttribute;
  mark: THREE.InstancedBufferAttribute;
}

function buildCity(world: LoadedWorld): CityMesh {
  const { model, layout } = world;
  const districtColor = new Map(
    layout.districts.map((d) => [d.id, new THREE.Color(districtHue(d.colorIndex))]),
  );
  const indexOf = new Map<string, number>();
  const instancesOf = new Map<string, number[]>();
  const owner: string[] = [];
  const colors: number[] = [];
  const info: number[] = [];
  const roles: number[] = [];
  const matrices: THREE.Matrix4[] = [];
  const matrix = new THREE.Matrix4();

  for (const lot of layout.lots.values()) {
    const building = model.buildings.get(lot.buildingId)!;
    const index = indexOf.size;
    indexOf.set(lot.buildingId, index);
    const color = districtColor.get(lot.districtId)!;
    const instances: number[] = [];
    instancesOf.set(lot.buildingId, instances);
    const add = (cx: number, cz: number, w: number, d: number, y: number, h: number, kind: number) => {
      matrix.makeScale(w, h, d).setPosition(cx, y, cz);
      instances.push(matrices.push(matrix.clone()) - 1);
      owner.push(lot.buildingId);
      colors.push(color.r, color.g, color.b);
      info.push(lot.seed, index, kind, lot.h / layout.maxHeight);
      roles.push(ROLES.indexOf(building.role));
    };
    for (const part of buildingParts(lot, building.complexity, building.role)) {
      add(part.cx, part.cz, part.w, part.d, part.y, part.h, lot.landmark ? 1 : 0);
    }
    if (lot.landmark) {
      // A mast on the roof marks the buildings most of the project depends on.
      const side = Math.min(1.6, Math.max(0.7, Math.min(lot.w, lot.d) * 0.06));
      // On the highest part, where the beams start: the middle of the lot may be a gap.
      const top = roofTop(lot, building.complexity, building.role);
      add(top.x, top.z, side, side, top.y, Math.max(10, lot.h * 0.22), 2);
    }
  }

  // Unit box standing on the ground plane.
  const geometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  geometry.setAttribute("aColor", new THREE.InstancedBufferAttribute(new Float32Array(colors), 3));
  geometry.setAttribute("aInfo", new THREE.InstancedBufferAttribute(new Float32Array(info), 4));
  geometry.setAttribute("aRole", new THREE.InstancedBufferAttribute(new Float32Array(roles), 1));
  const litAt = new THREE.InstancedBufferAttribute(new Float32Array(matrices.length).fill(UNLIT), 1);
  const ping = new THREE.InstancedBufferAttribute(new Float32Array(matrices.length * 4).fill(UNLIT), 4);
  const seenAt = new THREE.InstancedBufferAttribute(new Float32Array(matrices.length).fill(UNLIT), 1);
  geometry.setAttribute("aLitAt", litAt);
  geometry.setAttribute("aSeenAt", seenAt);
  geometry.setAttribute("aPing", ping);
  const linked = new THREE.InstancedBufferAttribute(new Float32Array(matrices.length), 1);
  geometry.setAttribute("aLinked", linked);
  const mark = new THREE.InstancedBufferAttribute(new Float32Array(matrices.length * 4), 4);
  geometry.setAttribute("aMark", mark);
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: paletteTheme() === "city" ? dayFragmentShader : fragmentShader,
    uniforms: {
      ...sharedUniforms,
      uSelected: { value: -1 },
      uHovered: { value: -1 },
      uPingEnd: { value: -UNLIT },
      uDim: { value: 0 },
    },
  });
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.computeBoundingBox();
  mesh.layers.enable(CASTER_LAYER);
  return { mesh, material, owner, indexOf, instancesOf, litAt, seenAt, ping, linked, mark };
}

export function City({ world }: { world: LoadedWorld }) {
  const city = useMemo(() => buildCity(world), [world]);
  const selectedId = useGame((s) => s.selectedId);
  const hoveredId = useGame((s) => s.hoveredId);
  const seen = useGame((s) => s.seen);
  const understood = useGame((s) => s.understood);
  const ping = useGame((s) => s.ping);
  const marks = useGame((s) => s.marks);

  // Mission marks: options to pick from, tags, and what a reveal turned dark.
  useEffect(() => {
    const values = city.mark.array as Float32Array;
    values.fill(0);
    const color = new THREE.Color();
    for (const [id, kind] of marks) {
      color.set(MARK_COLORS[kind]);
      for (const instance of city.instancesOf.get(id) ?? []) {
        values.set([color.r, color.g, color.b, DARK_MARKS.has(kind) ? 2 : 1], instance * 4);
      }
    }
    city.mark.needsUpdate = true;
  }, [city, marks]);

  useEffect(
    () => () => {
      city.mesh.geometry.dispose();
      city.material.dispose();
      city.mesh.dispose();
    },
    [city],
  );
  useEffect(() => {
    city.material.uniforms.uSelected.value = selectedId ? (city.indexOf.get(selectedId) ?? -1) : -1;
    city.material.uniforms.uHovered.value = hoveredId ? (city.indexOf.get(hoveredId) ?? -1) : -1;
  }, [city, selectedId, hoveredId]);

  // Lights: on at once for buildings seen or understood before, switched on now for new ones.
  const shown = useRef<{ city: CityMesh; seen: Set<string>; understood: Set<string> } | null>(null);
  useEffect(() => {
    const first = shown.current?.city !== city;
    if (first) shown.current = { city, seen: new Set(), understood: new Set() };
    const now = sharedUniforms.uTime.value;
    const sync = (attribute: THREE.InstancedBufferAttribute, wanted: ReadonlySet<string>, ids: Set<string>) => {
      const values = attribute.array as Float32Array;
      const setAll = (id: string, value: number) => {
        for (const instance of city.instancesOf.get(id) ?? []) values[instance] = value;
      };
      for (const id of wanted) {
        if (ids.has(id)) continue;
        ids.add(id);
        setAll(id, first ? LIT_BEFORE : now);
      }
      // Progress was reset: everything no longer in the set goes dark again.
      for (const id of ids) {
        if (wanted.has(id)) continue;
        ids.delete(id);
        setAll(id, UNLIT);
      }
      attribute.needsUpdate = true;
    };
    sync(city.seenAt, seen, shown.current!.seen);
    sync(city.litAt, understood, shown.current!.understood);
  }, [city, seen, understood]);

  // Sonar: the pinged building flares white, connected ones in their link colour
  // as the ring reaches them.
  useEffect(() => {
    const result = ping ? pingFrom(world.streams, world.layout, ping.buildingId) : null;
    if (!result) return;
    const now = sharedUniforms.uTime.value;
    const values = city.ping.array as Float32Array;
    values.fill(UNLIT);
    const color = new THREE.Color();
    const flare = (id: string, hex: string, at: number) => {
      color.set(hex);
      for (const instance of city.instancesOf.get(id) ?? []) {
        values.set([color.r, color.g, color.b, at], instance * 4);
      }
    };
    for (const [id, arrival] of result.arrivals) flare(id, arrival.color, now + arrival.delay);
    flare(result.sourceId, "#bfeaff", now);
    city.ping.needsUpdate = true;
    city.material.uniforms.uPingEnd.value = now + PING.hold;
  }, [city, world, ping]);

  // Which buildings stay bright on the map while one is inspected.
  useEffect(() => {
    const values = city.linked.array as Float32Array;
    values.fill(0);
    const result = selectedId ? pingFrom(world.streams, world.layout, selectedId) : null;
    if (result) {
      for (const id of [result.sourceId, ...result.arrivals.keys()]) {
        for (const instance of city.instancesOf.get(id) ?? []) values[instance] = 1;
      }
    }
    city.linked.needsUpdate = true;
  }, [city, world, selectedId]);

  // On the map only: at street level the inspected building stays the
  // waypoint while travelling, and a dimmed city would be dark most of the time.
  useFrame((_, delta) => {
    const u = city.material.uniforms.uDim;
    const goal = live.map > 0.5 && useGame.getState().selectedId ? 1 : 0;
    u.value += (goal - u.value) * (1 - Math.exp(-delta * 4));
  });

  const ownerOf = (event: ThreeEvent<MouseEvent>) =>
    event.instanceId === undefined ? null : (city.owner[event.instanceId] ?? null);

  return (
    <primitive
      object={city.mesh}
      onPointerMove={(event: ThreeEvent<PointerEvent>) => {
        // With the mouse captured, the crosshair does the hovering instead.
        // Indoors the city is hidden and must not react.
        if (document.pointerLockElement || useGame.getState().interior) return;
        event.stopPropagation();
        // With the ride list open the beams take the pointer, not the buildings.
        useGame.getState().hover(useGame.getState().rideMenu ? null : ownerOf(event));
      }}
      onPointerOut={() => {
        if (!document.pointerLockElement) useGame.getState().hover(null);
      }}
      onClick={(event: ThreeEvent<MouseEvent>) => {
        // Picking by click belongs to the map view; at street level a click
        // captures the mouse. A drag that ends on a building is a camera move.
        if (!useGame.getState().mapView || useGame.getState().rideMenu || event.delta > 5) return;
        event.stopPropagation();
        useGame.getState().select(ownerOf(event));
      }}
      onDoubleClick={(event: ThreeEvent<MouseEvent>) => {
        const id = useGame.getState().mapView ? ownerOf(event) : null;
        if (!id) return;
        event.stopPropagation();
        useGame.getState().goToBuilding(id);
      }}
    />
  );
}
