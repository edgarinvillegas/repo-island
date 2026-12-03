// Details of the inspected building: what the file is, what is inside it and
// which other buildings it is connected to. Connections are split by meaning
// (uses, used by, documentation, setup, related), coloured like the beams in
// the city, and grouped by district when there are many.
import { useMemo, useState } from "react";
import { connectionsOf, groupByDistrict, otherEnd, type ConnectionSection } from "../graph/connections";
import type { Link } from "../graph/model";
import { ROLE_INFO } from "../graph/role";
import { NOTE_MAX } from "../game/progress";
import { useGame, useSecretId, type LoadedWorld } from "../game/store";
import { LINK_COLORS, districtHue } from "../world/palette";
import { typesText } from "../world/streamNet";

const MAX_ROOMS = 14;
/** A section with more links than this is grouped by district. */
const GROUP_FROM = 7;
/** Links shown per district group before "more". */
const PER_GROUP = 4;
/** Links shown in a section that is not grouped, before "more". */
const FLAT = 12;

const sectionColor = (section: ConnectionSection) =>
  section.kind !== "uses" ? LINK_COLORS.other : section.direction === "out" ? LINK_COLORS.out : LINK_COLORS.in;

function LinkRow({ world, id, link }: { world: LoadedWorld; id: string; link: Link }) {
  const select = useGame((s) => s.select);
  const rideStreamFrom = useGame((s) => s.rideStreamFrom);
  const riding = useGame((s) => s.ridingStream !== null);
  const other = world.model.buildings.get(otherEnd(link, id))!;
  const stream = world.streams.byLink.get(link);
  return (
    <li>
      <button type="button" className="link-name" title={other.node.filePath ?? other.id} onClick={() => select(other.id)}>
        {other.label}
        <small>{typesText(link)}</small>
      </button>
      {stream !== undefined && (
        <button
          type="button"
          className="ride"
          title={`Ride the stream to ${other.label}`}
          aria-label={`Ride the stream to ${other.label}`}
          disabled={riding}
          // Riding back along a "used by" link goes from the target to the source.
          onClick={() => rideStreamFrom(stream, link.target === id)}
        >
          ⤳
        </button>
      )}
    </li>
  );
}

function Section({ world, id, section }: { world: LoadedWorld; id: string; section: ConnectionSection }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const expand = (key: string) => setOpen(new Set([...open, key]));
  const groups = useMemo(() => groupByDistrict(world.model, id, section.links), [world, id, section]);
  const grouped = section.links.length >= GROUP_FROM && groups.length > 1;
  const district = (districtId: string) => world.layout.districts.find((d) => d.id === districtId);

  const list = (links: Link[], key: string, limit: number) => {
    const all = open.has(key);
    const shown = all ? links : links.slice(0, limit);
    return (
      <>
        <ul className="links">
          {shown.map((link) => (
            <LinkRow key={otherEnd(link, id)} world={world} id={id} link={link} />
          ))}
        </ul>
        {links.length > shown.length && (
          <button type="button" className="more" onClick={() => expand(key)}>
            {links.length - shown.length} more
          </button>
        )}
      </>
    );
  };

  return (
    <section className="connections" style={{ "--dir": sectionColor(section) } as React.CSSProperties}>
      <h3>
        <i aria-hidden="true" />
        {section.title} <span>{section.links.length}</span>
      </h3>
      {grouped ? (
        <>
          <p className="spread">
            {groups.map((g) => (
              <span key={g.districtId} style={{ "--neon": districtHue(district(g.districtId)?.colorIndex ?? 0) } as React.CSSProperties}>
                {g.links.length} {district(g.districtId)?.name}
              </span>
            ))}
          </p>
          {groups.map((g) => (
            <div key={g.districtId} className="district-group">
              <h4 style={{ "--neon": districtHue(district(g.districtId)?.colorIndex ?? 0) } as React.CSSProperties}>
                {district(g.districtId)?.name} <span>{g.links.length}</span>
              </h4>
              {list(g.links, g.districtId, PER_GROUP)}
            </div>
          ))}
        </>
      ) : (
        list(section.links, "all", FLAT)
      )}
    </section>
  );
}

/** The building's Note: its text, and an inline editor to write, change or clear it. */
function NoteBox({ buildingId }: { buildingId: string }) {
  const note = useGame((s) => s.notes[buildingId]);
  const setNote = useGame((s) => s.setNote);
  const [draft, setDraft] = useState<string | null>(null);

  if (draft === null) {
    return (
      <section className="note">
        {note && <p className="note-text">{note}</p>}
        <button type="button" className="go" onClick={() => setDraft(note ?? "")}>
          {note ? "Edit note" : "Add note"}
        </button>
      </section>
    );
  }

  const saveDraft = () => {
    // Blank text takes the Note down.
    setNote(buildingId, draft);
    setDraft(null);
  };
  return (
    <section className="note">
      <textarea
        aria-label="Note"
        autoFocus
        rows={4}
        maxLength={NOTE_MAX}
        value={draft}
        placeholder="What did you learn about this Building?"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          // The editor has the keyboard: Esc cancels here instead of closing the panel.
          e.stopPropagation();
          if (e.key === "Escape") {
            e.preventDefault();
            setDraft(null);
          }
        }}
      />
      <p className="note-bar">
        <span className="muted">{NOTE_MAX - draft.length} left</span>
        <button type="button" className="go" onClick={saveDraft}>
          Save
        </button>
        <button type="button" className="go" onClick={() => setDraft(null)}>
          Cancel <kbd>Esc</kbd>
        </button>
      </p>
    </section>
  );
}

