// Runs the player: reads keyboard and mouse, steps the movement, and places
// the camera. The same rig covers everything from a third-person street
// camera to the satellite map; only the zoom distance changes.
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type { PerspectiveCamera } from "three";
import { useAi } from "../game/ai/store";
import { bus } from "../game/events";
import { useGame, type LoadedWorld, type TravelRequest } from "../game/store";
import { useVoice } from "../game/voice/store";
import { inDoorway, INTERIOR, padAt, portalAt, type InteriorPlan } from "../world/interiorPlan";
import { rideOptionsOf } from "../world/RideTags";
import { LAYOUT } from "../world/layout";
import { sharedUniforms } from "../world/shared";
import { roofTop } from "../world/buildings";
import { heightGrid, planRide, reversed } from "../world/streamNet";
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
  buildingsNear,
  groundAt,
  interiorColliders,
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

/** A scripted move: a dive to a place, or a ride along a data stream. */
interface Flight {
  /** Position at progress `s`, 0 to 1. */
  point: (s: number) => Point3;
  duration: number;
  elapsed: number;
  mode: "travel" | "ride";
  /** Ground point to turn towards on arrival. */
  face?: { x: number; z: number };
  /** The flight is heading for a roof: one started before it lands keeps that level. */
  roof?: boolean;
}

/** Coming this close to a building switches its lights on. */
const VISIT_RANGE = 14;
/** Within this distance the player counts as being at the building. */
const AT_RANGE = 5;

interface Rig {
  world: LoadedWorld;
  player: PlayerState;
  /** The building the player is inside: its plan and its own collisions. */
  inside: { plan: InteriorPlan; colliders: Colliders } | null;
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
  sinceNearCheck: number;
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
    inside: null,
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
    sinceNearCheck: 1,
    frame: 0,
  };
}

function districtAt(world: LoadedWorld, x: number, z: number): string | null {
  for (const { id, rect } of world.layout.districts) {
    if (x >= rect.x && x <= rect.x + rect.w && z >= rect.z && z <= rect.z + rect.d) return id;
  }
  return null;
}

/** The directory block around a point: the one it is in, else the nearest in the district. */
function blockAt(world: LoadedWorld, districtId: string | null, x: number, z: number): string | null {
  const district = world.layout.districts.find((d) => d.id === districtId);
  let best: string | null = null;
  let bestGap = Infinity;
  for (const { id, rect } of district?.blocks ?? []) {
    const gap = Math.hypot(
      Math.max(rect.x - x, 0, x - rect.x - rect.w),
      Math.max(rect.z - z, 0, z - rect.z - rect.d),
    );
    if (gap < bestGap) {
      bestGap = gap;
      best = id;
    }
  }
  return best;
}

