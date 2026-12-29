"use client";

import { useLayoutEffect, useRef } from "react";

import { firstLandsIn, glide } from "../../lib/effects/coinFlight";
import { heart } from "../../lib/teams/useFlights";

const long = (part: number) => ({ transform: `scaleX(${part})` });

/** How much of a bar about the crystal is full, 0 to 1. It is seen to grow and to shrink: at once, or as the coins that are on their way to the crystal come in. */
export function Fill({ part }: { readonly part: number }) {
  const bar = useRef<HTMLElement>(null);
  const shown = useRef(part);
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = part;
    if (before === part) return undefined;
    const move = glide(bar.current, [long(before), long(part)], firstLandsIn(heart()));
    return () => move?.cancel();
  }, [part]);
  return <i ref={bar} style={long(part)} />;
}
