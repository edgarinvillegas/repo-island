import { createReadStream } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { readSource, sourceIndex } from "./server/source.ts";
import { loadWorlds } from "./server/worlds.ts";

/**
 * Serves the configured worlds: GET /api/worlds, /api/worlds/:name/graph and
 * /api/worlds/:name/source?path=<file path from the graph>.
 */
function worldsApi(): Plugin {
  const configFile = resolve(import.meta.dirname, "worlds.json");
  return {
    name: "ua-game-worlds",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const [url, query = ""] = (req.url ?? "").split("?");
        if (!url.startsWith("/api/worlds")) return next();
        // Re-read on every request so edits to worlds.json need no restart.
        const worlds = loadWorlds(configFile, process.env.UA_WORLD);
        res.setHeader("Content-Type", "application/json");
        if (url === "/api/worlds") {
          res.end(
            JSON.stringify(
              worlds.map((w) => ({
                name: w.name,
                path: w.path,
                available: w.graphFile !== null,
                hasSource: w.graphFile !== null && sourceIndex(w.graphFile).root !== null,
              })),
            ),
          );
          return;
        }
        const match = /^\/api\/worlds\/([^/]+)\/(graph|source)$/.exec(url);
        const world = match && worlds.find((w) => w.name === decodeURIComponent(match[1]));
        if (!world?.graphFile) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: "World or graph not found" }));
          return;
        }
        if (match![2] === "source") {
          const result = readSource(sourceIndex(world.graphFile), new URLSearchParams(query).get("path") ?? "");
          if (!result.ok) {
            res.statusCode = result.status;
            res.end(JSON.stringify({ error: result.error }));
            return;
          }
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.end(result.text);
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
