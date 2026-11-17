// The oracle's figure: a hovering lantern beside the door of every landmark,
// where a question about that building is one key away. Only drawn when AI is on.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useAi } from "../game/ai/store";
import type { LoadedWorld } from "../game/store";
import { LAYOUT } from "./layout";
import { overlayBlending, sharedUniforms } from "./shared";

const GLOW = "#c9a6ff";
const CORE = "#fff4d6";
/** Height of the lantern's centre above the street. */
const HOVER = 2.6;

export function Oracles({ world }: { world: LoadedWorld }) {
  const enabled = useAi((s) => s.status?.enabled ?? false);
  const open = useAi((s) => s.oracleOpen);
  const group = useRef<THREE.Group>(null);

  const spots = useMemo(
    () =>
      [...world.layout.lots.values()]
        .filter((lot) => lot.landmark)
        // To the right of the door, on the street the player lands on.
        .map((lot) => ({ x: lot.x + lot.w / 2 + Math.min(lot.w / 2 - 1, 3.2), z: lot.z - LAYOUT.alley * 0.3 })),
    [world],
  );
  const parts = useMemo(
    () => ({
      shell: new THREE.OctahedronGeometry(0.62, 0),
      core: new THREE.OctahedronGeometry(0.26, 0),
      ring: new THREE.TorusGeometry(0.95, 0.035, 6, 40),
      beam: new THREE.CylinderGeometry(0.03, 0.22, HOVER - 0.7, 8, 1, true),
      glow: new THREE.MeshBasicMaterial({ color: GLOW, wireframe: true, toneMapped: false }),
      solid: new THREE.MeshBasicMaterial({ color: CORE, toneMapped: false }),
      halo: new THREE.MeshBasicMaterial({ color: GLOW, toneMapped: false }),
      light: new THREE.MeshBasicMaterial({
        color: GLOW,
        transparent: true,
        opacity: 0.18,
        blending: overlayBlending(),
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    }),
    [],
  );
  useEffect(
    () => () => {
      for (const part of Object.values(parts)) part.dispose();
    },
    [parts],
  );

  useFrame(() => {
    const time = sharedUniforms.uTime.value;
    group.current?.children.forEach((figure, index) => {
      const lantern = figure.children[0];
      lantern.position.y = HOVER + 0.18 * Math.sin(time * 1.6 + index);
      // It spins faster while it is being asked.
      lantern.rotation.y = time * (open ? 2.4 : 0.7) + index;
      lantern.children[2].rotation.x = Math.PI / 2 + 0.35 * Math.sin(time * 1.1 + index);
    });
  });

  if (!enabled) return null;
  return (
    <group ref={group}>
      {spots.map((spot, index) => (
        <group key={index} position={[spot.x, 0, spot.z]}>
          <group position={[0, HOVER, 0]}>
            <mesh geometry={parts.shell} material={parts.glow} raycast={() => {}} />
            <mesh geometry={parts.core} material={parts.solid} raycast={() => {}} />
            <mesh geometry={parts.ring} material={parts.halo} rotation={[Math.PI / 2, 0, 0]} raycast={() => {}} />
          </group>
          <mesh geometry={parts.beam} material={parts.light} position={[0, (HOVER - 0.7) / 2, 0]} raycast={() => {}} />
        </group>
      ))}
    </group>
  );
}
