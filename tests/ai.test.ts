import { describe, expect, it } from "vitest";
import {
  AI_DEFAULTS,
  aiConfig,
  cacheKey,
  cachePath,
  cleanChanges,
  cleanLesson,
  createAi,
  lessonInput,
  outputText,
  parseEnvFile,
  sseDeltas,
} from "../server/ai";
import { parseAnswer, resolveRef } from "../src/game/ai/answer";
import { changeRequest, lessonRequest, oracleContext, questionTerms, relatedBuildings } from "../src/game/ai/context";
import type { LessonRoom } from "../src/game/ai/types";
import { usesGraph } from "../src/game/missions";
import { changeMissions } from "../src/game/missions/change";
import { changeReveal, changeToggle, cleanAnswer, marksOf, SCORE, startPlay, type ChangePlay } from "../src/game/missions/play";
import { isAiScore, parseSave } from "../src/game/progress";
import { parseGraph } from "../src/graph/load";
import { buildModel } from "../src/graph/model";
import { codebaseGraph, knowledgeGraph, tinyGraph } from "./fixtures";

const shop = buildModel(parseGraph(codebaseGraph, "shop").graph);
const ROUTES = "file:app/api/routes.py";
const CART = "file:app/services/cart.py";
const MODELS = "file:app/db/models.py";
const PRICING = "file:app/services/pricing.py";

describe("AI settings", () => {
  it("reads an env file: quotes, export, comments", () => {
    expect(parseEnvFile('# a comment\nOPENAI_API_KEY="sk-1"\nexport UA_AI_MODEL=big # why\n\nbroken line\nEMPTY=')).toEqual({
      OPENAI_API_KEY: "sk-1",
      UA_AI_MODEL: "big",
      EMPTY: "",
    });
  });

  it("is off without a key and uses the cheap model by default", () => {
    expect(aiConfig({}, null)).toEqual({
      key: null,
      model: AI_DEFAULTS.model,
      effort: AI_DEFAULTS.effort,
      maxRequests: AI_DEFAULTS.maxRequests,
      sttModel: AI_DEFAULTS.sttModel,
      ttsModel: AI_DEFAULTS.ttsModel,
      voice: AI_DEFAULTS.voice,
    });
    expect(aiConfig({}, "OPENAI_API_KEY=sk-file").key).toBe("sk-file");
  });

  it("lets the environment win over the file, and override the model and the cap", () => {
    const config = aiConfig({ OPENAI_API_KEY: "sk-env", UA_AI_MODEL: "other", UA_AI_MAX_REQUESTS: "7" }, "OPENAI_API_KEY=sk-file\nUA_AI_EFFORT=none");
    expect(config).toMatchObject({ key: "sk-env", model: "other", effort: "none", maxRequests: 7 });
    expect(aiConfig({ UA_AI_MAX_REQUESTS: "nope" }, null).maxRequests).toBe(AI_DEFAULTS.maxRequests);
  });
});

describe("AI cache", () => {
  it("gives the same key for the same parts and another when any part changes", () => {
    const key = cacheKey("1", "model", "a.py", "print(1)");
    expect(key).toBe(cacheKey("1", "model", "a.py", "print(1)"));
    expect(key).toMatch(/^[0-9a-f]{24}$/);
    expect(cacheKey("1", "model", "a.py", "print(2)")).not.toBe(key);
    expect(cacheKey("2", "model", "a.py", "print(1)")).not.toBe(key);
    // Parts are not simply glued together.
    expect(cacheKey("ab", "c")).not.toBe(cacheKey("a", "bc"));
  });

  it("keeps a world's files inside the cache folder", () => {
    expect(cachePath("/c", "shop", "lesson", "abc")).toBe("/c/shop/lesson-abc.json");
    expect(cachePath("/c", "../../etc", "lesson", "abc")).toBe("/c/____etc/lesson-abc.json");
    expect(cachePath("/c", "..", "lesson", "abc")).toBe("/c/_/lesson-abc.json");
    expect(cachePath("/c", "my world/x", "changes", "k")).toBe("/c/my_world_x/changes-k.json");
  });
});

