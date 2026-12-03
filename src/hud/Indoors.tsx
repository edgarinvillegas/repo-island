// HUD for building interiors: the prompt at the door, what the hall holds
// while inside, and the code of the pad the player is standing on.
import { useEffect, useRef, useState } from "react";
import { useAi } from "../game/ai/store";
import { fetchSource, highlightLines } from "../game/code";
import { useGame, type LoadedWorld } from "../game/store";
import type { GraphNode } from "../graph/types";
import { NoteBox } from "./NoteBox";
import { padLinks, padProgress } from "../world/interiorPlan";
import { LINK_COLORS, districtHue } from "../world/palette";

/** On the street, at a building: offers the way in. */
export function EnterPrompt({ world }: { world: LoadedWorld }) {
  const atId = useGame((s) => s.atBuildingId);
  const riding = useGame((s) => s.ridingStream !== null);
  const menu = useGame((s) => s.rideMenu);
  const ai = useAi((s) => s.status?.enabled ?? false);
  const building = atId ? world.model.buildings.get(atId) : undefined;
  if (!building || riding || menu) return null;
  const rooms = building.rooms.length;
  return (
    <p className="enter-prompt" role="status">
      <kbd>Enter</kbd> Go inside <strong>{building.node.name}</strong>
      <span>{rooms === 0 ? "its links, no rooms" : `a diagram of ${rooms} room${rooms === 1 ? "" : "s"}`}</span>
      <span>
        <kbd>R</kbd> roof or street
      </span>
      {ai && building.landmark && (
        <span className="oracle-hint">
          <kbd>O</kbd> ask the oracle here
        </span>
      )}
    </p>
  );
}

/** Indoors: what the hall holds, how much of it was read, and the way out. */
export function InsideCard({ world }: { world: LoadedWorld }) {
  const plan = useGame((s) => s.interior);
  const read = useGame((s) => s.read);
  const leave = useGame((s) => s.leave);
  const ai = useAi((s) => s.status?.enabled ?? false);
  const lessonOn = useAi((s) => s.lesson !== null);
  if (!plan) return null;
  const building = world.model.buildings.get(plan.buildingId)!;
  const district = world.layout.districts.find((d) => d.id === building.districtId);
  const progress = padProgress(plan, read);
  const uses = plan.portals.length + plan.morePortals;
  return (
    <aside
      className="inside-card"
      aria-label="Inside the building"
      style={{ "--neon": districtHue(district?.colorIndex ?? 0) } as React.CSSProperties}
    >
      <p className="kicker">Inside · {building.node.type}</p>
      <h2>{building.node.name}</h2>
      <ol>
        <li>
          <span>Rooms read</span>
          <em>{progress.total === 0 ? "none inside" : `${progress.read} of ${progress.total}`}</em>
        </li>
        <li>
          <span>Calls inside the file</span>
          <em>{plan.calls.length}</em>
        </li>
        <li style={{ "--neon": LINK_COLORS.out } as React.CSSProperties}>
          <span>Uses (portals, back wall)</span>
          <em>{uses}</em>
        </li>
        <li style={{ "--neon": LINK_COLORS.in } as React.CSSProperties}>
          <span>Used by (door wall)</span>
          <em>{plan.users.length}</em>
        </li>
      </ol>
      <p className="muted">
        {plan.calls.length > 0
          ? "From the door to the back: callers first, what they call a row deeper."
          : "Rooms stand in file order."}{" "}
        A white bar marks a room the rest of the project can reach.
      </p>
      {ai && world.hasSource && building.node.filePath && (
        <button
          type="button"
          className="lesson-start"
          disabled={lessonOn}
          title="An OpenAI model reads this file and explains it in five steps on this diagram"
          onClick={() => useAi.getState().startLesson(building.id)}
        >
          How it works, in five steps <kbd>L</kbd>
        </button>
      )}
      {/* Keyed by building, so an open editor closes on entering another. */}
      <NoteBox key={building.id} buildingId={building.id} />
      <button type="button" onClick={leave}>
        Leave <kbd>Enter</kbd>
      </button>
      <button type="button" onClick={() => useGame.getState().leaveToRoof()}>
        Up to the roof <kbd>R</kbd>
      </button>
    </aside>
  );
}

/** Lines of an excerpt shown before the card scrolls. */
const FILE_HEAD = 30;

