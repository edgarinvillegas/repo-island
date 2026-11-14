# ua-game

A browser game that turns any [understand-anything](https://github.com/Lum1104/Understand-Anything) knowledge graph into a neon night city you explore to learn a project.

- Layers become districts, directories become blocks, files become buildings, functions and classes become rooms.
- Imports and calls become data streams between buildings.
- Works with any understand-anything output; each output folder is a "world".

## Status

Milestone 2 of 5: the city seen from above. Pick a world, then fly over its neon city from satellite height down to the blocks, and click any building to read what the file does and what it connects to. Walking the streets arrives in milestone 3.

## Controls

- Drag: move. Right-drag, Shift-drag or Q/E: rotate. WASD or arrows: move.
- Scroll or pinch: zoom. Far out the view is a top-down satellite map; closer in it tilts into a bird's-eye view.
- Click a building: details panel. Click a district name: fly to that district. Esc: close the panel.
- Drop a `knowledge-graph.json` file on the page to open it as a world.

## Run

```bash
npm install
npm run dev                          # worlds listed in worlds.json
npm run dev -- ../some-project       # add a world for this run
npm test
```

The path may be a project folder, an understand-anything output folder (`.ua`, `.understand-anything` or any other name) or a knowledge-graph JSON file.

## Worlds

`worlds.json` lists the worlds shown in the picker. Paths are relative to that file:

```json
{ "worlds": [{ "name": "my-project", "path": "../my-project/.ua" }] }
```

## Layout

- `server/worlds.ts`: resolves where each world's graph lives (served at `/api/worlds`).
- `src/graph/`: graph contract, tolerant loader, city model (districts, blocks, buildings, rooms, links).
- `src/world/`: deterministic treemap layout, building shapes, and the 3D scene (instanced city, ground, sky, district labels, post-processing).
- `src/player/`: camera maths and the camera rig for the view from above.
- `src/hud/`: world picker, top bar, building info panel.
- `src/game/`: shared UI state, event bus, browser save data, quest type definitions for the later game phase.
- `tests/`: unit tests with fixture graphs (layers, no layers, knowledge graph, single node, large).
