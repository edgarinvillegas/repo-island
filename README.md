# ua-game

A browser game that turns any [understand-anything](https://github.com/Lum1104/Understand-Anything) knowledge graph into a neon night city you explore to learn a project.

- Layers become districts, directories become blocks, files become buildings, functions and classes become rooms.
- Imports and calls become data streams between buildings.
- Works with any understand-anything output; each output folder is a "world".

## Status

Milestone 11: voice. Phase 2 (make it fun and make it teach) is complete: real code and a readable city (milestone 7), file diagrams you walk through and a city that shows what you have understood (milestone 8), questions about the real project to answer in the city with no AI involved (milestone 9), an oracle to ask, a lesson per file and missions about changing the project when an OpenAI key is set (milestone 10), and now a voice setting: ask the oracle aloud and have answers, the tour and lessons read to you. You start on a street beside a landmark building and can run, jump, fly a jetpack and glide across the city. Climbing above the skyline pulls the camera back into a bird's-eye view and, at the top, into a satellite map of the whole island; pick a place there and dive back down to it.

Milestone 12 adds a second look, **Sunny city**, and makes it the default. "Settings" in the top bar has a "Look" choice between it and the **Neon night** described in the rest of this file; the switch is instant and saved in the browser. Nothing else about the game differs between the two.

- **Daylight.** A late afternoon sun, a sky with drifting clouds, soft shadows from every building, tree and the penguin, cloud shadows moving over the ground, and haze that fades into the horizon. The city stands on an island: grass and a park of trees round the districts, a beach, then sea that mirrors the sky.
- **Streets.** Asphalt with lane lines, pavements with a kerb in the district's colour, street trees and lamp posts. Roofs carry air conditioning units and water tanks. Trees, lamps and roof equipment are decoration: the player passes through them.
- **Buildings by role**, on the same silhouettes: concrete, brick, stone or rendered walls with framed windows and a shop front under an awning for code; a glass front that mirrors the sky, clouds and a skyline for UI and entry points; steel tanks, sandstone with pilasters, a bunker with hazard stripes, a brick plant, a gate of stone pillars, a core inside scaffold tubes.
- **Seen and understood, in daylight.** A building never seen is a pale architect's model. A seen one has grey walls and glass. An understood one is painted from the street up in its materials and its district's colour, roof included, so the map and the radar tell the three states apart: pale, pale with a coloured outline, solid colour. Landmarks are painted from the start.
- **Feedback.** Beams, the sonar ring, district flows, waypoints and landmark columns are painted over the sky instead of glowing. The inspected building pulses at its roof edge; mission marks wash a building in their colour with a glowing edge, and a building that "breaks" is burnt dark with a red edge. Link and mark colours are deeper in this look (orange for "uses", blue for "used by").
- **Time of day.** Settings offers Morning, Midday, Afternoon (the default), Sunset, Night and "Day passes", a whole day in twelve minutes with a short night. The sun moves round the city, so shadows fall differently at each hour. At night there are stars, a moon and moonlight; understood buildings have lit windows (seen ones a few), lamp posts light the pavements and cars have their lights on.
- **Life.** Cars drive round every block and along the avenues, keeping to the right; flocks of birds circle over the roofs. They are scenery: cars do not stop for the penguin or for each other, and the player passes through them.
- **Miniature.** A switch in Settings blurs the top and bottom of the view, so the city looks like a model on a table. Off by default.
- **HUD.** Light frosted panels with dark text. The code viewer stays dark.
- **Inside a building**, the sunny look is an atrium under a glass roof, lit by the same sun as the city: the roof's frame and the walls cast shadows across a polished stone floor that faintly mirrors the roof; plaster walls with pilasters, a skirting board, a band of the district's colour and tall windows; pads are walnut plinths with a terrazzo top inlaid in their colour (a white marble strip marks an exported room). Name boards hang from the roof on wires; each function has a screen on a stand showing scrolling lines of code; calls are brass-edged inlays in the floor with chevrons running to the callee; portals are steel-framed glass doors onto daylight; potted trees and benches stand along the long walls (not solid). Furniture placement and these shaders are in `src/world/day/atriumFurniture.ts`. It is lit the same whatever the time of day. Shaders in `src/world/day/atrium.ts`.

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

With an OpenAI key (see "AI" under Run), three more things appear. Without one, none of them is on screen:

- **Oracle.** O, or "Oracle" in the top bar, opens a chat about the project. A lantern hovers beside the door of every landmark; the prompt there offers the same key. A question goes out with what you are looking at: the project and its districts, the inspected building (or the one you are inside) with its functions and links, the source of that file, and the files a search of the graph finds for the words of your question. The answer streams in. File and function names in it are links: a click inspects the building, a second click flies there. When the answer is a chain of files, the oracle ends with a path, and the game lights it: the buildings get a lilac edge and the streams between them flare. "Put it out" clears it.
- **Lessons.** Inside a building, L or "How it works, in five steps" asks for a walkthrough of that file. Each step has a title, a few sentences, the lines of code it is about, and the pad of its function turns gold on the diagram. L goes to the next step. In Missions mode the lesson ends with two multiple-choice questions, worth points like a tour question. A lesson is made once per version of a file and kept on disk.
- **Change missions.** On the mission board, "Invent change missions" asks for a few realistic changes to the project ("let users download the history as CSV"). You tag the files you would edit (Y) and reveal. A file the change edits is a hit; a file linked to an edited one costs nothing; any other tag costs points. The card then says what would change in each file. The files are the model's answer, limited to files the graph has: read the code and judge for yourself.
- **Her face.** In the oracle's window she is a snowy owl in a small frame, drawn in SVG with no image files. She idles (blinks every few seconds, now and then tilts her head), leans in with wide eyes while you hold X, looks up and to the side while she thinks (a spoken question being written down, or an answer being made), and opens her beak while she speaks. With OpenAI's voice the beak follows how loud it is; with the browser's voice it flaps on a timer. With reduced motion set in the system, each mood is a still pose and only the beak moves.
- **Questions about the game.** The oracle also knows how the game works: ask it for a key ("how do I get on a roof?"), what a shape, a colour or a light means, or how a mission is scored. It answers from a short guide built into the game (`GAME_GUIDE` in `src/game/ai/context.ts`), not from this README.
- **What is sent.** Before the first request a notice says that source code goes to OpenAI: your question, names and summaries from the graph, the source of the files in question, and for a lesson the whole file. With the voice on, what you say while you hold X and the text that is read aloud go too. The key stays on the dev server and never reaches the page.

"Settings" in the top bar has two switches, both saved in the browser:

- **AI.** Shown only when the dev server has a key, and on by default. Off, the game behaves as if there were no key: no oracle, lessons, change missions or lanterns, O and L do nothing, change missions already made leave the board, and nothing is sent to OpenAI (the page still asks the dev server whether a key exists). Switching it back on brings the change missions back from the cache.
- **Voice.** Off by default.

With the voice on:

- **Ask aloud.** With an OpenAI key, hold X, ask, and let go. The recording goes to the dev server, which has OpenAI write it down; the question then goes to the oracle like a typed one. The oracle's panel opens without taking the keyboard, so you can keep moving. A spoken question gets a shorter answer (about 70 words), written to be heard. In the oracle's panel, "Hold to talk" does the same for the mouse. A recording stops by itself after a minute.
- **Read aloud.** Every oracle answer (typed questions too), each step of the tour and each step of a lesson is read aloud. A path is read as its file's name, and a lit path as "the path goes from ... to ...". A new thing to read replaces the one being read; X, or "Stop" on the line above the prompt, silences it. The tour's narration stops when its question comes up.
- **Which voice.** With a key, OpenAI's voice, played while it arrives. The speech of tour and lesson steps is kept in `.cache/<world>/` and paid for once; answers are not kept. Without a key, or when OpenAI's voice fails, the browser's own voice reads instead, and without a key only the tour has something to read.
- **No microphone.** If the microphone is refused or missing, a line says so and the oracle opens for typing. Nothing else changes; X tries the microphone again each time.
- **Cost.** A spoken question is three requests against the cap (write down, answer, speak).

## Controls

On foot and in the air:

- WASD or arrows: move at full speed. Shift: walk (or boost while flying).
- Space: jump. Space again in the air: double jump. Hold Space: jetpack.
- Let go of Space high up and the glider opens; at the very top it hovers. C or Ctrl: drop fast instead (only does something in the air).
- Click a building: inspect it. The same click captures the mouse to look around (Esc frees it); from then on a click, or F at any time, inspects the building under the dot in the centre of the screen. Its links light up; name tags show where the main ones are. Or drag to look, Q/E to turn.
- G: fly to the inspected building. Any flight to a building (G, search, the file tree, the tour, a mission) keeps your level like a ride does: from a roof you land on its roof, otherwise on the street in front of it. `/`: search files, functions and districts, Enter to fly there.
- T: list every stream to ride from the building you are at, or the inspected one: the nine most important first, with number keys and bright beams, then the rest (more of what it uses, what uses it, then tests, docs and setup links) without a number and with faint beams; a long list scrolls. 1 to 9: ride one; click any row; or point at a beam (the dot, with the mouse captured) and click. T again: close the list.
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
- R: leave and land on the building's roof.

In the details panel: click a linked building to inspect it, or its ride button (⤳) to ride the link there. Big lists are grouped by district.

In Missions mode:

- J: the mission board. 1 to 4: answer the question on screen (a flow's hop, or the tour's question).
- Y: "it is this one" for a riddle, tag or untag for a blast radius, about the inspected building. H: a riddle hint.

With an OpenAI key:

- O: the oracle. Enter sends a question, Shift+Enter starts a new line, Esc closes it.
- L: inside a building (or at one), the lesson of that file; then its next step. 1 to 4: answer a lesson's question.

With the voice on (Settings):

- Hold X: ask the oracle aloud; let go to send. A tap of X stops the voice. Without a key X only stops the voice.

Anywhere: Esc closes the details panel. Drop a `knowledge-graph.json` file on the page to open it as a world.

## Run

```bash
npm install
npm run dev                          # worlds listed in worlds.json
npm run dev -- ../some-project       # add a world for this run
npm test
```

The path may be a project folder, an understand-anything output folder (`.ua`, `.understand-anything` or any other name) or a knowledge-graph JSON file.

### AI

AI is off unless the dev server finds an OpenAI key, in the environment or in `.env.local` next to `package.json` (not committed):

```bash
OPENAI_API_KEY=sk-...
```

Optional settings, in the same two places (the environment wins):

- `UA_AI_MODEL`: the model for everything. Default `gpt-6-luna`, the cheapest text model when this was built ($0.10 per million tokens in, $0.50 out).
- `UA_AI_EFFORT`: reasoning effort (`none`, `low`, `medium`, `high`). Default `low`.
- `UA_AI_MAX_REQUESTS`: requests to OpenAI allowed per run of the dev server. Default 150. The oracle panel shows how many are used.
- `UA_AI_STT_MODEL`: the model that writes down a spoken question. Default `gpt-transcribe` ($0.0045 per minute).
- `UA_AI_TTS_MODEL`: the model that speaks. Default `gpt-4o-mini-tts` ($0.60 per million tokens of text in, $12 per million tokens of audio out).
- `UA_AI_VOICE`: the voice. Default `marin`.

OpenAI shuts down `gpt-4o-mini-tts` and the other models of its speech endpoint on 6 January 2027, and names the Realtime API as the replacement, which works differently. Until this game moves to it, the browser's own voice takes over when OpenAI's fails.

The key and these settings are read on every request, so adding a key needs no restart. Lessons and change missions are cached in `.cache/<world>/` (not committed), keyed by the file's content, the model and the prompt version: a file is paid for once, and an edited file gets a new lesson. Speech of the tour and of lessons is cached there too, as MP3 files keyed by the text, the model and the voice. Delete the folder to have them made again. Nothing is written into the analysed project.

## Worlds

`worlds.json` lists the worlds shown in the picker. Paths are relative to that file:

```json
{ "worlds": [{ "name": "my-project", "path": "../my-project/.ua" }] }
```

## Layout

- `server/worlds.ts`: resolves where each world's graph lives (served at `/api/worlds`).
- `server/ai.ts`: the only place that holds the OpenAI key. Serves `/api/ai/status`, `/api/ai/oracle` (streamed), `/api/ai/lesson`, `/api/ai/changes`, `/api/ai/transcribe` (a recording in, text out) and `/api/ai/speak` (text in, MP3 streamed out); settings, the disk cache, the request cap, and the checks that make a model's answer safe to play.
- `server/source.ts`: finds a world's project folder and reads its source files (served at `/api/worlds/:name/source?path=`), limited to the files the graph names.
- `src/graph/`: graph contract, tolerant loader, city model (districts, blocks, buildings, rooms, links and what each link means, calls between rooms of one file, exported rooms), `connections.ts` (panel sections, district groups, which linked buildings get a label, flows between districts), `role.ts` (what kind of file a building is) and `fileTree.ts` (the folder tree).
- `src/world/`: deterministic treemap layout, building shapes, and the 3D scene (instanced city, ground, sky, district labels, post-processing).
- `src/world/day/`: the sunny look. `sun.ts` (pure: the light for an hour of the day), `DaySky.tsx` (sky dome, clouds, and the sun handed to every daylight shader), `cityShader.ts` (the buildings' surface; `City.tsx` picks it or the neon one), `DayStreets.tsx` (roads, grass, beach, sea), `Shadows.tsx` and `shadow.ts` (one depth picture from the sun per frame and its lookup), `propPlan.ts` (pure, seeded placement of trees, lamps and roof equipment) and `DayProps.tsx` (drawing them), `trafficPlan.ts` (pure: which loops the cars drive, where the flocks circle) and `Traffic.tsx` (cars and birds, moved in the vertex shader). `palette.ts` holds both looks' colours, `shared.ts` the daylight GLSL (`DAY_PARS`) and the helper that draws beams for either look (`OVERLAY`). `src/game/theme.ts` is the setting.
- `src/world/interiorPlan.ts`: the inside of a building as pure functions (pads and platforms laid out by call depth, call paths, portals, walls); `Interior.tsx` draws it and is mounted only while indoors.
- `src/world/streamNet.ts`: the data streams as pure functions (arcs that clear the towers in between, which stream to ride, the path of a ride, what an inspect reaches); `Streams.tsx` draws them.
- `src/world/Signs.tsx`: the file names on walls and roofs, all drawn into one texture.
- `src/world/flowNet.ts`: the arcs between districts for the map; `DistrictFlows.tsx` draws them. `LinkLabels.tsx`: name tags over linked buildings. `RideTags.tsx`: picking a beam of the ride list, and its number badges.
- `src/player/`: movement and collisions (`physics.ts`), camera maths (`camera.ts`), the rig that runs both each frame, and the character model.
- `src/hud/`: world picker, top bar, search, radar, district popup, building info panel, tour card, indoor cards, code viewer, file tree, `Missions.tsx` (the first-open question, the board, the mission card), `Oracle.tsx` (the oracle's chat, the notice before anything is sent, the lesson card), `OracleFace.tsx` (her animated face) and `Voice.tsx` (the settings panel, the line that says what the voice is doing, hold to talk).
- `src/world/Oracles.tsx`: the lantern beside each landmark's door.
- `src/game/`: shared UI state, search, source fetching and highlighting helpers (`code.ts`), the tour (`tour.ts`), event bus, browser save data (`progress.ts`, version 2: seen, understood, read, mission scores and streak).
- `src/game/missions/`: the missions as pure functions: seeded randomness (`rng.ts`), the generators (`flow.ts`, `riddle.ts`, `blast.ts`, `checkpoint.ts`), `change.ts` (change missions from the tasks AI wrote and the graph), `index.ts` (all missions of a world, district completion) and `play.ts` (answers, scoring, what the city marks).
- `src/game/ai/`: `context.ts` (what the AI is told: the oracle's briefing, a file's outline for its lesson, the files changes are invented from), `answer.ts` (file names in an answer become links, a `PATH:` line becomes a path to light), `store.ts` (AI state: status, notice, conversation, lesson, change missions) and `types.ts` (what the page and the server send each other).
- `src/game/voice/`: `text.ts` (pure: an answer made fit to be read aloud, the saved setting, the names given to the transcription), `player.ts` (the browser side: playing speech while it streams, how loud it is, the browser's own voice, recording the microphone), `face.ts` (pure: which mood the oracle's face is in, and how far her beak is open) and `store.ts` (the setting, the held key, what is being read, and when the tour, a lesson or an answer is read). `src/game/settings.ts` reads and writes the settings saved in the browser.
- `tests/`: unit tests with fixture graphs (layers, no layers, knowledge graph, single node, large), including movement, collisions, camera, search, streams, rides, link kinds, labels, district flows, interiors, the tour, the missions and the AI layer (settings, cache keys, reading OpenAI's replies, the context builder, answer links, change missions) and the voice (the setting, text for the ear, the two server routes against a stand-in for OpenAI, the speech cache).
