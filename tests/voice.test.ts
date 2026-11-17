import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, describe, expect, it } from "vitest";
import { AI_DEFAULTS, aiConfig, audioExtension, cachePath, createAi, SPEECH_CHARS, speechText } from "../server/ai";
import { GAME_GUIDE, oracleContext } from "../src/game/ai/context";
import { beakPosition, beakStep, faceMood } from "../src/game/voice/face";
import { listenHint, narration, parseSettings, sentences, speakable } from "../src/game/voice/text";
import { parseGraph } from "../src/graph/load";
import { buildModel } from "../src/graph/model";
import { codebaseGraph, knowledgeGraph } from "./fixtures";

const shop = buildModel(parseGraph(codebaseGraph, "shop").graph);
const CART = "file:app/services/cart.py";

describe("voice settings", () => {
  it("is off by default, whatever is saved", () => {
    expect(parseSettings(null)).toEqual({ voice: false, ai: true, theme: "city", miniature: false, timeOfDay: "afternoon" });
    expect(parseSettings("")).toEqual({ voice: false, ai: true, theme: "city", miniature: false, timeOfDay: "afternoon" });
    expect(parseSettings("not json")).toEqual({ voice: false, ai: true, theme: "city", miniature: false, timeOfDay: "afternoon" });
    expect(parseSettings('{"voice":"yes"}')).toEqual({ voice: false, ai: true, theme: "city", miniature: false, timeOfDay: "afternoon" });
    expect(parseSettings("null")).toEqual({ voice: false, ai: true, theme: "city", miniature: false, timeOfDay: "afternoon" });
  });

  it("is on only when saved as on", () => {
    expect(parseSettings('{"voice":true}')).toEqual({ voice: true, ai: true, theme: "city", miniature: false, timeOfDay: "afternoon" });
    expect(parseSettings('{"voice":false}')).toEqual({ voice: false, ai: true, theme: "city", miniature: false, timeOfDay: "afternoon" });
  });

  it("keeps AI on unless it was switched off", () => {
    expect(parseSettings('{"ai":false}')).toEqual({ voice: false, ai: false, theme: "city", miniature: false, timeOfDay: "afternoon" });
    expect(parseSettings('{"ai":"no","voice":true}')).toEqual({ voice: true, ai: true, theme: "city", miniature: false, timeOfDay: "afternoon" });
  });

  it("shows the sunny city unless the neon night was chosen", () => {
    expect(parseSettings('{"theme":"neon"}').theme).toBe("neon");
    expect(parseSettings('{"theme":"city"}').theme).toBe("city");
    expect(parseSettings('{"miniature":true}').miniature).toBe(true);
    expect(parseSettings('{"miniature":1}').miniature).toBe(false);
    expect(parseSettings('{"timeOfDay":"night"}').timeOfDay).toBe("night");
    expect(parseSettings('{"timeOfDay":"cycle"}').timeOfDay).toBe("cycle");
    expect(parseSettings('{"timeOfDay":"toString"}').timeOfDay).toBe("afternoon");
    expect(parseSettings('{"timeOfDay":7}').timeOfDay).toBe("afternoon");
    expect(parseSettings('{"theme":"sepia","voice":true}')).toEqual({ voice: true, ai: true, theme: "city", miniature: false, timeOfDay: "afternoon" });
  });

  it("has default models for listening and speaking, and lets the environment change them", () => {
    expect(aiConfig({}, null)).toMatchObject({ sttModel: AI_DEFAULTS.sttModel, ttsModel: AI_DEFAULTS.ttsModel, voice: AI_DEFAULTS.voice });
    expect(aiConfig({ UA_AI_VOICE: "cedar" }, "UA_AI_STT_MODEL=ears\nUA_AI_TTS_MODEL=mouth")).toMatchObject({ sttModel: "ears", ttsModel: "mouth", voice: "cedar" });
  });
});

