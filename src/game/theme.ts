// The look of the world: a sunny city or the neon night. Saved with the other
// settings. Colours are baked into a few things when a world is built (the
// streams and the district flows), so a switch repaints those in place; the
// scene and the HUD redraw themselves because they are keyed by the look.
import { create } from "zustand";
import { buildFlows } from "../world/flowNet";
import { setPaletteTheme, type Theme } from "../world/palette";
import { sharedUniforms } from "../world/shared";
import { buildStreams } from "../world/streamNet";
import { readSettings, writeSettings } from "./settings";
import { useGame } from "./store";

function apply(theme: Theme): void {
  setPaletteTheme(theme);
  sharedUniforms.uDay.value = theme === "city" ? 1 : 0;
  if (typeof document !== "undefined") document.documentElement.dataset.theme = theme;
  const world = useGame.getState().world;
  if (!world) return;
  // The same world object is kept, so the player stays where they are.
  const streams = buildStreams(world.model, world.layout);
  world.streams.list.forEach((stream, i) => (stream.color = streams.list[i].color));
  const flows = buildFlows(world.model, world.layout);
  world.flows.arcs.forEach((arc, i) => {
    arc.fromColor = flows.arcs[i].fromColor;
    arc.toColor = flows.arcs[i].toColor;
  });
}

interface ThemeState {
  theme: Theme;
  setTheme(theme: Theme): void;
}

export const useTheme = create<ThemeState>((set, get) => ({
  theme: readSettings().theme,
  setTheme(theme) {
    if (theme === get().theme) return;
    writeSettings({ theme });
    apply(theme);
    set({ theme });
  },
}));

apply(useTheme.getState().theme);
