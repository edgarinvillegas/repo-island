// Missions mode: the question a new world opens with, the mission board and
// the card of the mission being played. None of it is mounted in Explore.
import { useMemo } from "react";
import { useAi } from "../game/ai/store";
import { districtComplete, districtProgress, usesGraph, type Mission, type MissionKind } from "../game/missions";
import { breakPath } from "../game/missions/blast";
import {
  flowTrail,
  riddleHints,
  riddleWorth,
  SCORE,
  type BlastPlay,
  type ChangePlay,
  type FlowPlay,
  type RiddlePlay,
} from "../game/missions/play";
import { BLANK } from "../game/missions/riddle";
import { totalScore } from "../game/progress";
import { useGame, type LoadedWorld } from "../game/store";
import { MARK_COLORS, districtHue } from "../world/palette";

const KIND_NAME: Record<MissionKind, string> = { flow: "Flow", riddle: "Riddle", blast: "Blast radius", change: "Change" };
const KIND_ABOUT: Record<MissionKind, string> = {
  flow: "Start at an entry point and pick what each file uses next. A right pick rides the stream there.",
  riddle: "A file's description with its name blanked out. Find the building and say it is the one.",
  blast: "A file is deleted. Tag every building that stops working, then reveal.",
  change: "You are asked to change something. Tag the files you would edit, then reveal. Written by AI from the project's files.",
};
const KINDS: MissionKind[] = ["flow", "riddle", "blast", "change"];

const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** A clue with each blanked-out name drawn as a "name hidden" chip, not as odd characters. */
export function Clue({ text }: { text: string }) {
  const parts = text.split(BLANK);
  return (
    <>
      {parts.map((part, index) => (
        <span key={index}>
          {index > 0 && (
            <i className="blank" title="The file's name is hidden here">
              name hidden
            </i>
          )}
          {part}
        </span>
      ))}
    </>
  );
}

const label = (world: LoadedWorld, id: string) => world.model.buildings.get(id)?.label ?? id;

/** What a mission is called on the board and on its card. A riddle's name gives nothing away. */
export function missionTitle(world: LoadedWorld, mission: Mission): string {
  if (mission.kind === "flow") return `Follow the flow from ${label(world, mission.startId)}`;
  if (mission.kind === "blast") return `${label(world, mission.targetId)} is deleted`;
  if (mission.kind === "change") return cut(mission.task, 64);
  const number = world.missions.list.filter((m) => m.kind === "riddle").indexOf(mission) + 1;
  return `Which file is this? (${number})`;
}

/** Asked once, the first time a world is opened. */
export function ModeAsk({ world }: { world: LoadedWorld }) {
  const ask = useGame((s) => s.askMode);
  const chooseMode = useGame((s) => s.chooseMode);
  if (!ask) return null;
  const count = world.missions.list.length;
  return (
    <div className="mode-ask" role="dialog" aria-label="How do you want to play?">
      <h2>How do you want to play {world.model.name}?</h2>
      <div>
        <button type="button" onClick={() => chooseMode("explore")}>
          <strong>Explore</strong>
          <span>Free roam. Read code, walk file diagrams, take the tour. Nothing is asked of you.</span>
        </button>
        <button type="button" disabled={count === 0 && world.missions.checkpoints.size === 0} onClick={() => chooseMode("missions")}>
          <strong>Missions</strong>
          <span>
            {count > 0
              ? `${count} missions about the real project: follow flows, solve riddles, predict what a deleted file breaks. The tour asks a question per step.`
              : world.missions.checkpoints.size > 0
                ? "This graph is too small for missions, but the tour asks a question per step."
                : "This graph has nothing to build missions from."}
          </span>
        </button>
      </div>
      <p className="muted">The switch in the top bar changes this at any time. Lights are shared by both.</p>
    </div>
  );
}

/** Score, streak and the way to the board, for the top bar. */
export function MissionStatus() {
  const scores = useGame((s) => s.missionScores);
  const streak = useGame((s) => s.streak);
  const open = useGame((s) => s.boardOpen);
  const toggleBoard = useGame((s) => s.toggleBoard);
  return (
    <button
      type="button"
      className="mission-status"
      aria-pressed={open}
      title="The mission board (J). Streak: answers right at the first try, in a row."
      onClick={() => toggleBoard()}
    >
      Board <b>{totalScore(scores)}</b>
      {streak > 1 && <i> ×{streak}</i>}
    </button>
  );
}

