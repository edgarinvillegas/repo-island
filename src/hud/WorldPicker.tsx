// Start screen: pick one of the configured worlds or drop a graph file.
import { useEffect } from "react";
import { useGame } from "../game/store";

export function WorldPicker() {
  const worlds = useGame((s) => s.worlds);
  const loading = useGame((s) => s.loading);
  const error = useGame((s) => s.error);
  const openWorld = useGame((s) => s.openWorld);

  useEffect(() => {
    void useGame.getState().fetchWorlds();
  }, []);

  return (
    <main className="picker">
      <h1>Repo Island</h1>
      <p className="tagline">Explore a project as a city on an island.</p>

      <h2>Worlds</h2>
      {worlds === null && <p className="muted">Loading worlds...</p>}
      {worlds?.length === 0 && (
        <p className="muted">No worlds configured. Add one to worlds.json or drop a graph file here.</p>
      )}
      <ul className="world-list">
        {worlds?.map((world) => (
          <li key={world.name}>
            <button
              type="button"
              disabled={!world.available || loading !== null}
              onClick={() => void openWorld(world.name)}
            >
              <strong>{world.name}</strong>
              <span>{world.available ? world.path : `${world.path}: no knowledge graph found`}</span>
              {loading === world.name && <em>Building city...</em>}
            </button>
          </li>
        ))}
      </ul>

      <p className="muted">Or drop a knowledge-graph.json file anywhere on this page.</p>
      {error && <p className="error">{error}</p>}
    </main>
  );
}
