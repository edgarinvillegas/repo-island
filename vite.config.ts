import { createReadStream, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { aiConfig, createAi } from "./server/ai.ts";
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

/**
 * Serves /api/ai/*: the oracle, lessons and change missions. The OpenAI key is
 * read here, from the environment or `.env.local`, and never sent to the page.
 */
function aiApi(): Plugin {
  const root = import.meta.dirname;
  const envFile = resolve(root, ".env.local");
  const configFile = resolve(root, "worlds.json");
  const handle = createAi({
    config: () => aiConfig(process.env, existsSync(envFile) ? readFileSync(envFile, "utf8") : null),
    cacheRoot: resolve(root, ".cache"),
    // Same guard as the code viewer: only files the world's graph names, inside its project.
    source(name, path) {
      const world = loadWorlds(configFile, process.env.UA_WORLD).find((w) => w.name === name);
      if (!world?.graphFile) return null;
      const result = readSource(sourceIndex(world.graphFile), path);
      return result.ok ? result.text : null;
    },
  });
  return {
    name: "ua-game-ai",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void handle(req, res).then((handled) => {
          if (!handled) next();
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), worldsApi(), aiApi()],
  test: { include: ["tests/**/*.test.ts"] },
});
