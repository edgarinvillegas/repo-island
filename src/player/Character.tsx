// The player's body: a penguin with neon goggles, a scarf and a jetpack,
// animated from the live movement state. It waddles when it walks, slides on
// its belly when it sprints and spreads its flippers to glide. Far out, where
// it would be a speck, a beam of light marks the spot instead.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { CASTER_LAYER } from "../world/day/shadow";
import { paletteTheme } from "../world/palette";
import { overlayBlending } from "../world/shared";
import { live } from "./live";

const FEATHERS = "#1b2350";
const BELLY = "#c9d6ee";
const BEAK = new THREE.Color("#ff9a2b").multiplyScalar(1.3);
// Above 1 so the trim blooms.
const TRIM = new THREE.Color("#35f2ff").multiplyScalar(2.2);
const FLAME = new THREE.Color("#ffb347").multiplyScalar(3);
/** Faster than this on the ground, the penguin drops onto its belly. */
const SLIDE_SPEED = 14;

const ease = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-dt * rate));

export function Character() {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const footL = useRef<THREE.Group>(null);
  const footR = useRef<THREE.Group>(null);
  const flipperL = useRef<THREE.Group>(null);
  const flipperR = useRef<THREE.Group>(null);
  const wings = useRef<THREE.Group>(null);
  const flames = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const marker = useRef<THREE.Mesh>(null);
  const anim = useRef({ stride: 0, lean: 0, wings: 0, thrust: 0, swing: 0, bank: 0, slide: 0, spread: 0, lastFacing: 0 });

  // Unit box standing on its base, so scaling stretches it upwards.
  const beamGeometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), []);
  const ball = useMemo(() => new THREE.SphereGeometry(0.5, 20, 14), []);
  // By day the penguin is lit by the sun (see DayLights); at night it is its own flat colours.
  const day = paletteTheme() === "city";
  const feathers = useMemo(() => (day ? new THREE.MeshLambertMaterial({ color: "#2a3468" }) : new THREE.MeshBasicMaterial({ color: FEATHERS })), [day]);
  const belly = useMemo(() => (day ? new THREE.MeshLambertMaterial({ color: "#e4e9f2" }) : new THREE.MeshBasicMaterial({ color: BELLY })), [day]);
  const beak = useMemo(() => (day ? new THREE.MeshLambertMaterial({ color: "#f08a1c" }) : new THREE.MeshBasicMaterial({ color: BEAK, toneMapped: false })), [day]);
  // The solid parts of the body cast a shadow.
  useEffect(() => {
    body.current?.traverse((part) => {
      const material = (part as THREE.Mesh).material as THREE.Material | undefined;
      if (material && !material.transparent) part.layers.enable(CASTER_LAYER);
    });
  }, []);
  const trim = useMemo(() => new THREE.MeshBasicMaterial({ color: TRIM, toneMapped: false }), []);
  const glow = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: FLAME,
        toneMapped: false,
        transparent: true,
        blending: overlayBlending(),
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
        blending: overlayBlending(),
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
    const soaring = mode === "glide" || mode === "travel";
    root.current!.position.set(live.x, live.y, live.z);
    root.current!.rotation.y = live.facing;

    // Sprinting on the ground: down on the belly, flippers back, feet trailing.
    a.slide = ease(a.slide, grounded && live.speed > SLIDE_SPEED ? 1 : 0, 9, dt);
    const upright = 1 - a.slide;

    // Feet step with distance covered, so they do not slide; the body rocks with them.
    a.stride += Math.min(live.speed, 12) * dt * 1.5;
    a.swing = ease(a.swing, grounded ? Math.min(1, live.speed / 6) * upright : 0, 12, dt);
    const step = Math.sin(a.stride) * a.swing;
    const tuck = grounded ? a.slide * 1.2 : soaring || mode === "dive" ? 1.1 : 0.5;
    footL.current!.rotation.x = step * 0.7 + tuck;
    footR.current!.rotation.x = -step * 0.7 + tuck;

    // Flippers: a small flap when walking, out wide to glide, swept back to slide or dive.
    a.spread = ease(a.spread, soaring ? 1.35 : mode === "jet" ? 0.6 : grounded ? 0.12 + a.slide * 0.3 : 0.9, 10, dt);
    const sweep = mode === "dive" ? 0.9 : a.slide * 0.9;
    flipperL.current!.rotation.set(sweep, 0, -a.spread - step * 0.25);
    flipperR.current!.rotation.set(sweep, 0, a.spread - step * 0.25);

    // Lean into the motion; lie flat when gliding or sliding, head down when diving.
    const lean = soaring
      ? 1.25
      : mode === "dive"
        ? 2.4
        : mode === "jet"
          ? Math.min(0.7, live.speed / 40)
          : Math.max(a.slide * 1.38, Math.min(0.2, live.speed / 60));
    a.lean = ease(a.lean, lean, 8, dt);
    // Bank into turns.
    const turned = Math.atan2(Math.sin(live.facing - a.lastFacing), Math.cos(live.facing - a.lastFacing));
    a.lastFacing = live.facing;
    a.bank = ease(a.bank, Math.max(-0.5, Math.min(0.5, (-turned / Math.max(dt, 1e-3)) * 0.12)), 6, dt);
    const waddle = Math.sin(a.stride) * 0.17 * a.swing;
    body.current!.rotation.set(a.lean, 0, (grounded ? a.bank * 0.4 : a.bank) + waddle);
    // Lying down turns the body about its feet, so it is lifted to rest on the belly.
    body.current!.position.y = Math.abs(Math.cos(a.stride)) * 0.05 * a.swing + a.slide * 0.3;

    a.wings = ease(a.wings, soaring ? 1 : 0, 10, dt);
    wings.current!.scale.set(Math.max(0.001, a.wings), 1, 1);
    wings.current!.visible = a.wings > 0.02;

    a.thrust = ease(a.thrust, mode === "jet" ? 1 : mode === "travel" ? 0.6 : a.slide * 0.35, 14, dt);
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
        {/* Body and white belly */}
        <mesh geometry={ball} material={feathers} position={[0, 0.66, 0]} scale={[0.86, 1.16, 0.8]} />
        <mesh geometry={ball} material={belly} position={[0, 0.6, 0.17]} scale={[0.64, 0.94, 0.52]} />
        {/* Head, face, beak */}
        <mesh geometry={ball} material={feathers} position={[0, 1.26, 0.02]} scale={[0.62, 0.58, 0.6]} />
        <mesh geometry={ball} material={belly} position={[0, 1.2, 0.17]} scale={[0.44, 0.36, 0.3]} />
        <mesh material={beak} position={[0, 1.17, 0.36]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.085, 0.24, 10]} />
        </mesh>
        {/* Neon goggles and their strap */}
        {[-0.11, 0.11].map((x) => (
          <mesh key={x} geometry={ball} material={trim} position={[x, 1.31, 0.27]} scale={[0.17, 0.13, 0.08]} />
        ))}
        <mesh material={trim} position={[0, 1.31, 0.02]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.305, 0.018, 6, 24]} />
        </mesh>
        {/* Scarf with a tail */}
        <mesh material={trim} position={[0, 1.02, 0.02]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.3, 0.055, 8, 24]} />
        </mesh>
        <mesh material={trim} position={[0.2, 0.86, -0.24]} rotation={[0.5, 0, -0.2]}>
          <boxGeometry args={[0.1, 0.34, 0.04]} />
        </mesh>
        {/* Flippers, pivoting at the shoulder */}
        {[
          [flipperL, -0.4],
          [flipperR, 0.4],
        ].map(([ref, x]) => (
          <group key={x as number} ref={ref as React.RefObject<THREE.Group>} position={[x as number, 0.98, 0]}>
            <mesh geometry={ball} material={feathers} position={[0, -0.34, 0]} scale={[0.1, 0.78, 0.36]} />
            <mesh material={trim} position={[0, -0.7, 0]}>
              <boxGeometry args={[0.05, 0.05, 0.14]} />
            </mesh>
          </group>
        ))}
        {/* Feet, pivoting at the ankle */}
        {[
          [footL, -0.17],
          [footR, 0.17],
        ].map(([ref, x]) => (
          <group key={x as number} ref={ref as React.RefObject<THREE.Group>} position={[x as number, 0.12, 0.02]}>
            <mesh material={beak} position={[0, -0.08, 0.12]}>
              <boxGeometry args={[0.22, 0.07, 0.36]} />
            </mesh>
          </group>
        ))}
        {/* Jetpack */}
        <mesh material={feathers} position={[0, 0.74, -0.42]}>
          <boxGeometry args={[0.4, 0.46, 0.18]} />
        </mesh>
        <mesh material={trim} position={[0, 0.74, -0.515]}>
          <boxGeometry args={[0.22, 0.06, 0.02]} />
        </mesh>
        <group ref={flames} position={[0, 0.52, -0.42]}>
          {[-0.11, 0.11].map((x) => (
            <mesh key={x} position={[x, -0.45, 0]} rotation={[Math.PI, 0, 0]} material={glow}>
              <coneGeometry args={[0.08, 0.9, 10, 1, true]} />
            </mesh>
          ))}
        </group>
        {/* Glider wings of light, folded away until needed */}
        <group ref={wings} position={[0, 0.92, -0.32]}>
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
          blending={overlayBlending()}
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
        blending={overlayBlending()}
        depthWrite={false}
      />
    </mesh>
  );
}
