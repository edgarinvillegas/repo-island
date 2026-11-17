// AI state: whether it is on, the oracle's conversation, the lesson being
// played and the change missions. All of it stays empty when the dev server
// has no OpenAI key, and nothing is sent before the player has read the notice.
import { create } from "zustand";
import { changeMissions } from "../missions/change";
import { usesGraph } from "../missions/types";
import { readSettings, writeSettings } from "../settings";
import { useGame } from "../store";
import { parseAnswer } from "./answer";
import { changeRequest, lessonRequest, oracleContext } from "./context";
import type { AiStatus, ChangeTask, Lesson, OracleMessage, OracleRequest } from "./types";

export interface OracleTurn {
  role: "user" | "assistant";
  text: string;
}

/** The question of a lesson being asked, and what was picked (null: not yet). */
export interface LessonQuiz {
  index: number;
  picked: number | null;
}

export interface LessonState {
  buildingId: string;
  status: "loading" | "ready" | "error";
  lesson: Lesson | null;
  error: string | null;
  step: number;
  /** Set once the steps are over and the questions are asked (Missions mode). */
  quiz: LessonQuiz | null;
}

export type ChangesState = "idle" | "loading" | "ready" | "error";

interface AiState {
  /** Null until the server has answered; `enabled` false when it has no key, or when AI is switched off in the settings. */
  status: AiStatus | null;
  /** The dev server has a key: AI can be switched on. */
  available: boolean;
  /** AI is switched off in the settings, whatever the server has. Saved in the browser. */
  off: boolean;
  /** The settings' AI switch. Off: nothing of the AI is on screen and nothing is sent. */
  setOff(off: boolean): void;
  /** The player has read that source code is sent to OpenAI. */
  consent: boolean;
  /** What to do once the notice is accepted; set while the notice is up. */
  pending: (() => void) | null;
  oracleOpen: boolean;
  /** The oracle was opened by a spoken question: it must not take the keyboard from the game. */
  handsFree: boolean;
  turns: OracleTurn[];
  busy: boolean;
  error: string | null;
  lesson: LessonState | null;
  changes: ChangesState;
  changesError: string | null;

  fetchStatus(): Promise<void>;
  acceptNotice(): void;
  declineNotice(): void;
  openOracle(): void;
  closeOracle(): void;
  /** Runs an action that sends data to OpenAI: at once if the notice was accepted, else after it. */
  withNotice(action: () => void): void;
  /**
   * Sends a question with what the player is looking at; the answer streams in.
   * A spoken question gets an answer written for the ear, and leaves the keyboard to the game.
   */
  ask(question: string, spoken?: boolean): void;
  clearOracle(): void;
  /** Goes inside a building and plays "how it works" on its diagram. */
  startLesson(buildingId: string): void;
  lessonMove(delta: 1 | -1): void;
  lessonAnswer(option: number): void;
  endLesson(): void;
  /** Fetches the change missions: from the cache only, or made now. */
  loadChanges(cachedOnly: boolean): void;
}

const NOTICE_KEY = "ua-game:ai-notice";

function noticeSeen(): boolean {
  try {
    return globalThis.localStorage?.getItem(NOTICE_KEY) === "1";
  } catch {
    return false;
  }
}

async function post(url: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(detail?.error ?? "The AI request failed");
  }
  return response;
}

const message = (error: unknown): string => (error instanceof Error ? error.message : "The AI request failed");

let talking: AbortController | null = null;

/** The id a lesson question's score is saved under. */
export const lessonScoreId = (buildingId: string, index: number): string => `lesson:${buildingId}:${index}`;

/** The id of the pad a lesson's current step is about, for the interior to light. */
export const lessonRoomOf = (lesson: LessonState | null): string | null =>
  lesson?.status === "ready" && !lesson.quiz ? (lesson.lesson?.steps[lesson.step]?.roomId ?? null) : null;

