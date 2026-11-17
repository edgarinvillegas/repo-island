import { useEffect, useState } from "react";
import { useGame } from "./game/store";
import { useTheme } from "./game/theme";
import { Hud } from "./hud/Hud";
import { WorldPicker } from "./hud/WorldPicker";
import { Scene } from "./world/Scene";

/** Lets a knowledge-graph JSON file be dropped anywhere on the page. */
function useGraphDrop(): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      setOver(true);
    };
    const onDragLeave = () => setOver(false);
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      setOver(false);
      const file = e.dataTransfer?.files[0];
      if (!file) return;
      void file.text().then((text) => {
        try {
          useGame.getState().openGraph(file.name.replace(/\.json$/i, ""), JSON.parse(text));
        } catch {
          useGame.setState({ error: `${file.name} is not valid JSON` });
        }
      });
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, []);
  return over;
}

export function App() {
  const world = useGame((s) => s.world);
  const dropping = useGraphDrop();
  // The HUD takes its colours from the look when it draws: a switch redraws it.
  const theme = useTheme((s) => s.theme);
  return (
    <>
      {world ? (
        <>
          <Scene world={world} />
          <Hud key={theme} world={world} />
        </>
      ) : (
        <WorldPicker />
      )}
      {dropping && <div className="drop-overlay">Drop the graph to build its city</div>}
    </>
  );
}
