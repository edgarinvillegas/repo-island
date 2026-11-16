// Node-side AI: the only place that holds the OpenAI key. Serves /api/ai/*:
// whether AI is on, the oracle's streamed answers, and generated lessons and
// change missions, which are cached on disk so each is paid for once.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import type {
  AiStatus,
  ChangeRequest,
  ChangeTask,
  Lesson,
  LessonRequest,
  LessonRoom,
  OracleMessage,
  OracleRequest,
} from "../src/game/ai/types.ts";

/**
 * Defaults, chosen from the OpenAI model list in November 2026: gpt-6-luna is
 * the cheapest text model ($0.10 in, $0.50 out per million tokens).
 */
export const AI_DEFAULTS = {
  model: "gpt-6-luna",
  /** Reasoning effort: none, low, medium, high. */
  effort: "low",
  /** Requests to OpenAI allowed per run of the dev server. Cache hits are free. */
  maxRequests: 150,
};

/** Bump when a prompt changes, so cached answers made with the old one are not reused. */
export const PROMPT_VERSION = 1;

const ENDPOINT = "https://api.openai.com/v1/responses";
const MAX_BODY_BYTES = 1024 * 1024;
/** Source sent with a question: per file, and in all. */
const SOURCE_CHARS = 14_000;
const SOURCE_TOTAL = 40_000;
/** A file longer than this is cut before a lesson is asked for. */
const LESSON_CHARS = 60_000;
const HISTORY = 8;
export const LESSON_STEPS = 5;
export const CHANGE_TASKS = 4;

export interface AiConfig {
  /** Null: AI is off. */
  key: string | null;
  model: string;
  effort: string;
  maxRequests: number;
}

/** `NAME=value` lines of an env file. Quotes around a value are dropped; comments are skipped. */
export function parseEnvFile(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    const value = match[2];
    const quoted = /^(['"])(.*)\1$/.exec(value);
    values[match[1]] = quoted ? quoted[2] : value.replace(/\s+#.*$/, "");
  }
  return values;
}

/**
 * The AI settings: the environment first, then `.env.local`.
 * `OPENAI_API_KEY` switches AI on; `UA_AI_MODEL`, `UA_AI_EFFORT` and
 * `UA_AI_MAX_REQUESTS` override the defaults.
 */
export function aiConfig(env: Record<string, string | undefined>, envFile: string | null): AiConfig {
  const file = envFile ? parseEnvFile(envFile) : {};
  const get = (name: string) => env[name]?.trim() || file[name]?.trim() || "";
  const cap = Number(get("UA_AI_MAX_REQUESTS"));
  return {
    key: get("OPENAI_API_KEY") || null,
    model: get("UA_AI_MODEL") || AI_DEFAULTS.model,
    effort: get("UA_AI_EFFORT") || AI_DEFAULTS.effort,
    maxRequests: Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : AI_DEFAULTS.maxRequests,
  };
}

/** A short, stable name for what was asked: the same parts always give the same key. */
export function cacheKey(...parts: string[]): string {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(`${part.length}:${part}`);
  return hash.digest("hex").slice(0, 24);
}

/** Where a cached answer lives: `<cache>/<world>/<kind>-<key>.json`. The world's name cannot leave the cache folder. */
export function cachePath(cacheRoot: string, world: string, kind: string, key: string): string {
  const folder = world.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/\.{2,}/g, "_").replace(/^\./, "_") || "_";
  return join(cacheRoot, folder, `${kind}-${key}.json`);
}

function readCache<T>(file: string): T | null {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : null;
  } catch {
    return null;
  }
}

function writeCache(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 1));
}

/** The text pieces of a chunk of an OpenAI event stream. `rest` is the unfinished last line. */
export function sseDeltas(buffer: string): { deltas: string[]; rest: string; error: string | null } {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  const deltas: string[] = [];
  let error: string | null = null;
  for (const line of lines) {
    if (!line.startsWith("data:")) continue;
    try {
      const event = JSON.parse(line.slice(5)) as {
        type?: string;
        delta?: unknown;
        message?: string;
        error?: { message?: string };
        response?: { error?: { message?: string } | null };
      };
      if (event.type === "response.output_text.delta" && typeof event.delta === "string") deltas.push(event.delta);
      else if (event.type === "error" || event.type === "response.failed") {
        error = event.message ?? event.error?.message ?? event.response?.error?.message ?? "OpenAI could not answer";
      }
    } catch {
      /* not JSON (a keep-alive, "[DONE]"): nothing to read */
    }
  }
  return { deltas, rest, error };
}