export function MissionBoard({ world }: { world: LoadedWorld }) {
  const open = useGame((s) => s.boardOpen);
  const scores = useGame((s) => s.missionScores);
  const streak = useGame((s) => s.streak);
  const bestStreak = useGame((s) => s.bestStreak);
  const playing = useGame((s) => (s.play && !s.play.done ? s.play.missionId : null));
  const { toggleBoard, startMission, resetMissions } = useGame.getState();
  // Change missions arrive after the world opens: the count tells the board to look again.
  const rev = useGame((s) => s.missionRev);
  const progress = useMemo(() => districtProgress(world.missions, scores), [world, scores, rev]);
  const ai = useAi((s) => s.status?.enabled ?? false);
  const changes = useAi((s) => s.changes);
  const changesError = useAi((s) => s.changesError);
  if (!open) return null;
  const { list, checkpoints } = world.missions;
  const done = list.filter((mission) => mission.id in scores).length;
  const answered = [...checkpoints.values()].filter((c) => c.id in scores).length;
  return (
    <aside className="mission-board" aria-label="Mission board">
      <header>
        <div>
          <p className="kicker">Missions · {world.model.name}</p>
          <h2>
            {done} of {list.length} done · {totalScore(scores)} points
          </h2>
        </div>
        <button type="button" className="close" aria-label="Close the board" onClick={() => toggleBoard(false)}>
          ×
        </button>
      </header>
      <p className="muted">
        Streak {streak} (best {bestStreak}): answers right at the first try, in a row.
        {checkpoints.size > 0 && ` Tour questions answered: ${answered} of ${checkpoints.size}.`}
      </p>

      {progress.size > 0 && (
        <ul className="district-progress" aria-label="Districts">
          {world.layout.districts
            .filter((d) => progress.has(d.id))
            .map((d) => {
              const p = progress.get(d.id)!;
              return (
                <li
                  key={d.id}
                  className={districtComplete(p) ? "complete" : undefined}
                  style={{ "--neon": districtHue(d.colorIndex) } as React.CSSProperties}
                >
                  {districtComplete(p) && "✓ "}
                  {d.name} <b>{p.done}/{p.total}</b>
                </li>
              );
            })}
        </ul>
      )}

      {list.length === 0 && (
        <p className="muted">
          This graph has nothing to build missions from: no chain of files using each other, no descriptions, nothing
          depended on.
        </p>
      )}
      <div className="mission-kinds">
        {KINDS.map((kind) => {
          const missions = list.filter((mission) => mission.kind === kind);
          if (missions.length === 0) return null;
          return (
            <section key={kind}>
              <h3>
                {KIND_NAME[kind]} <span>{missions.filter((m) => m.id in scores).length}/{missions.length}</span>
              </h3>
              <p className="muted">{KIND_ABOUT[kind]}</p>
              <ul>
                {missions.map((mission) => {
                  const score = scores[mission.id];
                  return (
                    <li key={mission.id} className={score !== undefined ? "done" : undefined}>
                      <button type="button" disabled={playing === mission.id} onClick={() => startMission(mission.id)}>
                        <span>{missionTitle(world, mission)}</span>
                        <small>
                          {mission.kind === "flow" && `${mission.hops.length} hops`}
                          {mission.kind === "blast" && `${mission.breaks.length} break`}
                          {mission.kind === "change" && `${mission.touch.length} files`}
                          {mission.kind === "riddle" && mission.clue.split(BLANK).join("…").slice(0, 46) + (mission.clue.length > 46 ? "…" : "")}
                        </small>
                        <em>{playing === mission.id ? "playing" : score !== undefined ? `✓ ${score}` : "start"}</em>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {ai && !list.some((mission) => mission.kind === "change") && (
          <section className="ai-offer">
            <h3>{KIND_NAME.change}</h3>
            <p className="muted">
              "Add a field to the report: which files would you touch?" An OpenAI model reads the names and summaries
              of this project's files and invents a few such changes. They are made once and kept.
            </p>
            <button type="button" className="primary" disabled={changes === "loading"} onClick={() => useAi.getState().loadChanges(false)}>
              {changes === "loading" ? "Inventing changes…" : "Invent change missions"}
            </button>
            {changesError && <p className="note bad">{changesError}</p>}
          </section>
        )}
      </div>
      <footer>
        <button type="button" className="quiet" disabled={Object.keys(scores).length === 0} onClick={resetMissions}>
          Reset scores
        </button>
        <span className="muted">
          <kbd>J</kbd> board · scores keep the best try
        </span>
      </footer>
    </aside>
  );
}

function Names({ world, ids }: { world: LoadedWorld; ids: string[] }) {
  const select = useGame((s) => s.select);
  return (
    <>
      {ids.map((id, index) => (
        <span key={id}>
          {index > 0 && " → "}
          <button type="button" className="name" title="Inspect it" onClick={() => select(id)}>
            {label(world, id)}
          </button>
        </span>
      ))}
    </>
  );
}

/** Closing buttons of a finished mission. */
function Done({ score }: { score: number }) {
  const { startNextMission, toggleBoard, quitMission } = useGame.getState();
  return (
    <>
      <p className="earned">
        <b>+{score}</b> points
      </p>
      <div className="actions">
        <button type="button" className="primary" onClick={startNextMission}>
          Next mission
        </button>
        <button type="button" onClick={() => toggleBoard(true)}>
          Board <kbd>J</kbd>
        </button>
        <button type="button" className="quiet" onClick={quitMission}>
          Close
        </button>
      </div>
    </>
  );
}

function FlowCard({ world, mission, play }: { world: LoadedWorld; mission: Extract<Mission, { kind: "flow" }>; play: FlowPlay }) {
  const riding = useGame((s) => s.ridingStream !== null);
  const { flowAnswer, goToBuilding } = useGame.getState();
  const hop = mission.hops[play.hop];
  const trail = flowTrail(mission, play);
  return (
    <>
      <p className="kicker">
        Flow · {play.done ? "complete" : `hop ${play.hop + 1} of ${mission.hops.length}`}
      </p>
      <p className="trail">
        <Names world={world} ids={trail} />
        {!play.done && " → ?"}
      </p>
      {play.note && <p className={play.note.ok ? "note ok" : "note bad"}>{play.note.text}</p>}
      {hop && !play.done && (
        <>
          <h2>What does {label(world, hop.fromId)} use next?</h2>
          <ol className="options">
            {hop.options.map((id, index) => (
              <li key={id}>
                <button type="button" disabled={riding || play.wrong.includes(id)} onClick={() => flowAnswer(id)}>
                  <kbd>{index + 1}</kbd>
                  <strong>{label(world, id)}</strong>
                  <small>{world.model.buildings.get(id)?.node.filePath}</small>
                </button>
              </li>
            ))}
          </ol>
          <p className="muted">
            {riding
              ? "Riding the stream…"
              : "One of these is used directly. The choices glow lilac in the city: follow the orange beams, read the code (V) or go inside. Its list of links is hidden until you answer."}{" "}
            <button type="button" className="name" onClick={() => goToBuilding(hop.fromId)}>
              Back to {label(world, hop.fromId)}
            </button>
          </p>
        </>
      )}
      {play.done && (
        <>
          <h2>That is one path through the project</h2>
          <ul className="recap">
            {mission.hops.map((h) => (
              <li key={h.fromId}>
                {label(world, h.fromId)} <i>{h.types}</i> {label(world, h.answerId)}
              </li>
            ))}
          </ul>
          <Done score={play.earned} />
        </>
      )}
    </>
  );
}

function RiddleCard({ world, mission, play }: { world: LoadedWorld; mission: Extract<Mission, { kind: "riddle" }>; play: RiddlePlay }) {
  const selectedId = useGame((s) => s.selectedId);
  const { riddleHint, riddleGuess } = useGame.getState();
  const hints = riddleHints(world.model, mission, play);
  const tried = selectedId !== null && play.wrong.includes(selectedId);
  return (
    <>
      <p className="kicker">Riddle · {play.done ? "solved" : `worth ${riddleWorth(play)}`}</p>
      <h2>Which file is this?</h2>
      <blockquote>
        <Clue text={mission.clue} />
      </blockquote>
      {hints.map((hint) => (
        <p key={hint} className="hint">
          {hint}
        </p>
      ))}
      {play.note && <p className={play.note.ok ? "note ok" : "note bad"}>{play.note.text}</p>}
      {play.done ? (
        <Done score={play.earned} />
      ) : (
        <>
          <div className="actions">
            <button type="button" className="primary" disabled={!selectedId || tried} onClick={() => riddleGuess()}>
              {selectedId ? `It is ${label(world, selectedId)}` : "Inspect a building first"} <kbd>Y</kbd>
            </button>
            <button type="button" disabled={play.hints >= 2} onClick={riddleHint}>
              Hint −{SCORE.hint} <kbd>H</kbd>
            </button>
          </div>
          <p className="muted">
            Find the building, inspect it (F or a click), then say it is the one. A wrong guess costs {SCORE.guess}.
          </p>
        </>
      )}
    </>
  );
}

function BlastCard({ world, mission, play }: { world: LoadedWorld; mission: Extract<Mission, { kind: "blast" }>; play: BlastPlay }) {
  const selectedId = useGame((s) => s.selectedId);
  const { blastTag, blastReveal, select } = useGame.getState();
  const graph = useMemo(() => usesGraph(world.model), [world]);
  const target = label(world, mission.targetId);
  const result = play.result;
  const tagged = selectedId !== null && play.tagged.includes(selectedId);
  const row = (id: string, color: string, text: string) => (
    <li key={id} style={{ "--neon": color } as React.CSSProperties}>
      <button type="button" className="name" onClick={() => select(id)}>
        {label(world, id)}
      </button>
      <small>{text}</small>
    </li>
  );
  const through = (id: string) => {
    const path = breakPath(graph, mission.targetId, id) ?? [];
    return path.length <= 2 ? "uses it directly" : `through ${path.slice(1, -1).map((p) => label(world, p)).join(" → ")}`;
  };
  return (
    <>
      <p className="kicker">Blast radius · {play.done ? "revealed" : `${play.tagged.length} tagged of ${mission.breaks.length}`}</p>
      <h2>
        <button type="button" className="name" onClick={() => select(mission.targetId)}>
          {target}
        </button>{" "}
        is deleted
      </h2>
      {play.note && <p className={play.note.ok ? "note ok" : "note bad"}>{play.note.text}</p>}
      {result ? (
        <>
          <ul className="results">
            {result.hits.map((id) => row(id, MARK_COLORS.hit, `found · ${through(id)}`))}
            {result.missed.map((id) => row(id, MARK_COLORS.missed, `missed · ${through(id)}`))}
            {result.wrong.map((id) => row(id, MARK_COLORS.wrong, "tagged, but it does not depend on it"))}
          </ul>
          <p className="muted">Dark buildings are what broke: green edge found, red edge missed. Look from the map (M).</p>
          <Done score={play.earned} />
        </>
      ) : (
        <>
          <p>
            <b>{mission.breaks.length}</b> buildings stop working: everything that uses it, directly or through
            another file. Tag them all.
          </p>
          {play.tagged.length > 0 && (
            <ul className="tagged">
              {play.tagged.map((id) => (
                <li key={id}>
                  <button type="button" className="name" onClick={() => select(id)}>
                    {label(world, id)}
                  </button>
                  <button type="button" className="untag" aria-label={`Untag ${label(world, id)}`} onClick={() => blastTag(id)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={!selectedId || selectedId === mission.targetId}
              onClick={() => blastTag()}
            >
              {!selectedId || selectedId === mission.targetId
                ? "Inspect a building to tag it"
                : `${tagged ? "Untag" : "Tag"} ${label(world, selectedId)}`}{" "}
              <kbd>Y</kbd>
            </button>
            <button type="button" disabled={play.tagged.length === 0} onClick={blastReveal}>
              Reveal
            </button>
          </div>
          <p className="muted">
            Inspect {target}: cyan beams lead to what uses it. Then inspect those, and so on. A wrong tag costs{" "}
            {SCORE.wrongTag}.
          </p>
        </>
      )}
    </>
  );
}

function ChangeCard({ world, mission, play }: { world: LoadedWorld; mission: Extract<Mission, { kind: "change" }>; play: ChangePlay }) {
  const selectedId = useGame((s) => s.selectedId);
  const { changeTag, changeReveal, select } = useGame.getState();
  const result = play.result;
  const tagged = selectedId !== null && play.tagged.includes(selectedId);
  const row = (id: string, color: string, text: string) => (
    <li key={id} style={{ "--neon": color } as React.CSSProperties}>
      <button type="button" className="name" onClick={() => select(id)}>
        {label(world, id)}
      </button>
      <small>{text}</small>
    </li>
  );
  return (
    <>
      <p className="kicker">Change · {play.done ? "revealed" : `${play.tagged.length} tagged of ${mission.touch.length}`}</p>
      <h2>Which files would you touch?</h2>
      <blockquote>{mission.task}</blockquote>
      {play.note && <p className={play.note.ok ? "note ok" : "note bad"}>{play.note.text}</p>}
      {result ? (
        <>
          <ul className="results">
            {result.hits.map((id) => row(id, MARK_COLORS.found, `found · ${mission.why[id]}`))}
            {result.missed.map((id) => row(id, MARK_COLORS.skipped, `missed · ${mission.why[id]}`))}
            {result.near.map((id) => row(id, MARK_COLORS.option, "not edited, but linked to a file that is: no points off"))}
            {result.wrong.map((id) => row(id, MARK_COLORS.wrong, "tagged, but the change does not reach it"))}
          </ul>
          <p className="muted">The files are an AI's answer, checked against the graph. Read the code and judge for yourself.</p>
          <Done score={play.earned} />
        </>
      ) : (
        <>
          <p>
            <b>{mission.touch.length}</b> files have to be edited. Find them and tag them.
          </p>
          {play.tagged.length > 0 && (
            <ul className="tagged">
              {play.tagged.map((id) => (
                <li key={id}>
                  <button type="button" className="name" onClick={() => select(id)}>
                    {label(world, id)}
                  </button>
                  <button type="button" className="untag" aria-label={`Untag ${label(world, id)}`} onClick={() => changeTag(id)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="actions">
            <button type="button" className="primary" disabled={!selectedId} onClick={() => changeTag()}>
              {!selectedId ? "Inspect a building to tag it" : `${tagged ? "Untag" : "Tag"} ${label(world, selectedId)}`} <kbd>Y</kbd>
            </button>
            <button type="button" disabled={play.tagged.length === 0} onClick={changeReveal}>
              Reveal
            </button>
          </div>
          <p className="muted">
            Search (/) or the file tree (B) finds a first file; its beams lead to the ones it works with. A wrong tag
            costs {SCORE.wrongTag}; a file linked to a right one costs nothing.
          </p>
        </>
      )}
    </>
  );
}

/** The mission being played. */
export function MissionCard({ world }: { world: LoadedWorld }) {
  const play = useGame((s) => s.play);
  const quitMission = useGame((s) => s.quitMission);
  const mission = play ? world.missions.byId.get(play.missionId) : undefined;
  if (!play || !mission) return null;
  return (
    <aside className={`mission-card ${mission.kind}`} aria-label="Mission">
      {!play.done && (
        <button type="button" className="close" title="Give up this mission" aria-label="Give up this mission" onClick={quitMission}>
          ×
        </button>
      )}
      {mission.kind === "flow" && play.kind === "flow" && <FlowCard world={world} mission={mission} play={play} />}
      {mission.kind === "riddle" && play.kind === "riddle" && <RiddleCard world={world} mission={mission} play={play} />}
      {mission.kind === "blast" && play.kind === "blast" && <BlastCard world={world} mission={mission} play={play} />}
      {mission.kind === "change" && play.kind === "change" && <ChangeCard world={world} mission={mission} play={play} />}
    </aside>
  );
}
