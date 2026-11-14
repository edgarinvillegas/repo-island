// Runs the player: reads keyboard and mouse, steps the movement, and places
// the camera. The same rig covers everything from a third-person street
// camera to the satellite map; only the zoom distance changes.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type { PerspectiveCamera } from "three";
import { useGame, type LoadedWorld, type TravelRequest } from "../game/store";
import { sharedUniforms } from "../world/shared";
import {
  altitudeDistance,
  CAMERA,
  moveDirection,
  panByPixels,
  smoothstep,
  viewLimits,
  viewPose,
  yawToward,
  zoomLevel,
  type ViewLimits,
} from "./camera";
import { live } from "./live";
import {
  buildColliders,
  groundAt,
  MOVE,
  raycast,
  spawnPlayer,
  stepPlayer,
  travelDuration,
  travelPoint,
  type Colliders,
  type PlayerInput,
  type PlayerState,
  type Point3,
} from "./physics";

interface Flight {
  from: Point3;
  to: Point3;
  duration: number;
  elapsed: number;
}

interface Rig {
  world: LoadedWorld;
  player: PlayerState;
  flight: Flight | null;
  /** Zoom the player asked for; altitude can force the view farther out. */
  wantDistance: number;
  distance: number;
  /** Distance actually used, after keeping the camera out of buildings. */
  clipped: number;
  yaw: number;
  /** Yaw being eased to after a flight, until the player looks around. */
  yawGoal: number | null;
  pitch: number;
  panX: number;
  panZ: number;
  /** The slow opening descent from orbit is still running. */
  intro: boolean;
  sinceDistrictCheck: number;
  frame: number;
}

const LOOK_SPEED = 0.0026;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isDown = (keys: Set<string>, ...codes: string[]) => codes.some((code) => keys.has(code));

function createRig(world: LoadedWorld, colliders: Colliders, limits: ViewLimits): Rig {
  const { spawn } = world.layout;
  return {
    world,
    // The spawn point is on the street just south of a landmark: face it.
    player: spawnPlayer(colliders, spawn.x, spawn.z, 0),
    flight: null,
    wantDistance: CAMERA.streetDistance,
    distance: limits.maxDistance,
    clipped: limits.maxDistance,
    yaw: Math.PI,
    yawGoal: null,
    pitch: CAMERA.defaultPitch,
    panX: 0,
    panZ: 0,
    intro: true,
    sinceDistrictCheck: 1,
    frame: 0,
  };
}

function districtAt(world: LoadedWorld, x: number, z: number): string | null {
  for (const { id, rect } of world.layout.districts) {
    if (x >= rect.x && x <= rect.x + rect.w && z >= rect.z && z <= rect.z + rect.d) return id;
  }
  return null;
}

