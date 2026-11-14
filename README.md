# ua-game

A browser game that turns any [understand-anything](https://github.com/Lum1104/Understand-Anything) knowledge graph into a neon night city you explore to learn a project.

- Layers become districts, directories become blocks, files become buildings, functions and classes become rooms.
- Imports and calls become data streams between buildings.
- Works with any understand-anything output; each output folder is a "world".

## Status

Milestone 5 of 5: interiors and the guided tour. You start on a street beside a landmark building and can run, jump, fly a jetpack and glide across the city. Climbing above the skyline pulls the camera back into a bird's-eye view and, at the top, into a satellite map of the whole island; pick a place there and dive back down to it.

The city runs the project:

- **Lights.** Every building starts as a dark silhouette. Coming within a few metres of one switches its lights on for good, so the map shows how much of the project you have been to. Progress is saved in the browser, one save per world; "Lights out" in the top bar clears it.
- **Data traffic.** Each import, call or other link between two files is an arc from roof to roof, with light pulses travelling from the file that uses to the file that is used. The colour is the kind of link.
- **Sonar ping.** A ring spreads from a building and everything connected to it flares up, with the arcs lit for 12 seconds and a summary of the link types.
- **Stream riding.** At a building, its outgoing streams show in the sky. Face one and ride it to the building it leads to.
- **Landmarks.** The buildings most of the project depends on carry a mast with a blinking light and stay faintly visible while dark.

And it can be read from the inside:

- **Interiors.** Every building has a hall. The lobby holds a front desk for the file and a terminal for each function that sits directly in it; every class has its own floor, one flight of steps up, with a terminal for the class and for each thing inside it. Walk up to a terminal to read what it does. Read terminals are saved with the rest of the progress.
- **Guided tour.** A world opens with the tour on offer. It uses the tour steps from the graph: each step has a narration card and flies you to its files one by one, with gold beams over them. When a step points at a function or class, its terminal inside the building glows gold. A graph without a tour gets one stop per district, at the building the rest of the district uses most. The tour remembers the step you were on.

## Controls

On foot and in the air:

- WASD or arrows: move. Shift: sprint (or boost while flying).
- Space: jump. Space again in the air: double jump. Hold Space: jetpack.
- Let go of Space high up and the glider opens; at the very top it hovers. C or Ctrl: drop fast instead (only does something in the air).
- Click: capture the mouse to look around (Esc frees it). Or drag to look, Q/E to turn.
- Click with the mouse captured, or F at any time: inspect the building under the dot in the centre of the screen.
- G: fly to the inspected building. `/`: search files, functions and districts, Enter to fly there.
- R: sonar ping from the building under the dot (or the one you are standing at).
- T: ride the stream named at the bottom of the screen. It is the outgoing stream closest to where you are looking; turn to choose another.
- Enter: go inside the building you are standing at. The details panel has a "Go inside" button that works from anywhere, the map included.
- N: start the tour, then go to its next stop. P: previous stop. The "Tour" button in the top bar puts the card away and brings it back.
- Scroll or pinch: zoom from the street out to the satellite map. M: jump between the two.

On the map (zoomed far out, or flying at the ceiling):

- Drag: move the map. Right-drag or Shift-drag: rotate.
- Click a building: details panel and its connections. Double-click it, or click a district name: dive there.
- R: sonar ping from the picked building.

Inside a building:

- Move, jump and fly as outside. Walk up to a screen to read it; steps in the middle of each floor's far edge lead to the next floor.
- Enter, or walking back through the door behind you: leave. Flying somewhere (G, search, the tour) also takes you out.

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
- `src/world/interiorPlan.ts`: the inside of a building as pure functions (floors, terminals, steps, walls); `Interior.tsx` draws it and is mounted only while indoors.
- `src/world/streamNet.ts`: the data streams as pure functions (arcs, link colours, which stream to ride, what a ping reaches); `Streams.tsx` draws them.
- `src/player/`: movement and collisions (`physics.ts`), camera maths (`camera.ts`), the rig that runs both each frame, and the character model.
- `src/hud/`: world picker, top bar, search, radar, district popup, building info panel, tour card, indoor cards.
- `src/game/`: shared UI state, search, the tour (`tour.ts`), event bus, browser save data, quest type definitions for the later game phase.
- `tests/`: unit tests with fixture graphs (layers, no layers, knowledge graph, single node, large), including movement, collisions, camera, search, streams, sonar, interiors and the tour.
