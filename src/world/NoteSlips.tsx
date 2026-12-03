// A small yellow slip on the street-facing wall of every Building that holds a
// Note, so the player can spot their Notes from the street or the air. It has
// no text and looks the same in every theme. Driven only by the store's notes.
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Role } from "../graph/role";
import type { Complexity } from "../graph/types";
import { useGame, type LoadedWorld } from "../game/store";
import { buildingParts } from "./buildings";
import type { Lot, Rect } from "./layout";

export const NOTE_SLIP_COLOR = "#ffe600";

/** How far the slip floats off the wall, so it never fights the wall's own texture. */
const OUT = 0.2;
/** Height of the slip's centre above the base of its wall, kept within reach of the street. */
const REACH = 2.4;
/** A wall shorter than this cannot hold a slip. */
const MIN_WALL = 2;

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
  // The piece standing lowest, nearest the street: the wall a player reaches from the ground.
  // A piece too thin to hold a slip (a shallow slab under a short building) is skipped.
  const roomy = parts.filter((p) => p.h >= MIN_WALL);
  const front = (roomy.length ? roomy : parts).reduce((best, p) => {
    const dy = p.y - best.y;
    const dz = p.cz - p.d / 2 - (best.cz - best.d / 2);
    return dy < -1e-6 || (Math.abs(dy) <= 1e-6 && dz < -1e-6) ? p : best;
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

/** Where the slip goes inside a hall: on the left side wall, between the door and the furnished stretch (which starts filePadAt - 2 in), at eye height. */
export function interiorNoteSlipPlacement(plan: { rect: Rect; height: number }): NoteSlip {
  const h = 1.6;
  return {
    // The wall's inner face is at rect.x; the slip floats just off it, facing into the hall (+x).
    x: plan.rect.x + 0.05,
    y: Math.min(REACH, plan.height - h / 2),
    z: plan.rect.z + Math.min(3.5, plan.rect.d / 2),
    w: 1.2,
    h,
  };
}

/** The slip on a hall wall while the Building being visited holds a Note. */
export function InteriorNoteSlip({ plan }: { plan: { buildingId: string; rect: Rect; height: number } }) {
  const has = useGame((s) => s.notes[plan.buildingId] !== undefined);
  if (!has) return null;
  const slip = interiorNoteSlipPlacement(plan);
  return (
    <mesh position={[slip.x, slip.y, slip.z]} rotation={[0, Math.PI / 2, 0]} scale={[slip.w, slip.h, 1]} renderOrder={4} raycast={() => {}}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial color={NOTE_SLIP_COLOR} side={THREE.DoubleSide} toneMapped={false} fog={false} />
    </mesh>
  );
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
