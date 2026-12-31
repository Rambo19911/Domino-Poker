"use client";

import { useEffect, useState } from "react";

import { effectsAllowed } from "../effects/motion";

/** `part`: a tile is chosen, and the stage makes room for the answer. `rise`: the answer comes up. `told`: it stands. */
export type Phase = "ask" | "part" | "rise" | "told";

/** So long the highest column is on its way up. A lower one stops on the way, for all rise equally fast. */
export const RISE_MS = 1300;
/** So long the tiles go to their places: a moment longer than their transition (`.pzBody`, puzzles.css). */
const PART_MS = 440;

/** What was answered before the screen was opened, or where nothing may move, is told at once. */
export function usePhase(isChosen: boolean, isAnswered: boolean): Phase {
  const [isStill] = useState(() => !effectsAllowed());
  const [answer, setAnswer] = useState<"part" | "rise" | "told">(isAnswered || isStill ? "told" : "part");
  useEffect(() => {
    if (!isAnswered || answer === "told") return undefined;
    const timer = setTimeout(() => setAnswer(answer === "part" ? "rise" : "told"), answer === "part" ? PART_MS : RISE_MS);
    return () => clearTimeout(timer);
  }, [isAnswered, answer]);
  if (isAnswered) return answer;
  return isChosen ? "part" : "ask";
}