export function PlayerRig({ world }: { world: LoadedWorld }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const colliders = useMemo(
    () => buildColliders(world.layout, (id) => world.model.buildings.get(id)!),
    [world],
  );
  const limits = useMemo(
    () => viewLimits(world.layout.bounds, size.width / size.height),
    [world, size],
  );
  const grid = useMemo(() => heightGrid(world.layout), [world]);
  const limitsRef = useRef(limits);
  limitsRef.current = limits;

  const rigRef = useRef<Rig | null>(null);
  if (!rigRef.current || rigRef.current.world !== world) {
    rigRef.current = createRig(world, colliders, limits);
    // For scripted checks in a browser: lets a script place the player and the camera.
    if (import.meta.env.DEV) (globalThis as { __uaRig?: Rig }).__uaRig = rigRef.current;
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
      // Indoors there are no buildings to point at.
      if (rig().inside) return null;
      const e = camera.matrixWorld.elements;
      // The camera looks down its local -z axis.
      const p = camera.position;
      return raycast(colliders, p.x, p.y, p.z, -e[8], -e[9], -e[10], range)?.buildingId ?? null;
    };
    aimRef.current = aim;

    /** Rides the stream of the open ride list that is being pointed at. */
    const rideFocused = (): boolean => {
      const game = useGame.getState();
      if (!game.rideMenu || !game.rideFocus) return false;
      const option = rideOptionsOf(world, game.atBuildingId ?? game.selectedId).find((o) => o.stream === game.rideFocus!.stream);
      if (option) game.rideStreamFrom(option.stream, option.reverse);
      return option !== undefined;
    };

    const onDown = (e: PointerEvent) => {
      if (locked()) {
        // With the ride list open, a click rides the beam under the dot and inspects nothing.
        if (e.button !== 0) return;
        if (useGame.getState().rideMenu) rideFocused();
        else inspect();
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
      // A click on a beam of the ride list rides it. Otherwise, at street
      // level, a plain click captures the mouse for looking around.
      if (click && rideFocused()) return;
      if (click && !useGame.getState().mapView) {
        // A click on a building inspects it, as on the map; the same click
        // captures the mouse, so the next ones inspect what the dot is on.
        const game = useGame.getState();
        if (game.hoveredId && !game.rideMenu && !rig().inside) game.select(game.hoveredId);
        lock();
      }
    };
    const onWheel = (e: WheelEvent) => {
      // Scrolling over a panel of the HUD never zooms the view: lists keep their
      // own scrolling, and a trackpad touch while pointing at a row must not move the camera.
      if (e.target instanceof Element && e.target.closest("aside, header, footer, .search, .code-viewer, .file-tree")) return;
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
      const game = useGame.getState();
      // The code viewer has the keyboard while it is open.
      if (game.code) return;
      keys.current.add(e.code);
      if (e.code === "KeyB") game.toggleFiles();
      // X: hold to ask the oracle aloud. It also silences the voice. Nothing without the voice setting.
      if (e.code === "KeyX") useVoice.getState().talkStart();
      // The AI keys do nothing without an OpenAI key on the server.
      const ai = useAi.getState();
      if (ai.status?.enabled) {
        if (e.code === "KeyO") {
          // The key that opened the oracle must not be typed into it.
          e.preventDefault();
          if (ai.oracleOpen) ai.closeOracle();
          else ai.openOracle();
        }
        const quiz = ai.lesson?.quiz;
        const answer = /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
        if (answer && quiz && quiz.picked === null) {
          ai.lessonAnswer(Number(answer[1]) - 1);
          return;
        }
        if (e.code === "KeyL") {
          // L: the lesson of the building the player is in or at; then its next step.
          const id = game.interior?.buildingId ?? game.atBuildingId ?? game.selectedId;
          if (ai.lesson) ai.lessonMove(1);
          else if (id) ai.startLesson(id);
        }
      }
      if (game.mode === "missions") {
        if (e.code === "KeyJ") game.toggleBoard();
        const mission = game.play ? world.missions.byId.get(game.play.missionId) : undefined;
        const pick = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
        // A number answers the question on screen: the tour's first, then the flow's.
        const question = game.checkpoint?.picked === null ? world.missions.checkpoints.get(game.checkpoint.step) : undefined;
        if (pick && question) {
          const option = question.options[Number(pick[1]) - 1];
          if (option) game.answerCheckpoint(option);
          return;
        }
        if (pick && !game.rideMenu && mission?.kind === "flow" && game.play?.kind === "flow" && !game.play.done) {
          const option = mission.hops[game.play.hop]?.options[Number(pick[1]) - 1];
          if (option) game.flowAnswer(option);
          return;
        }
        if (e.code === "KeyY" && mission?.kind === "riddle") game.riddleGuess();
        if (e.code === "KeyY" && mission?.kind === "blast") game.blastTag();
        if (e.code === "KeyY" && mission?.kind === "change") game.changeTag();
        if (e.code === "KeyH" && mission?.kind === "riddle") game.riddleHint();
      }
      if (e.code === "KeyV") {
        // The code of what is in front of the player: the terminal indoors, else the building.
        const id = game.interior?.buildingId ?? game.selectedId ?? game.atBuildingId;
        if (id) game.openCode(id, game.interior ? game.padId : null);
      }
      if (e.code === "Enter") {
        // The door: in from the street, or back out from anywhere inside.
        if (game.interior) game.leave();
        else if (rideFocused()) return;
        else if (game.atBuildingId && !game.mapView) game.enter(game.atBuildingId);
      }
      if (e.code === "KeyN") {
        if (game.tourMode === "on") game.tourMove(1);
        else if (game.tourMode === "offer") game.tourStart();
      }
      if (e.code === "KeyP" && game.tourMode === "on") game.tourMove(-1);
      // R indoors: out and up onto this building's roof.
      if (e.code === "KeyR" && game.interior) game.leaveToRoof();
      if (game.interior) return;
      // With the ride list open the city is for picking a stream, not a building.
      if (e.code === "KeyF" && !game.rideMenu) inspect();
      // R: up onto the roof of the building the player is at, where the beams
      // fan out; from a roof, back down to the street in front of it.
      if (e.code === "KeyR" && !game.mapView) {
        const id = game.atBuildingId ?? game.selectedId;
        if (id && onRoof(rig()) && game.atBuildingId === id) game.toStreet(id);
        else if (id) game.toRoof(id);
      }
      if (e.code === "KeyG" && game.selectedId) game.goToBuilding(game.selectedId);
      if (e.code === "KeyM") game.zoomTo(game.mapView ? CAMERA.streetDistance : Infinity);
      // T opens the list of streams to ride; a number rides one.
      const rideFrom = game.atBuildingId ?? game.selectedId;
      if (e.code === "KeyT") game.toggleRideMenu(game.rideMenu ? false : rideFrom !== null);
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
      if (digit && game.rideMenu && rideFrom) {
        const option = rideOptionsOf(world, rideFrom)[Number(digit[1]) - 1];
        if (option) game.rideStreamFrom(option.stream, option.reverse);
      }
      if (e.code === "Escape") game.toggleRideMenu(false);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.current.delete(e.code);
      if (e.code === "KeyX") useVoice.getState().talkEnd();
    };
    const onBlur = () => {
      keys.current.clear();
      useVoice.getState().talkCancel();
    };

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
  }, [gl, camera, colliders, world]);

  // Requests from the HUD: fly somewhere, change the zoom.
  useEffect(() => {
    /** Puts the player in the lobby, or back on the street in front of the building. */
    const syncInterior = (plan: InteriorPlan | null) => {
      const r = rigRef.current!;
      if (plan === (r.inside?.plan ?? null)) return;
      const was = r.inside;
      if (r.flight?.mode === "ride") useGame.setState({ ridingStream: null });
      r.flight = null;
      r.yaw = Math.PI;
      r.yawGoal = null;
      r.panX = r.panZ = 0;
      r.intro = false;
      r.sinceNearCheck = 0;
      if (plan) {
        const indoors = interiorColliders(plan);
        r.inside = { plan, colliders: indoors };
        r.player = spawnPlayer(indoors, plan.spawn.x, plan.spawn.z, 0);
        r.pitch = 0.14;
      } else {
        r.inside = null;
        const lot = world.layout.lots.get(was!.plan.buildingId)!;
        r.player = spawnPlayer(colliders, lot.x + lot.w / 2, lot.z - LAYOUT.alley / 2, 0);
        r.pitch = CAMERA.defaultPitch;
      }
      // A cut, not a zoom: the two places are not the same space.
      r.wantDistance = r.distance = r.clipped = plan ? INTERIOR.camera : CAMERA.streetDistance;
    };
    const startFlight = (request: TravelRequest) => {
      const r = rigRef.current!;
      // Flying somewhere from indoors starts at the building's door.
      if (r.inside) useGame.getState().leave();
      const b = colliders.bounds;
      // A flight keeps its level, like a ride: started on a roof, it lands on the target's roof.
      const toRoof = request.roofX !== undefined && request.roofZ !== undefined && (onRoof(r) || r.flight?.roof === true);
      const x = clamp(toRoof ? request.roofX! : request.x, b.x, b.x + b.w);
      const z = clamp(toRoof ? request.roofZ! : request.z, b.z, b.z + b.d);
      const from = { x: r.player.x, y: r.player.y, z: r.player.z };
      const to = { x, y: groundAt(colliders, x, z, MOVE.radius), z };
      r.flight = {
        point: (s) => travelPoint(from, to, s, colliders.skyline),
        duration: travelDuration(from, to),
        elapsed: 0,
        mode: "travel",
        roof: toRoof,
      };
      r.wantDistance = Math.min(r.wantDistance, CAMERA.streetDistance * 1.5);
      r.intro = false;
      // On a roof there is no wall to face: the view stays along the flight.
      if (!toRoof && request.lookX !== undefined && request.lookZ !== undefined) {
        r.yawGoal = yawToward(x, z, request.lookX, request.lookZ);
        r.pitch = CAMERA.defaultPitch;
      }
    };
    const startRide = (index: number, reverse: boolean) => {
      const r = rigRef.current!;
      const base = world.streams.list[index];
      if (!base || r.inside) return;
      // A ride replaces a flight still under way (a click in the panel mid-dive).
      if (r.flight?.mode === "ride") return;
      const stream = reverse ? reversed(base) : base;
      const targetId = reverse ? base.link.source : base.link.target;
      const lot = world.layout.lots.get(targetId);
      if (!lot) return;
      const from = { x: r.player.x, y: r.player.y, z: r.player.z };
      // A ride keeps the level it starts from: roof to roof, or street to street.
      const target = world.model.buildings.get(targetId)!;
      const roof = onRoof(r) ? roofTop(lot, target.complexity, target.role) : undefined;
      const plan = planRide(stream, from, lot, grid, roof);
      r.flight = { point: plan.point, duration: plan.duration, elapsed: 0, mode: "ride", face: plan.face };
      // Look along the stream, a little from above, to watch the city pass.
      r.yawGoal = yawToward(stream.from.x, stream.from.z, stream.to.x, stream.to.z);
      r.pitch = 0.3;
      r.intro = false;
      r.wantDistance = Math.min(r.wantDistance, CAMERA.streetDistance * 1.5);
      useGame.setState({ ridingStream: index, rideMenu: false });
      bus.emit("rode-stream", { sourceId: base.link.source, targetId: base.link.target, type: base.type });
    };
    return useGame.subscribe((state, previous) => {
      const r = rigRef.current!;
      if (state.interior !== previous.interior) syncInterior(state.interior);
      if (state.travel && state.travel !== previous.travel) startFlight(state.travel);
      if (state.ride && state.ride !== previous.ride) startRide(state.ride.stream, state.ride.reverse);
      // A stream pointed at in the ride list: the camera swings to where it leads.
      if (state.rideFocus?.turn && state.rideFocus !== previous.rideFocus && !r.flight && !r.inside) {
        const stream = world.streams.list[state.rideFocus.stream];
        const from = state.atBuildingId ?? state.selectedId;
        const far = stream && (stream.link.source === from ? stream.to : stream.from);
        if (far && Math.hypot(far.x - r.player.x, far.z - r.player.z) > 1) {
          r.yawGoal = yawToward(r.player.x, r.player.z, far.x, far.z);
        }
      }
      if (state.zoom && state.zoom !== previous.zoom) {
        const lim = limitsRef.current;
        r.wantDistance = clamp(state.zoom.distance, lim.minDistance, lim.maxDistance);
        r.intro = false;
      }
    });
  }, [colliders, world, grid]);

  const input = useRef<PlayerInput>({ moveX: 0, moveZ: 0, sprint: false, jump: false, dive: false });

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1);
    const r = rigRef.current!;
    const p = r.player;
    const lim = limitsRef.current;
    const k = keys.current;
    // Indoors the hall has its own floors and walls.
    const solid = r.inside?.colliders ?? colliders;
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
      const at = f.point(f.elapsed / f.duration);
      p.x = at.x;
      p.y = at.y;
      p.z = at.z;
      p.vx = (at.x - before.x) / Math.max(dt, 1e-4);
      p.vy = (at.y - before.y) / Math.max(dt, 1e-4);
      p.vz = (at.z - before.z) / Math.max(dt, 1e-4);
      if (Math.hypot(p.vx, p.vz) > 1) p.facing = Math.atan2(p.vx, p.vz);
      p.mode = f.mode;
      p.grounded = false;
      p.above = p.y - groundAt(solid, p.x, p.z, MOVE.radius, p.y + MOVE.step);
      if (f.elapsed >= f.duration) {
        r.flight = null;
        p.vx = p.vy = p.vz = 0;
        p.airTime = 0;
        r.sinceNearCheck = 1;
        if (f.face && Math.hypot(f.face.x - p.x, f.face.z - p.z) > 0.5) {
          r.yawGoal = yawToward(p.x, p.z, f.face.x, f.face.z);
          r.pitch = CAMERA.defaultPitch;
        }
        if (f.mode === "ride") useGame.setState({ ridingStream: null });
      }
    } else {
      const direction = moveDirection(right, forward, r.yaw);
      const i = input.current;
      i.moveX = direction.x;
      i.moveZ = direction.z;
      // Full speed is the default on the ground; Shift slows to a walk. In the
      // air Shift is still the boost.
      const shift = isDown(k, "ShiftLeft", "ShiftRight");
      i.sprint = !shift;
      i.boost = shift;
      i.jump = k.has("Space");
      i.dive = isDown(k, "KeyC", "ControlLeft", "ControlRight");
      stepPlayer(p, i, dt, solid);
    }

    // Zoom: the farther of what the player asked for and what altitude demands.
    if (r.inside) r.wantDistance = Math.min(r.wantDistance, INTERIOR.maxCamera);
    const forced = altitudeDistance(p.y, solid.skyline, solid.ceiling, lim);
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
      const hit = raycast(solid, tx, ty, tz, dx, dy, dz, r.distance);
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
    if (game.locked && r.frame % 3 === 0) game.hover(game.rideMenu ? null : aimRef.current(900));
    r.sinceNearCheck += dt;
    if (r.inside) {
      // Indoors: the terminal the player stands at is read; the doorway leads out.
      if (r.sinceNearCheck > 0.1) {
        r.sinceNearCheck = 0;
        const { plan } = r.inside;
        game.atPad(p.grounded ? (padAt(plan, p.x, p.y, p.z)?.node.id ?? null) : game.padId);
        const portal = portalAt(plan, p.x, p.y, p.z);
        if (portal) game.takePortal(portal.buildingId);
        else if (inDoorway(plan, p.x, p.y, p.z)) game.leave();
      }
    } else if (!r.flight && !r.intro && r.sinceNearCheck > 0.15) {
      // What the player is next to: lights go on, and its streams can be ridden.
      r.sinceNearCheck = 0;
      const near = buildingsNear(colliders, p.x, p.y, p.z, VISIT_RANGE);
      if (near.ids.length > 0) game.see(near.ids);
      const at = near.distance <= AT_RANGE ? near.closest : null;
      game.arriveAt(at);
    }
    r.sinceDistrictCheck += dt;
    if (r.sinceDistrictCheck > 0.2 && !r.inside) {
      r.sinceDistrictCheck = 0;
      const districtId = districtAt(world, p.x, p.z);
      if (districtId) game.enterDistrict(districtId);
      game.enterBlock(blockAt(world, districtId, p.x, p.z));
    }
  }, -1);

  return null;
}

/** The player is standing on a roof, not on the street and not in the air. */
const onRoof = (r: Rig): boolean => !r.inside && !r.flight && r.player.grounded && r.player.y > 1;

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
