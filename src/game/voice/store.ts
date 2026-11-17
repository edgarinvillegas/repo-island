// The voice: a setting that is off by default and saved in the browser, a
// held key that records a question for the oracle, and speech for answers,
// the tour and lessons. With an OpenAI key the dev server listens and speaks;
// without one only the tour is read, by the browser's own voice.
import { create } from "zustand";
import { useAi } from "../ai/store";
import { useGame } from "../store";
import { browserSpeech, hasBrowserVoice, micError, record, serverSpeech, type Recording, type Speech } from "./player";
import { listenHint, MAX_TALK_MS, MIN_TALK_MS, narration, parseSettings, speakable } from "./text";

export type TalkPhase = "idle" | "starting" | "recording" | "transcribing";
/** What is being read aloud. */
export type SpeechSource = "oracle" | "tour" | "lesson" | "hello";

export interface VoiceNote {
  text: string;
  bad: boolean;
}

interface VoiceState {
  /** The voice setting. */
  on: boolean;
  settingsOpen: boolean;
  phase: TalkPhase;
  speaking: { source: SpeechSource; via: "openai" | "browser" } | null;
  /** A short message about the voice: a hint, or what went wrong. */
  note: VoiceNote | null;

  setOn(on: boolean): void;
  toggleSettings(open?: boolean): void;
  /** The talk key went down: silences the voice and starts recording a question. */
  talkStart(): void;
  /** The talk key came up: the recording is written down and asked. */
  talkEnd(): void;
  /** Throws a recording away (the window lost the keyboard, the world closed). */
  talkCancel(): void;
  /** Reads text aloud, in place of whatever was being read. `keep`: the speech is kept on disk. */
  say(text: string, source: SpeechSource, keep?: boolean): void;
  /** Silences the voice; with a source, only when that is what is being read. */
  hush(source?: SpeechSource): void;
}

export const SETTINGS_KEY = "ua-game:settings";
const NOTE_MS = 7000;
const HOLD_HINT = "Hold X while you ask, and let go to send.";

function savedOn(): boolean {
  try {
    return parseSettings(globalThis.localStorage?.getItem(SETTINGS_KEY)).voice;
  } catch {
    return false;
  }
}

