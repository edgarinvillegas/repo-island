// What the oracle's face does, as pure functions: which mood she is in, and how
// far her beak is open from one frame to the next.
import type { TalkPhase } from "./store";

export type FaceMood = "idle" | "listening" | "thinking" | "speaking";

export interface FaceInputs {
  /** The voice's recording state. */
  phase: TalkPhase;
  /** Whether anything is being read aloud, from any source. */
  speaking: boolean;
  /** Whether the oracle is working on an answer. */
  busy: boolean;
}

/** One mood at a time. When several apply: listening, then speaking, then thinking. */
export function faceMood({ phase, speaking, busy }: FaceInputs): FaceMood {
  if (phase === "starting" || phase === "recording") return "listening";
  if (speaking) return "speaking";
  if (phase === "transcribing" || busy) return "thinking";
  return "idle";
}

/** Milliseconds for the beak to cover about two thirds of the way to a louder sound. */
export const BEAK_ATTACK_MS = 45;
/** The same towards a quieter one: slower, so the beak does not flutter. */
export const BEAK_RELEASE_MS = 150;

/**
 * The beak's opening (0 closed, 1 wide) after `dtMs`, given the loudness it is
 * heading for and where it was. It opens fast and closes slower.
 */
export function beakStep(level: number, previous: number, dtMs: number): number {
  const target = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
  const from = Number.isFinite(previous) ? Math.min(1, Math.max(0, previous)) : 0;
  const tau = target > from ? BEAK_ATTACK_MS : BEAK_RELEASE_MS;
  const k = 1 - Math.exp(-Math.max(0, Number.isFinite(dtMs) ? dtMs : 0) / tau);
  return Math.min(1, Math.max(0, from + (target - from) * k));
}

/** How many positions the drawn beak has besides closed. */
export const BEAK_STEPS = 3;

/** The opening snapped to one of the few drawn positions (0, 1/3, 2/3, 1). */
export const beakPosition = (opening: number): number => Math.round(Math.min(1, Math.max(0, opening)) * BEAK_STEPS) / BEAK_STEPS;