export function PlayerRig({ world }: { world: LoadedWorld }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const colliders = useMemo(
    () => buildColliders(world.layout, (id) => world.model.buildings.get(id)!.complexity),
    [world],
  );
  const limits = useMemo(
    () => viewLimits(world.layout.bounds, size.width / size.height),
    [world, size],
  );
  const limitsRef = useRef(limits);
  limitsRef.current = limits;

  const rigRef = useRef<Rig | null>(null);
  if (!rigRef.current || rigRef.current.world !== world) {
    rigRef.current = createRig(world, colliders, limits);
  }
  const keys = useRef(new Set<string>());
  const aimRef = useRef<(range: number) => string | null>(() => null);

  useEffect(() => {
    const el = gl.domElement;
    const rig = () => rigRef.current!;
    const locked = () => document.pointerLockElement === el;
    let drag: { x: number; y: number; button: number; shift: boolean; moved: number } | null = null;

    const look = (dx: number, dy: number) => {
      const r = rig();
      r.yaw -= dx * LOOK_SPEED;
      r.pitch = clamp(r.pitch + dy * LOOK_SPEED, CAMERA.minPitch, CAMERA.maxPitch);
      r.yawGoal = null;
    };
    const lock = () => {
      try {
        // Browsers refuse a re-lock right after Esc; that is fine, dragging still works.
        void (el.requestPointerLock() as Promise<void> | undefined)?.catch?.(() => {});
      } catch {
        /* pointer lock unavailable */
      }
    };
    /** Selects the building at the centre of the screen. */
    const inspect = () => {
      const hit = aim(900);
      if (hit) useGame.getState().select(hit);
      else useGame.getState().missAim();
    };
    const aim = (range: number): string | null => {
      const e = camera.matrixWorld.elements;
      // The camera looks down its local -z axis.
      const p = camera.position;
      return raycast(colliders, p.x, p.y, p.z, -e[8], -e[9], -e[10], range)?.buildingId ?? null;
    };
    aimRef.current = aim;

    const onDown = (e: PointerEvent) => {
      if (locked()) {
        if (e.button === 0) inspect();
        return;
      }
      drag = { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey, moved: 0 };
      el.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (locked()) {
        look(e.movementX, e.movementY);
        return;
      }
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      const r = rig();
      if (live.map < 0.5) {
        look(dx, dy);
      } else if (drag.button === 2 || drag.shift) {
        r.yaw -= dx * 0.005;
        r.yawGoal = null;
      } else {
        const pose = viewPose(viewState(r), limitsRef.current);
        const pan = panByPixels(dx, dy, el.clientHeight, r.distance, r.yaw, pose.fov, pose.elevation);
        // Clamp so the look-at point stays over the island.
        // Keep the stored offset within what the view will actually show.
        const b = limitsRef.current.bounds;
        const [tx, , tz] = pose.target;
        r.panX += clamp(tx + pan.x, b.x, b.x + b.w) - tx;
        r.panZ += clamp(tz + pan.z, b.z, b.z + b.d) - tz;
      }
    };
    const onUp = (e: PointerEvent) => {
      const click = drag && drag.moved < 5 && drag.button === 0;
      drag = null;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      // At street level a plain click captures the mouse for looking around.
      if (click && !useGame.getState().mapView) lock();
    };
    const onWheel = (e: WheelEvent) => {
      // Lists in the HUD keep their own scrolling.
      if (e.target instanceof Element && e.target.closest(".info-panel, .search")) return;
      e.preventDefault();
      const r = rig();
      const lim = limitsRef.current;
      // Pinch gestures arrive as ctrl+wheel with small deltas.
      const factor = Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      const from = Math.max(r.wantDistance, r.distance * 0.98);
      r.wantDistance = clamp(from * factor, lim.minDistance, lim.maxDistance);
      r.intro = false;
    };
    const onLockChange = () => useGame.setState({ locked: locked() });
    const onContextMenu = (e: Event) => e.preventDefault();
    const typing = (e: KeyboardEvent) =>
      e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    const onKeyDown = (e: KeyboardEvent) => {
      // Ctrl is the dive key, so it cannot rule a key press out.
      if (typing(e) || e.metaKey || e.altKey) return;
      if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
      if (e.repeat) return;
      keys.current.add(e.code);
      const game = useGame.getState();
      if (e.code === "KeyF") inspect();
      if (e.code === "KeyG" && game.selectedId) game.goToBuilding(game.selectedId);
      if (e.code === "KeyM") game.zoomTo(game.mapView ? CAMERA.streetDistance : Infinity);
    };
    const onKeyUp = (e: KeyboardEvent) => keys.current.delete(e.code);
    const onBlur = () => keys.current.clear();

    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("pointerlockchange", onLockChange);
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("pointerlockchange", onLockChange);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      if (locked()) document.exitPointerLock();
    };
  }, [gl, camera, colliders]);

  // Requests from the HUD: fly somewhere, change the zoom.
  useEffect(() => {
    const startFlight = (request: TravelRequest) => {
      const r = rigRef.current!;
      const b = colliders.bounds;
      const x = clamp(request.x, b.x, b.x + b.w);
      const z = clamp(request.z, b.z, b.z + b.d);
      const from = { x: r.player.x, y: r.player.y, z: r.player.z };
      const to = { x, y: groundAt(colliders, x, z, MOVE.radius), z };
      r.flight = { from, to, duration: travelDuration(from, to), elapsed: 0 };
      r.wantDistance = Math.min(r.wantDistance, CAMERA.streetDistance * 1.5);
      r.intro = false;
      if (request.lookX !== undefined && request.lookZ !== undefined) {
        r.yawGoal = yawToward(x, z, request.lookX, request.lookZ);
        r.pitch = CAMERA.defaultPitch;
      }
    };
    return useGame.subscribe((state, previous) => {
      const r = rigRef.current!;
      if (state.travel && state.travel !== previous.travel) startFlight(state.travel);
      if (state.zoom && state.zoom !== previous.zoom) {
        const lim = limitsRef.current;
        r.wantDistance = clamp(state.zoom.distance, lim.minDistance, lim.maxDistance);
        r.intro = false;
      }
    });
  }, [colliders]);

  const input = useRef<PlayerInput>({ moveX: 0, moveZ: 0, sprint: false, jump: false, dive: false });

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1);
    const r = rigRef.current!;
    const p = r.player;
    const lim = limitsRef.current;
    const k = keys.current;
    sharedUniforms.uTime.value += dt;
    r.frame++;

    // Keyboard turning, for playing without a mouse.
    const turn = (k.has("KeyQ") ? 1 : 0) - (k.has("KeyE") ? 1 : 0);
    if (turn) {
      r.yaw += turn * 1.8 * dt;
      r.yawGoal = null;
    }
    if (r.yawGoal !== null) {
      const diff = Math.atan2(Math.sin(r.yawGoal - r.yaw), Math.cos(r.yawGoal - r.yaw));
      r.yaw += diff * (1 - Math.exp(-dt * 5));
      if (Math.abs(diff) < 0.002) r.yawGoal = null;
    }

    // Movement.
    const forward = (isDown(k, "KeyW", "ArrowUp") ? 1 : 0) - (isDown(k, "KeyS", "ArrowDown") ? 1 : 0);
    const right = (isDown(k, "KeyD", "ArrowRight") ? 1 : 0) - (isDown(k, "KeyA", "ArrowLeft") ? 1 : 0);
    const moving = forward !== 0 || right !== 0;
    if (r.flight) {
      const f = r.flight;
      f.elapsed += dt;
      const before = { x: p.x, y: p.y, z: p.z };
      const at = travelPoint(f.from, f.to, f.elapsed / f.duration, colliders.skyline);
      p.x = at.x;
      p.y = at.y;
      p.z = at.z;
      p.vx = (at.x - before.x) / Math.max(dt, 1e-4);
      p.vy = (at.y - before.y) / Math.max(dt, 1e-4);
      p.vz = (at.z - before.z) / Math.max(dt, 1e-4);
      if (Math.hypot(p.vx, p.vz) > 1) p.facing = Math.atan2(p.vx, p.vz);
      p.mode = "travel";
      p.grounded = false;
      p.above = p.y - groundAt(colliders, p.x, p.z, MOVE.radius, p.y + MOVE.step);
      if (f.elapsed >= f.duration) {
        r.flight = null;
        p.vx = p.vy = p.vz = 0;
        p.airTime = 0;
      }
    } else {
      const direction = moveDirection(right, forward, r.yaw);
      const i = input.current;
      i.moveX = direction.x;
      i.moveZ = direction.z;
      i.sprint = isDown(k, "ShiftLeft", "ShiftRight");
      i.jump = k.has("Space");
      i.dive = isDown(k, "KeyC", "ControlLeft", "ControlRight");
      stepPlayer(p, i, dt, colliders);
    }

    // Zoom: the farther of what the player asked for and what altitude demands.
    const forced = altitudeDistance(p.y, colliders.skyline, colliders.ceiling, lim);
    const goal = clamp(Math.max(r.wantDistance, forced), lim.minDistance, lim.maxDistance);
    r.distance *= Math.pow(goal / r.distance, 1 - Math.exp(-dt * (r.intro ? 1.3 : 6)));
    if (r.intro && Math.abs(Math.log(goal / r.distance)) < 0.03) r.intro = false;

    // A map dragged away from the player drifts back once they move or fly off.
    if (moving || r.flight) {
      const keep = Math.exp(-dt * 4);
      r.panX *= keep;
      r.panZ *= keep;
    }

    const pose = viewPose(viewState(r), lim);
    const [tx, ty, tz] = pose.target;
    const [dx, dy, dz] = pose.direction;

    // Up close, pull the camera in front of any wall or floor between it and the player.
    const street = 1 - smoothstep(0.35, 0.5, pose.level);
    let allowed = r.distance;
    if (street > 0) {
      const hit = raycast(colliders, tx, ty, tz, dx, dy, dz, r.distance);
      if (hit) allowed = Math.max(0.6, hit.distance - 0.4);
      if (dy < 0) allowed = Math.min(allowed, Math.max(0.6, (ty - 0.3) / -dy));
      allowed = r.distance + (allowed - r.distance) * street;
    }
    r.clipped = allowed < r.clipped ? allowed : r.clipped + (allowed - r.clipped) * (1 - Math.exp(-dt * 5));
    r.clipped = Math.min(r.clipped, r.distance);

    camera.position.set(tx + dx * r.clipped, ty + dy * r.clipped, tz + dz * r.clipped);
    camera.lookAt(tx, ty, tz);
    camera.fov = pose.fov;
    camera.near = Math.max(0.3, r.clipped * 0.03);
    const span = Math.max(lim.bounds.w, lim.bounds.d, 400);
    camera.far = span * 45 + r.distance * 2;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    // Haze is thick near the ground and clears as the view rises to orbit.
    sharedUniforms.uFogDensity.value = (0.75 / span) * (1 - 0.9 * pose.level * pose.level);

    live.x = p.x;
    live.y = p.y;
    live.z = p.z;
    live.speed = Math.hypot(p.vx, p.vz);
    live.verticalSpeed = p.vy;
    live.facing = p.facing;
    live.above = p.above;
    live.mode = p.mode;
    live.yaw = r.yaw;
    live.distance = r.clipped;
    live.level = zoomLevel(r.distance, lim);
    live.map = pose.map;

    // Slow-changing facts go to the store for the HUD.
    const game = useGame.getState();
    const mapView = pose.map > 0.5;
    if (mapView !== game.mapView) {
      useGame.setState({ mapView });
      if (mapView && document.pointerLockElement) document.exitPointerLock();
    }
    if (game.locked && r.frame % 3 === 0) game.hover(aimRef.current(900));
    r.sinceDistrictCheck += dt;
    if (r.sinceDistrictCheck > 0.2) {
      r.sinceDistrictCheck = 0;
      const districtId = districtAt(world, p.x, p.z);
      if (districtId) game.enterDistrict(districtId);
    }
  }, -1);

  return null;
}

function viewState(r: Rig) {
  return {
    px: r.player.x,
    py: r.player.y,
    pz: r.player.z,
    distance: r.distance,
    yaw: r.yaw,
    pitch: r.pitch,
    panX: r.panX,
    panZ: r.panZ,
  };
}
