// HUD for building interiors: the prompt at the door, the list of floors
// while inside, and what the terminal in front of the player says.
import { useGame, type LoadedWorld } from "../game/store";
import { floorProgress } from "../world/interiorPlan";
import { neonColor } from "../world/palette";

/** On the street, at a building: offers the way in. */
export function EnterPrompt({ world }: { world: LoadedWorld }) {
  const atId = useGame((s) => s.atBuildingId);
  const riding = useGame((s) => s.ridingStream !== null);
  const building = atId ? world.model.buildings.get(atId) : undefined;
  if (!building || riding) return null;
  const rooms = building.rooms.length;
  return (
    <p className="enter-prompt" role="status">
      <kbd>Enter</kbd> Go inside <strong>{building.node.name}</strong>
      <span>{rooms === 0 ? "front desk only" : `${rooms} room${rooms === 1 ? "" : "s"}`}</span>
    </p>
  );
}

/** Indoors: where the player is, floor by floor, and the way out. */
export function InsideCard({ world }: { world: LoadedWorld }) {
  const plan = useGame((s) => s.interior);
  const seen = useGame((s) => s.seen);
  const terminalId = useGame((s) => s.terminalId);
  const leave = useGame((s) => s.leave);
  if (!plan) return null;
  const building = world.model.buildings.get(plan.buildingId)!;
  const district = world.layout.districts.find((d) => d.id === building.districtId);
  const current = plan.terminals.find((t) => t.node.id === terminalId)?.floor;
  return (
    <aside
      className="inside-card"
      aria-label="Inside the building"
      style={{ "--neon": neonColor(district?.colorIndex ?? 0) } as React.CSSProperties}
    >
      <p className="kicker">Inside · {building.node.type}</p>
      <h2>{building.node.name}</h2>
      <ol>
        {plan.floors.map((floor) => {
          const { read, total } = floorProgress(floor, seen);
          return (
            <li key={floor.index} className={floor.index === current ? "current" : undefined}>
              <span>{floor.title}</span>
              <em>{total === 0 ? "desk" : `${read} of ${total} read`}</em>
            </li>
          );
        })}
      </ol>
      <button type="button" onClick={leave}>
        Leave <kbd>Enter</kbd>
      </button>
    </aside>
  );
}

/** Indoors: the screen of the terminal the player is standing at. */
export function TerminalCard({ world }: { world: LoadedWorld }) {
  const plan = useGame((s) => s.interior);
  const terminalId = useGame((s) => s.terminalId);
  const terminal = plan?.terminals.find((t) => t.node.id === terminalId);
  if (!plan || !terminal) {
    return plan ? (
      <p className="enter-prompt" role="status">
        Walk up to a screen to read it.{plan.floors.length > 1 && " Steps at the back lead to the next floor."}
      </p>
    ) : null;
  }
  const { node } = terminal;
  const building = world.model.buildings.get(plan.buildingId)!;
  const district = world.layout.districts.find((d) => d.id === building.districtId);
  return (
    <aside
      key={node.id}
      className="terminal-card"
      role="status"
      style={{ "--neon": neonColor(district?.colorIndex ?? 0) } as React.CSSProperties}
    >
      <p className="kicker">
        {terminal.kind === "desk" ? `${node.type} · front desk` : node.type}
        {node.lineRange && ` · lines ${node.lineRange[0]}–${node.lineRange[1]}`}
        {terminal.kind !== "desk" && ` · ${node.complexity}`}
      </p>
      <h2>{node.name}</h2>
      <p>{node.summary || "The graph has no summary for this one."}</p>
      {node.filePath && (
        <p className="muted">
          <kbd>V</kbd> read its code
        </p>
      )}
      {node.tags.length > 0 && (
        <ul className="tags">
          {node.tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      )}
    </aside>
  );
}
