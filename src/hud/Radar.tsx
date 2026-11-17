// Radar minimap: the city around the player, turned so that "up" is where the
// camera looks. Shows district names, the waypoint and flight instruments.
import { useEffect, useMemo, useRef } from "react";
import { linkedBuildings, type LinkedBuilding } from "../graph/connections";
import { useGame, type LoadedWorld } from "../game/store";
import { live } from "../player/live";
import type { MoveMode } from "../player/physics";
import { LAYOUT } from "../world/layout";
import { LABELLED } from "../world/LinkLabels";
import { LINK_COLORS, districtHue, paletteTheme, type Theme } from "../world/palette";

/** The radar's own colours, per look. */
const RADAR: Record<Theme, { ground: string; beyond: string; landmark: string; player: string; halo: string; waypoint: string; north: string }> = {
  neon: { ground: "#0a0d1f", beyond: "#03040c", landmark: "#ffffff", player: "#ffffff", halo: "#35f2ff", waypoint: "#ff2bd6", north: "#7f8bb3" },
  city: { ground: "#c3cad3", beyond: "#8fc3d8", landmark: "#1b2433", player: "#1b2433", halo: "#ffffff", waypoint: "#c2257c", north: "#3d4658" },
};

const SIZE = 196;
const RADIUS = SIZE / 2;

const MODE_LABEL: Record<MoveMode, string> = {
  ground: "On foot",
  air: "Airborne",
  jet: "Jetpack",
  glide: "Gliding",
  dive: "Diving",
  travel: "Flying in",
  ride: "On a stream",
};

interface Atlas {
  canvas: HTMLCanvasElement;
  /** World position of the atlas's top-left corner and its size in metres. */
  x: number;
  z: number;
  w: number;
  d: number;
}

function createAtlas(world: LoadedWorld): Atlas {
  const { bounds } = world.layout;
  const edge = LAYOUT.avenue;
  const w = bounds.w + 2 * edge;
  const d = bounds.d + 2 * edge;
  const scale = Math.min(3, 1600 / Math.max(w, d));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(d * scale);
  return { canvas, x: bounds.x - edge, z: bounds.z - edge, w, d };
}

/**
 * Paints the whole island; the radar then shows a moving window of it.
 * Repainted when a building changes state: never seen is a faint patch, seen
 * an outline, understood a solid bright block.
 */
function paintAtlas(
  atlas: Atlas,
  world: LoadedWorld,
  seen: ReadonlySet<string>,
  understood: ReadonlySet<string>,
): void {
  const { districts, lots } = world.layout;
  const { canvas, x, z, w, d } = atlas;
  const scale = canvas.width / w;
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.globalAlpha = 1;
  ctx.translate(-x, -z);
  const day = paletteTheme() === "city";
  ctx.fillStyle = RADAR[paletteTheme()].ground;
  ctx.fillRect(x, z, w, d);
  const color = new Map<string, string>();
  for (const district of districts) {
    const neon = districtHue(district.colorIndex);
    color.set(district.id, neon);
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = neon;
    ctx.fillRect(district.rect.x, district.rect.z, district.rect.w, district.rect.d);
    ctx.globalAlpha = 0.16;
    for (const block of district.blocks) {
      ctx.fillRect(block.rect.x, block.rect.z, block.rect.w, block.rect.d);
    }
  }
  // About one screen pixel of the radar at its usual zoom.
  const stroke = Math.max(1.2, 1.5 / scale);
  for (const lot of lots.values()) {
    const paint = lot.landmark ? RADAR[paletteTheme()].landmark : color.get(lot.districtId)!;
    ctx.fillStyle = paint;
    // By day a building not yet understood is the pale model it is in the city.
    if (day && !understood.has(lot.buildingId)) {
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = "#f4f5f7";
      ctx.fillRect(lot.x, lot.z, lot.w, lot.d);
      ctx.fillStyle = paint;
    }
    if (understood.has(lot.buildingId)) {
      ctx.globalAlpha = 1;
      ctx.fillRect(lot.x, lot.z, lot.w, lot.d);
    } else if (seen.has(lot.buildingId)) {
      ctx.globalAlpha = 0.22;
      ctx.fillRect(lot.x, lot.z, lot.w, lot.d);
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = paint;
      ctx.lineWidth = stroke;
      ctx.strokeRect(lot.x + stroke / 2, lot.z + stroke / 2, lot.w - stroke, lot.d - stroke);
    } else {
      ctx.globalAlpha = lot.landmark ? 0.3 : 0.12;
      ctx.fillRect(lot.x, lot.z, lot.w, lot.d);
    }
  }
}