export function InfoPanel({ world }: { world: LoadedWorld }) {
  const selectedId = useGame((s) => s.selectedId);
  const select = useGame((s) => s.select);
  const goToBuilding = useGame((s) => s.goToBuilding);
  const enter = useGame((s) => s.enter);
  const openCode = useGame((s) => s.openCode);
  const read = useGame((s) => s.read);
  const insideId = useGame((s) => s.interior?.buildingId ?? null);
  const state = useGame((s) =>
    !selectedId ? "new" : s.understood.has(selectedId) ? "understood" : s.seen.has(selectedId) ? "seen" : "new",
  );
  const { model, layout } = world;
  const building = selectedId ? model.buildings.get(selectedId) : undefined;
  // A flow mission asks what this building uses: the list would answer for the player.
  const secret = useSecretId(world) === selectedId && selectedId !== null;
  const sections = useMemo(
    () => (selectedId ? connectionsOf(model, selectedId).filter((s) => !secret || s.key !== "uses-out") : []),
    [model, selectedId, secret],
  );

  if (!building) return null;
  const district = layout.districts.find((d) => d.id === building.districtId);
  const node = building.node;
  const rooms = building.rooms.filter((r) => r.depth === 1);
  const others = sections.filter((s) => s.kind !== "uses").reduce((sum, s) => sum + s.links.length, 0);

  return (
    <aside
      className="info-panel"
      style={{ "--neon": districtHue(district?.colorIndex ?? 0) } as React.CSSProperties}
    >
      <header>
        <button type="button" className="close" aria-label="Close" onClick={() => select(null)}>
          ×
        </button>
        <p className="kicker">
          {node.type} · {ROLE_INFO[building.role].name.toLowerCase()}
          {building.landmark && " · landmark"}
        </p>
        <h2>{building.label}</h2>
        {node.filePath && <p className="path">{node.filePath}</p>}
        <button type="button" className="go" onClick={() => goToBuilding(building.id)}>
          Fly there <kbd>G</kbd>
        </button>
        <button type="button" className="go" disabled={insideId === building.id} onClick={() => enter(building.id)}>
          Go inside
        </button>
        {node.filePath && (
          <button type="button" className="go" onClick={() => openCode(building.id)}>
            Read code <kbd>V</kbd>
          </button>
        )}
      </header>

      <p className="direction-key">
        <span style={{ "--dir": LINK_COLORS.out } as React.CSSProperties}>
          <i aria-hidden="true" />
          Uses <b>{building.fanOut}</b>
        </span>
        <span style={{ "--dir": LINK_COLORS.in } as React.CSSProperties}>
          <i aria-hidden="true" />
          Used by <b>{building.fanIn}</b>
        </span>
        {others > 0 && (
          <span style={{ "--dir": LINK_COLORS.other } as React.CSSProperties}>
            <i aria-hidden="true" />
            Tests, docs, setup <b>{others}</b>
          </span>
        )}
      </p>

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
          <dt>Lights</dt>
          <dd>
            {state === "understood"
              ? "Understood: fully lit"
              : state === "seen"
                ? "Seen: read its code or go inside to light it"
                : "Not seen yet"}
          </dd>
        </div>
      </dl>

      {/* Keyed by building, so an open editor closes when another building is inspected. */}
      <NoteBox key={building.id} buildingId={building.id} />

      {node.summary && <p className="summary">{node.summary}</p>}
      {node.tags.length > 0 && (
        <ul className="tags">
          {node.tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      )}

      {secret && (
        <p className="secret">
          The mission asks what this file uses, so that list is hidden. The beams still show; the code (V) and the
          inside of the building tell too.
        </p>
      )}
      {/* Keyed by building, so a section's "more" resets when another building is inspected. */}
      {sections.map((section) => (
        <Section key={`${building.id}:${section.key}`} world={world} id={building.id} section={section} />
      ))}

      {rooms.length > 0 && (
        <section>
          <h3>
            Inside <span>{building.rooms.length}</span>
          </h3>
          <ul className="rooms">
            {rooms.slice(0, MAX_ROOMS).map((room) => (
              <li key={room.node.id} title={room.node.summary} className={read.has(room.node.id) ? "read" : undefined}>
                <button type="button" title={`${room.node.summary}\nClick to read its code.`} onClick={() => openCode(building.id, room.node.id)}>
                  <small>{room.node.type}</small> {room.node.name}
                </button>
              </li>
            ))}
          </ul>
          {rooms.length > MAX_ROOMS && <p className="muted">and {rooms.length - MAX_ROOMS} more</p>}
        </section>
      )}
    </aside>
  );
}
