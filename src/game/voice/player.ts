// Speech out and microphone in, on the browser's own APIs. Speech comes from
// the dev server (OpenAI's voice, played while it streams in) or from the
// browser's built-in voice; a recording is one held key's worth of microphone.
import type { SpeakRequest } from "../ai/types";
import { sentences } from "./text";

export type SpeechEnd = "ended" | "stopped" | "failed";

export interface Speech {
  /** Silences it at once. */
  stop(): void;
  /** How it ended. */
  done: Promise<SpeechResult>;
}

export interface SpeechResult {
  end: SpeechEnd;
  /** Why it failed. */
  error?: string;
  /** It failed because the browser allows no sound before a click or a key. */
  blocked?: boolean;
}

/*
 * Loudness of the voice, for the oracle's face. OpenAI's speech is routed
 * through one shared AudioContext and an analyser. Once an element is routed its
 * sound comes out only through the context, so this is done only when the
 * context is running; any failure leaves the element playing the plain way.
 */
let context: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let samples: Float32Array<ArrayBuffer> | null = null;
/** Speeches routed through the analyser right now. */
let metered = 0;

/** Creates the context on first use and asks it to run. Call it from the click or key that starts a speech. */
function wakeContext(): void {
  try {
    if (!context) {
      const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Context) return;
      context = new Context();
    }
    if (context.state === "suspended") void context.resume().catch(() => {});
  } catch {
    context = null;
  }
}

/** Routes the element through the analyser. Returns how to undo it, or null when the sound must play the plain way. */
function meter(audio: HTMLAudioElement): (() => void) | null {
  try {
    if (!context || context.state !== "running") return null;
    if (!analyser) {
      analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      samples = new Float32Array(analyser.fftSize);
      analyser.connect(context.destination);
    }
    const source = context.createMediaElementSource(audio);
    source.connect(analyser);
    metered++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      metered--;
      try {
        source.disconnect();
      } catch {
        // Already disconnected.
      }
    };
  } catch {
    return null;
  }
}

/** Whether `voiceLevel` is measuring a speech right now (else the face flaps on a timer). */
export const voiceMetered = (): boolean => metered > 0;

/** How loud OpenAI's voice is at this moment, 0 to 1; 0 when nothing plays. */
export function voiceLevel(): number {
  if (metered === 0 || !analyser || !samples) return 0;
  analyser.getFloatTimeDomainData(samples);
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  // Speech sits around 0.05 to 0.25 RMS; stretch it so the beak uses its range.
  return Math.min(1, Math.sqrt(sum / samples.length) * 4);
}

const reason = (error: unknown, fallback: string): string => (error instanceof Error && error.message ? error.message : fallback);

/**
 * OpenAI's voice through the dev server. The MP3 is played while it arrives
 * where the browser can do that (MediaSource), and after it has arrived whole
 * elsewhere.
 */
export function serverSpeech(request: SpeakRequest): Speech {
  const controller = new AbortController();
  const audio = new Audio();
  let stopped = false;
  let url: string | null = null;
  let unmeter: (() => void) | null = null;
  wakeContext();
  /** Ends the wait for the sound's end: playing was refused, or the speech was stopped. */
  let fail: (error: unknown) => void = () => {};
  const cleanUp = () => {
    unmeter?.();
    unmeter = null;
    audio.pause();
    audio.removeAttribute("src");
    if (url) URL.revokeObjectURL(url);
    url = null;
  };

  const done = (async (): Promise<SpeechResult> => {
    try {
      const response = await fetch("/api/ai/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const detail = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(detail?.error ?? "The voice request failed");
      }
      const ended = new Promise<void>((resolve, reject) => {
        fail = reject;
        audio.addEventListener("ended", () => resolve(), { once: true });
        audio.addEventListener("error", () => reject(new Error("The browser could not play the voice")), { once: true });
      });
      // An unhandled rejection must not escape when the stream fails first.
      ended.catch(() => {});
      unmeter = meter(audio);
      const streams = typeof MediaSource !== "undefined" && MediaSource.isTypeSupported("audio/mpeg");
      if (streams) {
        const media = new MediaSource();
        url = URL.createObjectURL(media);
        audio.src = url;
        await new Promise<void>((resolve) => media.addEventListener("sourceopen", () => resolve(), { once: true }));
        const buffer = media.addSourceBuffer("audio/mpeg");
        const append = (chunk: Uint8Array) =>
          new Promise<void>((resolve, reject) => {
            buffer.addEventListener("updateend", () => resolve(), { once: true });
            buffer.addEventListener("error", () => reject(new Error("The browser could not read the voice")), { once: true });
            buffer.appendBuffer(chunk as BufferSource);
          });
        const reader = response.body.getReader();
        let playing = false;
        for (;;) {
          const { done: finished, value } = await reader.read();
          if (finished) break;
          if (value.length === 0) continue;
          await append(value);
          if (!playing) {
            playing = true;
            // Not waited for: playing starts only once enough sound has arrived, and more is on its way.
            audio.play().catch(fail);
          }
        }
        if (media.readyState === "open") media.endOfStream();
        if (!playing) throw new Error("No sound came back");
      } else {
        url = URL.createObjectURL(await response.blob());
        audio.src = url;
        await audio.play();
      }
      await ended;
      return { end: "ended" };
    } catch (error) {
      if (stopped) return { end: "stopped" };
      // The browser wants a click or a key before any sound: say so.
      const blocked = error instanceof DOMException && error.name === "NotAllowedError";
      return { end: "failed", blocked, error: blocked ? "The browser blocked the sound: click the page or press a key first" : reason(error, "The voice failed") };
    } finally {
      cleanUp();
    }
  })();

  return {
    stop() {
      stopped = true;
      controller.abort();
      audio.pause();
      unmeter?.();
      unmeter = null;
      fail(new Error("stopped"));
    },
    done,
  };
}