describe("text for the ear", () => {
  it("says a file's name instead of its path, and drops marks for the eye", () => {
    expect(speakable("**Checkout** starts in `app/api/routes.py` and calls `Cart.total()`.")).toBe("Checkout starts in routes.py and calls Cart.total.");
    expect(speakable("- one\n- two\n\n# Title\nthree")).toBe("one two Title three");
    expect(speakable("See:\n```py\nprint(1)\n```\nDone.")).toBe("See: Done.");
  });

  it("names the folder of a file called like a hundred others", () => {
    expect(speakable("Open `web/app/audit/page.tsx`.")).toBe("Open audit page.tsx.");
  });

  it("leaves code that is not a path alone", () => {
    expect(speakable("It returns `a / b` and reads `MAX_ITEMS`.")).toBe("It returns a / b and reads MAX_ITEMS.");
  });

  it("turns the path line into a sentence", () => {
    expect(speakable("The request goes down.\nPATH: `app/api/routes.py` -> `app/services/cart.py` -> `app/db/models.py`")).toBe(
      "The request goes down. The path goes from routes.py, to cart.py, to models.py.",
    );
    // A path of one file is not a path.
    expect(speakable("Only one.\nPATH: `app/api/routes.py`")).toBe("Only one.");
  });

  it("joins a title and its text into one thing to say", () => {
    expect(narration("Entry point:", "Requests arrive in `app/api/routes.py`.")).toBe("Entry point. Requests arrive in routes.py.");
    expect(narration("", "Just text.")).toBe("Just text.");
  });

  it("cuts text into whole sentences no longer than the limit", () => {
    expect(sentences("One. Two! Three?")).toEqual(["One. Two! Three?"]);
    expect(sentences("First sentence here. Second sentence here.", 25)).toEqual(["First sentence here.", "Second sentence here."]);
    const long = sentences(`${"word ".repeat(100)}end.`, 60);
    expect(long.length).toBeGreaterThan(5);
    expect(long.every((piece) => piece.length <= 60)).toBe(true);
    expect(long.join(" ")).toBe(`${"word ".repeat(100)}end.`);
    expect(sentences("")).toEqual([]);
  });

  it("gives the transcription the names it may hear, within its limit", () => {
    const hint = listenHint(shop, CART);
    expect(hint).toContain("the software project shop");
    expect(hint).toContain("cart.py");
    expect(hint).toContain("Cart");
    expect(hint).toContain("Services");
    expect(listenHint(shop, null)).not.toContain("cart.py");
    expect(listenHint(buildModel(parseGraph(knowledgeGraph, "notes").graph), null).length).toBeLessThanOrEqual(500);
  });
});

describe("oracle and the game itself", () => {
  const focus = { selectedId: null, insideId: null, padId: null, districtId: null };

  it("is told how the game works, so it can answer about it", () => {
    const context = oracleContext(shop, focus, "how do I get on a roof?");
    expect(context.system).toContain("# The game");
    expect(context.system).toContain(GAME_GUIDE);
    expect(context.system).toContain("The player may also ask about the game itself");
    expect(GAME_GUIDE).toContain("R goes up to the roof of the building you stand next to");
    expect(GAME_GUIDE).toContain("hold X to ask aloud");
  });

  it("asks for a short answer only when the question was spoken", () => {
    expect(oracleContext(shop, focus, "what is this?").system).not.toContain("read aloud: at most");
    expect(oracleContext(shop, focus, "what is this?", true).system).toContain("read aloud: at most 70 words");
  });
});

