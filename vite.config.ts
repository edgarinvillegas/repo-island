import { createReadStream } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { loadWorlds } from "./server/worlds.ts";

/** Serves the configured worlds: GET /api/worlds and /api/worlds/:name/graph. */
function worldsApi(): Plugin {
  const configFile = resolve(import.meta.dirname, "worlds.json");
  return {
    name: "ua-game-worlds",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        if (!url.startsWith("/api/worlds")) return next();
        // Re-read on every request so edits to worlds.json need no restart.
        const worlds = loadWorlds(configFile, process.env.UA_WORLD);
        res.setHeader("Content-Type", "application/json");
        if (url === "/api/worlds") {
          res.end(
            JSON.stringify(
              worlds.map((w) => ({ name: w.name, path: w.path, available: w.graphFile !== null })),
            ),
          );
          return;
        }
        const match = /^\/api\/worlds\/([^/]+)\/graph$/.exec(url);
        const world = match && worlds.find((w) => w.name === decodeURIComponent(match[1]));
        if (!world?.graphFile) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: "World or graph not found" }));
          return;
        }
        createReadStream(world.graphFile).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), worldsApi()],
  test: { include: ["tests/**/*.test.ts"] },
});
