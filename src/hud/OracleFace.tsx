// The oracle's face: a snowy owl in a small frame, drawn as SVG. The mood
// (idle, listening, thinking, speaking) is a data attribute that the CSS turns
// into a pose. Only the beak moves per frame, and it is written straight to the
// DOM, never through React state.
import { useEffect, useRef } from "react";
import { useAi } from "../game/ai/store";
import { beakPosition, beakStep, faceMood } from "../game/voice/face";
import { voiceLevel, voiceMetered } from "../game/voice/player";
import { useVoice } from "../game/voice/store";

/** How far the lower beak drops when fully open, in SVG units. */
const JAW_DROP = 3.6;

const quiet = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A beak level for a voice that cannot be measured: open and shut about 4 to 7 times a second, unevenly. */
function flapper() {
  let next = 0;
  let open = false;
  let level = 0;
  return (now: number): number => {
    if (now >= next) {
      open = !open;
      level = open ? 0.45 + Math.random() * 0.55 : 0;
      // A whole open and shut is 143 to 250 ms; each half gets a share of it.
      next = now + (71 + Math.random() * 54) * (0.7 + Math.random() * 0.6);
    }
    return level;
  };
}

export function OracleFace() {
  const phase = useVoice((s) => s.phase);
  const via = useVoice((s) => s.speaking?.via ?? null);
  const busy = useAi((s) => s.busy);
  const mood = faceMood({ phase, speaking: via !== null, busy });
  const frame = useRef<HTMLDivElement>(null);
  const jaw = useRef<SVGGElement>(null);

  const setBeak = (opening: number) => {
    const position = beakPosition(opening);
    jaw.current?.setAttribute("transform", `translate(0 ${(position * JAW_DROP).toFixed(2)})`);
    const gap = frame.current?.querySelector<SVGElement>(".mouth");
    gap?.setAttribute("opacity", position > 0 ? "1" : "0");
  };

  // The beak, only while she speaks.
  useEffect(() => {
    if (via === null) {
      setBeak(0);
      return;
    }
    const flap = flapper();
    let opening = 0;
    let last = performance.now();
    let raf = requestAnimationFrame(function tick(now) {
      const level = via === "openai" && voiceMetered() ? voiceLevel() : flap(now);
      opening = beakStep(level, opening, now - last);
      last = now;
      setBeak(opening);
      raf = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(raf);
      setBeak(0);
    };
  }, [via]);

  // Blinks at irregular intervals, by toggling a class: no re-render.
  useEffect(() => {
    if (quiet()) return;
    let timer: ReturnType<typeof setTimeout>;
    const blink = () => {
      const node = frame.current;
      if (node) {
        node.classList.remove("blinking");
        void node.offsetWidth;
        node.classList.add("blinking");
      }
      // Now and then a quick double blink.
      timer = setTimeout(blink, Math.random() < 0.2 ? 260 : 2200 + Math.random() * 4300);
    };
    timer = setTimeout(blink, 1800 + Math.random() * 2000);
    return () => clearTimeout(timer);
  }, []);

  const eye = (cx: number) => (
    <g transform={`translate(${cx} 33)`}>
      <g className="eye">
      <circle r="9.4" fill="#16102a" />
      <circle r="8" fill="#c9a6ff" opacity="0.35" filter="url(#of-glow)" />
      <circle r="7" fill="url(#of-iris)" />
      <g className="pupil">
        <circle r="3.3" fill="#120c22" />
        <circle cx="-1.4" cy="-1.6" r="1.1" fill="#fff" opacity="0.9" />
      </g>
      <circle className="lid" r="9.6" fill="#e3daf7" />
      </g>
    </g>
  );

  return (
    <div ref={frame} className="oracle-face" data-mood={mood} aria-hidden="true">
      <svg viewBox="0 0 72 72" width="72" height="72">
        <defs>
          <radialGradient id="of-back" cx="50%" cy="38%" r="75%">
            <stop offset="0" stopColor="#2a1d4d" />
            <stop offset="1" stopColor="#0b0814" />
          </radialGradient>
          <radialGradient id="of-iris" cx="50%" cy="50%" r="55%">
            <stop offset="0" stopColor="#e6d3ff" />
            <stop offset="0.7" stopColor="#c9a6ff" />
            <stop offset="1" stopColor="#9a72dd" />
          </radialGradient>
          <filter id="of-glow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="2.2" />
          </filter>
        </defs>
        <rect width="72" height="72" fill="url(#of-back)" />
        <g className="head">
          {/* Shoulders */}
          <path d="M4 74 C6 58 20 54 36 54 C52 54 66 58 68 74 Z" fill="#efe9ff" />
          <path d="M26 60 L30 66 M36 62 L38 70 M46 60 L43 67 M16 66 L19 71 M56 66 L53 71" stroke="#6f6591" strokeWidth="1.3" strokeLinecap="round" />
          {/* Head */}
          <ellipse cx="36" cy="35" rx="26" ry="24" fill="#efe9ff" />
          <path d="M20 17 C26 13 32 12 36 12 C40 12 46 13 52 17" fill="none" stroke="#6f6591" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M28 14 l1 3 M34 12.5 l0 3.5 M41 13 l-1 3 M47 15 l-1.5 2.5 M23 21 l2 2 M50 22 l-2 2" stroke="#6f6591" strokeWidth="1.3" strokeLinecap="round" />
          {/* Face disc */}
          <ellipse cx="36" cy="37" rx="22" ry="18.5" fill="#e3daf7" />
          {eye(25.5)}
          {eye(46.5)}
          {/* Beak: the dark gap shows when the lower half drops */}
          <path className="mouth" d="M32.5 46 L39.5 46 L36 53 Z" fill="#2b1633" opacity="0" />
          <g ref={jaw} className="jaw">
            <path d="M33 47 L39 47 L36 51.5 Z" fill="#d98a1f" />
          </g>
          <path d="M31.5 40.5 Q36 38 40.5 40.5 L36 49 Z" fill="#f2a93b" />
        </g>
      </svg>
    </div>
  );
}
