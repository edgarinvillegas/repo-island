// The real source of a building's file: the code with line numbers and
// syntax colours, and an outline of its functions and classes that jumps to
// each one. Opened from the details panel, with V, or at a terminal indoors.
import { useEffect, useMemo, useRef, useState } from "react";
import { escapeHtml, fetchSource, languageOf, splitHighlighted, type SourceText } from "../game/code";
import { useGame, type LoadedWorld } from "../game/store";
import { neonColor } from "../world/palette";

/** Highlights a file, loading the highlighter the first time it is needed. */
async function highlightLines(text: string, filePath: string): Promise<string[]> {
  const language = languageOf(filePath);
  if (language) {
    try {
      const { default: hljs } = await import("highlight.js/lib/common");
      if (hljs.getLanguage(language)) {
        return splitHighlighted(hljs.highlight(text, { language, ignoreIllegals: true }).value);
      }
    } catch {
      /* the highlighter failed to load: plain text still reads */
    }
  }
  return escapeHtml(text).split("\n");
}

export function CodeViewer({ world }: { world: LoadedWorld }) {
  const request = useGame((s) => s.code);
  const closeCode = useGame((s) => s.closeCode);
  const openCode = useGame((s) => s.openCode);
  const building = request ? world.model.buildings.get(request.buildingId) : undefined;
  const filePath = building?.node.filePath;
  const [source, setSource] = useState<SourceText | null>(null);
  const [lines, setLines] = useState<string[] | null>(null);
  const body = useRef<HTMLDivElement>(null);

  // Rooms in file order: the outline.
  const outline = useMemo(
    () =>
      (building?.rooms ?? [])
        .filter((room) => room.node.lineRange)
        .sort((a, b) => a.node.lineRange![0] - b.node.lineRange![0] || a.depth - b.depth),
    [building],
  );
  const focus = outline.find((room) => room.node.id === request?.nodeId)?.node;
  const range = focus?.lineRange;

  useEffect(() => {
    setSource(null);
    setLines(null);
    if (!building || !filePath || !world.hasSource) return;
    let stale = false;
    void fetchSource(world.name, filePath).then(async (result) => {
      if (stale) return;
      setSource(result);
      if (!result.ok) return;
      const highlighted = await highlightLines(result.text, filePath);
      if (!stale) setLines(highlighted);
    });
    return () => {
      stale = true;
    };
  }, [world, building, filePath]);

  // Bring the chosen function into view once the code is there.
  useEffect(() => {
    if (!lines || !body.current) return;
    const row = range ? body.current.querySelector(`[data-line="${range[0]}"]`) : null;
    if (row) row.scrollIntoView({ block: "start" });
    else body.current.scrollTop = 0;
  }, [lines, range]);

  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Escape" || e.code === "KeyV") {
        e.stopPropagation();
        closeCode();
      }
    };
    // Capturing, so Esc closes the viewer and nothing behind it.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [request, closeCode]);

  if (!request || !building) return null;
  const district = world.layout.districts.find((d) => d.id === building.districtId);
  const message = !filePath
    ? "The graph gives no file for this one."
    : !world.hasSource
      ? "This world was opened without its project folder, so there is no source to show. Open it through worlds.json or `npm run dev -- <project folder>`."
      : source && !source.ok
        ? source.error
        : !lines
          ? "Reading the file..."
          : null;

  return (
    <div className="code-backdrop" onClick={closeCode}>
      <section
        className="code-viewer"
        role="dialog"
        aria-label={`Source of ${building.label}`}
        style={{ "--neon": neonColor(district?.colorIndex ?? 0) } as React.CSSProperties}
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <div>
            <p className="kicker">
              {building.node.type} · {district?.name}
              {lines && ` · ${lines.length} lines`}
            </p>
            <h2>{filePath ?? building.label}</h2>
          </div>
          <button type="button" className="close" aria-label="Close" onClick={closeCode}>
            ×
          </button>
        </header>
        <div className="code-columns">
          {outline.length > 0 && (
            <nav aria-label="Outline">
              <h3>Outline</h3>
              <ul>
                <li>
                  <button type="button" className={focus ? undefined : "current"} onClick={() => openCode(building.id)}>
                    <small>file</small> top
                  </button>
                </li>
                {outline.map((room) => (
                  <li key={room.node.id} style={{ paddingLeft: (room.depth - 1) * 10 }}>
                    <button
                      type="button"
                      className={room.node.id === focus?.id ? "current" : undefined}
                      title={room.node.summary}
                      onClick={() => openCode(building.id, room.node.id)}
                    >
                      <small>{room.node.type}</small> {room.node.name}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <div className="code-body" ref={body}>
            {focus?.summary && <p className="code-note">{focus.summary}</p>}
            {!focus && building.node.summary && <p className="code-note">{building.node.summary}</p>}
            {message ? (
              <p className="muted code-message">{message}</p>
            ) : (
              <pre>
                <code>
                  {lines!.map((html, i) => {
                    const n = i + 1;
                    const inRange = range !== undefined && n >= range[0] && n <= range[1];
                    return (
                      <span key={n} data-line={n} className={inRange ? "line focus" : "line"}>
                        <i>{n}</i>
                        <span dangerouslySetInnerHTML={{ __html: html || " " }} />
                      </span>
                    );
                  })}
                </code>
              </pre>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
