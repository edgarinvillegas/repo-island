// The 3D view of one world.
import { Canvas } from "@react-three/fiber";
import * as THREE from "three";
import { useGame, type LoadedWorld } from "../game/store";
import { CAMERA } from "../player/camera";
import { Character, Waypoint } from "../player/Character";
import { PlayerRig } from "../player/PlayerRig";
import { City } from "./City";
import { Effects } from "./Effects";
import { LabelTracker } from "./Labels";
import { SKY } from "./palette";
import { Beacons, Sky } from "./Sky";
import { PingRing, Streams } from "./Streams";
import { Streets } from "./Streets";

function SelectedWaypoint({ world }: { world: LoadedWorld }) {
  const selectedId = useGame((s) => s.selectedId);
  const lot = selectedId ? world.layout.lots.get(selectedId) : undefined;
  if (!lot) return null;
  return (
    <Waypoint
      x={lot.x + lot.w / 2}
      z={lot.z + lot.d / 2}
      base={lot.h}
      height={Math.max(260, world.layout.maxHeight * 1.6)}
    />
  );
}

export function Scene({ world }: { world: LoadedWorld }) {
  return (
    <Canvas
      className="scene"
      dpr={[1, 2]}
      camera={{ fov: CAMERA.fovNear, near: 1, far: 50000, position: [0, 1000, 1] }}
      // Tone mapping happens in the effect chain, not in the renderer.
      gl={{ antialias: false, powerPreference: "high-performance", toneMapping: THREE.NoToneMapping }}
    >
      <color attach="background" args={[SKY.fog]} />
      <PlayerRig world={world} />
      <Sky />
      <Streets world={world} />
      <City world={world} />
      <Beacons world={world} />
      <PingRing world={world} />
      <Streams world={world} />
      <Character />
      <SelectedWaypoint world={world} />
      <LabelTracker world={world} />
      <Effects />
    </Canvas>
  );
}
