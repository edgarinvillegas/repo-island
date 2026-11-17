// The voice parts of the HUD: the settings panel with the voice switch, the
// line that says what the voice is doing, and the hold-to-talk button.
import { useAi } from "../game/ai/store";
import { useTheme } from "../game/theme";
import { hasBrowserVoice } from "../game/voice/player";
import { useVoice, type SpeechSource } from "../game/voice/store";

/** The top bar's way to the settings. */
export function SettingsButton() {
  const open = useVoice((s) => s.settingsOpen);
  const on = useVoice((s) => s.on);
  return (
    <button type="button" aria-pressed={open} title="Settings: AI and the voice" onClick={() => useVoice.getState().toggleSettings()}>
      Settings{on && <i className="voice-dot" aria-label="voice on" />}
    </button>
  );
}

export function SettingsPanel() {
  const open = useVoice((s) => s.settingsOpen);
  const on = useVoice((s) => s.on);
  const ai = useAi((s) => s.status?.enabled ?? false);
  const models = useAi((s) => s.status?.voice ?? null);
  const available = useAi((s) => s.available);
  const aiOff = useAi((s) => s.off);
  const theme = useTheme((s) => s.theme);
  const miniature = useTheme((s) => s.miniature);
  const timeOfDay = useTheme((s) => s.timeOfDay);
  const { setOn, toggleSettings } = useVoice.getState();
  if (!open) return null;
  const mute = !ai && !hasBrowserVoice();
  return (
    <aside className="settings" aria-label="Settings">
      <header>
        <h2>Settings</h2>
        <button type="button" className="close" aria-label="Close settings" onClick={() => toggleSettings(false)}>
          ×
        </button>
      </header>
      <div className="choice" role="radiogroup" aria-label="Look">
        <b>Look</b>
        {(
          [
            ["city", "Sunny city"],
            ["neon", "Neon night"],
          ] as const
        ).map(([value, name]) => (
          <button key={value} type="button" role="radio" aria-checked={theme === value} onClick={() => useTheme.getState().setTheme(value)}>
            {name}
          </button>
        ))}
      </div>
      {theme === "city" && (
        <>
          <div className="choice wrap" role="radiogroup" aria-label="Time of day">
            <b>Time of day</b>
            {(
              [
                ["morning", "Morning"],
                ["midday", "Midday"],
                ["afternoon", "Afternoon"],
                ["sunset", "Sunset"],
                ["night", "Night"],
                ["cycle", "Day passes"],
              ] as const
            ).map(([value, name]) => (
              <button key={value} type="button" role="radio" aria-checked={timeOfDay === value} onClick={() => useTheme.getState().setTimeOfDay(value)}>
                {name}
              </button>
            ))}
          </div>
          <label className="switch">
            <input type="checkbox" role="switch" checked={miniature} onChange={(e) => useTheme.getState().setMiniature(e.target.checked)} />
            <span>
              <b>Miniature</b> {miniature ? "on" : "off"}
            </span>
          </label>
          <p className="muted gap">Blurs the top and bottom of the view, so the city looks like a model on a table.</p>
        </>
      )}
      {available && (
        <>
          <label className="switch">
            <input type="checkbox" role="switch" checked={!aiOff} onChange={(e) => useAi.getState().setOff(!e.target.checked)} />
            <span>
              <b>AI</b> {aiOff ? "off" : "on"}
            </span>
          </label>
          <p className="muted gap">
            {aiOff
              ? "Off: no oracle, lessons or change missions, and nothing is sent to OpenAI."
              : "The oracle, lessons and change missions, made by OpenAI. Switch off to play without them: nothing is sent."}
          </p>
        </>
      )}
      <label className="switch">
        <input type="checkbox" role="switch" checked={on} disabled={mute} onChange={(e) => setOn(e.target.checked)} />
        <span>
          <b>Voice</b> {on ? "on" : "off"}
        </span>
      </label>
      {ai ? (
        <ul>
          <li>
            Hold <kbd>X</kbd> to ask the oracle aloud, and let go to send. <kbd>X</kbd> also stops the voice.
          </li>
          <li>The oracle's answers, the tour and the lessons are read aloud.</li>
          <li>
            What you say and what is read go to OpenAI
            {models && (
              <>
                {" "}
                ({models.listen} listens, {models.speak} speaks as {models.name})
              </>
            )}
            . If the microphone is refused, you type as before.
          </li>
        </ul>
      ) : mute ? (
        <p className="muted">This browser has no voice of its own, and the dev server has no OpenAI key to speak with.</p>
      ) : (
        <ul>
          <li>The tour is read aloud by your browser's own voice.</li>
          <li>{available ? "Talking to the oracle needs AI switched on." : "Talking to the oracle needs an OpenAI key on the dev server."}</li>
        </ul>
      )}
      <p className="muted">Voice is off by default. Saved in this browser.</p>
    </aside>
  );
}

const SOURCE_NAMES: Record<SpeechSource, string> = { oracle: "the oracle's answer", tour: "the tour", lesson: "the lesson", hello: "the voice" };

/** What the voice is doing right now: listening, writing down, speaking, or what went wrong. */
export function VoiceStatus() {
  const on = useVoice((s) => s.on);
  const phase = useVoice((s) => s.phase);
  const speaking = useVoice((s) => s.speaking);
  const note = useVoice((s) => s.note);
  const ai = useAi((s) => s.status?.enabled ?? false);
  if (!on && !note) return null;
  let body: React.ReactNode = null;
  let tone = "";
  if (phase === "starting") body = "Opening the microphone…";
  else if (phase === "recording") {
    tone = " live";
    body = (
      <>
        <i className="rec" aria-hidden="true" /> Listening. Let go of <kbd>X</kbd> to send.
      </>
    );
  } else if (phase === "transcribing") body = "Writing down what you said…";
  else if (note) {
    tone = note.bad ? " bad" : "";
    body = note.text;
  } else if (speaking) {
    body = (
      <>
        <i className="bars" aria-hidden="true" /> Reading {SOURCE_NAMES[speaking.source]}
        {speaking.via === "browser" && ai ? " (browser voice)" : ""} ·{" "}
        <button type="button" onClick={() => useVoice.getState().hush()}>
          Stop{ai && <kbd>X</kbd>}
        </button>
      </>
    );
  }
  if (!body) return null;
  return (
    <p className={`voice-status${tone}`} role="status">
      {body}
    </p>
  );
}

/** Hold to talk, for the mouse: the same as holding X. */
export function TalkButton() {
  const on = useVoice((s) => s.on);
  const phase = useVoice((s) => s.phase);
  const { talkStart, talkEnd } = useVoice.getState();
  if (!on) return null;
  return (
    <button
      type="button"
      className={phase === "recording" ? "talk live" : "talk"}
      title="Hold to ask aloud, let go to send (or hold X anywhere)"
      aria-label="Hold to talk"
      disabled={phase === "transcribing"}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        talkStart();
      }}
      onPointerUp={talkEnd}
      onPointerCancel={talkEnd}
    >
      {phase === "recording" ? "● Listening" : "Hold to talk"}
    </button>
  );
}
