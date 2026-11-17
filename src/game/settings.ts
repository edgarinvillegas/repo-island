// The settings saved in the browser, shared by the voice and the AI switch.
import { parseSettings, type Settings } from "./voice/text";

export const SETTINGS_KEY = "ua-game:settings";

export function readSettings(): Settings {
  try {
    return parseSettings(globalThis.localStorage?.getItem(SETTINGS_KEY));
  } catch {
    return parseSettings(null);
  }
}

/** Saves a change to the settings, leaving the others as they are. */
export function writeSettings(change: Partial<Settings>): void {
  try {
    globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify({ ...readSettings(), ...change }));
  } catch {
    /* storage blocked: the setting lasts for this visit */
  }
}
