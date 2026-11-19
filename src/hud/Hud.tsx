// Overlay for a loaded world: title bar, search, radar, district popup,
// crosshair, hover tooltip, the tour card, the indoor cards and the controls
// reminder.
import { useEffect, useRef, useState } from "react";
import { ROLE_INFO, ROLES, type Role } from "../graph/role";
import { useAi } from "../game/ai/store";
import { useGame, type LoadedWorld } from "../game/store";
import { CAMERA } from "../player/camera";
import { DistrictLabels } from "../world/Labels";
import { LinkLabels } from "../world/LinkLabels";
import { LINK_COLORS, districtHue } from "../world/palette";
import { RIDE_OPTIONS } from "../world/streamNet";
import { RideTags, useRideOptions } from "../world/RideTags";
import { CodeViewer } from "./CodeViewer";
import { DistrictFlowCard } from "./DistrictFlowCard";
import { FileTree } from "./FileTree";
import { EnterPrompt, InsideCard, PadCard } from "./Indoors";
import { InfoPanel } from "./InfoPanel";
import { MissionBoard, MissionCard, MissionStatus, ModeAsk } from "./Missions";
import { AiNotice, LessonCard, OracleButton, OraclePanel } from "./Oracle";
import { Radar } from "./Radar";
import { Search } from "./Search";
import { TourCard } from "./Tour";
import { SettingsButton, SettingsPanel, VoiceStatus } from "./Voice";
import { useVoice } from "../game/voice/store";

function Tooltip({ world }: { world: LoadedWorld }) {
  const hoveredId = useGame((s) => s.hoveredId);
  const ref = useRef<HTMLDivElement>(null);

  // Follow the pointer without re-rendering React on every move. With the
  // mouse captured there is no pointer, so the tooltip sits by the crosshair.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!ref.current) return;
      const locked = document.pointerLockElement !== null;
      const x = locked ? window.innerWidth / 2 : e.clientX;
      const y = locked ? window.innerHeight / 2 : e.clientY;
      ref.current.style.transform = `translate(${x + 14}px, ${y + 14}px)`;
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  const building = hoveredId ? world.model.buildings.get(hoveredId) : undefined;
  return (
    <div ref={ref} className="tooltip" hidden={!building}>
      {building && (
        <>
          <strong>{building.label}</strong>
          <span>{building.node.type}</span>
        </>
      )}
    </div>
  );
}

/** Announces a district for a few seconds when the player crosses into it. */
function DistrictPopup({ world }: { world: LoadedWorld }) {
  const districtId = useGame((s) => s.districtId);
  const [shownId, setShownId] = useState<string | null>(null);
  useEffect(() => {
    if (!districtId) return;
    setShownId(districtId);
    const timer = setTimeout(() => setShownId(null), 5000);
    return () => clearTimeout(timer);
  }, [districtId]);

  const district = world.layout.districts.find((d) => d.id === shownId);
  if (!district) return null;
  const count = world.model.districts.find((d) => d.id === district.id)?.buildingCount ?? 0;
  return (
    <div
      key={district.id}
      className="district-popup"
      role="status"
      style={{ "--neon": districtHue(district.colorIndex) } as React.CSSProperties}
    >
      <p className="kicker">Entering district</p>
      <h2>{district.name}</h2>
      {district.description && <p>{district.description}</p>}
      <small>{count} buildings</small>
    </div>
  );
}

/**
 * Marks the centre of the screen, which is what F (or a click with the mouse
 * captured) inspects, and says so when there was no building there.
 */
function Crosshair({ locked }: { locked: boolean }) {
  const misses = useGame((s) => s.aimMisses);
  const [missed, setMissed] = useState(false);
  useEffect(() => {
    if (misses === 0) return;
    setMissed(true);
    const timer = setTimeout(() => setMissed(false), 1400);
    return () => clearTimeout(timer);
  }, [misses]);
  return (
    <>
      <div className={locked ? "crosshair locked" : "crosshair"} aria-hidden="true" />
      {missed && (
        <p key={misses} className="aim-miss" role="status">
          No building there. Aim the dot at one.
        </p>
      )}
    </>
  );
}