export const useAi = create<AiState>((set, get) => {
  /** Runs an action that sends data to OpenAI: at once if the notice was accepted, else after it. */
  const guarded = (action: () => void) => {
    if (!get().status?.enabled) return;
    if (get().consent) action();
    else {
      if (typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock();
      set({ pending: action });
    }
  };

  const setLastTurn = (text: string) => {
    const turns = get().turns.slice();
    turns[turns.length - 1] = { role: "assistant", text };
    set({ turns });
  };

  return {
    status: null,
    available: false,
    off: !readSettings().ai,
    consent: noticeSeen(),
    pending: null,
    oracleOpen: false,
    handsFree: false,
    turns: [],
    busy: false,
    error: null,
    lesson: null,
    changes: "idle",
    changesError: null,

    async fetchStatus() {
      try {
        const response = await fetch("/api/ai/status");
        const status = response.ok ? ((await response.json()) as AiStatus) : null;
        const first = get().status === null;
        const available = status?.enabled ?? false;
        const on = available && !get().off;
        set({ available, status: status ? { ...status, enabled: on } : { enabled: false, model: null, used: 0, cap: 0, voice: null } });
        // The world may have opened before the server said AI is on: its cached change missions are fetched now.
        if (first && on) get().loadChanges(true);
      } catch {
        set({ available: false, status: { enabled: false, model: null, used: 0, cap: 0, voice: null } });
      }
    },

    setOff(off) {
      if (off === get().off) return;
      writeSettings({ ai: !off });
      const status = get().status;
      if (off) {
        // Everything of the AI goes away at once, as if the server had no key.
        talking?.abort();
        useGame.getState().showPath([]);
        useGame.getState().setChangeMissions([]);
        set({
          off,
          status: status && { ...status, enabled: false },
          oracleOpen: false,
          handsFree: false,
          turns: [],
          busy: false,
          error: null,
          lesson: null,
          pending: null,
          changes: "idle",
          changesError: null,
        });
      } else {
        set({ off, status: status && { ...status, enabled: get().available } });
        // Change missions made before come back from the cache.
        if (get().available) get().loadChanges(true);
      }
    },

    acceptNotice() {
      const action = get().pending;
      try {
        globalThis.localStorage?.setItem(NOTICE_KEY, "1");
      } catch {
        /* storage blocked: the notice comes back next session */
      }
      set({ consent: true, pending: null });
      action?.();
    },

    declineNotice() {
      set({ pending: null });
    },

    openOracle() {
      if (!get().status?.enabled || !useGame.getState().world) return;
      if (typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock();
      set({ oracleOpen: true, handsFree: false });
    },

    withNotice: guarded,

    closeOracle() {
      if (get().oracleOpen) set({ oracleOpen: false });
    },

    clearOracle() {
      talking?.abort();
      useGame.getState().showPath([]);
      set({ turns: [], busy: false, error: null });
    },

    ask(question, spoken = false) {
      const text = question.trim();
      if (!text || get().busy) return;
      guarded(() => {
        const game = useGame.getState();
        const world = game.world;
        if (!world) return;
        const context = oracleContext(
          world.model,
          { selectedId: game.selectedId, insideId: game.interior?.buildingId ?? null, padId: game.padId, districtId: game.districtId },
          text,
          spoken,
        );
        const history: OracleMessage[] = get().turns.map((turn) => ({ role: turn.role, content: turn.text }));
        const request: OracleRequest = {
          world: world.name,
          system: context.system,
          messages: [...history, { role: "user", content: text }],
          files: world.hasSource ? context.files : [],
        };
        set({ turns: [...get().turns, { role: "user", text }, { role: "assistant", text: "" }], busy: true, error: null, oracleOpen: true, handsFree: get().oracleOpen ? get().handsFree : spoken });
        talking?.abort();
        const controller = (talking = new AbortController());
        void (async () => {
          let answer = "";
          try {
            const response = await post("/api/ai/oracle", request, controller.signal);
            const reader = response.body!.getReader();
            const decoder = new TextDecoder();
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              answer += decoder.decode(value, { stream: true });
              if (talking === controller) setLastTurn(answer);
            }
            if (talking !== controller) return;
            // A path in the answer is lit as soon as the answer is whole.
            const path = useGame.getState().world === world ? parseAnswer(world.model, answer).path : [];
            if (path.length > 0) useGame.getState().showPath(path);
            set({ busy: false });
          } catch (error) {
            if (controller.signal.aborted || talking !== controller) return;
            // A question that got no answer is taken back, so it can be asked again.
            set({ turns: answer ? get().turns : get().turns.slice(0, -2), busy: false, error: message(error) });
          }
          void get().fetchStatus();
        })();
      });
    },

    startLesson(buildingId) {
      const world = useGame.getState().world;
      const building = world?.model.buildings.get(buildingId);
      if (!world || !building || !get().status?.enabled) return;
      const request = lessonRequest(world.name, world.model, building);
      if (!request || !world.hasSource) {
        set({
          lesson: {
            buildingId,
            status: "error",
            lesson: null,
            error: "A lesson is made from a file's source code, and this building has none to read.",
            step: 0,
            quiz: null,
          },
        });
        return;
      }
      guarded(() => {
        // The lesson is played on the file's diagram.
        if (useGame.getState().interior?.buildingId !== buildingId) useGame.getState().enter(buildingId);
        set({ lesson: { buildingId, status: "loading", lesson: null, error: null, step: 0, quiz: null } });
        const current = () => get().lesson?.buildingId === buildingId && get().lesson?.status === "loading";
        void post("/api/ai/lesson", request)
          .then(async (response) => {
            const { lesson } = (await response.json()) as { lesson: Lesson | null };
            if (!current()) return;
            if (!lesson) throw new Error("No lesson came back");
            set({ lesson: { buildingId, status: "ready", lesson, error: null, step: 0, quiz: null } });
          })
          .catch((error) => {
            if (current()) set({ lesson: { buildingId, status: "error", lesson: null, error: message(error), step: 0, quiz: null } });
          })
          .finally(() => void get().fetchStatus());
      });
    },

    lessonMove(delta) {
      const state = get().lesson;
      if (!state?.lesson) return;
      const { steps, questions } = state.lesson;
      if (state.quiz) {
        // Past the last question the lesson is over; back from the first one returns to the steps.
        const index = state.quiz.index + delta;
        if (index < 0) set({ lesson: { ...state, quiz: null } });
        else if (index >= questions.length) set({ lesson: null });
        else set({ lesson: { ...state, quiz: { index, picked: null } } });
        return;
      }
      const step = state.step + delta;
      if (step >= 0 && step < steps.length) set({ lesson: { ...state, step } });
      else if (step >= steps.length) {
        // Questions are part of the game layer: Explore ends with the last step.
        const asks = useGame.getState().mode === "missions" && questions.length > 0;
        set({ lesson: asks ? { ...state, quiz: { index: 0, picked: null } } : null });
      }
    },

    lessonAnswer(option) {
      const state = get().lesson;
      const question = state?.quiz ? state.lesson?.questions[state.quiz.index] : undefined;
      if (!state?.quiz || !question || state.quiz.picked !== null || option < 0 || option >= question.options.length) return;
      set({ lesson: { ...state, quiz: { ...state.quiz, picked: option } } });
      useGame.getState().answerLesson(lessonScoreId(state.buildingId, state.quiz.index), state.buildingId, option === question.answer);
    },

    endLesson() {
      if (get().lesson) set({ lesson: null });
    },

    loadChanges(cachedOnly) {
      const world = useGame.getState().world;
      if (!world || !get().status?.enabled || get().changes === "loading") return;
      const request = changeRequest(world.name, world.model);
      if (request.files.length < 4) return;
      const run = () => {
        if (!cachedOnly) set({ changes: "loading", changesError: null });
        void post("/api/ai/changes", { ...request, cachedOnly })
          .then(async (response) => {
            const { tasks } = (await response.json()) as { tasks: ChangeTask[] | null };
            if (useGame.getState().world !== world) return;
            if (!tasks) return;
            const missions = changeMissions(world.model, usesGraph(world.model), tasks);
            if (missions.length === 0) throw new Error("The changes that came back name no files of this world");
            useGame.getState().setChangeMissions(missions);
            set({ changes: "ready", changesError: null });
          })
          .catch((error) => {
            if (useGame.getState().world === world && !cachedOnly) set({ changes: "error", changesError: message(error) });
          })
          .finally(() => {
            if (!cachedOnly) void get().fetchStatus();
          });
      };
      // Reading the cache sends nothing to OpenAI, so it needs no notice.
      if (cachedOnly) run();
      else guarded(run);
    },
  };
});

// A new world starts with an empty conversation; change missions already made for it come from the cache.
useGame.subscribe((state, previous) => {
  if (state.world !== previous.world) {
    talking?.abort();
    useAi.setState({ oracleOpen: false, handsFree: false, turns: [], busy: false, error: null, lesson: null, changes: "idle", changesError: null, pending: null });
    if (state.world) useAi.getState().loadChanges(true);
  }
  // A lesson belongs to the building it is played in.
  const lesson = useAi.getState().lesson;
  if (lesson && state.interior !== previous.interior && state.interior?.buildingId !== lesson.buildingId) {
    useAi.setState({ lesson: null });
  }
});
