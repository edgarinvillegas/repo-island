// The player's body: a small neon-trimmed runner with a jetpack and glider
// wings, animated from the live movement state. Far out, where a person
// would be a speck, a beam of light marks the spot instead.
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { live } from "./live";

const SUIT = "#10142c";
// Above 1 so the trim blooms.
const TRIM = new THREE.Color("#35f2ff").multiplyScalar(2.2);
const FLAME = new THREE.Color("#ffb347").multiplyScalar(3);

const ease = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-dt * rate));

export function Character() {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const wings = useRef<THREE.Group>(null);
  const flames = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const marker = useRef<THREE.Mesh>(null);
  const anim = useRef({ stride: 0, lean: 0, wings: 0, thrust: 0, swing: 0, bank: 0, lastFacing: 0 });

  // Unit box standing on its base, so scaling stretches it upwards.
  const beamGeometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []);
  const suit = useMemo(() => new THREE.MeshBasicMaterial({ color: SUIT }), []);
  const trim = useMemo(() => new THREE.MeshBasicMaterial({ color: TRIM, toneMapped: false }), []);
  const glow = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: FLAME,
        toneMapped: false,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [],
  );
  const light = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: TRIM,
        toneMapped: false,
        transparent: true,
        opacity: 0.5,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [],
  );

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1);
    const a = anim.current;
    // Riding a stream looks like any other scripted flight.
    const mode = live.mode === "ride" ? "travel" : live.mode;
    const grounded = mode === "ground";
    root.current!.position.set(live.x, live.y, live.z);
    root.current!.rotation.y = live.facing;

    // Legs and arms swing with distance covered, so feet do not slide.
    // Capped so a sprint does not turn the legs into a blur.
    a.stride += Math.min(live.speed, 16) * dt * 0.75;
    a.swing = ease(a.swing, grounded ? Math.min(1, live.speed / 9) : 0, 12, dt);
    const swing = Math.sin(a.stride) * 0.95 * a.swing;
    const tuck = grounded ? 0 : mode === "glide" || mode === "dive" || mode === "travel" ? 0.15 : 0.5;
    legL.current!.rotation.x = swing - tuck;
    legR.current!.rotation.x = -swing + tuck * 0.4;
    armL.current!.rotation.x = -swing * 0.8;
    armR.current!.rotation.x = swing * 0.8;
    const spread = mode === "glide" || mode === "travel" ? 1.2 : mode === "jet" ? 0.35 : 0;
    armL.current!.rotation.z = ease(armL.current!.rotation.z, -spread, 10, dt);
    armR.current!.rotation.z = ease(armR.current!.rotation.z, spread, 10, dt);

    // Lean into the motion; lie flat when gliding, head down when diving.
    const lean =
      mode === "glide" || mode === "travel"
        ? 1.25
        : mode === "dive"
          ? 2.4
          : mode === "jet"
            ? Math.min(0.7, live.speed / 40)
            : Math.min(0.3, live.speed / 60);
    a.lean = ease(a.lean, lean, 8, dt);
    // Bank into turns.
    const turned = Math.atan2(Math.sin(live.facing - a.lastFacing), Math.cos(live.facing - a.lastFacing));
    a.lastFacing = live.facing;
    a.bank = ease(a.bank, Math.max(-0.5, Math.min(0.5, (-turned / Math.max(dt, 1e-3)) * 0.12)), 6, dt);
    body.current!.rotation.set(a.lean, 0, grounded ? a.bank * 0.4 : a.bank);
    body.current!.position.y = grounded ? Math.abs(Math.cos(a.stride)) * 0.06 * a.swing : 0;

    a.wings = ease(a.wings, mode === "glide" || mode === "travel" ? 1 : 0, 10, dt);
    wings.current!.scale.set(Math.max(0.001, a.wings), 1, 1);
    wings.current!.visible = a.wings > 0.02;

    a.thrust = ease(a.thrust, mode === "jet" ? 1 : mode === "travel" ? 0.6 : 0, 14, dt);
    const flicker = 0.85 + Math.random() * 0.3;
    flames.current!.scale.set(1, Math.max(0.001, a.thrust * flicker), 1);
    flames.current!.visible = a.thrust > 0.02;

    // Detail fades out with distance and markers take over: a beam of light,
    // and the pool of light under the player growing into a ring on the map.
    const far = THREE.MathUtils.smoothstep(live.distance, 90, 260);
    body.current!.visible = far < 1;
    const pool = ring.current!;
    pool.position.y = -live.above + 0.06;
    (pool.material as THREE.MeshBasicMaterial).opacity = Math.max(
      0.5 * Math.max(0, 1 - live.above / 40),
      0.9 * far,
    );
    pool.scale.setScalar(Math.max(1 + Math.min(live.above, 40) * 0.08, live.distance * 0.016));
    const beam = marker.current!;
    beam.visible = far > 0;
    (beam.material as THREE.MeshBasicMaterial).opacity = 0.75 * far;
    const width = live.distance * 0.004;
    // Seen from straight above a tall beam would smear sideways, so it shrinks.
    beam.scale.set(width, live.distance * 0.16 * (1 - 0.85 * live.map), width);
  });

  return (
    <group ref={root}>
      <group ref={body}>
        {/* Head and visor */}
        <mesh position={[0, 1.63, 0]} material={suit}>
          <sphereGeometry args={[0.17, 16, 12]} />
        </mesh>
        <mesh position={[0, 1.65, 0.13]} material={trim}>
          <boxGeometry args={[0.24, 0.06, 0.1]} />
        </mesh>
        {/* Torso with neon seams */}
        <mesh position={[0, 1.13, 0]} material={suit}>
          <boxGeometry args={[0.46, 0.62, 0.26]} />
        </mesh>
        <mesh position={[0, 1.13, 0.135]} material={trim}>
          <boxGeometry args={[0.05, 0.5, 0.02]} />
        </mesh>
        <mesh position={[0, 0.84, 0]} material={trim}>
          <boxGeometry args={[0.48, 0.05, 0.28]} />
        </mesh>
        {/* Legs, pivoting at the hip */}
        {[
          [legL, -0.12],
          [legR, 0.12],
        ].map(([ref, x]) => (
          <group key={x as number} ref={ref as React.RefObject<THREE.Group>} position={[x as number, 0.82, 0]}>
            <mesh position={[0, -0.4, 0]} material={suit}>
              <boxGeometry args={[0.17, 0.8, 0.19]} />
            </mesh>
            <mesh position={[0, -0.79, 0.03]} material={trim}>
              <boxGeometry args={[0.18, 0.05, 0.26]} />
            </mesh>
          </group>
        ))}
        {/* Arms, pivoting at the shoulder */}
        {[
          [armL, -0.31],
          [armR, 0.31],
        ].map(([ref, x]) => (
          <group key={x as number} ref={ref as React.RefObject<THREE.Group>} position={[x as number, 1.4, 0]}>
            <mesh position={[0, -0.3, 0]} material={suit}>
              <boxGeometry args={[0.12, 0.62, 0.13]} />
            </mesh>
            <mesh position={[0, -0.6, 0]} material={trim}>
              <boxGeometry args={[0.13, 0.05, 0.14]} />
            </mesh>
          </group>
        ))}
        {/* Jetpack */}
        <mesh position={[0, 1.18, -0.2]} material={suit}>
          <boxGeometry args={[0.36, 0.44, 0.16]} />
        </mesh>
        <mesh position={[0, 1.18, -0.285]} material={trim}>
          <boxGeometry args={[0.2, 0.06, 0.02]} />
        </mesh>
        <group ref={flames} position={[0, 0.96, -0.2]}>
          {[-0.1, 0.1].map((x) => (
            <mesh key={x} position={[x, -0.45, 0]} rotation={[Math.PI, 0, 0]} material={glow}>
              <coneGeometry args={[0.08, 0.9, 10, 1, true]} />
            </mesh>
          ))}
        </group>
        {/* Glider wings, folded away until needed */}
        <group ref={wings} position={[0, 1.3, -0.16]}>
          {/* In the plane of the back, so they lie flat once the body does. */}
          <mesh material={light}>
            <boxGeometry args={[3.4, 0.55, 0.03]} />
          </mesh>
          <mesh position={[0, 0.27, 0]} material={trim}>
            <boxGeometry args={[3.4, 0.04, 0.04]} />
          </mesh>
        </group>
      </group>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} material={light}>
        <ringGeometry args={[0.45, 0.62, 32]} />
      </mesh>
      {/* Seen from far away: a beam of light where the player is */}
      <mesh ref={marker} visible={false} geometry={beamGeometry} raycast={() => null}>
        <meshBasicMaterial
          color="#ffffff"
          toneMapped={false}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          depthTest={false}
        />
      </mesh>
    </group>
  );
}

/** A tall beam over the selected building, so the waypoint is visible from anywhere. */
export function Waypoint({
  x,
  z,
  base,
  height,
  color = "#ffffff",
  opacity = 0.35,
}: {
  x: number;
  z: number;
  base: number;
  height: number;
  color?: string;
  opacity?: number;
}) {
  const mesh = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const width = Math.max(0.8, live.distance * 0.003);
    mesh.current!.scale.set(width, height, width);
  });
  return (
    <mesh ref={mesh} position={[x, base + height / 2, z]} raycast={() => null}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial
        color={color}
        toneMapped={false}
        transparent
        opacity={opacity}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </mesh>
  );
}
