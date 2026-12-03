// The Note editor shared by the building info panel (outdoors) and the inside card.
import { useState } from "react";
import { NOTE_MAX } from "../game/progress";
import { useGame } from "../game/store";

/** The building's Note: its text, and an inline editor to write, change or clear it. */
export function NoteBox({ buildingId }: { buildingId: string }) {
  const note = useGame((s) => s.notes[buildingId]);
  const setNote = useGame((s) => s.setNote);
  const [draft, setDraft] = useState<string | null>(null);

  if (draft === null) {
    return (
      <section className="note">
        {note && <p className="note-text">{note}</p>}
        <button type="button" className="go" onClick={() => setDraft(note ?? "")}>
          {note ? "Edit note" : "Add note"}
        </button>
      </section>
    );
  }

  const saveDraft = () => {
    // Blank text takes the Note down.
    setNote(buildingId, draft);
    setDraft(null);
  };
  return (
    <section className="note">
      <textarea
        aria-label="Note"
        autoFocus
        rows={4}
        maxLength={NOTE_MAX}
        value={draft}
        placeholder="What did you learn about this Building?"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          // The editor has the keyboard: Esc cancels here instead of closing the panel or leaving.
          e.stopPropagation();
          if (e.key === "Escape") {
            e.preventDefault();
            setDraft(null);
          }
        }}
      />
      <p className="note-bar">
        <span className="muted">{NOTE_MAX - draft.length} left</span>
        <button type="button" className="go" onClick={saveDraft}>
          Save
        </button>
        <button type="button" className="go" onClick={() => setDraft(null)}>
          Cancel <kbd>Esc</kbd>
        </button>
      </p>
    </section>
  );
}
