// The 3D view of one world.
import { Canvas } from "@react-three/fiber";
import * as THREE from "three";
import { useGame, type LoadedWorld } from "../game/store";
import { useTheme } from "../game/theme";
import { CAMERA } from "../player/camera";
import { Character, Waypoint } from "../player/Character";
import { PlayerRig } from "../player/PlayerRig";
import { City } from "./City";
import { DayLights, DaySky } from "./day/DaySky";
import { DayProps } from "./day/DayProps";
import { DayStreets } from "./day/DayStreets";
import { SunShadows } from "./day/Shadows";
import { Traffic } from "./day/Traffic";
import { DistrictFlows } from "./DistrictFlows";
import { Effects } from "./Effects";
import { Interior } from "./Interior";
import { LabelTracker } from "./Labels";
import { LinkLabelTracker } from "./LinkLabels";
import { NoteSlips } from "./noteSlips";
import { Oracles } from "./Oracles";
import { RideTagTracker } from "./RideTags";
import { Signs } from "./Signs";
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

/** Gold beams over the places the current tour step is about. */
function TourBeams({ world }: { world: LoadedWorld }) {
  const on = useGame((s) => s.tourMode === "on");
  const at = useGame((s) => s.tourAt);
  if (!on) return null;
  const stops = world.tour.steps[at.step]?.stops ?? [];
  return (
    <>
      {stops.map((stop, index) => {
        const lot = world.layout.lots.get(stop.buildingId);
        if (!lot) return null;
        return (
          <Waypoint
            key={stop.buildingId}
            x={lot.x + lot.w / 2}
            z={lot.z + lot.d / 2}
            base={lot.h}
            height={Math.max(200, world.layout.maxHeight * 1.3)}
            color="#ffc233"
            opacity={index === at.stop ? 0.6 : 0.25}
          />
        );
      })}
    </>
  );
}

export function Scene({ world }: { world: LoadedWorld }) {
  const interior = useGame((s) => s.interior);
  const theme = useTheme((s) => s.theme);
  const miniature = useTheme((s) => s.miniature);
  // Indoors the sunny look is an atrium open to the same sky.
  const day = theme === "city";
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
      {day ? <DaySky /> : <Sky />}
      {day && <SunShadows world={world} />}
      {theme === "city" && <DayLights />}
      {/* The city stays loaded while the player is indoors, only hidden. */}
      {/* Keyed by the look: every material is built for one of them. */}
      <group key={theme} visible={!interior}>
        {theme === "city" ? <DayStreets world={world} /> : <Streets world={world} />}
        <City world={world} />
        {theme === "city" && <DayProps world={world} />}
        {theme === "city" && <Traffic world={world} />}
        <Signs world={world} />
        <NoteSlips world={world} />
        <Beacons world={world} />
        <PingRing world={world} />
        <Streams world={world} />
        <DistrictFlows world={world} />
        <SelectedWaypoint world={world} />
        <TourBeams world={world} />
        <Oracles world={world} />
      </group>
      {interior && <Interior key={`hall-${theme}`} world={world} plan={interior} />}
      <Character key={`penguin-${theme}`} />
      <LabelTracker world={world} />
      <LinkLabelTracker world={world} />
      <RideTagTracker world={world} />
      <Effects day={day} miniature={miniature} />
    </Canvas>
  );
}
