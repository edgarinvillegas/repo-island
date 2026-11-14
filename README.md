# ua-game

A browser game that turns any [understand-anything](https://github.com/Lum1104/Understand-Anything) knowledge graph into a neon night city you explore to learn a project.

- Layers become districts, directories become blocks, files become buildings, functions and classes become rooms.
- Imports and calls become data streams between buildings.
- Works with any understand-anything output; each output folder is a "world".

## Status

Milestone 1 of 5: data pipeline only (world registry, tolerant graph loader, city model, deterministic layout, save system). The page currently prints the generated city's numbers; the 3D scene arrives in milestone 2.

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
- `src/world/layout.ts`: deterministic treemap layout.
- `src/game/`: event bus, browser save data, quest type definitions for the later game phase.
- `tests/`: unit tests with fixture graphs (layers, no layers, knowledge graph, single node, large).