export function Radar({ world }: { world: LoadedWorld }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const altitudeRef = useRef<HTMLElement>(null);
  const speedRef = useRef<HTMLElement>(null);
  const modeRef = useRef<HTMLElement>(null);
  const atlas = useMemo(() => createAtlas(world), [world]);
  const seen = useGame((s) => s.seen);
  const understood = useGame((s) => s.understood);
  useEffect(() => paintAtlas(atlas, world, seen, understood), [atlas, world, seen, understood]);
  const names = useMemo(
    () =>
      world.layout.districts.map((d) => ({
        name: d.name,
        color: districtHue(d.colorIndex),
        x: d.rect.x + d.rect.w / 2,
        z: d.rect.z + d.rect.d / 2,
      })),
    [world],
  );

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    const span = Math.max(atlas.w, atlas.d);
    let frame = 0;
    let tick = 0;
    let lastText = "";
    let linkedFor: string | null = null;
    let linked: LinkedBuilding[] = [];

    const draw = () => {
      frame = requestAnimationFrame(draw);
      // 30 fps is plenty for a minimap.
      if (tick++ % 2) return;
      const range = Math.min(span * 0.75, Math.max(110, live.distance * 2.2));
      const k = RADIUS / range;
      const cos = Math.cos(live.yaw);
      const sin = Math.sin(live.yaw);
      /** World point to radar pixels relative to the centre. */
      const project = (x: number, z: number): [number, number] => {
        const dx = (x - live.x) * k;
        const dz = (z - live.z) * k;
        return [dx * cos - dz * sin, dx * sin + dz * cos];
      };

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, SIZE, SIZE);
      ctx.save();
      ctx.beginPath();
      ctx.arc(RADIUS, RADIUS, RADIUS - 1, 0, Math.PI * 2);
      ctx.clip();
      const look = RADAR[paletteTheme()];
      ctx.fillStyle = look.beyond;
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.translate(RADIUS, RADIUS);
      ctx.save();
      ctx.rotate(live.yaw);
      ctx.scale(k, k);
      ctx.translate(-live.x, -live.z);
      ctx.drawImage(atlas.canvas, atlas.x, atlas.z, atlas.w, atlas.d);
      ctx.restore();

      ctx.font = "600 9px ui-sans-serif, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      // Zoomed far out the names would pile up; the labels over the city take over.
      for (const label of k > 0.3 ? names : []) {
        const [x, y] = project(label.x, label.z);
        if (Math.hypot(x, y) > RADIUS - 12) continue;
        const text = label.name.toUpperCase();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "rgba(3, 4, 12, 0.85)";
        ctx.strokeText(text, x, y);
        ctx.fillStyle = label.color;
        ctx.fillText(text, x, y);
      }

      const { selectedId } = useGame.getState();
      // Buildings linked to the inspected one: the labelled ones are pinned
      // to the rim when out of range, the rest show only when in range.
      if (linkedFor !== selectedId) {
        linkedFor = selectedId;
        linked = selectedId ? linkedBuildings(world.model, selectedId) : [];
      }
      for (let i = linked.length - 1; i >= 0; i--) {
        const item = linked[i];
        const other = world.layout.lots.get(item.id);
        if (!other) continue;
        let [x, y] = project(other.x + other.w / 2, other.z + other.d / 2);
        const distance = Math.hypot(x, y);
        const rim = RADIUS - 7;
        const labelled = i < LABELLED;
        if (distance > rim) {
          if (!labelled) continue;
          x *= rim / distance;
          y *= rim / distance;
        }
        ctx.beginPath();
        ctx.arc(x, y, labelled ? 3.2 : 2, 0, Math.PI * 2);
        ctx.fillStyle = LINK_COLORS[item.direction];
        ctx.fill();
      }

      // Waypoint: pinned to the rim when it is out of range.
      const lot = selectedId ? world.layout.lots.get(selectedId) : undefined;
      if (lot) {
        let [x, y] = project(lot.x + lot.w / 2, lot.z + lot.d / 2);
        const distance = Math.hypot(x, y);
        const rim = RADIUS - 8;
        if (distance > rim) {
          x *= rim / distance;
          y *= rim / distance;
        }
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = look.waypoint;
        ctx.stroke();
      }

      // The player: an arrow pointing where the character faces.
      ctx.save();
      ctx.rotate(Math.PI - (live.facing - live.yaw));
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(5.5, 6);
      ctx.lineTo(0, 3);
      ctx.lineTo(-5.5, 6);
      ctx.closePath();
      ctx.fillStyle = look.player;
      ctx.shadowColor = look.halo;
      ctx.shadowBlur = 8;
      ctx.fill();
      ctx.restore();
      ctx.restore();

      // North marker on the rim (north is -z).
      ctx.fillStyle = look.north;
      ctx.font = "700 10px ui-sans-serif, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("N", RADIUS + sin * (RADIUS - 9), RADIUS - cos * (RADIUS - 9));

      const text = `${Math.round(live.y)}|${Math.round(Math.hypot(live.speed, live.verticalSpeed))}|${live.mode}`;
      if (text !== lastText) {
        lastText = text;
        altitudeRef.current!.textContent = `${Math.round(live.y)} m`;
        speedRef.current!.textContent = `${Math.round(Math.hypot(live.speed, live.verticalSpeed))} m/s`;
        modeRef.current!.textContent = MODE_LABEL[live.mode];
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [atlas, names, world]);

  const mapView = useGame((s) => s.mapView);
  return (
    <div className="radar">
      <button
        type="button"
        className="radar-map"
        title={mapView ? "Back to the street (M)" : "Open the satellite map (M)"}
        onClick={() => useGame.getState().zoomTo(mapView ? 9 : Infinity)}
      >
        <canvas ref={canvasRef} style={{ width: SIZE, height: SIZE }} />
      </button>
      <dl className="gauges">
        <div>
          <dt>Altitude</dt>
          <dd ref={altitudeRef}>0 m</dd>
        </div>
        <div>
          <dt>Speed</dt>
          <dd ref={speedRef}>0 m/s</dd>
        </div>
        <div>
          <dt>Mode</dt>
          <dd ref={modeRef}>On foot</dd>
        </div>
      </dl>
    </div>
  );
}
