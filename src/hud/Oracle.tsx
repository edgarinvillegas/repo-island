// The AI parts of the HUD: the oracle's chat, the notice shown before
// anything is sent to OpenAI, and the lesson played inside a building. None of
// it is mounted when the dev server has no OpenAI key.
import { useEffect, useMemo, useRef, useState } from "react";
import { parseAnswer } from "../game/ai/answer";
import { lessonScoreId, useAi, type LessonState } from "../game/ai/store";
import { SCORE } from "../game/missions/play";
import { useGame, type LoadedWorld } from "../game/store";
import { CodeExcerpt } from "./Indoors";
import { OracleFace } from "./OracleFace";
import { TalkButton } from "./Voice";

const SUGGESTIONS_AT = ["What does this file do, and who depends on it?", "How does a request get to this file?"];
const SUGGESTIONS = ["What does this project do, in a few sentences?", "Where does a request enter, and where does it go next?"];

/** Text written by the model: names in backticks are shown as code. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split("`").map((piece, index) => (index % 2 === 1 ? <code key={index}>{piece}</code> : <span key={index}>{piece}</span>))}
    </>
  );
}

/** The top bar's way to the oracle. */
export function OracleButton() {
  const enabled = useAi((s) => s.status?.enabled ?? false);
  const open = useAi((s) => s.oracleOpen);
  if (!enabled) return null;
  return (
    <button
      type="button"
      className="oracle-button"
      aria-pressed={open}
      title="Ask the oracle about the project (O). Answers come from OpenAI."
      onClick={() => (open ? useAi.getState().closeOracle() : useAi.getState().openOracle())}
    >
      Oracle
    </button>
  );
}

/** One answer: file names are links that inspect the building; a second click flies there. */
function Answer({ world, text, streaming }: { world: LoadedWorld; text: string; streaming: boolean }) {
  const parsed = useMemo(() => parseAnswer(world.model, text), [world, text]);
  const selectedId = useGame((s) => s.selectedId);
  const shown = useGame((s) => s.pathIds);
  const { select, goToBuilding, showPath } = useGame.getState();
  const link = (id: string, label: string, key: React.Key) => (
    <button
      key={key}
      type="button"
      className="name"
      title={id === selectedId ? "Fly there" : "Inspect it; click again to fly there"}
      onClick={() => (id === selectedId ? goToBuilding(id) : select(id))}
    >
      {label}
    </button>
  );
  const lit = parsed.path.length > 0 && parsed.path.join("\n") === shown.join("\n");
  return (
    <div className="answer">
      <p>
        {parsed.parts.map((part, index) =>
          part.buildingId ? link(part.buildingId, part.text, index) : part.code ? <code key={index}>{part.text}</code> : <span key={index}>{part.text}</span>,
        )}
        {streaming && <i className="caret" aria-hidden="true" />}
      </p>
      {parsed.path.length > 0 && !streaming && (
        <p className="path">
          <b>Path</b>{" "}
          {parsed.path.map((id, index) => (
            <span key={`${id}-${index}`}>
              {index > 0 && " → "}
              {link(id, world.model.buildings.get(id)?.label ?? id, id)}
            </span>
          ))}{" "}
          <button type="button" className="quiet" onClick={() => showPath(lit ? [] : parsed.path)}>
            {lit ? "Put it out" : "Light it"}
          </button>
        </p>
      )}
    </div>
  );
}

