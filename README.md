# ua-game

A browser game that turns any [understand-anything](https://github.com/Lum1104/Understand-Anything) knowledge graph into a neon night city you explore to learn a project.

- Layers become districts, directories become blocks, files become buildings, functions and classes become rooms.
- Imports and calls become data streams between buildings.
- Works with any understand-anything output; each output folder is a "world".

## Status

Milestone 9: missions from the graph alone. Phase 2 (make it fun and make it teach) so far: real code and a readable city (milestone 7), file diagrams you walk through and a city that shows what you have understood (milestone 8), and now questions about the real project to answer in the city, with no AI involved. You start on a street beside a landmark building and can run, jump, fly a jetpack and glide across the city. Climbing above the skyline pulls the camera back into a bird's-eye view and, at the top, into a satellite map of the whole island; pick a place there and dive back down to it.

The city can be read:

- **Real code.** When a world is opened from its project (through `worlds.json` or `npm run dev -- <project>`), the game reads the project's files. V, or "Read code" in the details panel, opens the inspected building's source with syntax colours and an outline of its functions and classes; clicking one jumps to its lines. Indoors, standing on a pad shows that function's lines; V opens it in the whole file. Only files the graph names are served, and only from inside the project folder. A graph dropped onto the page has no project folder, so it has no code to show.
- **Names on buildings.** Every building carries its file name on a sign on each wall and flat on its roof for the view from above. Signs fade out when too small to read. A world with more than 512 buildings puts signs on the 512 most important.
- **Shape by role.** A building's silhouette says what kind of file it is: code is a tower (stepped when complex), an entry point a spire on a wide base, an API route a gate of two pillars, UI a glass block with big panes, data four storage tanks, a test a core inside corner scaffolding, docs a low stepped library, config a low bunker, infrastructure a plant with chimneys. Shapes made of several pieces (gate, tanks, scaffolding) stand on one slab with a neon rim around the whole lot, and their pieces share the building's height: only the height of the whole building means something (lines, rooms and complexity). The role comes from the node's type, then its file name and extension, then its path and tags. "Legend" in the top bar lists the shapes and how many of each the world has.
- **Files.** B or "Files" opens the project's folder tree. Each file is a building: click to inspect it, double-click to fly there. Folders show how many of their buildings are understood (fully lit); a file's dot is hollow, outlined once seen and filled once understood. Inspecting a building anywhere opens the tree at its file.
- **Where you are.** The district and directory you stand in show above the radar, and directory names float over the blocks when the view is just above the roofs.
- **Explore and Missions.** A world asks how you want to play it the first time it opens; the switch in the top bar changes that at any time and is saved per world. Explore is free roam with nothing asked of you. Missions adds questions about the project to answer in the city (see below). Lights are shared by both, and nothing of the missions is on screen in Explore.

The city runs the project:

- **Lights: seen and understood.** Every building starts dark. Coming within a few metres of one makes it *seen*: a clear neon outline and a few dim windows. Reading its code (V) or going inside makes it *understood*: all its lights come on, from the street upwards. On the map and the radar the three states are a faint patch, an outline and a solid bright block. The bar under the world's name counts both. Progress is saved in the browser, one save per world; "Lights out" in the top bar clears it. A save from before milestone 8 is carried over: buildings you had visited are seen, terminals you had read stay read.
- **What a link means.** Every edge type in understand-anything's schema is sorted by meaning: imports, calls, inherits, reads_from and other dependencies are "uses" links; tests (tested_by), documentation, setup (configures, deploys, provisions, serves, migrates) and loose links (related, similar_to, contradicts, cross_domain) are kept apart, so a README or a test file is never counted as something the code uses. Edge types the schema does not list count as "uses".
- **Inspecting a building** (F, a click with the mouse captured, or a click on the map) shows its links as beams, coloured by direction: orange for what it uses, cyan for what uses it, violet for tests, documentation, setup and related links. A sonar ring spreads from it and the linked buildings flare as it reaches them. A building with more than 48 links (a hub most of the project uses) shows beams only to its 48 most important ones; the panel still lists all of them. The eight most important linked buildings get a name tag; one out of view is pinned to the edge of the screen with an arrow towards it. All linked buildings are dots on the radar.
- **On the map** the rest of the city steps back while a building is inspected. With nothing inspected, broad arcs between districts show which parts of the project depend on which, as wide as the number of file-to-file links behind them, with dashes flowing towards the district that is used. Only the biggest flows show; point at a district name to see all of its flows and their numbers.
- **Data traffic.** At street level, light pulses run along the "uses" links around you, from the file that uses to the file that is used, in the colour of the district they leave. They fade out with distance and are off on the map.
- **Stream riding.** T opens a numbered list of the streams of the building you are at (or the inspected one): what it uses first, then what uses it, the most important first. While the list is open only those beams show, buildings stop reacting to the pointer, and the beams take it instead: point at a beam (or aim the dot at it with the mouse captured) and it flares, its row lights up, and a click rides it. A beam whose target is in view ends at a small badge with its row's number. Pointing at a row of the list swings the view towards that building. A number key or a click on a row also rides. From the street the beams are overhead; R takes you up onto the roof, where they fan out, and from a roof R takes you back down to the street. The ride button next to any link in the details panel rides that link from wherever you are, backwards for a "used by" link. A ride arcs over any tower in its way and keeps the level it starts from: started on a roof, it sets you down on the target's roof, so you can hop roof to roof along the links; started anywhere else, on the street in front of the building.
- **Landmarks.** The buildings most of the project depends on carry a mast with a blinking light and stay faintly visible while dark.

And it can be read from the inside:

- **Interiors: a diagram you walk.** Inside a building the floor is a diagram of the file. Every function or class is a pad; a class is a raised platform holding its members. Calls between rooms of the same file are orange paths on the floor, with dashes and an arrow running to the room that is called. The hall reads from the door to the back: rooms nothing else in the file calls come first, what they call sits a row deeper. A white bar on a pad's door side marks a room the rest of the project can reach (exported, or used from another file). The file's own pad is by the door.
- **Pads show code.** Standing on a pad shows its summary, what it calls and what calls it (in this file and in others), and the real source of its lines. The rooms it calls glow orange, its callers cyan, and everything else steps back. Pads you have stood on turn green and are saved.
- **Portals.** The back wall has one glowing portal per file this one uses (the ten most important; a sign counts the rest). Walking into one rides the stream to that building. A portal flares when the pad you stand on uses something in that file. The door wall lists who uses this file.
- **Guided tour.** A world opens with the tour on offer. It uses the tour steps from the graph: each step has a narration card and flies you to its files one by one, with gold beams over them. Each stop is inspected on arrival, so its beams, name tags and details show. When a step points at a function or class, its pad inside the building glows gold. A graph without a tour gets one stop per district, at the building the rest of the district uses most. The tour remembers the step you were on.

Missions mode asks about the real project:

- **Where missions come from.** They are made from the graph alone and seeded by the world's name, so a world always has the same ones. A graph that cannot support a kind (no chain of files using each other, no descriptions, nothing depended on) gets none of that kind. "Board" in the top bar (or J) lists them by kind with your score.
- **Flow.** Starts at an entry point (tagged `entry-point`, or shaped as one; else a file nothing uses) and follows what each file uses for 3 to 6 hops. At each hop you pick the next file from the real one and up to three it does not use. The choices glow lilac in the city. A right pick rides the stream there; a wrong one says why in terms of the project ("it is the other way round", "it is used by ...") and costs points. While a hop is asked, the details panel hides that file's "uses" list, its name tags and its ride list; the beams, the code (V) and the inside of the building still tell.
- **Riddle.** A file's description with its name blanked out. Find the building, inspect it and say it is the one (Y). Two hints, the district and then the directory, each cost points, and so does a wrong guess, which tells you what that file really is.
- **Blast radius.** "This file is deleted": tag (Y) every building that uses it, directly or through other files (3 to 12 of them). Reveal turns what really breaks dark, with a green edge where you tagged it and a red one where you missed, and the card shows the chain through which each one depends on the deleted file.
- **Tour questions.** In Missions mode each tour step ends with one multiple-choice question about its places ("which file does this describe?", "which of these does X use?"). N again skips it; a wrong answer is asked again the next time through.
- **Score, streak, districts.** A mission keeps its best score. The streak counts answers right at the first try in a row. A district is complete when all its missions are done: its name on the map gets a tick, and until then shows how many are done. Answering right also lights the buildings involved fully. Scores are saved with the world; "Reset scores" on the board clears them, "Lights out" does not.

## Controls

On foot and in the air:

- WASD or arrows: move at full speed. Shift: walk (or boost while flying).
- Space: jump. Space again in the air: double jump. Hold Space: jetpack.
- Let go of Space high up and the glider opens; at the very top it hovers. C or Ctrl: drop fast instead (only does something in the air).
- Click a building: inspect it. The same click captures the mouse to look around (Esc frees it); from then on a click, or F at any time, inspects the building under the dot in the centre of the screen. Its links light up; name tags show where the main ones are. Or drag to look, Q/E to turn.
- G: fly to the inspected building. Any flight to a building (G, search, the file tree, the tour, a mission) keeps your level like a ride does: from a roof you land on its roof, otherwise on the street in front of it. `/`: search files, functions and districts, Enter to fly there.
- T: list the streams to ride from the building you are at, or the inspected one. 1 to 9: ride one; or point at a beam (the dot, with the mouse captured) and click. T again: close the list.
- R: up onto the roof of the building you are at (or the inspected one); on a roof, back down to the street.
- V: read the code of the inspected building (this lights it fully). B: the file tree.
- Enter: go inside the building you are standing at (this lights it fully too). The details panel has a "Go inside" button that works from anywhere, the map included.
- N: start the tour, then go to its next stop. P: previous stop. The "Tour" button in the top bar puts the card away and brings it back.
- Scroll or pinch: zoom from the street out to the satellite map. M: jump between the two.

On the map (zoomed far out, or flying at the ceiling):

- Drag: move the map. Right-drag or Shift-drag: rotate.
- Click a building: details panel and its connections. Double-click it, or click a district name: dive there.
- Point at a district name: only its flows to and from other districts show, with their numbers.

Inside a building:

- Move, jump and fly as outside. Stand on a pad to read its code; V opens it in the whole file. Fly up for a view of the whole diagram.
- Walk into a portal in the back wall: ride to that file.
- Enter, or walking back through the door behind you: leave. Flying somewhere (G, search, the tour) also takes you out.

In the details panel: click a linked building to inspect it, or its ride button (⤳) to ride the link there. Big lists are grouped by district.

In Missions mode:

- J: the mission board. 1 to 4: answer the question on screen (a flow's hop, or the tour's question).
- Y: "it is this one" for a riddle, tag or untag for a blast radius, about the inspected building. H: a riddle hint.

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
- `server/source.ts`: finds a world's project folder and reads its source files (served at `/api/worlds/:name/source?path=`), limited to the files the graph names.
- `src/graph/`: graph contract, tolerant loader, city model (districts, blocks, buildings, rooms, links and what each link means, calls between rooms of one file, exported rooms), `connections.ts` (panel sections, district groups, which linked buildings get a label, flows between districts), `role.ts` (what kind of file a building is) and `fileTree.ts` (the folder tree).
- `src/world/`: deterministic treemap layout, building shapes, and the 3D scene (instanced city, ground, sky, district labels, post-processing).
- `src/world/interiorPlan.ts`: the inside of a building as pure functions (pads and platforms laid out by call depth, call paths, portals, walls); `Interior.tsx` draws it and is mounted only while indoors.
- `src/world/streamNet.ts`: the data streams as pure functions (arcs that clear the towers in between, which stream to ride, the path of a ride, what an inspect reaches); `Streams.tsx` draws them.
- `src/world/Signs.tsx`: the file names on walls and roofs, all drawn into one texture.
- `src/world/flowNet.ts`: the arcs between districts for the map; `DistrictFlows.tsx` draws them. `LinkLabels.tsx`: name tags over linked buildings. `RideTags.tsx`: picking a beam of the ride list, and its number badges.
- `src/player/`: movement and collisions (`physics.ts`), camera maths (`camera.ts`), the rig that runs both each frame, and the character model.
- `src/hud/`: world picker, top bar, search, radar, district popup, building info panel, tour card, indoor cards, code viewer, file tree, and `Missions.tsx` (the first-open question, the board, the mission card).
- `src/game/`: shared UI state, search, source fetching and highlighting helpers (`code.ts`), the tour (`tour.ts`), event bus, browser save data (`progress.ts`, version 2: seen, understood, read, mission scores and streak).
- `src/game/missions/`: the missions as pure functions: seeded randomness (`rng.ts`), the generators (`flow.ts`, `riddle.ts`, `blast.ts`, `checkpoint.ts`), `index.ts` (all missions of a world, district completion) and `play.ts` (answers, scoring, what the city marks).
- `tests/`: unit tests with fixture graphs (layers, no layers, knowledge graph, single node, large), including movement, collisions, camera, search, streams, rides, link kinds, labels, district flows, interiors, the tour and the missions.
