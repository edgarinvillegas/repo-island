// Details of the selected building: what the file is, what is inside it and
// which other buildings it is connected to.
import { useMemo } from "react";
import type { Link } from "../graph/model";
import { useGame, type LoadedWorld } from "../game/store";
import { neonColor } from "../world/palette";
import { dominantType, edgeColor } from "../world/streamNet";

const MAX_ROOMS = 14;
const MAX_LINKS = 12;

const typesOf = (link: Link) => Object.keys(link.types).join(", ");

export function InfoPanel({ world }: { world: LoadedWorld }) {
  const selectedId = useGame((s) => s.selectedId);
  const select = useGame((s) => s.select);
  const goToBuilding = useGame((s) => s.goToBuilding);
  const pingFrom = useGame((s) => s.pingFrom);
  const enter = useGame((s) => s.enter);
  const seen = useGame((s) => s.seen);
  const insideId = useGame((s) => s.interior?.buildingId ?? null);
  const visited = useGame((s) => (selectedId ? s.visited.has(selectedId) : false));
  const { model, layout } = world;
  const building = selectedId ? model.buildings.get(selectedId) : undefined;

  const links = useMemo(() => {
    if (!selectedId) return { out: [], in: [] };
    const byWeight = (a: Link, b: Link) => b.weight - a.weight;
    return {
      out: model.links.filter((l) => l.source === selectedId).sort(byWeight),
      in: model.links.filter((l) => l.target === selectedId).sort(byWeight),
    };
  }, [model, selectedId]);

  if (!building) return null;
  const district = layout.districts.find((d) => d.id === building.districtId);
  const node = building.node;
  const rooms = building.rooms.filter((r) => r.depth === 1);

  const linkList = (title: string, items: Link[], end: "source" | "target") =>
    items.length > 0 && (
      <section>
        <h3>
          {title} <span>{items.length}</span>
        </h3>
        <ul className="links">
          {items.slice(0, MAX_LINKS).map((link) => {
            const other = model.buildings.get(link[end])!;
            return (
              <li key={other.id}>
                <button type="button" onClick={() => select(other.id)}>
                  {other.node.name}
                  <small style={{ color: edgeColor(dominantType(link)) }}>{typesOf(link)}</small>
                </button>
              </li>
            );
          })}
        </ul>
        {items.length > MAX_LINKS && <p className="muted">and {items.length - MAX_LINKS} more</p>}
      </section>
    );

  return (
    <aside
      className="info-panel"
      style={{ "--neon": neonColor(district?.colorIndex ?? 0) } as React.CSSProperties}
    >
      <header>
        <button type="button" className="close" aria-label="Close" onClick={() => select(null)}>
          ×
        </button>
        <p className="kicker">
          {node.type}
          {building.landmark && " · landmark"}
        </p>
        <h2>{node.name}</h2>
        {node.filePath && <p className="path">{node.filePath}</p>}
        <button type="button" className="go" onClick={() => goToBuilding(building.id)}>
          Fly there <kbd>G</kbd>
        </button>
        <button type="button" className="go" onClick={() => pingFrom(building.id)}>
          Ping <kbd>R</kbd>
        </button>
        <button type="button" className="go" disabled={insideId === building.id} onClick={() => enter(building.id)}>
          Go inside
        </button>
      </header>

      <dl className="facts">
        <div>
          <dt>District</dt>
          <dd>{district?.name ?? "Unknown"}</dd>
        </div>
        <div>
          <dt>Complexity</dt>
          <dd>{building.complexity}</dd>
        </div>
        {building.lines > 0 && (
          <div>
            <dt>Lines</dt>
            <dd>{building.lines}</dd>
          </div>
        )}
        <div>
          <dt>Visited</dt>
          <dd>{visited ? "Yes, lights on" : "Not yet"}</dd>
        </div>
        <div>
          <dt>Used by / uses</dt>
          <dd>
            {building.fanIn} / {building.fanOut}
          </dd>
        </div>
      </dl>

      {node.summary && <p className="summary">{node.summary}</p>}
      {node.tags.length > 0 && (
        <ul className="tags">
          {node.tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      )}

      {rooms.length > 0 && (
        <section>
          <h3>
            Inside <span>{building.rooms.length}</span>
          </h3>
          <ul className="rooms">
            {rooms.slice(0, MAX_ROOMS).map((room) => (
              <li key={room.node.id} title={room.node.summary} className={seen.has(room.node.id) ? "read" : undefined}>
                <small>{room.node.type}</small> {room.node.name}
              </li>
            ))}
          </ul>
          {rooms.length > MAX_ROOMS && <p className="muted">and {rooms.length - MAX_ROOMS} more</p>}
        </section>
      )}

      {linkList("Uses", links.out, "target")}
      {linkList("Used by", links.in, "source")}
    </aside>
  );
}