/** Names the stream being ridden. */
function RidePrompt({ world }: { world: LoadedWorld }) {
  const riding = useGame((s) => s.ridingStream);
  const reverse = useGame((s) => s.ride?.reverse ?? false);
  const stream = world.streams.list[riding ?? -1];
  if (!stream) return null;
  const target = world.model.buildings.get(reverse ? stream.link.source : stream.link.target)!;
  return (
    <p
      className="ride-prompt"
      role="status"
      style={{ "--neon": reverse ? LINK_COLORS.in : LINK_COLORS.out } as React.CSSProperties}
    >
      {reverse ? (
        <>
          Riding the <b>{stream.types}</b> stream backwards to <strong>{target.label}</strong>, which uses{" "}
          <strong>{world.model.buildings.get(stream.link.target)!.label}</strong>
        </>
      ) : (
        <>
          Riding the <b>{stream.types}</b> stream to <strong>{target.label}</strong>
        </>
      )}
    </p>
  );
}

/**
 * The numbered list of streams to ride from the building the player is at, or
 * the inspected one. Each row has a tag with the same number over the building
 * it leads to; pointing at a row swings the view towards it.
 */
function RideMenu({ world }: { world: LoadedWorld }) {
  const open = useGame((s) => s.rideMenu);
  const fromId = useGame((s) => s.atBuildingId ?? s.selectedId);
  const focus = useGame((s) => s.rideFocus?.stream ?? null);
  const locked = useGame((s) => s.locked);
  const focusRide = useGame((s) => s.focusRide);
  const rideStreamFrom = useGame((s) => s.rideStreamFrom);
  const options = useRideOptions(world);
  const from = fromId ? world.model.buildings.get(fromId) : undefined;
  if (!open || !from) return null;
  return (
    <aside className="ride-menu" aria-label="Streams to ride" onPointerLeave={() => focusRide(null)}>
      <p className="kicker">Ride a stream from</p>
      <h2>{from.label}</h2>
      {options.length === 0 ? (
        <p className="muted">Nothing uses this file and it uses nothing, so there is no stream to ride.</p>
      ) : (
        <ol>
          {options.map((option, index) => {
            const other = world.model.buildings.get(option.otherId)!;
            const stream = world.streams.list[option.stream];
            const uses = stream.kind === "uses";
            return (
              <li key={option.stream} className={index < RIDE_OPTIONS ? undefined : "extra"}>
                <button
                  type="button"
                  ref={option.stream === focus ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                  className={option.stream === focus ? "focus" : undefined}
                  style={{ "--dir": uses ? (option.reverse ? LINK_COLORS.in : LINK_COLORS.out) : LINK_COLORS.other } as React.CSSProperties}
                  onPointerEnter={() => focusRide(option.stream, true)}
                  onClick={() => rideStreamFrom(option.stream, option.reverse)}
                >
                  {index < RIDE_OPTIONS ? <kbd>{index + 1}</kbd> : <i className="no-key" aria-hidden="true" />}
                  <span>{uses ? (option.reverse ? "used by" : "uses") : stream.type}</span>
                  <strong>{other.label}</strong>
                </button>
              </li>
            );
          })}
        </ol>
      )}
      <p className="muted">
        <kbd>1</kbd>–<kbd>{Math.max(1, Math.min(RIDE_OPTIONS, options.length))}</kbd> ride{options.length > RIDE_OPTIONS ? " (the rest: click)" : ""} · {locked ? "aim the dot at a beam" : "point at a beam or a row"}{" "}
        and click · <kbd>R</kbd> roof (beams fan out there) or street · <kbd>T</kbd> close
      </p>
    </aside>
  );
}

/** What the building shapes mean, with how many of each the world has. */
function Legend({ world }: { world: LoadedWorld }) {
  const open = useGame((s) => s.legendOpen);
  const toggleLegend = useGame((s) => s.toggleLegend);
  if (!open) return null;
  const counts = new Map<Role, number>();
  for (const b of world.model.buildings.values()) counts.set(b.role, (counts.get(b.role) ?? 0) + 1);
  return (
    <aside className="legend" aria-label="Legend">
      <header>
        <h2>Building shapes</h2>
        <button type="button" className="close" aria-label="Close legend" onClick={toggleLegend}>
          ×
        </button>
      </header>
      <dl>
        {ROLES.filter((role) => counts.has(role)).map((role) => (
          <div key={role}>
            <dt>
              {ROLE_INFO[role].name} <span>{counts.get(role)}</span>
            </dt>
            <dd>{ROLE_INFO[role].shape}</dd>
          </div>
        ))}
      </dl>
      <p className="muted">
        Height: lines and complexity. Mast with a blinking light: a file most of the project uses. Colour: the
        district.
      </p>
    </aside>
  );
}

/** Where the player is: district and directory. */
function Location({ world }: { world: LoadedWorld }) {
  const districtId = useGame((s) => s.districtId);
  const blockId = useGame((s) => s.blockId);
  const district = world.layout.districts.find((d) => d.id === districtId);
  const block = district?.blocks.find((b) => b.id === blockId);
  if (!district) return null;
  return (
    <p className="location" style={{ "--neon": districtHue(district.colorIndex) } as React.CSSProperties}>
      <b>{district.name}</b>
      {block && <span>{block.name}/</span>}
    </p>
  );
}

export function Hud({ world }: { world: LoadedWorld }) {
  const zoomTo = useGame((s) => s.zoomTo);
  const closeWorld = useGame((s) => s.closeWorld);
  const mapView = useGame((s) => s.mapView);
  const locked = useGame((s) => s.locked);
  const seen = useGame((s) => s.seen.size);
  const understood = useGame((s) => s.understood.size);
  const resetProgress = useGame((s) => s.resetProgress);
  const inside = useGame((s) => s.interior !== null);
  const tourMode = useGame((s) => s.tourMode);
  const tourToggle = useGame((s) => s.tourToggle);
  const mode = useGame((s) => s.mode);
  const setMode = useGame((s) => s.setMode);
  const filesOpen = useGame((s) => s.filesOpen);
  const toggleFiles = useGame((s) => s.toggleFiles);
  const legendOpen = useGame((s) => s.legendOpen);
  const toggleLegend = useGame((s) => s.toggleLegend);
  // The mission card sits where a district announces itself.
  const missionOn = useGame((s) => s.mode === "missions" && s.play !== null);
  const ai = useAi((s) => s.status?.enabled ?? false);
  const oracleOpen = useAi((s) => s.oracleOpen);
  const voiceOn = useVoice((s) => s.on);
  const { model } = world;

  // Whether the dev server has an OpenAI key: without one nothing of the AI shows.
  useEffect(() => {
    void useAi.getState().fetchStatus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // With the code viewer open, Esc closes that instead.
      if (e.code !== "Escape" || useGame.getState().code) return;
      // The notice, the oracle and the board close first; the details panel on the next press.
      if (useAi.getState().pending) useAi.getState().declineNotice();
      else if (useAi.getState().oracleOpen) useAi.getState().closeOracle();
      else if (useGame.getState().boardOpen) useGame.getState().toggleBoard(false);
      else useGame.getState().select(null);
    };
    // A clicked button must not keep the focus, or Space (jump) would press it again.
    const onClick = () => {
      if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onClick);
    };
  }, []);

  return (
    <div className={`hud${filesOpen ? " files-open" : ""}${oracleOpen ? " oracle-open" : ""}`}>
      {/* Kept mounted indoors: the tracker in the scene still drives the labels. */}
      <div hidden={inside}>
        <DistrictLabels world={world} />
      </div>
      <LinkLabels world={world} />
      {!inside && <RideTags world={world} />}
      {!mapView && !inside && <Crosshair locked={locked} />}
      <header className="top-bar">
        <div className="title">
          <strong>{model.name}</strong>
          <span>
            {model.districts.length} districts · {model.buildings.size} buildings · {model.links.length}{" "}
            connections
          </span>
          <span
            className="progress"
            title="Seen: you came close, so it shows an outline and a few windows. Understood: you opened its code or went inside, so it is fully lit."
          >
            <i className="seen" style={{ width: `${(100 * seen) / Math.max(1, model.buildings.size)}%` }} />
            <i style={{ width: `${(100 * understood) / Math.max(1, model.buildings.size)}%` }} />
            <em>
              {understood} understood · {seen} seen of {model.buildings.size}
            </em>
          </span>
        </div>
        <Search world={world} />
        <nav>
          <span className="mode-switch" role="group" aria-label="Play mode">
            <button
              type="button"
              aria-pressed={mode === "explore"}
              title="Free roam: nothing is asked of you"
              onClick={() => setMode("explore")}
            >
              Explore
            </button>
            <button
              type="button"
              aria-pressed={mode === "missions"}
              title="Missions: questions about the project to answer in the city"
              onClick={() => setMode("missions")}
            >
              Missions
            </button>
          </span>
          {mode === "missions" && <MissionStatus />}
          <OracleButton />
          <button type="button" aria-pressed={filesOpen} title="The project's folders and files (B)" onClick={toggleFiles}>
            Files
          </button>
          <button type="button" aria-pressed={legendOpen} title="What the building shapes mean" onClick={toggleLegend}>
            Legend
          </button>
          {world.tour.steps.length > 0 && (
            <button type="button" aria-pressed={tourMode !== "off"} onClick={tourToggle}>
              Tour
            </button>
          )}
          <button
            type="button"
            disabled={inside}
            onClick={() => zoomTo(mapView ? CAMERA.streetDistance : Infinity)}
          >
            {mapView ? "Street" : "Satellite"}
          </button>
          <button type="button" disabled={seen === 0} title="Forget everything seen and understood: the city goes dark again" onClick={resetProgress}>
            Lights out
          </button>
          <SettingsButton />
          <button type="button" onClick={closeWorld}>
            Worlds
          </button>
        </nav>
      </header>

      {!inside && !missionOn && <DistrictPopup world={world} />}
      <TourCard world={world} />
      {!inside && <DistrictFlowCard world={world} />}
      {!inside && <RidePrompt world={world} />}
      {!inside && <RideMenu world={world} />}
      {!inside && !mapView && <Location world={world} />}
      {mode === "missions" && <MissionCard world={world} />}
      {mode === "missions" && <MissionBoard world={world} />}
      <ModeAsk world={world} />
      <OraclePanel world={world} />
      <LessonCard world={world} />
      <AiNotice world={world} />
      <FileTree world={world} />
      <Legend world={world} />
      <SettingsPanel />
      <VoiceStatus />
      {!mapView && !inside && <EnterPrompt world={world} />}
      <PadCard world={world} />
      {!inside && <InfoPanel world={world} />}
      {inside ? <InsideCard world={world} /> : <Radar world={world} />}
      <Tooltip world={world} />
      <CodeViewer world={world} />

      <footer className="help">
        {inside ? (
          <>
            <b>WASD</b> move · <b>Shift</b> walk · <b>Space</b> jump, hold for jetpack · stand on a pad to read its code ·{" "}
            <b>V</b> the whole file · orange paths: calls · portals at the back: ride to a file this one uses ·{" "}
            <b>Enter</b> or the door behind you: leave · <b>N</b> next tour stop
            {ai && (
              <>
                {" "}
                · <b>L</b> how this file works · <b>O</b> oracle
                {voiceOn && (
                  <>
                    {" "}
                    · hold <b>X</b> ask aloud
                  </>
                )}
              </>
            )}
          </>
        ) : mapView ? (
          <>
            <b>Map</b> Drag: move · Right-drag: rotate · Click a building: inspect · Double-click or a
            district name: dive there · Point at a district name: its links · Scroll or M: back down
          </>
        ) : (
          <>
            <b>WASD</b> move · <b>Shift</b> walk (boost in the air) · <b>Space</b> jump, again to double jump, hold for
            jetpack · release to glide · <b>C</b> drop fast in the air · <b>Click</b> a building, or <b>F</b>{" "}
            for the one under the dot: inspect it · <b>V</b> read its code · <b>Enter</b> go inside (both light it fully) ·{" "}
            <b>T</b> pick a stream to ride · <b>R</b> roof or street · <b>B</b> files · <b>N</b> next tour stop ·{" "}
            {mode === "missions" && (
              <>
                <b>J</b> mission board ·{" "}
              </>
            )}
            {ai && (
              <>
                <b>O</b> oracle ·{" "}
                {voiceOn && (
                  <>
                    hold <b>X</b> ask aloud ·{" "}
                  </>
                )}
              </>
            )}
            <b>Scroll</b> zoom to satellite · {locked ? "Esc: free the mouse" : "Click: mouse look"}
          </>
        )}
      </footer>
    </div>
  );
}
