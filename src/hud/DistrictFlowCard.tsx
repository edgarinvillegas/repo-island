// While the pointer is on a district name on the map: which districts it
// depends on and which depend on it, with the number of links behind each.
import { useGame, type LoadedWorld } from "../game/store";
import { LINK_COLORS, districtHue } from "../world/palette";

export function DistrictFlowCard({ world }: { world: LoadedWorld }) {
  const focusId = useGame((s) => s.focusDistrictId);
  const mapView = useGame((s) => s.mapView);
  if (!focusId || !mapView) return null;
  const district = (id: string) => world.layout.districts.find((d) => d.id === id);
  const own = district(focusId);
  if (!own) return null;
  const arcs = (world.flows.byDistrict.get(focusId) ?? []).map((i) => world.flows.arcs[i].flow);
  const out = arcs.filter((f) => f.source === focusId);
  const into = arcs.filter((f) => f.target === focusId);

  const list = (title: string, color: string, flows: typeof arcs, end: "source" | "target") => (
    <section style={{ "--dir": color } as React.CSSProperties}>
      <h3>
        <i aria-hidden="true" />
        {title}
      </h3>
      {flows.length === 0 ? (
        <p className="muted">No other district.</p>
      ) : (
        <ul>
          {flows.map((flow) => {
            const other = district(flow[end]);
            return (
              <li key={flow[end]} style={{ "--neon": districtHue(other?.colorIndex ?? 0) } as React.CSSProperties}>
                <span>{other?.name}</span>
                <b>{flow.count}</b>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  return (
    <aside
      className="flow-card"
      role="status"
      style={{ "--neon": districtHue(own.colorIndex) } as React.CSSProperties}
    >
      <p className="kicker">District links</p>
      <h2>{own.name}</h2>
      {list("Uses", LINK_COLORS.out, out, "target")}
      {list("Used by", LINK_COLORS.in, into, "source")}
      <p className="muted">Arc width: number of file-to-file links. Dashes flow towards what is used.</p>
    </aside>
  );
}
