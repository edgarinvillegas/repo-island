// With the ride list open, every stream on offer gets a numbered tag over the
// building it leads to, so the beams can be told apart from a roof: the tag
// carries the same number as its row in the list. A tag out of view is pinned
// to the edge of the screen with an arrow. Pointing at a tag (the dot in the
// centre with the mouse captured, or the pointer otherwise) picks its stream:
// the beam flares and a click rides it. Plain DOM in the HUD; a tracker in
// the scene moves the tags.
import { useFrame } from "@react-three/fiber";
import { useMemo } from "react";
import * as THREE from "three";
import { importance } from "../graph/connections";
import { useGame, type LoadedWorld } from "../game/store";
import { placeLabels, type LabelAnchor } from "./LinkLabels";
import { LINK_COLORS } from "./palette";
import { rideOptions, type RideOption } from "./streamNet";

/** The streams offered for riding from a building, in list order. */
export function rideOptionsOf(world: LoadedWorld, fromId: string | null): RideOption[] {
  if (!fromId || !world.model.buildings.has(fromId)) return [];
  return rideOptions(world.streams, (id) => importance(world.model.buildings.get(id)!), fromId);
}

/** The options of the open ride list; empty while it is closed. */
export function useRideOptions(world: LoadedWorld): RideOption[] {
  const open = useGame((s) => s.rideMenu);
  const fromId = useGame((s) => s.atBuildingId ?? s.selectedId);
  return useMemo(() => (open ? rideOptionsOf(world, fromId) : []), [world, open, fromId]);
}

/** Tag elements by stream index, shared between the HUD and the tracker. */
const elements = new Map<string, HTMLElement>();

/** Rendered in the HUD. */
export function RideTags({ world }: { world: LoadedWorld }) {
  const options = useRideOptions(world);
  const focus = useGame((s) => s.rideFocus?.stream ?? null);
  const focusRide = useGame((s) => s.focusRide);
  const rideStreamFrom = useGame((s) => s.rideStreamFrom);
  return (
    <div className="link-labels">
      {options.map((option, index) => {
        const other = world.model.buildings.get(option.otherId)!;
        return (
          <button
            key={option.stream}
            type="button"
            className={option.stream === focus ? "link-label ride-tag focus" : "link-label ride-tag"}
            style={{ "--dir": option.reverse ? LINK_COLORS.in : LINK_COLORS.out } as React.CSSProperties}
            title={`Ride the stream to ${other.node.filePath ?? other.label}`}
            ref={(el) => {
              if (el) elements.set(String(option.stream), el);
              else elements.delete(String(option.stream));
            }}
            onPointerEnter={() => focusRide(option.stream)}
            onPointerLeave={() => focusRide(null)}
            onClick={() => rideStreamFrom(option.stream, option.reverse)}
          >
            <b className="pointer" aria-hidden="true" />
            <kbd>{index + 1}</kbd>
            {other.label}
            <small>{option.reverse ? "used by" : "uses"}</small>
          </button>
        );
      })}
    </div>
  );
}

/** How close to the dot in the centre a tag must be to count as pointed at, in pixels. */
const AIM_RADIUS = 110;

/** Rendered inside the Canvas: moves the tags, and picks the one under the dot. */
export function RideTagTracker({ world }: { world: LoadedWorld }) {
  const options = useRideOptions(world);
  const anchors = useMemo(
    () =>
      options.map((option): LabelAnchor => {
        const lot = world.layout.lots.get(option.otherId)!;
        return { id: String(option.stream), point: new THREE.Vector3(lot.x + lot.w / 2, lot.h + 3, lot.z + lot.d / 2) };
      }),
    [world, options],
  );

  useFrame(({ camera, size }) => {
    if (anchors.length === 0) return;
    const game = useGame.getState();
    let aimed: number | null = null;
    let nearest = AIM_RADIUS;
    placeLabels(anchors, elements, camera, size, game.interior !== null, (id, x, y, onScreen) => {
      const off = Math.hypot(x - size.width / 2, y - size.height / 2);
      if (onScreen && off < nearest) {
        nearest = off;
        aimed = Number(id);
      }
    });
    // With the mouse captured there is no pointer: the dot in the centre does the pointing.
    if (game.locked) game.focusRide(aimed);
  });
  return null;
}