/** The text of a finished response. */
export function outputText(response: unknown): string {
  const output = (response as { output?: unknown } | null)?.output;
  if (!Array.isArray(output)) return "";
  let text = "";
  for (const item of output) {
    const content = (item as { content?: unknown } | null)?.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      const p = part as { type?: string; text?: unknown } | null;
      if (p?.type === "output_text" && typeof p.text === "string") text += p.text;
    }
  }
  return text;
}

const str = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");
const int = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null);

/** Short keys the model names a file's rooms by: "r1", "r2"... */
export const roomKey = (index: number): string => `r${index + 1}`;

/**
 * Makes a lesson safe to play, whatever the model wrote: steps without text
 * are dropped, a room the file does not have becomes "the file itself", lines
 * are kept inside the file, and a question needs four options and a right one.
 */
export function cleanLesson(raw: unknown, rooms: LessonRoom[], lineCount: number): Lesson | null {
  const data = raw as { steps?: unknown; questions?: unknown } | null;
  if (!data || !Array.isArray(data.steps)) return null;
  const byKey = new Map(rooms.map((room, index) => [roomKey(index), room]));
  const steps: Lesson["steps"] = [];
  for (const item of data.steps as Record<string, unknown>[]) {
    const title = str(item?.title, 80);
    const text = str(item?.text, 700);
    if (!title || !text) continue;
    const room = byKey.get(str(item.room, 20));
    let from = int(item.fromLine);
    let to = int(item.toLine);
    // No usable lines from the model: the room's own lines.
    if (from === null || to === null || from < 1 || to < from || from > lineCount) {
      from = room?.lines?.[0] ?? null;
      to = room?.lines?.[1] ?? null;
    }
    const lines: [number, number] | null =
      from !== null && to !== null && lineCount > 0 ? [Math.max(1, from), Math.min(lineCount, Math.max(from, to))] : null;
    steps.push({ title, text, roomId: room?.id ?? null, lines });
    if (steps.length >= LESSON_STEPS) break;
  }
  if (steps.length === 0) return null;
  const questions: Lesson["questions"] = [];
  for (const item of (Array.isArray(data.questions) ? data.questions : []) as Record<string, unknown>[]) {
    const question = str(item?.question, 300);
    const options = Array.isArray(item?.options) ? item.options.map((o) => str(o, 200)).filter(Boolean) : [];
    const answer = int(item?.answer);
    if (!question || options.length !== 4 || new Set(options).size !== 4 || answer === null || answer < 0 || answer > 3) continue;
    questions.push({ question, options, answer, why: str(item.why, 400) });
  }
  return { steps, questions: questions.slice(0, 3) };
}

/** Keeps the tasks that name at least two files of the project, and only those files. */
export function cleanChanges(raw: unknown, paths: ReadonlySet<string>): ChangeTask[] {
  const list = (raw as { tasks?: unknown } | null)?.tasks;
  if (!Array.isArray(list)) return [];
  const tasks: ChangeTask[] = [];
  for (const item of list as Record<string, unknown>[]) {
    const task = str(item?.task, 240);
    const files: ChangeTask["files"] = [];
    for (const file of (Array.isArray(item?.files) ? item.files : []) as Record<string, unknown>[]) {
      const path = str(file?.path, 400);
      if (paths.has(path) && !files.some((f) => f.path === path)) files.push({ path, why: str(file.why, 300) });
    }
    if (task && files.length >= 2) tasks.push({ task, files: files.slice(0, 8) });
  }
  return tasks.slice(0, CHANGE_TASKS + 2);
}

const LESSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["steps", "questions"],
  properties: {
    steps: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "text", "room", "fromLine", "toLine"],
        properties: {
          title: { type: "string" },
          text: { type: "string" },
          room: { type: "string" },
          fromLine: { type: "integer" },
          toLine: { type: "integer" },
        },
      },
    },
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["question", "options", "answer", "why"],
        properties: {
          question: { type: "string" },
          options: { type: "array", items: { type: "string" } },
          answer: { type: "integer" },
          why: { type: "string" },
        },
      },
    },
  },
};

const CHANGE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["tasks"],
  properties: {
    tasks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["task", "files"],
        properties: {
          task: { type: "string" },
          files: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["path", "why"],
              properties: { path: { type: "string" }, why: { type: "string" } },
            },
          },
        },
      },
    },
  },
};