describe("voice on the server", () => {
  const cacheRoot = mkdtempSync(join(tmpdir(), "ua-voice-"));
  afterAll(() => rmSync(cacheRoot, { recursive: true, force: true }));

  it("knows the recordings the transcription takes", () => {
    expect(audioExtension("audio/webm;codecs=opus")).toBe("webm");
    expect(audioExtension("audio/mp4")).toBe("mp4");
    expect(audioExtension("Audio/OGG; codecs=opus")).toBe("ogg");
    expect(audioExtension("application/json")).toBeNull();
    expect(audioExtension(undefined)).toBeNull();
  });

  it("makes text one line, no longer than a request takes", () => {
    expect(speechText("  a\n\n b\t c ")).toBe("a b c");
    expect(speechText("x".repeat(SPEECH_CHARS + 50))).toHaveLength(SPEECH_CHARS);
    expect(speechText(42)).toBe("");
  });

  it("keeps speech next to the other cached answers, as MP3", () => {
    expect(cachePath("/c", "shop", "speech", "abc", "mp3")).toBe(join("/c", "shop", "speech-abc.mp3"));
    expect(cachePath("/c", "shop", "lesson", "abc")).toBe(join("/c", "shop", "lesson-abc.json"));
  });

  interface Sent {
    url: string;
    headers: Record<string, string>;
    body: unknown;
  }

  const server = (env: Record<string, string>, answer: (sent: Sent) => Response) => {
    const sent: Sent[] = [];
    const handle = createAi({
      config: () => aiConfig(env, null),
      cacheRoot,
      source: () => null,
      fetch: ((url: string, init: RequestInit) => {
        const call = { url, headers: init.headers as Record<string, string>, body: init.body };
        sent.push(call);
        return Promise.resolve(answer(call));
      }) as typeof fetch,
    });
    const post = (url: string, body: Buffer | string, contentType: string) =>
      new Promise<{ status: number; headers: Record<string, string>; body: Buffer }>((done) => {
        const req = Object.assign(Readable.from([Buffer.from(body)]), { url, method: "POST", headers: { "content-type": contentType } });
        const chunks: Buffer[] = [];
        const headers: Record<string, string> = {};
        const res = {
          statusCode: 200,
          headersSent: false,
          setHeader: (name: string, value: string) => (headers[name.toLowerCase()] = value),
          write: (chunk: Uint8Array | string) => {
            res.headersSent = true;
            chunks.push(Buffer.from(chunk));
          },
          end: (chunk?: Uint8Array | string) => {
            if (chunk) chunks.push(Buffer.from(chunk));
            done({ status: res.statusCode, headers, body: Buffer.concat(chunks) });
          },
        };
        void handle(req as never, res as never);
      });
    const status = () =>
      new Promise<{ used: number }>((done) => {
        const res = { statusCode: 200, headersSent: false, setHeader() {}, end: (body: string) => done(JSON.parse(body) as { used: number }) };
        void handle({ url: "/api/ai/status", method: "GET" } as never, res as never);
      });
    return { sent, post, status };
  };

  const KEY = { OPENAI_API_KEY: "sk-test" };
  const speech = () => new Response(new Blob([new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])]).stream());

  it("writes a recording down: the sound, the model and the hint go to OpenAI", async () => {
    const { sent, post, status } = server(KEY, () => Response.json({ text: " What does cart.py do? " }));
    const reply = await post("/api/ai/transcribe?hint=Names%3A%20cart.py", Buffer.alloc(900, 7), "audio/webm;codecs=opus");
    expect(reply.status).toBe(200);
    expect(JSON.parse(reply.body.toString())).toEqual({ text: "What does cart.py do?" });
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect(sent[0].headers.Authorization).toBe("Bearer sk-test");
    const form = sent[0].body as FormData;
    expect(form.get("model")).toBe(AI_DEFAULTS.sttModel);
    expect(form.get("prompt")).toBe("Names: cart.py");
    const file = form.get("file") as File;
    expect(file.name).toBe("question.webm");
    expect(file.size).toBe(900);
    expect(file.type).toBe("audio/webm");
    expect((await status()).used).toBe(1);
  });

  it("refuses a recording that is empty or of a kind it cannot read, without asking OpenAI", async () => {
    const { sent, post } = server(KEY, () => Response.json({ text: "never" }));
    expect((await post("/api/ai/transcribe", Buffer.alloc(10), "audio/webm")).status).toBe(400);
    expect((await post("/api/ai/transcribe", Buffer.alloc(900), "text/plain")).status).toBe(415);
    expect(sent).toHaveLength(0);
  });

  it("speaks: the text, the model and the voice go to OpenAI, and the sound comes back", async () => {
    const { sent, post } = server({ ...KEY, UA_AI_VOICE: "cedar" }, speech);
    const reply = await post("/api/ai/speak", JSON.stringify({ world: "shop", text: "Hello\nthere." }), "application/json");
    expect(reply.status).toBe(200);
    expect(reply.headers["content-type"]).toBe("audio/mpeg");
    expect([...reply.body]).toEqual([1, 2, 3, 4, 5]);
    expect(sent[0].url).toBe("https://api.openai.com/v1/audio/speech");
    expect(JSON.parse(sent[0].body as string)).toMatchObject({ model: AI_DEFAULTS.ttsModel, voice: "cedar", input: "Hello there.", response_format: "mp3" });
    // Nothing is kept unless asked.
    expect(existsSync(join(cacheRoot, "shop"))).toBe(false);
  });

  it("keeps speech that will be asked for again, and pays for it once", async () => {
    const { sent, post, status } = server(KEY, speech);
    const body = JSON.stringify({ world: "shop", text: "Step one. The entry point.", keep: true });
    const first = await post("/api/ai/speak", body, "application/json");
    expect(first.headers["x-ua-cached"]).toBe("0");
    expect(readdirSync(join(cacheRoot, "shop")).filter((name) => /^speech-[0-9a-f]{24}\.mp3$/.test(name))).toHaveLength(1);
    const second = await post("/api/ai/speak", body, "application/json");
    expect(second.headers["x-ua-cached"]).toBe("1");
    expect([...second.body]).toEqual([1, 2, 3, 4, 5]);
    expect(sent).toHaveLength(1);
    expect((await status()).used).toBe(1);
    // Another voice is another sound.
    const other = server({ ...KEY, UA_AI_VOICE: "cedar" }, speech);
    expect((await other.post("/api/ai/speak", body, "application/json")).headers["x-ua-cached"]).toBe("0");
  });

  it("says what went wrong instead of sending sound", async () => {
    const { post } = server(KEY, () => Response.json({ error: { message: "model retired" } }, { status: 404 }));
    const failed = await post("/api/ai/speak", JSON.stringify({ world: "shop", text: "Hello." }), "application/json");
    expect(failed.status).toBe(502);
    expect(JSON.parse(failed.body.toString()).error).toBe("OpenAI: model retired");
    expect((await post("/api/ai/speak", JSON.stringify({ world: "shop", text: "  " }), "application/json")).status).toBe(400);
  });

  it("stops at the request cap, and does nothing without a key", async () => {
    const capped = server({ ...KEY, UA_AI_MAX_REQUESTS: "1" }, speech);
    const say = (text: string) => capped.post("/api/ai/speak", JSON.stringify({ world: "shop", text }), "application/json");
    expect((await say("One.")).status).toBe(200);
    expect((await say("Two.")).status).toBe(429);
    const off = server({}, speech);
    expect((await off.post("/api/ai/speak", JSON.stringify({ world: "shop", text: "Hello." }), "application/json")).status).toBe(404);
    expect((await off.post("/api/ai/transcribe", Buffer.alloc(900), "audio/webm")).status).toBe(404);
    expect(off.sent).toHaveLength(0);
  });
});

