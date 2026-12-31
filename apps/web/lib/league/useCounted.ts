"use client";

import { useEffect, useState } from "react";

import { effectsAllowed } from "../effects/motion";

/** So long the points count up; then the own row moves (`--count-ms`, league.css). */
export const COUNT_MS = 700;

/** Counts up to `to` once, from the moment it is there; where nothing may move it is there at once. */
export function useCounted(to: number): number {
  const [counted, setCounted] = useState(() => (effectsAllowed() ? 0 : to));
  useEffect(() => {
    if (!effectsAllowed()) {
      setCounted(to);
      return undefined;
    }
    const began = performance.now();
    let frame = 0;
    const show = (): void => {
      const left = 1 - Math.min(1, (performance.now() - began) / COUNT_MS);
      setCounted(Math.round(to * (1 - left ** 3)));
      if (left > 0) frame = requestAnimationFrame(show);
    };
    frame = requestAnimationFrame(show);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return counted;
}
