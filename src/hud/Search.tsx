// Search-and-teleport: type part of a file, function or district name and
// fly straight there.
import { useEffect, useMemo, useRef, useState } from "react";
import { searchWorld, type SearchHit } from "../game/search";
import { useGame, type LoadedWorld } from "../game/store";

export function Search({ world }: { world: LoadedWorld }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => searchWorld(world.model, query), [world, query]);

  // "/" jumps to the search box from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Slash" || e.metaKey || e.ctrlKey) return;
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      e.preventDefault();
      if (document.pointerLockElement) document.exitPointerLock();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (hit: SearchHit) => {
    const game = useGame.getState();
    if (hit.kind === "district") game.goToDistrict(hit.id);
    else game.goToBuilding(hit.id);
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
  };

  return (
    <div className="search">
      <input
        ref={inputRef}
        type="search"
        placeholder="Search files, functions, districts…  ( / )"
        aria-label="Search the city"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setActive((i) => Math.min(hits.length - 1, i + 1));
          else if (e.key === "ArrowUp") setActive((i) => Math.max(0, i - 1));
          else if (e.key === "Enter" && hits[active]) go(hits[active]);
          else if (e.key === "Escape") e.currentTarget.blur();
          else return;
          e.preventDefault();
        }}
      />
      {open && query.trim() !== "" && (
        <ul role="listbox">
          {hits.length === 0 && <li className="empty">Nothing in this city matches.</li>}
          {hits.map((hit, i) => (
            <li key={`${hit.kind}:${hit.id}:${hit.title}:${i}`} role="option" aria-selected={i === active}>
              <button
                type="button"
                className={i === active ? "active" : undefined}
                // Before the input's blur closes the list.
                onPointerDown={(e) => {
                  e.preventDefault();
                  go(hit);
                }}
                onPointerEnter={() => setActive(i)}
              >
                <strong>{hit.title}</strong>
                <small>{hit.subtitle}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