describe("OpenAI replies", () => {
  it("reads text pieces from an event stream and keeps an unfinished line", () => {
    const delta = (text: string) => `event: response.output_text.delta\ndata: ${JSON.stringify({ type: "response.output_text.delta", delta: text })}\n\n`;
    const whole = delta("Hel") + delta("lo");
    const first = sseDeltas(whole.slice(0, whole.length - 20));
    expect(first.deltas).toEqual(["Hel"]);
    const second = sseDeltas(first.rest + whole.slice(whole.length - 20));
    expect(second.deltas).toEqual(["lo"]);
    expect(second.error).toBeNull();
    expect(sseDeltas('data: {"type":"error","message":"too busy"}\n').error).toBe("too busy");
    expect(sseDeltas("data: [DONE]\n").deltas).toEqual([]);
  });

  it("reads the text of a finished response", () => {
    expect(outputText({ output: [{ type: "reasoning" }, { content: [{ type: "output_text", text: "a" }, { type: "output_text", text: "b" }] }] })).toBe("ab");
    expect(outputText(null)).toBe("");
  });

  const rooms: LessonRoom[] = [
    { id: "f:one", name: "one", type: "function", lines: [3, 9], summary: "" },
    { id: "f:two", name: "two", type: "function", lines: null, summary: "" },
  ];
  const question = { question: "Q?", options: ["a", "b", "c", "d"], answer: 2, why: "because" };

  it("cleans a lesson: rooms by key, lines inside the file, bad questions out", () => {
    const lesson = cleanLesson(
      {
        steps: [
          { title: "Start", text: "It starts.", room: "r1", fromLine: 4, toLine: 6 },
          { title: "Unknown room", text: "Text.", room: "r9", fromLine: 8, toLine: 400 },
          { title: "No lines", text: "Text.", room: "r1", fromLine: 0, toLine: 0 },
          { title: "", text: "dropped" },
          { title: "Lines out of the file", text: "Text.", room: "r2", fromLine: 90, toLine: 95 },
        ],
        questions: [question, { ...question, options: ["a", "b", "c"] }, { ...question, answer: 4 }, { ...question, options: ["a", "a", "c", "d"] }],
      },
      rooms,
      20,
    )!;
    expect(lesson.steps).toEqual([
      { title: "Start", text: "It starts.", roomId: "f:one", lines: [4, 6] },
      { title: "Unknown room", text: "Text.", roomId: null, lines: [8, 20] },
      { title: "No lines", text: "Text.", roomId: "f:one", lines: [3, 9] },
      { title: "Lines out of the file", text: "Text.", roomId: "f:two", lines: null },
    ]);
    expect(lesson.questions).toEqual([question]);
    expect(cleanLesson({ steps: [] }, rooms, 20)).toBeNull();
    expect(cleanLesson("nonsense", rooms, 20)).toBeNull();
  });

  it("numbers the lines of the source it sends for a lesson", () => {
    const input = lessonInput({ world: "w", path: "a.py", name: "a.py", summary: "Does a.", rooms, uses: ["b.py"], usedBy: [] }, "x = 1\ny = 2");
    expect(input).toContain("1| x = 1\n2| y = 2");
    expect(input).toContain("r1 function one lines 3-9");
    expect(input).toContain("It uses: b.py");
    expect(input).not.toContain("It is used by");
  });

  it("keeps only changes that name at least two files of the project", () => {
    const paths = new Set(["a.py", "b.py", "c.py"]);
    const tasks = cleanChanges(
      {
        tasks: [
          { task: "Add a field", files: [{ path: "a.py", why: "model" }, { path: "b.py", why: "view" }, { path: "ghost.py", why: "?" }, { path: "a.py", why: "again" }] },
          { task: "One file only", files: [{ path: "c.py", why: "x" }, { path: "nope.py", why: "y" }] },
          { task: "", files: [{ path: "a.py", why: "" }, { path: "b.py", why: "" }] },
        ],
      },
      paths,
    );
    expect(tasks).toEqual([{ task: "Add a field", files: [{ path: "a.py", why: "model" }, { path: "b.py", why: "view" }] }]);
    expect(cleanChanges({}, paths)).toEqual([]);
  });
});

describe("AI routes", () => {
  const reply = (url: string, config = aiConfig({}, null)) =>
    new Promise<{ handled: boolean; status: number; body: string }>((done) => {
      const handle = createAi({ config: () => config, cacheRoot: "/nowhere", source: () => null, fetch: () => Promise.reject(new Error("no network in tests")) });
      const res = { statusCode: 200, headersSent: false, setHeader() {}, end: (body = "") => done({ handled: true, status: res.statusCode, body }) };
      void handle({ url, method: "GET" } as never, res as never).then((handled) => {
        if (!handled) done({ handled: false, status: 0, body: "" });
      });
    });

  it("leaves other URLs alone", async () => {
    expect((await reply("/api/worlds")).handled).toBe(false);
  });

  it("says AI is off without a key, and never sends the key", async () => {
    expect(JSON.parse((await reply("/api/ai/status")).body)).toEqual({ enabled: false, model: null, used: 0, cap: AI_DEFAULTS.maxRequests, voice: null });
    expect((await reply("/api/ai/oracle")).status).toBe(404);
    const on = await reply("/api/ai/status", aiConfig({ OPENAI_API_KEY: "sk-secret" }, null));
    expect(JSON.parse(on.body)).toEqual({
      enabled: true,
      model: AI_DEFAULTS.model,
      used: 0,
      cap: AI_DEFAULTS.maxRequests,
      voice: { listen: AI_DEFAULTS.sttModel, speak: AI_DEFAULTS.ttsModel, name: AI_DEFAULTS.voice },
    });
    expect(on.body).not.toContain("sk-secret");
  });
});