export function OraclePanel({ world }: { world: LoadedWorld }) {
  const open = useAi((s) => s.oracleOpen);
  const turns = useAi((s) => s.turns);
  const busy = useAi((s) => s.busy);
  const error = useAi((s) => s.error);
  const status = useAi((s) => s.status);
  const handsFree = useAi((s) => s.handsFree);
  const focusId = useGame((s) => s.interior?.buildingId ?? s.selectedId);
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const { ask, closeOracle, clearOracle } = useAi.getState();

  // A spoken question opens the panel without taking the keyboard: the player may be flying.
  useEffect(() => {
    if (open && !handsFree) input.current?.focus();
  }, [open, handsFree]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [turns]);

  if (!open || !status?.enabled) return null;
  const focus = focusId ? world.model.buildings.get(focusId) : undefined;
  const send = (text: string) => {
    if (!text.trim() || busy) return;
    ask(text);
    setDraft("");
  };
  return (
    <aside className="oracle" aria-label="Oracle">
      <header>
        <OracleFace />
        <div>
          <p className="kicker">Oracle · {status.model}</p>
          <h2>{focus ? `Ask about ${focus.label}` : `Ask about ${world.model.name}`}</h2>
        </div>
        <button type="button" className="close" aria-label="Close the oracle" onClick={closeOracle}>
          ×
        </button>
      </header>
      <div ref={log} className="log" aria-live="polite">
        {turns.length === 0 && (
          <>
            <p className="muted">
              The oracle answers from the project's graph and from the code of the file you are looking at. Inspect a
              building first to ask about it. File names in an answer are links.
            </p>
            <ul className="suggestions">
              {(focus ? SUGGESTIONS_AT : SUGGESTIONS).map((text) => (
                <li key={text}>
                  <button type="button" onClick={() => send(text)}>
                    {text}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {turns.map((turn, index) =>
          turn.role === "user" ? (
            <p key={index} className="question">
              {turn.text}
            </p>
          ) : (
            <Answer key={index} world={world} text={turn.text} streaming={busy && index === turns.length - 1} />
          ),
        )}
        {error && <p className="note bad">{error}</p>}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
      >
        <textarea
          ref={input}
          rows={2}
          value={draft}
          placeholder={focus ? `Ask about ${focus.label}, or anything else` : "Ask about the project"}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Keys typed here are not game keys.
            e.stopPropagation();
            if (e.key === "Escape") closeOracle();
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(draft);
            }
          }}
        />
        <div className="send">
          <button type="submit" className="primary" disabled={busy || !draft.trim()}>
            {busy ? "…" : "Ask"}
          </button>
          <TalkButton />
        </div>
      </form>
      <footer>
        <span className="muted">
          <kbd>O</kbd> oracle · {status.used} of {status.cap} AI requests used this session
        </span>
        <button type="button" className="quiet" disabled={turns.length === 0} onClick={clearOracle}>
          New conversation
        </button>
      </footer>
    </aside>
  );
}

/** Shown before the first thing is sent to OpenAI. */
export function AiNotice({ world }: { world: LoadedWorld }) {
  const pending = useAi((s) => s.pending);
  const model = useAi((s) => s.status?.model);
  const { acceptNotice, declineNotice } = useAi.getState();
  if (!pending) return null;
  return (
    <div className="ai-notice" role="dialog" aria-label="Source code is sent to OpenAI">
      <h2>This sends source code to OpenAI</h2>
      <p>
        The oracle, the lessons and the change missions are made by an OpenAI model ({model}), with the key from this
        project's <code>.env.local</code> or the environment. To answer, the game sends OpenAI:
      </p>
      <ul>
        <li>your question, and names and summaries of files from the graph of {world.model.name};</li>
        <li>the source code of the file you are looking at and of files the question seems to be about;</li>
        <li>for a lesson, the whole source of that one file;</li>
        <li>with the voice on (Settings): what you say while you hold X, and the text that is read aloud.</li>
      </ul>
      <p className="muted">
        Lessons, change missions and the tour's speech are saved in the game's <code>.cache</code> folder, so each is sent once. Nothing is written
        into the project itself. Without a key none of this exists.
      </p>
      <div className="actions">
        <button type="button" className="primary" onClick={acceptNotice}>
          Send and continue
        </button>
        <button type="button" onClick={declineNotice}>
          Not now
        </button>
      </div>
    </div>
  );
}

function LessonQuestions({ state }: { state: LessonState & { lesson: NonNullable<LessonState["lesson"]>; quiz: NonNullable<LessonState["quiz"]> } }) {
  const scores = useGame((s) => s.missionScores);
  const { lessonAnswer } = useAi.getState();
  const { index, picked } = state.quiz;
  const question = state.lesson.questions[index];
  const done = lessonScoreId(state.buildingId, index) in scores;
  return (
    <section className="checkpoint" aria-label="Question">
      <p className="kicker">
        Question {index + 1} of {state.lesson.questions.length} · {done && picked === null ? "answered before" : `${SCORE.checkpoint} points`}
      </p>
      <h3>
        <Rich text={question.question} />
      </h3>
      <ol className="options">
        {question.options.map((option, i) => (
          <li key={i}>
            <button
              type="button"
              disabled={picked !== null}
              className={picked === null ? undefined : i === question.answer ? "right" : i === picked ? "wrong" : undefined}
              onClick={() => lessonAnswer(i)}
            >
              <kbd>{i + 1}</kbd>
              <strong>
                <Rich text={option} />
              </strong>
            </button>
          </li>
        ))}
      </ol>
      {picked !== null && (
        <p className={picked === question.answer ? "note ok" : "note bad"}>
          {picked === question.answer ? "Right. " : "No. "}
          <Rich text={question.why} />
        </p>
      )}
    </section>
  );
}

/** "How it works in five steps", played on the diagram of the building the player is in. */
export function LessonCard({ world }: { world: LoadedWorld }) {
  const state = useAi((s) => s.lesson);
  const missionsOn = useGame((s) => s.mode === "missions");
  const { lessonMove, endLesson } = useAi.getState();
  if (!state) return null;
  const building = world.model.buildings.get(state.buildingId);
  if (!building) return null;
  const close = (
    <button type="button" className="close" aria-label="End the lesson" onClick={endLesson}>
      ×
    </button>
  );
  if (state.status !== "ready" || !state.lesson) {
    return (
      <aside className="pad-card lesson-card" role="status">
        {close}
        <p className="kicker">How it works · {building.label}</p>
        {state.status === "loading" ? (
          <p className="muted">Reading {building.node.name} and writing its lesson… The first time takes a few seconds; after that it is kept.</p>
        ) : (
          <p className="note bad">{state.error}</p>
        )}
      </aside>
    );
  }
  const { steps, questions } = state.lesson;
  if (state.quiz) {
    const last = state.quiz.index >= questions.length - 1;
    return (
      <aside className="pad-card lesson-card">
        {close}
        <p className="kicker">How it works · {building.label}</p>
        <LessonQuestions state={{ ...state, lesson: state.lesson, quiz: state.quiz }} />
        <div className="actions">
          <button type="button" onClick={() => lessonMove(-1)}>
            Back
          </button>
          <button type="button" className="primary" onClick={() => lessonMove(1)}>
            {state.quiz.picked === null ? "Skip" : last ? "Finish" : "Next"} <kbd>L</kbd>
          </button>
        </div>
      </aside>
    );
  }
  const step = steps[state.step];
  const room = step.roomId ? building.rooms.find((r) => r.node.id === step.roomId) : undefined;
  const lastStep = state.step >= steps.length - 1;
  return (
    <aside className="pad-card lesson-card">
      {close}
      <p className="kicker">
        How it works · {building.label} · step {state.step + 1} of {steps.length}
      </p>
      <h2>{step.title}</h2>
      <p>
        <Rich text={step.text} />
      </p>
      {room && (
        <p className="inside-hint">
          On the diagram: the gold pad, <b>{room.node.name}</b>.
        </p>
      )}
      {step.lines && building.node.filePath && <CodeExcerpt key={state.step} world={world} node={building.node} lines={step.lines} />}
      <div className="actions">
        <button type="button" disabled={state.step === 0} onClick={() => lessonMove(-1)}>
          Back
        </button>
        <button type="button" className="primary" onClick={() => lessonMove(1)}>
          {lastStep ? (missionsOn && questions.length > 0 ? "Questions" : "Finish") : "Next"} <kbd>L</kbd>
        </button>
      </div>
    </aside>
  );
}