/** The real source of a node's line range, with line numbers and syntax colours. */
export function CodeExcerpt({ world, node, lines }: { world: LoadedWorld; node: GraphNode; lines: [number, number] }) {
  const [state, setState] = useState<{ html: string[] } | { message: string }>({ message: "Reading the file..." });
  const body = useRef<HTMLPreElement>(null);
  const filePath = node.filePath;

  useEffect(() => {
    if (!filePath) return;
    let stale = false;
    setState({ message: "Reading the file..." });
    void fetchSource(world.name, filePath).then(async (result) => {
      if (stale) return;
      if (!result.ok) {
        setState({ message: result.error });
        return;
      }
      const html = await highlightLines(result.text, filePath);
      if (!stale) setState({ html });
    });
    return () => {
      stale = true;
    };
  }, [world, filePath]);

  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [node.id]);

  if ("message" in state) return <p className="muted code-message">{state.message}</p>;
  const from = Math.max(1, lines[0]);
  const to = Math.min(state.html.length, lines[1]);
  return (
    <pre ref={body} className="code-body excerpt">
      <code>
        {state.html.slice(from - 1, to).map((html, i) => (
          <span key={from + i} className="line">
            <i>{from + i}</i>
            <span dangerouslySetInnerHTML={{ __html: html || " " }} />
          </span>
        ))}
      </code>
    </pre>
  );
}

/** Indoors: the pad the player is standing on, with its summary, its links and its code. */
export function PadCard({ world }: { world: LoadedWorld }) {
  const plan = useGame((s) => s.interior);
  const padId = useGame((s) => s.padId);
  // A lesson being played has this place on screen.
  const lessonOn = useAi((s) => s.lesson !== null);
  const pad = plan?.pads.find((p) => p.node.id === padId);
  if (lessonOn) return null;
  if (!plan || !pad) {
    return plan ? (
      <p className="enter-prompt" role="status">
        Stand on a pad to read what it does and see its code.
        {plan.portals.length > 0 && " Walk into a portal at the back to ride to a file this one uses."}
      </p>
    ) : null;
  }
  const { node } = pad;
  const { model } = world;
  const building = model.buildings.get(plan.buildingId)!;
  const district = world.layout.districts.find((d) => d.id === building.districtId);
  const name = (id: string) => plan.pads.find((p) => p.node.id === id)?.node.name ?? id;
  const links = pad.kind === "file" ? { calls: [], callers: [] } : padLinks(plan, node.id);
  const outside = pad.kind === "file" ? [] : (model.outside.get(node.id) ?? []);
  const far = (direction: "out" | "in") =>
    outside
      .filter((edge) => edge.direction === direction)
      .map((edge) => {
        const file = model.buildings.get(edge.buildingId)!.label;
        const other = model.buildings.get(edge.buildingId)!.rooms.find((room) => room.node.id === edge.nodeId);
        return other ? `${other.node.name} in ${file}` : file;
      });
  const calls = [...links.calls.map(name), ...far("out")];
  const callers = [...links.callers.map(name), ...far("in")];
  // The file's own pad shows the top of the file; a room shows its lines.
  const range: [number, number] | null =
    pad.kind === "file" ? [1, FILE_HEAD] : (node.lineRange ?? null);
  const showCode = world.hasSource && node.filePath !== undefined && range !== null;
  return (
    <aside
      className="pad-card"
      role="status"
      style={{ "--neon": districtHue(district?.colorIndex ?? 0) } as React.CSSProperties}
    >
      <p className="kicker">
        {pad.kind === "file" ? `${node.type} · the file itself` : node.type}
        {pad.kind !== "file" && node.lineRange && ` · lines ${node.lineRange[0]}–${node.lineRange[1]}`}
        {pad.kind !== "file" && ` · ${node.complexity}`}
        {pad.exported && " · exported"}
      </p>
      <h2>{node.name}</h2>
      <p>{node.summary || "The graph has no summary for this one."}</p>
      {calls.length > 0 && (
        <p className="pad-links" style={{ "--dir": LINK_COLORS.out } as React.CSSProperties}>
          <b>calls</b> {calls.join(", ")}
        </p>
      )}
      {callers.length > 0 && (
        <p className="pad-links" style={{ "--dir": LINK_COLORS.in } as React.CSSProperties}>
          <b>called by</b> {callers.join(", ")}
        </p>
      )}
      {showCode ? (
        <CodeExcerpt key={node.id} world={world} node={node} lines={range} />
      ) : (
        <p className="muted">
          {!node.filePath
            ? "The graph gives no file for this one."
            : !world.hasSource
              ? "This world was opened without its project folder, so there is no code to show."
              : "The graph gives no lines for this one."}
        </p>
      )}
      {world.hasSource && node.filePath && (
        <p className="muted">
          <kbd>V</kbd> {pad.kind === "file" ? "the whole file" : "open it in the whole file"}
        </p>
      )}
    </aside>
  );
}
