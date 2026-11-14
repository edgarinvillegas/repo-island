# ua-game

A browser game that turns any [understand-anything](https://github.com/Lum1104/Understand-Anything) knowledge graph into a neon night city you explore to learn a project.

- Layers become districts, directories become blocks, files become buildings, functions and classes become rooms.
- Imports and calls become data streams between buildings.
- Works with any understand-anything output; each output folder is a "world".

## Status

Milestone 3 of 5: the player. You start on a street beside a landmark building and can run, jump, fly a jetpack and glide across the city. Climbing above the skyline pulls the camera back into a bird's-eye view and, at the top, into a satellite map of the whole island; pick a place there and dive back down to it. Living data traffic between buildings arrives in milestone 4.

## Controls

On foot and in the air:

- WASD or arrows: move. Shift: sprint (or boost while flying).
- Space: jump. Space again in the air: double jump. Hold Space: jetpack.
- Let go of Space high up and the glider opens; at the very top it hovers. C or Ctrl: drop fast instead (only does something in the air).
- Click: capture the mouse to look around (Esc frees it). Or drag to look, Q/E to turn.
- Click with the mouse captured, or F at any time: inspect the building under the dot in the centre of the screen.
- G: fly to the inspected building. `/`: search files, functions and districts, Enter to fly there.
- Scroll or pinch: zoom from the street out to the satellite map. M: jump between the two.

On the map (zoomed far out, or flying at the ceiling):

- Drag: move the map. Right-drag or Shift-drag: rotate.
- Click a building: details panel. Double-click it, or click a district name: dive there.

Anywhere: Esc closes the details panel. Drop a `knowledge-graph.json` file on the page to open it as a world.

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
- `src/player/`: movement and collisions (`physics.ts`), camera maths (`camera.ts`), the rig that runs both each frame, and the character model.
- `src/hud/`: world picker, top bar, search, radar, district popup, building info panel.
- `src/game/`: shared UI state, search, event bus, browser save data, quest type definitions for the later game phase.
- `tests/`: unit tests with fixture graphs (layers, no layers, knowledge graph, single node, large), including movement, collisions, camera and search.
