# ua-game

A browser game that turns any [understand-anything](https://github.com/Lum1104/Understand-Anything) knowledge graph into a neon night city you explore to learn a project.

- Layers become districts, directories become blocks, files become buildings, functions and classes become rooms.
- Imports and calls become data streams between buildings.
- Works with any understand-anything output; each output folder is a "world".

## Status

Milestone 6: how files connect. Built on milestone 5 (interiors and the guided tour). You start on a street beside a landmark building and can run, jump, fly a jetpack and glide across the city. Climbing above the skyline pulls the camera back into a bird's-eye view and, at the top, into a satellite map of the whole island; pick a place there and dive back down to it.

The city runs the project:

- **Lights.** Every building starts dim: dark windows and a faint neon trim in its district's colour. Coming within a few metres of one switches its lights on for good, so the map shows how much of the project you have been to. Progress is saved in the browser, one save per world; "Lights out" in the top bar clears it.
- **What a link means.** Every edge type in understand-anything's schema is sorted by meaning: imports, calls, inherits, reads_from and other dependencies are "uses" links; tests (tested_by), documentation, setup (configures, deploys, provisions, serves, migrates) and loose links (related, similar_to, contradicts, cross_domain) are kept apart, so a README or a test file is never counted as something the code uses. Edge types the schema does not list count as "uses".
- **Inspecting a building** (F, a click with the mouse captured, or a click on the map) shows its links as beams, coloured by direction: orange for what it uses, cyan for what uses it, violet for tests, documentation, setup and related links. A sonar ring spreads from it and the linked buildings flare as it reaches them. A building with more than 48 links (a hub most of the project uses) shows beams only to its 48 most important ones; the panel still lists all of them. The eight most important linked buildings get a name tag; one out of view is pinned to the edge of the screen with an arrow towards it. All linked buildings are dots on the radar.
- **On the map** the rest of the city steps back while a building is inspected. With nothing inspected, broad arcs between districts show which parts of the project depend on which, as wide as the number of file-to-file links behind them, with dashes flowing towards the district that is used. Only the biggest flows show; point at a district name to see all of its flows and their numbers.
- **Data traffic.** At street level, light pulses run along the "uses" links around you, from the file that uses to the file that is used, in the colour of the district they leave. They fade out with distance and are off on the map.
- **Stream riding.** At a building, its outgoing streams show in the sky. Face one and ride it to the building it leads to. The ride button next to any link in the details panel rides that link from wherever you are, backwards for a "used by" link. A ride arcs over any tower in its way and sets you down on the street in front of the building.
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
- Click with the mouse captured, or F at any time: inspect the building under the dot in the centre of the screen. Its links light up; name tags show where the main ones are.
- G: fly to the inspected building. `/`: search files, functions and districts, Enter to fly there.
- T: ride the stream named at the bottom of the screen. It is the outgoing stream closest to where you are looking; turn to choose another.
- Enter: go inside the building you are standing at. The details panel has a "Go inside" button that works from anywhere, the map included.
- N: start the tour, then go to its next stop. P: previous stop. The "Tour" button in the top bar puts the card away and brings it back.
- Scroll or pinch: zoom from the street out to the satellite map. M: jump between the two.

On the map (zoomed far out, or flying at the ceiling):

- Drag: move the map. Right-drag or Shift-drag: rotate.
- Click a building: details panel and its connections. Double-click it, or click a district name: dive there.
- Point at a district name: only its flows to and from other districts show, with their numbers.

Inside a building:

- Move, jump and fly as outside. Walk up to a screen to read it; steps in the middle of each floor's far edge lead to the next floor.
- Enter, or walking back through the door behind you: leave. Flying somewhere (G, search, the tour) also takes you out.

In the details panel: click a linked building to inspect it, or its ride button (⤳) to ride the link there. Big lists are grouped by district.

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
- `src/graph/`: graph contract, tolerant loader, city model (districts, blocks, buildings, rooms, links and what each link means), and `connections.ts` (panel sections, district groups, which linked buildings get a label, flows between districts).
- `src/world/`: deterministic treemap layout, building shapes, and the 3D scene (instanced city, ground, sky, district labels, post-processing).
- `src/world/interiorPlan.ts`: the inside of a building as pure functions (floors, terminals, steps, walls); `Interior.tsx` draws it and is mounted only while indoors.
- `src/world/streamNet.ts`: the data streams as pure functions (arcs that clear the towers in between, which stream to ride, the path of a ride, what an inspect reaches); `Streams.tsx` draws them.
- `src/world/flowNet.ts`: the arcs between districts for the map; `DistrictFlows.tsx` draws them. `LinkLabels.tsx`: name tags over linked buildings.
- `src/player/`: movement and collisions (`physics.ts`), camera maths (`camera.ts`), the rig that runs both each frame, and the character model.
- `src/hud/`: world picker, top bar, search, radar, district popup, building info panel, tour card, indoor cards.
- `src/game/`: shared UI state, search, the tour (`tour.ts`), event bus, browser save data, quest type definitions for the later game phase.
- `tests/`: unit tests with fixture graphs (layers, no layers, knowledge graph, single node, large), including movement, collisions, camera, search, streams, rides, link kinds, labels, district flows, interiors and the tour.
