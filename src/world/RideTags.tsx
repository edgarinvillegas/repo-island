// With the ride list open, the city is for picking a stream. Each beam on
// offer whose target building is on screen ends at a small badge with the
// same number as its row in the list. Pointing at a beam (the pointer, or the
// dot in the centre with the mouse captured) picks it: it flares, its row
// lights up, and a click rides it. Buildings stop reacting to the pointer
// meanwhile. Plain DOM badges in the HUD; a tracker in the scene moves them
// and does the picking.
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { importance } from "../graph/connections";
import { useGame, type LoadedWorld } from "../game/store";
import { placeLabels, type LabelAnchor } from "./LinkLabels";
import { LINK_COLORS } from "./palette";
import { RIDE_OPTIONS, rideList, type RideOption, type Stream } from "./streamNet";

/** The streams offered for riding from a building, in list order. */
export function rideOptionsOf(world: LoadedWorld, fromId: string | null): RideOption[] {
  if (!fromId || !world.model.buildings.has(fromId)) return [];
  // Every stream of the building; the first RIDE_OPTIONS have number keys.
  return rideList(world.streams, (id) => importance(world.model.buildings.get(id)!), fromId);
}

/** The options of the open ride list; empty while it is closed. */
export function useRideOptions(world: LoadedWorld): RideOption[] {
  const open = useGame((s) => s.rideMenu);
  const fromId = useGame((s) => s.atBuildingId ?? s.selectedId);
  return useMemo(() => (open ? rideOptionsOf(world, fromId) : []), [world, open, fromId]);
}

/** Badge elements by stream index, shared between the HUD and the tracker. */
const elements = new Map<string, HTMLElement>();

/** Rendered in the HUD. Badges do not take the pointer: the beams do. */
export function RideTags({ world }: { world: LoadedWorld }) {
  const options = useRideOptions(world);
  const focus = useGame((s) => s.rideFocus?.stream ?? null);
  return (
    <div className="link-labels">
      {options.slice(0, RIDE_OPTIONS).map((option, index) => (
        <span
          key={option.stream}
          className={option.stream === focus ? "link-label ride-tag focus" : "link-label ride-tag"}
          style={{ "--dir": option.reverse ? LINK_COLORS.in : LINK_COLORS.out } as React.CSSProperties}
          aria-hidden="true"
          ref={(el) => {
            if (el) elements.set(String(option.stream), el);
            else elements.delete(String(option.stream));
          }}
        >
          <kbd>{index + 1}</kbd>
        </span>
      ))}
    </div>
  );
}

/** A beam counts as pointed at within this many pixels of it. */
const PICK_PIXELS = 26;
/** Points sampled along each arc for picking. */
const SAMPLES = 40;
/**
 * Next to the player's building every beam is bunched together, so the part
 * of each beam within this many pixels of its root on screen is left out of
 * the picking. Measured on screen, not along the arc: a long, steep beam may
 * leave the screen after a small part of its length.
 */
const ROOT_PIXELS = 34;

/** Where the pointer is, and whether it is over the 3D view (not over a panel). */
const pointer = { x: 0, y: 0, overView: false };

/** A point of a stream's arc at `t`, as drawn by the stream shader. */
export function arcPoint(stream: Stream, t: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(
    stream.from.x + (stream.to.x - stream.from.x) * t,
    stream.from.y + (stream.to.y - stream.from.y) * t + 4 * stream.rise * t * (1 - t),
    stream.from.z + (stream.to.z - stream.from.z) * t,
  );
}

/** Distance from a point to a segment, in 2D. */
function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

const sample = new THREE.Vector3();

/** Rendered inside the Canvas: moves the badges and picks the beam under the pointer. */
export function RideTagTracker({ world }: { world: LoadedWorld }) {
  const options = useRideOptions(world);
  const anchors = useMemo(
    () =>
      // Only the numbered options carry a badge.
      options.slice(0, RIDE_OPTIONS).map((option): LabelAnchor => {
        const stream = world.streams.list[option.stream];
        const end = option.reverse ? stream.from : stream.to;
        return { id: String(option.stream), point: new THREE.Vector3(end.x, end.y + 3, end.z) };
      }),
    [world, options],
  );

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.overView = e.target instanceof HTMLCanvasElement;
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  useFrame(({ camera, size, gl }) => {
    if (options.length === 0) {
      if (gl.domElement.style.cursor) gl.domElement.style.cursor = "";
      return;
    }
    const game = useGame.getState();
    // Only targets in view get a badge: one off screen would point at nothing the player can see.
    placeLabels(anchors, elements, camera, size, game.interior !== null, (id, _x, _y, onScreen) => {
      if (!onScreen) elements.get(id)!.style.visibility = "hidden";
    });

    // The beam under the pointer, or under the dot with the mouse captured.
    // Over a panel the list does the pointing, so the beams leave it alone.
    if (!game.locked && !pointer.overView) return;
    const rect = gl.domElement.getBoundingClientRect();
    const px = game.locked ? size.width / 2 : pointer.x - rect.left;
    const py = game.locked ? size.height / 2 : pointer.y - rect.top;
    let best: number | null = null;
    let bestDistance = PICK_PIXELS;
    for (const option of options) {
      const stream = world.streams.list[option.stream];
      // The player's building is the source of a "uses" beam and the target of a "used by" one.
      arcPoint(stream, option.reverse ? 1 : 0, sample).project(camera);
      const rootVisible = sample.z < 1 && sample.z > -1;
      const rootX = (sample.x * 0.5 + 0.5) * size.width;
      const rootY = (-sample.y * 0.5 + 0.5) * size.height;
      let lastX = 0;
      let lastY = 0;
      let last = false;
      for (let i = 0; i <= SAMPLES; i++) {
        arcPoint(stream, i / SAMPLES, sample).project(camera);
        // Behind the camera the projection is meaningless.
        const visible = sample.z < 1 && sample.z > -1;
        const x = (sample.x * 0.5 + 0.5) * size.width;
        const y = (-sample.y * 0.5 + 0.5) * size.height;
        const nearRoot = rootVisible && Math.hypot(x - rootX, y - rootY) < ROOT_PIXELS;
        if (visible && last && !nearRoot) {
          const distance = segmentDistance(px, py, lastX, lastY, x, y);
          if (distance < bestDistance) {
            bestDistance = distance;
            best = option.stream;
          }
        }
        lastX = x;
        lastY = y;
        last = visible;
      }
    }
    game.focusRide(best);
    const cursor = best !== null && !game.locked ? "pointer" : "";
    if (gl.domElement.style.cursor !== cursor) gl.domElement.style.cursor = cursor;
  });
  return null;
}