describe("oracle context", () => {
  it("picks the words of a question worth searching for", () => {
    expect(questionTerms("What does the cart.py file use for pricing?")).toEqual(["cart.py", "cart", "pricing"]);
    expect(questionTerms("How? Why?")).toEqual([]);
  });

  it("finds the buildings a question is about", () => {
    expect(relatedBuildings(shop, "how is the cart total priced?").map((b) => b.id)).toContain(CART);
    expect(relatedBuildings(shop, "zzzz qqqq")).toEqual([]);
  });

  it("describes the project, the building in front of the player and its links", () => {
    const context = oracleContext(shop, { selectedId: CART, insideId: null, padId: null, districtId: "layer:services" }, "what uses pricing?");
    expect(context.system).toContain('the software project "shop"');
    expect(context.system).toContain("- API (1 files): HTTP");
    expect(context.system).toContain("The player is in the district Services.");
    expect(context.system).toContain("They are inspecting `app/services/cart.py`.");
    expect(context.system).toContain("It uses: `app/db/models.py` (imports)");
    expect(context.system).toMatch(/It is used by: .*`app\/api\/routes\.py`/);
    expect(context.system).toContain("- Cart (class, lines 5-200)");
    expect(context.system).toContain("# Files the question may be about\n- `app/services/pricing.py`");
    // The inspected file first, then what the question is about.
    expect(context.files).toEqual(["app/services/cart.py", "app/services/pricing.py"]);
  });

  it("says where the player stands indoors", () => {
    const context = oracleContext(shop, { selectedId: null, insideId: CART, padId: "class:app/services/cart.py:Cart", districtId: null }, "what is this?");
    expect(context.system).toContain("They are inside the building of `app/services/cart.py`.");
    expect(context.system).toContain("(the player is standing on this one)");
  });

  it("works with nothing inspected and on graphs without files", () => {
    const context = oracleContext(shop, { selectedId: null, insideId: null, padId: null, districtId: null }, "hello there");
    expect(context.system).not.toContain("# The building in front of the player");
    expect(context.files).toEqual([]);
    for (const raw of [knowledgeGraph, tinyGraph]) {
      const model = buildModel(parseGraph(raw, "w").graph);
      const first = [...model.buildings.keys()][0];
      const made = oracleContext(model, { selectedId: first, insideId: null, padId: null, districtId: null }, "what is this about?");
      expect(made.system).toContain("# Project");
      expect(made.files.length).toBeLessThanOrEqual(3);
    }
  });

  it("outlines a file for its lesson, rooms in line order", () => {
    const request = lessonRequest("shop", shop, shop.buildings.get(CART)!)!;
    expect(request.path).toBe("app/services/cart.py");
    expect(request.rooms.map((room) => room.name)).toEqual(["Cart", "Cart.total"]);
    expect(request.uses).toEqual(["app/db/models.py"]);
    expect(request.usedBy.sort()).toEqual(["app/api/routes.py", "app/services/pricing.py"]);
    const wiki = buildModel(parseGraph(knowledgeGraph, "wiki").graph);
    expect(lessonRequest("wiki", wiki, [...wiki.buildings.values()].find((b) => !b.node.filePath)!)).toBeNull();
  });

  it("lists the files changes are invented from: no docs, sorted by path, the same every time", () => {
    const request = changeRequest("shop", shop);
    const paths = request.files.map((file) => file.path);
    expect(paths).toEqual([...paths].sort());
    expect(paths).toContain("app/services/cart.py");
    expect(paths).not.toContain("README.md");
    expect(request.files.find((file) => file.path === "app/api/routes.py")?.district).toBe("API");
    expect(changeRequest("shop", shop)).toEqual(request);
  });
});

