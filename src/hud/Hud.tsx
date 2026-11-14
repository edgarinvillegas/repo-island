// Overlay for a loaded world: title bar, view buttons, hover tooltip, help.
import { useEffect, useRef } from "react";
import { useGame, type LoadedWorld } from "../game/store";
import { DistrictLabels } from "../world/Labels";
import { InfoPanel } from "./InfoPanel";

function Tooltip({ world }: { world: LoadedWorld }) {
  const hoveredId = useGame((s) => s.hoveredId);
  const ref = useRef<HTMLDivElement>(null);

  // Follow the pointer without re-rendering React on every move.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (ref.current) ref.current.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`;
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

export function Hud({ world }: { world: LoadedWorld }) {
  const fly = useGame((s) => s.fly);
  const closeWorld = useGame((s) => s.closeWorld);
  const { model, layout } = world;
  const { bounds } = layout;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape") useGame.getState().select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="hud">
      <DistrictLabels world={world} />
      <header className="top-bar">
        <div className="title">
          <strong>{model.name}</strong>
          <span>
            {model.districts.length} districts · {model.buildings.size} buildings · {model.links.length}{" "}
            connections
          </span>
        </div>
        <nav>
          <button
            type="button"
            onClick={() =>
              fly({ x: bounds.x + bounds.w / 2, z: bounds.z + bounds.d / 2, distance: Infinity })
            }
          >
            Satellite
          </button>
          <button type="button" onClick={() => fly({ distance: Math.max(bounds.w, bounds.d) * 0.4 })}>
            Bird view
          </button>
          <button type="button" onClick={closeWorld}>
            Worlds
          </button>
        </nav>
      </header>

      <InfoPanel world={world} />
      <Tooltip world={world} />

      <footer className="help">
        Drag: move · Right-drag or Q/E: rotate · Scroll: zoom · Click a building: inspect
      </footer>
    </div>
  );
}
