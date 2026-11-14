// The 3D view of one world.
import { Canvas } from "@react-three/fiber";
import * as THREE from "three";
import type { LoadedWorld } from "../game/store";
import { CAMERA } from "../player/camera";
import { CameraRig } from "../player/CameraRig";
import { City } from "./City";
import { Effects } from "./Effects";
import { LabelTracker } from "./Labels";
import { SKY } from "./palette";
import { Beacons, Sky } from "./Sky";
import { Streets } from "./Streets";

export function Scene({ world }: { world: LoadedWorld }) {
  return (
    <Canvas
      className="scene"
      dpr={[1, 2]}
      camera={{ fov: CAMERA.fov, near: 1, far: 50000, position: [0, 1000, 1] }}
      // Tone mapping happens in the effect chain, not in the renderer.
      gl={{ antialias: false, powerPreference: "high-performance", toneMapping: THREE.NoToneMapping }}
    >
      <color attach="background" args={[SKY.fog]} />
      <CameraRig world={world} />
      <Sky />
      <Streets world={world} />
      <City world={world} />
      <Beacons world={world} />
      <LabelTracker world={world} />
      <Effects />
    </Canvas>
  );
}