export const useVoice = create<VoiceState>((set, get) => {
  /** The talk key is down. */
  let held = false;
  /** The press silenced the voice: letting go at once is not a failed question. */
  let silenced = false;
  let recording: Recording | null = null;
  let talkId = 0;
  let talkTimer: ReturnType<typeof setTimeout> | undefined;
  let speech: Speech | null = null;
  let speechId = 0;
  let noteTimer: ReturnType<typeof setTimeout> | undefined;

  const note = (text: string | null, bad = false) => {
    clearTimeout(noteTimer);
    set({ note: text ? { text, bad } : null });
    if (text) noteTimer = setTimeout(() => set({ note: null }), NOTE_MS);
  };

  const idle = (hint: string | null = null, bad = false) => {
    set({ phase: "idle" });
    if (hint) note(hint, bad);
  };

  return {
    on: savedOn(),
    settingsOpen: false,
    phase: "idle",
    speaking: null,
    note: null,

    setOn(on) {
      const apply = () => {
        try {
          globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify({ voice: on }));
        } catch {
          /* storage blocked: the setting lasts for this visit */
        }
        set({ on });
        if (!on) {
          get().talkCancel();
          get().hush();
          note(null);
          return;
        }
        const ai = useAi.getState().status?.enabled ?? false;
        // Proof that it works, made by the click that turned it on.
        get().say(ai ? "Voice is on. Hold X to ask the oracle a question." : "Voice is on. The tour will be read aloud.", "hello", true);
      };
      // With AI on, the voice sends recordings and text to OpenAI: the notice comes first.
      if (on && useAi.getState().status?.enabled) useAi.getState().withNotice(apply);
      else apply();
    },

    toggleSettings(open) {
      set({ settingsOpen: open ?? !get().settingsOpen });
    },

    talkStart() {
      if (held) return;
      const wasSpeaking = get().speaking !== null;
      get().hush();
      const ai = useAi.getState();
      const world = useGame.getState().world;
      if (!get().on || !ai.status?.enabled || !world || get().phase !== "idle") return;
      held = true;
      silenced = wasSpeaking;
      ai.withNotice(() => {
        // The notice was in the way and the key is long up: the next press records.
        if (!held || get().phase !== "idle") return;
        const mine = ++talkId;
        note(null);
        set({ phase: "starting" });
        record().then(
          (started) => {
            if (talkId !== mine || !held) {
              started.cancel();
              if (talkId === mine) idle(silenced ? null : HOLD_HINT);
              return;
            }
            recording = started;
            set({ phase: "recording" });
            talkTimer = setTimeout(() => get().talkEnd(), MAX_TALK_MS);
          },
          (error: unknown) => {
            if (talkId !== mine) return;
            held = false;
            idle(micError(error), true);
            // The fallback: the oracle opens for a typed question.
            useAi.getState().openOracle();
          },
        );
      });
    },

    talkEnd() {
      held = false;
      const current = recording;
      if (get().phase !== "recording" || !current) return;
      clearTimeout(talkTimer);
      recording = null;
      const mine = talkId;
      set({ phase: "transcribing" });
      void (async () => {
        try {
          const result = await current.stop();
          if (talkId !== mine) return;
          if (!result || result.ms < MIN_TALK_MS) return idle(silenced ? null : HOLD_HINT);
          const game = useGame.getState();
          if (!game.world) return idle();
          const hint = listenHint(game.world.model, game.interior?.buildingId ?? game.selectedId);
          const response = await fetch(`/api/ai/transcribe?hint=${encodeURIComponent(hint)}`, {
            method: "POST",
            headers: { "Content-Type": result.audio.type || "audio/webm" },
            body: result.audio,
          });
          const data = (await response.json().catch(() => null)) as { text?: string; error?: string } | null;
          if (talkId !== mine) return;
          if (!response.ok) throw new Error(data?.error ?? "The recording could not be written down");
          const text = (data?.text ?? "").trim();
          if (!text) return idle("Nothing was heard. Hold X and ask again.");
          idle();
          useAi.getState().ask(text, true);
        } catch (error) {
          if (talkId === mine) idle(error instanceof Error ? error.message : "The recording could not be written down", true);
        } finally {
          void useAi.getState().fetchStatus();
        }
      })();
    },

    talkCancel() {
      held = false;
      clearTimeout(talkTimer);
      talkId++;
      recording?.cancel();
      recording = null;
      if (get().phase !== "idle") set({ phase: "idle" });
    },

    say(text, source, keep = false) {
      const words = text.trim();
      if (!get().on || !words) return;
      speech?.stop();
      const mine = ++speechId;
      const ai = useAi.getState();
      const world = useGame.getState().world;
      // OpenAI's voice only once the notice has been accepted; else the browser's own.
      const openai = Boolean(ai.status?.enabled && ai.consent && world);
      const play = (via: "openai" | "browser") => {
        speech = via === "openai" ? serverSpeech({ world: world!.name, text: words, keep }) : browserSpeech(words);
        set({ speaking: { source, via } });
        return speech.done;
      };
      void (async () => {
        let result = await play(openai ? "openai" : "browser");
        if (speechId !== mine) return;
        if (openai) void useAi.getState().fetchStatus();
        if (result.end === "failed" && openai && !result.blocked && hasBrowserVoice()) {
          note(`OpenAI's voice failed (${result.error}). The browser's voice reads instead.`, true);
          result = await play("browser");
          if (speechId !== mine) return;
        } else if (result.end === "failed") note(result.error ?? "The voice failed", true);
        speech = null;
        set({ speaking: null });
      })();
    },

    hush(source) {
      const speaking = get().speaking;
      if (!speaking || (source && speaking.source !== source)) return;
      speechId++;
      speech?.stop();
      speech = null;
      set({ speaking: null });
    },
  };
});

// An oracle answer is read once it is whole; a lesson's step when it comes up.
useAi.subscribe((state, previous) => {
  const voice = useVoice.getState();
  if (!previous.busy && state.busy) voice.hush();
  if (previous.busy && !state.busy && !state.error) {
    const last = state.turns[state.turns.length - 1];
    if (last?.role === "assistant" && last.text) voice.say(speakable(last.text), "oracle");
  }
  if (previous.turns.length > 0 && state.turns.length === 0) voice.hush("oracle");

  const stepOf = (s: typeof state) => (s.lesson?.status === "ready" && !s.lesson.quiz ? `${s.lesson.buildingId}:${s.lesson.step}` : null);
  const step = stepOf(state);
  if (step !== stepOf(previous)) {
    const current = step ? state.lesson?.lesson?.steps[state.lesson.step] : undefined;
    if (current) voice.say(narration(current.title, current.text), "lesson", true);
    else voice.hush("lesson");
  }
});

// The tour's narration is read when a step comes up, and put away with its card.
useGame.subscribe((state, previous) => {
  const voice = useVoice.getState();
  if (state.world !== previous.world) {
    voice.talkCancel();
    voice.hush();
    return;
  }
  const stepOf = (s: typeof state) => (s.tourMode === "on" ? s.tourAt.step : null);
  const step = stepOf(state);
  if (step !== stepOf(previous)) {
    const current = step === null ? undefined : state.world?.tour.steps[step];
    if (current) voice.say(narration(current.title, current.description), "tour", true);
    else voice.hush("tour");
  }
  // The step's question asks the narration back: the voice does not give it away.
  if (state.checkpoint && !previous.checkpoint) voice.hush("tour");
});