const LESSON_INSTRUCTIONS = `You teach a developer how one source file of a project works.
Write "how it works in ${LESSON_STEPS} steps": follow what happens when the file is used, from the way in to the result, not the order of the lines. Use fewer steps only when the file is too small for ${LESSON_STEPS}.
Each step has:
- title: at most 6 words.
- text: 2 or 3 short sentences in plain words. Say what the code does and why, and name the real functions and variables.
- room: the key (r1, r2, ...) of the function or class the step is about, or "" when it is about the file as a whole.
- fromLine, toLine: the lines of the file that show it, at most 25 lines.
Then write 2 multiple-choice questions that check understanding of how the file works, answerable from its code alone. Each has exactly 4 options of similar length, "answer" is the index (0 to 3) of the only right one, and "why" explains it in one sentence. Do not ask about line numbers.
The lines of the file are numbered. Say only what the code shows.`;

const CHANGE_INSTRUCTIONS = `You are given the files of a software project, each with a one-line summary.
Invent ${CHANGE_TASKS} small, realistic changes a developer on this project could be asked to make, like "add a field to the report" or "log every failed login". Each must need edits in 2 to 6 of the listed files, and the ${CHANGE_TASKS} changes must be about different parts of the project.
For each change give:
- task: one sentence that says what to change, in the words of someone asking for it. Do not name the files.
- files: every file that must be edited, with "why": one sentence on what changes there. Use paths exactly as listed. Leave out files that are only read.`;