describe("the oracle's face", () => {
  const quiet = { phase: "idle", speaking: false, busy: false } as const;

  it("picks a mood for each row of the table", () => {
    expect(faceMood(quiet)).toBe("idle");
    expect(faceMood({ ...quiet, phase: "starting" })).toBe("listening");
    expect(faceMood({ ...quiet, phase: "recording" })).toBe("listening");
    expect(faceMood({ ...quiet, phase: "transcribing" })).toBe("thinking");
    expect(faceMood({ ...quiet, busy: true })).toBe("thinking");
    expect(faceMood({ ...quiet, speaking: true })).toBe("speaking");
  });

  it("puts listening before speaking before thinking", () => {
    expect(faceMood({ phase: "recording", speaking: true, busy: true })).toBe("listening");
    expect(faceMood({ phase: "starting", speaking: false, busy: true })).toBe("listening");
    expect(faceMood({ phase: "idle", speaking: true, busy: true })).toBe("speaking");
    expect(faceMood({ phase: "transcribing", speaking: true, busy: false })).toBe("speaking");
  });

  it("opens the beak faster than it closes it, within 0 and 1", () => {
    const up = beakStep(1, 0, 33);
    const down = 1 - beakStep(0, 1, 33);
    expect(up).toBeGreaterThan(0.4);
    expect(up).toBeGreaterThan(down);
    expect(beakStep(0.5, 0.5, 16)).toBeCloseTo(0.5);
    let opening = 0;
    for (let i = 0; i < 200; i++) opening = beakStep(i % 2 ? 5 : -5, opening, 16);
    expect(opening).toBeGreaterThanOrEqual(0);
    expect(opening).toBeLessThanOrEqual(1);
    expect(beakStep(NaN, NaN, NaN)).toBe(0);
    expect(beakStep(1, 0, 0)).toBe(0);
  });

  it("draws the beak in four positions", () => {
    expect([0, 0.1, 0.4, 0.6, 0.9, 1, 2].map(beakPosition)).toEqual([0, 0, 1 / 3, 2 / 3, 1, 1, 1]);
  });
});
