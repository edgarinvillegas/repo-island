#!/usr/bin/env node
// Launches the dev server. Usage: npm run dev -- [path]
// [path] may be a project folder, an understand-anything output folder,
// or a knowledge-graph JSON file. It is added as a world for this run.
import { spawn } from "node:child_process";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const worldArg = args.find((a) => !a.startsWith("-"));
const viteArgs = args.filter((a) => a !== worldArg);

const env = { ...process.env };
if (worldArg) env.UA_WORLD = resolve(process.cwd(), worldArg);

const child = spawn("npx", ["vite", ...viteArgs], { stdio: "inherit", env });
child.on("exit", (code) => process.exit(code ?? 0));
