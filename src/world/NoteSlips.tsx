// A small yellow slip on the street-facing wall of every Building that holds a
// Note, so the player can spot their Notes from the street or the air. It has
// no text and looks the same in every theme. Driven only by the store's notes.
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Role } from "../graph/role";
import type { Complexity } from "../graph/types";
import { useGame, type LoadedWorld } from "../game/store";
import { buildingParts } from "./buildings";
import type { Lot } from "./layout";

export const NOTE_SLIP_COLOR = "#ffe600";

/** How far the slip floats off the wall, so it never fights the wall's own texture. */
const OUT = 0.2;
/** Height of the slip's centre above the base of its wall, kept within reach of the street. */
const REACH = 2.4;

export interface NoteSlip {
  /** Centre of the slip. It faces the street (towards low z). */
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
}

/** Where a Building's slip goes: on the wall nearest the street, off to one side of the signs. */
export function noteSlipPlacement(lot: Lot, complexity: Complexity, role: Role = "code"): NoteSlip {
  const parts = buildingParts(lot, complexity, role);
  // Among the tall pieces (a thin slab under towers is no wall), the one nearest the street.
  const tallest = Math.max(...parts.map((p) => p.h));
  const front = parts
    .filter((p) => p.h >= tallest * 0.5)
    .reduce((best, p) => {
      const dz = p.cz - p.d / 2 - (best.cz - best.d / 2);
      return dz < -1e-6 || (Math.abs(dz) <= 1e-6 && p.y < best.y) ? p : best;
    });
  const h = Math.min(1.6, front.h * 0.8);
  const w = Math.min(1.2, front.w * 0.5);
  const y = Math.min(front.y + REACH, front.y + front.h - h / 2);
  return {
    x: front.cx - front.w * 0.25,
    y: Math.max(y, front.y + h / 2),
    z: front.cz - front.d / 2 - OUT,
    w,
    h,
  };
}

function buildSlips(world: LoadedWorld, ids: string[]) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.MeshBasicMaterial({ color: NOTE_SLIP_COLOR, side: THREE.DoubleSide, toneMapped: false, fog: false });
  const slips: NoteSlip[] = [];
  for (const id of ids) {
    const lot = world.layout.lots.get(id);
    const building = world.model.buildings.get(id);
    if (lot && building) slips.push(noteSlipPlacement(lot, building.complexity, building.role));
  }
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, slips.length));
  mesh.count = slips.length;
  const m = new THREE.Matrix4();
  slips.forEach((s, i) => {
    // A plane faces +z by default; the street is on the -z side.
    m.compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), new THREE.Vector3(s.w, s.h, 1));
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.renderOrder = 4;
  return { mesh, geometry, material };
}

export function NoteSlips({ world }: { world: LoadedWorld }) {
  const notes = useGame((s) => s.notes);
  // Keyed by which Buildings have a Note, not by what it says: editing the text keeps the same slips.
  const key = Object.keys(notes).sort().join("\n");
  const slips = useMemo(() => buildSlips(world, key ? key.split("\n") : []), [world, key]);
  useEffect(
    () => () => {
      slips.geometry.dispose();
      slips.material.dispose();
      slips.mesh.dispose();
    },
    [slips],
  );
  return <primitive object={slips.mesh} />;
}
