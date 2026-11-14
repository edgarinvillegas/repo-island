// District names floating over the city. The labels are plain DOM buttons in
// the HUD; a tracker inside the 3D scene moves them to follow their district.
import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { useGame, type LoadedWorld } from "../game/store";
import { neonColor } from "./palette";

interface DistrictLabel {
  id: string;
  name: string;
  count: number;
  color: string;
  /** Anchor point above the district's tallest roof. */
  position: THREE.Vector3;
  /** Camera distance that frames the district. */
  distance: number;
}

function districtLabels(world: LoadedWorld): DistrictLabel[] {
  const { layout, model } = world;
  const counts = new Map(model.districts.map((d) => [d.id, d.buildingCount]));
  return layout.districts.map((district) => {
    let roof = 0;
    for (const block of district.blocks) {
      for (const id of block.lotIds) roof = Math.max(roof, layout.lots.get(id)!.h);
    }
    const { rect } = district;
    return {
      id: district.id,
      name: district.name,
      count: counts.get(district.id) ?? 0,
      color: neonColor(district.colorIndex),
      position: new THREE.Vector3(rect.x + rect.w / 2, roof + 30, rect.z + rect.d / 2),
      distance: Math.max(rect.w, rect.d) * 1.5,
    };
  });
}

/** Label elements by district id, shared between the HUD and the tracker. */
const elements = new Map<string, HTMLElement>();

/** Rendered in the HUD. */
export function DistrictLabels({ world }: { world: LoadedWorld }) {
  const labels = useMemo(() => districtLabels(world), [world]);
  return (
    <div className="district-labels">
      {labels.map((label) => (
        <button
          key={label.id}
          type="button"
          className="district-label"
          style={{ "--neon": label.color } as React.CSSProperties}
          ref={(el) => {
            if (el) elements.set(label.id, el);
            else elements.delete(label.id);
          }}
          onClick={() =>
            useGame.getState().fly({ x: label.position.x, z: label.position.z, distance: label.distance })
          }
        >
          {label.name}
          <small>{label.count} buildings</small>
        </button>
      ))}
    </div>
  );
}

/** Rendered inside the Canvas: projects each anchor to the screen every frame. */
export function LabelTracker({ world }: { world: LoadedWorld }) {
  const labels = useMemo(() => districtLabels(world), [world]);
  const projected = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    for (const label of labels) {
      const el = elements.get(label.id);
      if (!el) continue;
      projected.copy(label.position).project(camera);
      const visible = projected.z < 1 && Math.abs(projected.x) < 1.2 && Math.abs(projected.y) < 1.2;
      el.style.visibility = visible ? "visible" : "hidden";
      if (!visible) continue;
      const x = (projected.x * 0.5 + 0.5) * size.width;
      const y = (-projected.y * 0.5 + 0.5) * size.height;
      el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  });
  return null;
}
