"use client";

import { useLayoutEffect, useRef, type CSSProperties } from "react";

import { EDGE, RIME, RIME_MS, SHEET } from "../../lib/crystal/frozenCrest";
import { once, quiet } from "../../lib/crystal/motion";
import { pieceStyle } from "../../lib/crystal/sheet";

const HALVES = RIME.map((piece) => pieceStyle(SHEET, piece, EDGE));

/** Rime on one tile of the stone: after `delay` it grows in from both ends, and melts. */
export function Rime({ delay, melts, style }: { readonly delay: number; readonly melts: number; readonly style?: CSSProperties }) {
  const rime = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const whole = rime.current!;
    for (const half of whole.querySelectorAll(".frozenRimeGrows")) {
      once(half, [{ transform: "scale(1.15, .12)", opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: "scale(1, 1.06)", opacity: 1 }], RIME_MS.grows, { delay, fill: "both", easing: "ease-out" });
    }
    once(whole, [{ opacity: 1 }, { opacity: 0 }], melts, { delay: delay + RIME_MS.grows, fill: "forwards" });
    return () => quiet(whole);
  }, [delay, melts]);
  return (
    <span ref={rime} className="frozenRime" style={style}>
      {HALVES.map((half, nth) => (
        <span key={nth} className="frozenRimeHalf">
          <span className="frozenRimeGrows">
            <i style={half} />
          </span>
        </span>
      ))}
    </span>
  );
}
