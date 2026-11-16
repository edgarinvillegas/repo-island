// Names over the most important buildings linked to the inspected one, in
// the direction colours, so a beam never ends at an unnamed box. A building
// out of view gets its label pinned to the edge of the screen with an arrow
// pointing to it, which is how links read at street level, where the beams
// are overhead. Plain DOM in the HUD; a tracker in the scene moves them.
import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { linkedBuildings, type LinkedBuilding } from "../graph/connections";
import { useGame, useSecretId, type LoadedWorld } from "../game/store";
import { live } from "../player/live";
import { LINK_COLORS } from "./palette";

/** Linked buildings that get a label. The rest are dots on the radar. */
export const LABELLED = 8;

const ARROW: Record<LinkedBuilding["direction"], string> = { out: "uses", in: "used by", both: "both ways" };

/** Label elements by building id, shared between the HUD and the tracker. */
const elements = new Map<string, HTMLElement>();

function useLinked(world: LoadedWorld): LinkedBuilding[] {
  const selectedId = useGame((s) => s.selectedId);
  // A flow mission asks what this building uses: those name tags stay off.
  const secret = useSecretId(world) === selectedId;
  return useMemo(
    () =>
      selectedId
        ? linkedBuildings(world.model, selectedId)
            .filter((item) => !secret || item.direction === "in")
            .slice(0, LABELLED)
        : [],
    [world, selectedId, secret],
  );
}

/** Rendered in the HUD. */
export function LinkLabels({ world }: { world: LoadedWorld }) {
  const linked = useLinked(world);
  const select = useGame((s) => s.select);
  return (
    <div className="link-labels">
      {linked.map((item) => {
        const building = world.model.buildings.get(item.id)!;
        return (
          <button
            key={item.id}
            type="button"
            className="link-label"
            style={{ "--dir": LINK_COLORS[item.direction] } as React.CSSProperties}
            title={`${building.node.filePath ?? building.id} · ${ARROW[item.direction]}. Click to inspect it.`}
            ref={(el) => {
              if (el) elements.set(item.id, el);
              else elements.delete(item.id);
            }}
            onClick={() => select(item.id)}
          >
            <b className="pointer" aria-hidden="true" />
            <i aria-hidden="true" />
            {building.label}
            <small>{ARROW[item.direction]}</small>
          </button>
        );
      })}
    </div>
  );
}

export interface LabelAnchor {
  id: string;
  point: THREE.Vector3;
}

const projected = new THREE.Vector3();
const toPoint = new THREE.Vector3();
const forward = new THREE.Vector3();

/**
 * Moves each label's element to where its anchor is on screen. An anchor out
 * of view has its label pinned to the edge of the screen, with the angle
 * towards it in `--angle`. Labels are kept apart. `placed` is told where
 * each one ended up.
 */
export function placeLabels(
  anchors: LabelAnchor[],
  elements: ReadonlyMap<string, HTMLElement>,
  camera: THREE.Camera,
  size: { width: number; height: number },
  hidden: boolean,
  placed?: (id: string, x: number, y: number, onScreen: boolean) => void,
): void {
  // The details panel covers the right side; edge labels stop short of it.
  const panel = document.querySelector(".info-panel")?.getBoundingClientRect();
  const right = panel ? Math.min(size.width, panel.left) - 12 : size.width - 12;
  const left = 12;
  const top = 104;
  const bottom = size.height - 70;
  camera.getWorldDirection(forward);
  /** Screen boxes of the labels placed so far this frame, to keep them apart. */
  const boxes: { x: number; y: number; w: number; h: number }[] = [];
  for (const anchor of anchors) {
    const el = elements.get(anchor.id);
    if (!el) continue;
    if (hidden) {
      el.style.visibility = "hidden";
      continue;
    }
    el.style.visibility = "visible";
    projected.copy(anchor.point).project(camera);
    toPoint.copy(anchor.point).sub(camera.position);
    const behind = toPoint.dot(forward) < 0;
    let x = (projected.x * 0.5 + 0.5) * size.width;
    let y = (-projected.y * 0.5 + 0.5) * size.height;
    const onScreen = !behind && x >= left && x <= right && y >= top && y <= bottom;
    if (!onScreen) {
      // Point from the screen centre towards the building, then stop at the edge.
      const cx = (left + right) / 2;
      const cy = (top + bottom) / 2;
      // Behind the camera the projection is mirrored.
      const flip = behind ? -1 : 1;
      let px = flip * projected.x * size.width * 0.5;
      let py = flip * -projected.y * size.height * 0.5;
      if (Math.hypot(px, py) < 1e-3) py = 1;
      const halfW = Math.max(10, (right - left) / 2 - el.offsetWidth / 2);
      const halfH = Math.max(10, (bottom - top) / 2 - 14);
      const scale = Math.min(Math.abs(px) > 1e-6 ? halfW / Math.abs(px) : Infinity, Math.abs(py) > 1e-6 ? halfH / Math.abs(py) : Infinity);
      px *= scale;
      py *= scale;
      x = cx + px;
      y = cy + py;
      el.style.setProperty("--angle", `${Math.atan2(py, px)}rad`);
    }
    el.classList.toggle("edge", !onScreen);
    // Keep the whole label on screen, and step it down (or up near the
    // bottom) past any label already placed there.
    const w = el.offsetWidth + 6;
    const h = el.offsetHeight + 4;
    x = Math.min(right - w / 2, Math.max(left + w / 2, x));
    const step = y > (top + bottom) / 2 ? -h : h;
    for (let tries = 0; tries < 12; tries++) {
      const hit = boxes.some((b) => Math.abs(b.x - x) < (b.w + w) / 2 && Math.abs(b.y - y) < (b.h + h) / 2);
      if (!hit) break;
      y += step;
    }
    y = Math.min(bottom, Math.max(top, y));
    boxes.push({ x, y, w, h });
    // Up close at street level a label right over the roof is enough; far off they fade a little.
    const distance = toPoint.length();
    el.style.opacity = onScreen ? (live.map > 0.5 ? "1" : distance > 900 ? "0.75" : "1") : "0.9";
    el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    placed?.(anchor.id, x, y, onScreen);
  }
}

/** Rendered inside the Canvas: projects each label's roof every frame. */
export function LinkLabelTracker({ world }: { world: LoadedWorld }) {
  const linked = useLinked(world);
  const anchors = useMemo(
    () =>
      linked.map((item): LabelAnchor => {
        const lot = world.layout.lots.get(item.id)!;
        return { id: item.id, point: new THREE.Vector3(lot.x + lot.w / 2, lot.h + 3, lot.z + lot.d / 2) };
      }),
    [world, linked],
  );
  useFrame(({ camera, size }) => {
    const game = useGame.getState();
    // Indoors there is no city; with the ride list open its numbered tags take over.
    placeLabels(anchors, elements, camera, size, game.interior !== null || game.rideMenu);
  });
  return null;
}
