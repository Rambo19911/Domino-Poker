"use client";

import { useEffect, useState, type ReactNode } from "react";

import type { Locale } from "../lib/i18n";
import { countdownClock, countdownParts, shortDays, type CountdownParts } from "../lib/text/format";
import { FlockText } from "./FlockText";

/**
 * The time left until an instant, by the clock it is given. It ticks by itself,
 * once a second and exactly when the shown second changes, and only this
 * component is drawn again: nothing around it is. A text it is given is drawn
 * with the countdown's effect (`FlockText`): every countdown has it by itself.
 */
export function Countdown({
  until,
  now,
  children
}: {
  readonly until: number;
  /** The clock to count by: the server's. Must keep its identity between renders. */
  readonly now: () => number;
  readonly children: (parts: CountdownParts) => ReactNode;
}) {
  const [left, setLeft] = useState(() => until - now());

  useEffect(() => {
    let timer: number | undefined;
    const tick = (): void => {
      const msLeft = until - now();
      setLeft(msLeft);
      if (msLeft > 0) {
        // A started second is shown whole, so the next change is at the next whole second left.
        timer = window.setTimeout(tick, msLeft % 1000 || 1000);
      }
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [until, now]);

  const shown = children(countdownParts(left));
  return typeof shown === "string" ? <FlockText text={shown} /> : shown;
}

/** The running digits, with the days before them when there are any: "3d 04:12:09", "14:32". */
export function clockText(parts: CountdownParts, locale: Locale): string {
  const clock = countdownClock(parts);
  return parts.days > 0 ? `${shortDays(locale, parts.days)} ${clock}` : clock;
}