/** Whether this browser has a voice of its own. */
export const hasBrowserVoice = (): boolean => typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";

/** The browser's built-in voice, sentence by sentence. */
export function browserSpeech(text: string): Speech {
  if (!hasBrowserVoice()) return { stop() {}, done: Promise.resolve({ end: "failed", error: "This browser has no voice of its own" }) };
  let finish: (result: SpeechResult) => void = () => {};
  const done = new Promise<SpeechResult>((resolve) => (finish = resolve));
  const pieces = sentences(text);
  let stopped = false;
  speechSynthesis.cancel();
  pieces.forEach((piece, index) => {
    const utterance = new SpeechSynthesisUtterance(piece);
    utterance.onerror = (event) => {
      if (stopped || event.error === "canceled" || event.error === "interrupted") finish({ end: "stopped" });
      else finish({ end: "failed", error: `The browser's voice failed (${event.error})` });
    };
    if (index === pieces.length - 1) utterance.onend = () => finish({ end: stopped ? "stopped" : "ended" });
    speechSynthesis.speak(utterance);
  });
  if (pieces.length === 0) finish({ end: "ended" });
  return {
    stop() {
      stopped = true;
      speechSynthesis.cancel();
      finish({ end: "stopped" });
    },
    done,
  };
}

export interface Recording {
  /** Ends the recording and gives what was said; null when it was cancelled or nothing was recorded. */
  stop(): Promise<{ audio: Blob; ms: number } | null>;
  /** Ends it and throws the sound away. */
  cancel(): void;
}

/** Why the microphone could not be used, in the player's words. */
export function micError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "The microphone is refused. Type your question instead; to talk, allow the microphone for this page in the browser.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found. Type your question instead.";
  if (name === "NotReadableError") return "The microphone is in use by something else. Type your question instead.";
  return "This browser cannot record here. Type your question instead.";
}

const RECORD_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

/**
 * Starts recording the microphone. Rejects when the microphone is refused or
 * missing (see `micError`). The microphone is let go as soon as the recording ends.
 */
export async function record(): Promise<Recording> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    throw new DOMException("No recording here", "NotSupportedError");
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const release = () => stream.getTracks().forEach((track) => track.stop());
  let recorder: MediaRecorder;
  try {
    const type = RECORD_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  } catch (error) {
    release();
    throw error;
  }
  const chunks: Blob[] = [];
  const started = performance.now();
  recorder.addEventListener("dataavailable", (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  });
  recorder.start();
  let cancelled = false;
  return {
    stop() {
      return new Promise((resolve) => {
        const ms = performance.now() - started;
        if (recorder.state === "inactive") {
          release();
          resolve(null);
          return;
        }
        recorder.addEventListener(
          "stop",
          () => {
            release();
            const audio = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || "audio/webm" });
            resolve(cancelled || audio.size === 0 ? null : { audio, ms });
          },
          { once: true },
        );
        recorder.stop();
      });
    },
    cancel() {
      cancelled = true;
      if (recorder.state !== "inactive") recorder.stop();
      release();
    },
  };
}
