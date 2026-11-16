// The guided tour card: offers the tour when a world opens, then narrates
// each step while the player is flown from stop to stop.
import { SCORE } from "../game/missions/play";
import { useGame, type LoadedWorld } from "../game/store";
import { Clue } from "./Missions";
import { tourLength } from "../game/tour";

export function TourCard({ world }: { world: LoadedWorld }) {
  const mode = useGame((s) => s.tourMode);
  const at = useGame((s) => s.tourAt);
  const read = useGame((s) => s.read);
  const insideId = useGame((s) => s.interior?.buildingId ?? null);
  const checkpoint = useGame((s) => s.checkpoint);
  const missionsOn = useGame((s) => s.mode === "missions");
  const answerCheckpoint = useGame((s) => s.answerCheckpoint);
  const { tourStart, tourMove, tourStop, tourRestart, tourToggle } = useGame.getState();
  const { tour, model } = world;
  const step = tour.steps[at.step];
  if (mode === "off" || !step) return null;
  const count = tour.steps.length;

  if (mode === "offer") {
    return (
      <aside className="tour-card" aria-label="Guided tour">
        <p className="kicker">Guided tour{tour.generated && " · one stop per district"}</p>
        <h2>{at.step > 0 ? `Step ${at.step + 1}: ${step.title}` : `See ${model.name} in ${count} steps`}</h2>
        <p className="muted">
          {tourLength(tour)} stops. You are flown to each place and told what it is for. You can wander off
          at any time and pick the tour up again.
        </p>
        <div className="actions">
          <button type="button" className="primary" onClick={tourStart}>
            {at.step > 0 ? "Continue" : "Start the tour"} <kbd>N</kbd>
          </button>
          <button type="button" onClick={tourToggle}>
            Not now
          </button>
        </div>
      </aside>
    );
  }

  if (mode === "done") {
    return (
      <aside className="tour-card" aria-label="Guided tour">
        <p className="kicker">Guided tour</p>
        <h2>That was the tour</h2>
        <p className="muted">All {count} steps done. The rest of the city is yours to light up.</p>
        <div className="actions">
          <button type="button" onClick={tourRestart}>
            Start again
          </button>
          <button type="button" className="primary" onClick={tourToggle}>
            Close
          </button>
        </div>
      </aside>
    );
  }

  const stop = step.stops[at.stop];
  const rooms = (stop?.roomIds ?? []).map((id) => ({
    id,
    name: model.buildings.get(stop.buildingId)?.rooms.find((room) => room.node.id === id)?.node.name ?? id,
  }));
  const first = at.step === 0 && at.stop === 0;
  const last = at.step === count - 1 && at.stop >= step.stops.length - 1;
  // Missions mode: the step ends with a question about its places.
  const question = missionsOn && checkpoint?.step === at.step ? world.missions.checkpoints.get(at.step) : undefined;
  const picked = checkpoint?.picked ?? null;
  const asking = question !== undefined && picked === null;
  return (
    <aside className="tour-card" aria-label="Guided tour">
      <p className="kicker">
        Tour · step {at.step + 1} of {count}
      </p>
      <h2>{step.title}</h2>
      {/* While the question is open the narration is put away: it is what the question asks back. */}
      {!asking && <p className="narration">{step.description}</p>}
      {asking ? null : step.stops.length > 0 ? (
        <ul className="stops" aria-label="Places in this step">
          {step.stops.map((s, index) => (
            <li key={s.buildingId}>
              <button
                type="button"
                className={index === at.stop ? "current" : undefined}
                aria-current={index === at.stop}
                onClick={() => tourStop(index)}
              >
                {model.buildings.get(s.buildingId)?.node.name ?? s.buildingId}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">This step has no place on the map.</p>
      )}
      {rooms.length > 0 && !asking && (
        <p className="inside-hint">
          {insideId === stop.buildingId ? "Stand on the gold pads:" : "Go inside (Enter) and find:"}{" "}
          {rooms.map((room, index) => (
            <span key={room.id} className={read.has(room.id) ? "found" : undefined}>
              {index > 0 && ", "}
              {room.name}
            </span>
          ))}
        </p>
      )}
      {question && (
        <section className="checkpoint" aria-label="Question">
          <p className="kicker">Question · {SCORE.checkpoint} points</p>
          <h3>{question.question}</h3>
          {question.clue && (
            <blockquote>
              <Clue text={question.clue} />
            </blockquote>
          )}
          <ol className="options">
            {question.options.map((id, index) => (
              <li key={id}>
                <button
                  type="button"
                  disabled={picked !== null}
                  className={picked === null ? undefined : id === question.answerId ? "right" : id === picked ? "wrong" : undefined}
                  onClick={() => answerCheckpoint(id)}
                >
                  <kbd>{index + 1}</kbd>
                  <strong>{model.buildings.get(id)?.label ?? id}</strong>
                </button>
              </li>
            ))}
          </ol>
          {picked !== null && (
            <p className={picked === question.answerId ? "note ok" : "note bad"}>
              {picked === question.answerId ? "Right. " : "No. "}
              {question.why}
            </p>
          )}
        </section>
      )}
      <div className="actions">
        <button type="button" disabled={first} onClick={() => tourMove(-1)}>
          Back <kbd>P</kbd>
        </button>
        <button type="button" className="primary" onClick={() => tourMove(1)}>
          {question && picked === null ? "Skip" : last ? "Finish" : "Next"} <kbd>N</kbd>
        </button>
        <button type="button" className="quiet" onClick={tourToggle}>
          End tour
        </button>
      </div>
    </aside>
  );
}