export function lessonInput(request: LessonRequest, source: string): string {
  const rooms = request.rooms
    .map((room, index) => {
      const lines = room.lines ? ` lines ${room.lines[0]}-${room.lines[1]}` : "";
      return `${roomKey(index)} ${room.type} ${room.name}${lines}${room.summary ? `: ${room.summary}` : ""}`;
    })
    .join("\n");
  const numbered = source
    .split("\n")
    .map((line, index) => `${index + 1}| ${line}`)
    .join("\n");
  return [
    `File: ${request.path}`,
    request.summary && `Summary: ${request.summary}`,
    request.uses.length > 0 && `It uses: ${request.uses.join(", ")}`,
    request.usedBy.length > 0 && `It is used by: ${request.usedBy.join(", ")}`,
    rooms ? `Functions and classes:\n${rooms}` : "The graph lists no functions or classes for it.",
    `Source:\n${numbered}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function changeInput(request: ChangeRequest): string {
  const files = request.files.map((file) => `${file.path} [${file.district}] ${file.summary}`).join("\n");
  return `Project: ${request.project}\n${request.description}\n\nFiles:\n${files}`;
}

export interface AiDeps {
  /** Read on every request, so a key added to `.env.local` needs no restart. */
  config(): AiConfig;
  cacheRoot: string;
  /** The text of a file of a world, or null when it cannot be read. */
  source(world: string, path: string): string | null;
  fetch?: typeof fetch;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((done, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        fail(new HttpError(413, "The request is too large"));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        done(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        fail(new HttpError(400, "The request is not JSON"));
      }
    });
    req.on("error", fail);
  });
}

/** Handles /api/ai/*. Returns false for any other URL. */
export function createAi(deps: AiDeps): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  const call = deps.fetch ?? fetch;
  let used = 0;

  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(body));
  };

  /** Sends one request to OpenAI, counted against the session cap. */
  const openai = async (config: AiConfig, body: Record<string, unknown>): Promise<Response> => {
    if (!config.key) throw new HttpError(404, "AI is off: no OPENAI_API_KEY");
    if (used >= config.maxRequests) {
      throw new HttpError(429, `This session's cap of ${config.maxRequests} AI requests is reached. Restart the dev server, or raise UA_AI_MAX_REQUESTS.`);
    }
    used++;
    const response = await call(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: config.model, store: false, reasoning: { effort: config.effort }, ...body }),
    });
    if (!response.ok) {
      const detail = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new HttpError(502, `OpenAI: ${detail?.error?.message ?? response.statusText}`);
    }
    return response;
  };

  const structured = async (config: AiConfig, name: string, schema: unknown, instructions: string, input: string): Promise<unknown> => {
    const response = await openai(config, {
      instructions,
      input: [{ role: "user", content: input }],
      text: { format: { type: "json_schema", name, strict: true, schema } },
    });
    try {
      return JSON.parse(outputText(await response.json()));
    } catch {
      throw new HttpError(502, "OpenAI did not answer in the expected shape");
    }
  };

  const oracle = async (config: AiConfig, request: OracleRequest, res: ServerResponse) => {
    const messages: OracleMessage[] = (Array.isArray(request.messages) ? request.messages : [])
      .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string")
      .slice(-HISTORY)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 6000) }));
    if (messages.length === 0 || messages[messages.length - 1].role !== "user") throw new HttpError(400, "No question");
    let left = SOURCE_TOTAL;
    const sources: string[] = [];
    for (const path of (Array.isArray(request.files) ? request.files : []).slice(0, 4)) {
      const text = typeof path === "string" && left > 0 ? deps.source(String(request.world), path) : null;
      if (!text) continue;
      const cut = text.slice(0, Math.min(SOURCE_CHARS, left));
      left -= cut.length;
      sources.push(`## ${path}${cut.length < text.length ? " (cut short)" : ""}\n\`\`\`\n${cut}\n\`\`\``);
    }
    const instructions = `${str(request.system, 30_000)}${sources.length > 0 ? `\n\n# Source code\n${sources.join("\n\n")}` : ""}`;
    const response = await openai(config, { instructions, input: messages, stream: true });
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        const parsed = sseDeltas(buffer + decoder.decode(chunk, { stream: true }));
        buffer = parsed.rest;
        for (const delta of parsed.deltas) res.write(delta);
        if (parsed.error) res.write(`\n\n(The answer was cut short: ${parsed.error})`);
      }
    } catch {
      res.write("\n\n(The answer was cut short: the connection to OpenAI dropped.)");
    }
    res.end();
  };

  const lesson = async (config: AiConfig, request: LessonRequest, res: ServerResponse) => {
    const world = String(request.world);
    const full = typeof request.path === "string" ? deps.source(world, request.path) : null;
    if (full === null) throw new HttpError(404, "This file's source cannot be read, so there is no lesson for it");
    const rooms = (Array.isArray(request.rooms) ? request.rooms : []).slice(0, 60);
    const source = full.slice(0, LESSON_CHARS);
    // Keyed by the file's content: an edited file gets a new lesson, an untouched one is never paid for twice.
    const key = cacheKey(String(PROMPT_VERSION), config.model, request.path, source, JSON.stringify(rooms.map((r) => [r.id, r.lines])));
    const file = cachePath(deps.cacheRoot, world, "lesson", key);
    const cached = readCache<Lesson>(file);
    if (cached) return json(res, 200, { lesson: cached, cached: true });
    if (request.cachedOnly) return json(res, 200, { lesson: null, cached: false });
    const raw = await structured(config, "lesson", LESSON_SCHEMA, LESSON_INSTRUCTIONS, lessonInput({ ...request, rooms }, source));
    const made = cleanLesson(raw, rooms, source.split("\n").length);
    if (!made) throw new HttpError(502, "OpenAI wrote a lesson with no steps");
    writeCache(file, made);
    json(res, 200, { lesson: made, cached: false });
  };

  const changes = async (config: AiConfig, request: ChangeRequest, res: ServerResponse) => {
    const files = (Array.isArray(request.files) ? request.files : []).filter((f) => typeof f?.path === "string").slice(0, 400);
    if (files.length < 4) throw new HttpError(400, "Too few files to invent a change for");
    const input = changeInput({ ...request, files });
    const file = cachePath(deps.cacheRoot, String(request.world), "changes", cacheKey(String(PROMPT_VERSION), config.model, input));
    const cached = readCache<ChangeTask[]>(file);
    if (cached) return json(res, 200, { tasks: cached, cached: true });
    if (request.cachedOnly) return json(res, 200, { tasks: null, cached: false });
    const tasks = cleanChanges(await structured(config, "changes", CHANGE_SCHEMA, CHANGE_INSTRUCTIONS, input), new Set(files.map((f) => f.path)));
    if (tasks.length === 0) throw new HttpError(502, "OpenAI named no files of this project");
    writeCache(file, tasks);
    json(res, 200, { tasks, cached: false });
  };

  return async (req, res) => {
    const url = (req.url ?? "").split("?")[0];
    if (!url.startsWith("/api/ai/")) return false;
    const config = deps.config();
    try {
      if (url === "/api/ai/status") {
        const status: AiStatus = { enabled: config.key !== null, model: config.key ? config.model : null, used, cap: config.maxRequests };
        json(res, 200, status);
      } else if (!config.key) throw new HttpError(404, "AI is off: no OPENAI_API_KEY");
      else if (req.method !== "POST") throw new HttpError(405, "POST only");
      else if (url === "/api/ai/oracle") await oracle(config, (await readBody(req)) as OracleRequest, res);
      else if (url === "/api/ai/lesson") await lesson(config, (await readBody(req)) as LessonRequest, res);
      else if (url === "/api/ai/changes") await changes(config, (await readBody(req)) as ChangeRequest, res);
      else throw new HttpError(404, "No such AI route");
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof Error ? error.message : "The AI request failed";
      if (res.headersSent) res.end();
      else json(res, status, { error: message });
    }
    return true;
  };
}
