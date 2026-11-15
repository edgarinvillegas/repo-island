// District names floating over the city. The labels are plain DOM buttons in
// the HUD; a tracker inside the 3D scene moves them to follow their district.
import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { useGame, type LoadedWorld } from "../game/store";
import { live } from "../player/live";
import { neonColor } from "./palette";

interface DistrictLabel {
  id: string;
  name: string;
  count: number;
  color: string;
  /** Anchor point above the district's tallest roof. */
  position: THREE.Vector3;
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
          onClick={() => useGame.getState().goToDistrict(label.id)}
          // On the map, pointing at a district shows only its flows.
          onPointerEnter={() => useGame.getState().focusDistrict(label.id)}
          onPointerLeave={() => useGame.getState().focusDistrict(null)}
          onFocus={() => useGame.getState().focusDistrict(label.id)}
          onBlur={() => useGame.getState().focusDistrict(null)}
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
    // Names appear once the view has risen above the skyline.
    const shown = live.level > 0.42;
    const opacity = Math.min(1, (live.level - 0.42) / 0.08).toFixed(2);
    for (const label of labels) {
      const el = elements.get(label.id);
      if (!el) continue;
      projected.copy(label.position).project(camera);
      const visible = shown && projected.z < 1 && Math.abs(projected.x) < 1.2 && Math.abs(projected.y) < 1.2;
      el.style.visibility = visible ? "visible" : "hidden";
      if (!visible) continue;
      el.style.opacity = opacity;
      const x = (projected.x * 0.5 + 0.5) * size.width;
      const y = (-projected.y * 0.5 + 0.5) * size.height;
      el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  });
  return null;
}
