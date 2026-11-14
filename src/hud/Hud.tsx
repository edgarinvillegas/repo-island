// Overlay for a loaded world: title bar, search, radar, district popup,
// crosshair, hover tooltip and the controls reminder.
import { useEffect, useRef, useState } from "react";
import { useGame, type LoadedWorld } from "../game/store";
import { CAMERA } from "../player/camera";
import { DistrictLabels } from "../world/Labels";
import { neonColor } from "../world/palette";
import { InfoPanel } from "./InfoPanel";
import { Radar } from "./Radar";
import { Search } from "./Search";

function Tooltip({ world }: { world: LoadedWorld }) {
  const hoveredId = useGame((s) => s.hoveredId);
  const ref = useRef<HTMLDivElement>(null);

  // Follow the pointer without re-rendering React on every move. With the
  // mouse captured there is no pointer, so the tooltip sits by the crosshair.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!ref.current) return;
      const locked = document.pointerLockElement !== null;
      const x = locked ? window.innerWidth / 2 : e.clientX;
      const y = locked ? window.innerHeight / 2 : e.clientY;
      ref.current.style.transform = `translate(${x + 14}px, ${y + 14}px)`;
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  const building = hoveredId ? world.model.buildings.get(hoveredId) : undefined;
  return (
    <div ref={ref} className="tooltip" hidden={!building}>
      {building && (
        <>
          <strong>{building.node.name}</strong>
          <span>{building.node.type}</span>
        </>
      )}
    </div>
  );
}

/** Announces a district for a few seconds when the player crosses into it. */
function DistrictPopup({ world }: { world: LoadedWorld }) {
  const districtId = useGame((s) => s.districtId);
  const [shownId, setShownId] = useState<string | null>(null);
  useEffect(() => {
    if (!districtId) return;
    setShownId(districtId);
    const timer = setTimeout(() => setShownId(null), 5000);
    return () => clearTimeout(timer);
  }, [districtId]);

  const district = world.layout.districts.find((d) => d.id === shownId);
  if (!district) return null;
  const count = world.model.districts.find((d) => d.id === district.id)?.buildingCount ?? 0;
  return (
    <div
      key={district.id}
      className="district-popup"
      role="status"
      style={{ "--neon": neonColor(district.colorIndex) } as React.CSSProperties}
    >
      <p className="kicker">Entering district</p>
      <h2>{district.name}</h2>
      {district.description && <p>{district.description}</p>}
      <small>{count} buildings</small>
    </div>
  );
}

/**
 * Marks the centre of the screen, which is what F (or a click with the mouse
 * captured) inspects, and says so when there was no building there.
 */
function Crosshair({ locked }: { locked: boolean }) {
  const misses = useGame((s) => s.aimMisses);
  const [missed, setMissed] = useState(false);
  useEffect(() => {
    if (misses === 0) return;
    setMissed(true);
    const timer = setTimeout(() => setMissed(false), 1400);
    return () => clearTimeout(timer);
  }, [misses]);
  return (
    <>
      <div className={locked ? "crosshair locked" : "crosshair"} aria-hidden="true" />
      {missed && (
        <p key={misses} className="aim-miss" role="status">
          No building there. Aim the dot at one.
        </p>
      )}
    </>
  );
}

export function Hud({ world }: { world: LoadedWorld }) {
  const zoomTo = useGame((s) => s.zoomTo);
  const closeWorld = useGame((s) => s.closeWorld);
  const mapView = useGame((s) => s.mapView);
  const locked = useGame((s) => s.locked);
  const { model } = world;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") useGame.getState().select(null);
    };
    // A clicked button must not keep the focus, or Space (jump) would press it again.
    const onClick = () => {
      if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onClick);
    };
  }, []);

  return (
    <div className="hud">
      <DistrictLabels world={world} />
      {!mapView && <Crosshair locked={locked} />}
      <header className="top-bar">
        <div className="title">
          <strong>{model.name}</strong>
          <span>
            {model.districts.length} districts · {model.buildings.size} buildings · {model.links.length}{" "}
            connections
          </span>
        </div>
        <Search world={world} />
        <nav>
          <button type="button" onClick={() => zoomTo(mapView ? CAMERA.streetDistance : Infinity)}>
            {mapView ? "Street" : "Satellite"}
          </button>
          <button type="button" onClick={closeWorld}>
            Worlds
          </button>
        </nav>
      </header>

      <DistrictPopup world={world} />
      <InfoPanel world={world} />
      <Radar world={world} />
      <Tooltip world={world} />

      <footer className="help">
        {mapView ? (
          <>
            <b>Map</b> Drag: move · Right-drag: rotate · Click a building: inspect · Double-click or a
            district name: dive there · Scroll or M: back down
          </>
        ) : (
          <>
            <b>WASD</b> move · <b>Shift</b> sprint · <b>Space</b> jump, again to double jump, hold for
            jetpack · release to glide · <b>C</b> drop fast in the air · <b>{locked ? "Click" : "F"}</b>{" "}
            inspect the building under the dot ·{" "}
            <b>Scroll</b> zoom to satellite · {locked ? "Esc: free the mouse" : "Click: mouse look"}
          </>
        )}
      </footer>
    </div>
  );
}