describe("oracle answers", () => {
  it("resolves paths, ends of paths, labels and names only one building has", () => {
    expect(resolveRef(shop, "app/services/cart.py")).toBe(CART);
    expect(resolveRef(shop, "./app/services/cart.py:12-40")).toBe(CART);
    expect(resolveRef(shop, "services/cart.py")).toBe(CART);
    expect(resolveRef(shop, "cart.py")).toBe(CART);
    expect(resolveRef(shop, "checkout()")).toBe(ROUTES);
    expect(resolveRef(shop, "Cart.total")).toBe(CART);
    expect(resolveRef(shop, "nothing.py")).toBeNull();
    expect(resolveRef(shop, "")).toBeNull();
  });

  it("turns file names into links and keeps other code as code", () => {
    const { parts, path } = parseAnswer(shop, "**Checkout** starts in `app/api/routes.py` and calls `Cart.total`, with `tax=0`.");
    expect(parts).toEqual([
      { text: "Checkout starts in " },
      { text: "app/api/routes.py", buildingId: ROUTES },
      { text: " and calls " },
      { text: "Cart.total", buildingId: CART },
      { text: ", with " },
      { text: "tax=0", code: true },
      { text: "." },
    ]);
    expect(path).toEqual([]);
  });

  it("takes a path line off the end and resolves its files in order", () => {
    const answer = "The request goes down.\n\nPATH: `app/api/routes.py` -> `app/services/cart.py` → app/db/models.py -> `ghost.py`";
    const { parts, path } = parseAnswer(shop, answer);
    expect(path).toEqual([ROUTES, CART, MODELS]);
    expect(parts).toEqual([{ text: "The request goes down." }]);
    // One file is not a path.
    expect(parseAnswer(shop, "Text.\nPATH: `app/api/routes.py`").path).toEqual([]);
  });

  it("hides a path line that is still streaming in", () => {
    expect(parseAnswer(shop, "Text so far.\nPAT").parts).toEqual([{ text: "Text so far." }]);
    expect(parseAnswer(shop, "Text so far.\nPATH: `app/api/rou").parts).toEqual([{ text: "Text so far." }]);
    expect(parseAnswer(shop, "Paths matter.").parts).toEqual([{ text: "Paths matter." }]);
  });
});

describe("change missions", () => {
  const graph = usesGraph(shop);
  const tasks = [
    {
      task: "Show the discount on the checkout page",
      files: [
        { path: "app/api/routes.py", why: "returns the discount" },
        { path: "app/services/cart.py", why: "computes it" },
        { path: "not/in/graph.py", why: "?" },
      ],
    },
    { task: "Only one real file", files: [{ path: "app/db/models.py", why: "x" }, { path: "ghost.py", why: "y" }] },
  ];
  const [mission] = changeMissions(shop, graph, tasks);

  it("maps the files to buildings, drops tasks with too few, and finds what is near", () => {
    expect(changeMissions(shop, graph, tasks)).toHaveLength(1);
    expect(mission.id).toMatch(/^change:/);
    expect(isAiScore(mission.id)).toBe(true);
    expect(mission.touch).toEqual([ROUTES, CART].sort());
    expect(mission.why[CART]).toBe("computes it");
    // Linked to a touched file by a "uses" link, either way; the README only documents.
    expect(mission.near).toEqual([MODELS, PRICING].sort());
    expect(shop.districts.map((d) => d.id)).toContain(mission.districtId);
    expect(changeMissions(shop, graph, [...tasks, tasks[0]])).toHaveLength(1);
  });

  it("scores hits, forgives near files and charges wrong tags", () => {
    let play = startPlay(mission) as ChangePlay;
    expect(play.kind).toBe("change");
    for (const id of [CART, MODELS, "document:README.md"]) play = changeToggle(play, id);
    expect(marksOf(mission, play).get(CART)).toBe("tagged");
    const done = changeReveal(mission, play);
    expect(done.result).toEqual({ hits: [CART], missed: [ROUTES], wrong: ["document:README.md"], near: [MODELS] });
    expect(done.earned).toBe(SCORE.touch - SCORE.wrongTag);
    expect(cleanAnswer(play, done)).toBe(false);
    const marks = marksOf(mission, done);
    expect([marks.get(CART), marks.get(ROUTES), marks.get(MODELS), marks.get("document:README.md")]).toEqual(["found", "skipped", "option", "wrong"]);
    expect(changeReveal(mission, done)).toBe(done);
    expect(changeToggle(done, PRICING)).toBe(done);
  });

  it("gives the bonus for every file and nothing wrong, near tags allowed", () => {
    let play = startPlay(mission) as ChangePlay;
    for (const id of [CART, ROUTES, PRICING]) play = changeToggle(play, id);
    play = changeToggle(changeToggle(play, MODELS), MODELS);
    const done = changeReveal(mission, play);
    expect(done.earned).toBe(2 * SCORE.touch + SCORE.perfect);
    expect(cleanAnswer(play, done)).toBe(true);
  });

  it("keeps AI scores in a save that does not know their missions yet", () => {
    const text = JSON.stringify({ version: 2, seen: [], understood: [], read: [], missions: { "change:abc": 120, "lesson:x:0": 100, "flow:gone": 50 } });
    const known = { nodes: new Set<string>(), buildings: new Set<string>(), missions: new Set<string>() };
    expect(parseSave(text, "w", known).missions).toEqual({ "change:abc": 120, "lesson:x:0": 100 });
  });
});
