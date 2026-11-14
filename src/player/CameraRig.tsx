// Drives the camera from above: drag to move, right-drag or Q/E to rotate,
// scroll to zoom from bird's-eye down to street blocks and out to satellite.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type { PerspectiveCamera } from "three";
import { useGame, type LoadedWorld } from "../game/store";
import { sharedUniforms } from "../world/shared";
import {
  cameraPose,
  clampRig,
  panByPixels,
  rigLimits,
  zoomLevel,
  type RigState,
} from "./camera";

const PAN_KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [1, 0],
  ArrowLeft: [1, 0],
  KeyD: [-1, 0],
  ArrowRight: [-1, 0],
};

export function CameraRig({ world }: { world: LoadedWorld }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const bounds = world.layout.bounds;
  const limits = useMemo(() => rigLimits(bounds, size.width / size.height), [bounds, size]);
  const limitsRef = useRef(limits);
  limitsRef.current = limits;

  const start = (): RigState => ({
    x: bounds.x + bounds.w / 2,
    z: bounds.z + bounds.d / 2,
    distance: limits.maxDistance,
    yaw: 0,
  });
  const goal = useRef<RigState>(start());
  const current = useRef<RigState>(start());
  const keys = useRef(new Set<string>());

  // A new world starts in satellite view.
  useEffect(() => {
    goal.current = start();
    current.current = start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world]);

  const flyTo = useGame((s) => s.flyTo);
  useEffect(() => {
    if (!flyTo) return;
    const g = goal.current;
    let distance = flyTo.distance ?? g.distance;
    if (flyTo.maxDistance !== undefined) distance = Math.min(distance, flyTo.maxDistance);
    goal.current = clampRig(
      { x: flyTo.x ?? g.x, z: flyTo.z ?? g.z, distance, yaw: g.yaw },
      limitsRef.current,
    );
  }, [flyTo]);

  useEffect(() => {
    const el = gl.domElement;
    let drag: { x: number; y: number; rotate: boolean } | null = null;

    const onDown = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY, rotate: e.button === 2 || e.shiftKey };
      el.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      const g = goal.current;
      goal.current = drag.rotate
        ? { ...g, yaw: g.yaw - dx * 0.005 }
        : clampRig(panByPixels(g, dx, dy, el.clientHeight, limitsRef.current), limitsRef.current);
    };
    const onUp = (e: PointerEvent) => {
      drag = null;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Pinch gestures arrive as ctrl+wheel with small deltas.
      const factor = Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      const g = goal.current;
      goal.current = clampRig({ ...g, distance: g.distance * factor }, limitsRef.current);
    };
    const onContextMenu = (e: Event) => e.preventDefault();
    const typing = (e: KeyboardEvent) =>
      e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    const onKeyDown = (e: KeyboardEvent) => {
      if (!typing(e) && !e.metaKey && !e.ctrlKey) keys.current.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => keys.current.delete(e.code);
    const onBlur = () => keys.current.clear();

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [gl]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1);
    const lim = limitsRef.current;
    sharedUniforms.uTime.value += dt;

    // Keyboard: pan speed scales with zoom so it feels the same at any height.
    let g = goal.current;
    let px = 0;
    let py = 0;
    for (const code of keys.current) {
      const pan = PAN_KEYS[code];
      if (pan) {
        px += pan[0];
        py += pan[1];
      }
    }
    if (px || py) {
      const pixels = 900 * dt;
      g = panByPixels(g, px * pixels, py * pixels, size.height, lim);
    }
    const turn = (keys.current.has("KeyQ") ? 1 : 0) - (keys.current.has("KeyE") ? 1 : 0);
    if (turn) g = { ...g, yaw: g.yaw + turn * 1.4 * dt };
    goal.current = clampRig(g, lim);

    // Ease towards the goal.
    const c = current.current;
    const k = 1 - Math.exp(-dt * 7);
    c.x += (goal.current.x - c.x) * k;
    c.z += (goal.current.z - c.z) * k;
    c.yaw += (goal.current.yaw - c.yaw) * k;
    c.distance *= Math.pow(goal.current.distance / c.distance, k);

    const pose = cameraPose(c, lim);
    camera.position.set(...pose.position);
    camera.lookAt(...pose.target);
    camera.near = Math.max(1, c.distance * 0.02);
    camera.far = Math.max(bounds.w, bounds.d) * 45 + c.distance * 2;
    camera.updateProjectionMatrix();

    // Haze is thick near the ground and clears as the view rises to orbit.
    const span = Math.max(bounds.w, bounds.d, 400);
    const clear = zoomLevel(c.distance, lim);
    sharedUniforms.uFogDensity.value = (0.75 / span) * (1 - 0.9 * clear * clear);
  });

  return null;
}
