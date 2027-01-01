"use client";

import { lettersSchema, metTodaySchema, type Letters, type LettersFrom, type social } from "@domino-poker/shared";
import { useRef, useState } from "react";

import type { NoAnswer } from "../friends/deeds";
import { LatestAnswer, useLatestAnswer, type AnswerNow } from "../friends/latestAnswer";
import { useSocialNews } from "../social/useSocial";
import { chooseFrom } from "./lettersApi";

/** The player's talks, as the server told them last and with all that has come since. */
const latest = new LatestAnswer<Letters>("/letters", lettersSchema);

/** The lists with this talk as it is now: in its place by its last letter, or off them. */
export function withThread(letters: Letters, thread: social.ThreadRow): Letters {
  const others = (list: readonly social.ThreadRow[]) => list.filter(({ id }) => id !== thread.id);
  const put = (list: readonly social.ThreadRow[], isHere: boolean) => (isHere ? [...others(list), thread].sort((a, b) => b.last.at - a.last.at) : others(list));
  return { ...letters, threads: put(letters.threads, thread.state === "open" || thread.state === "waits"), requests: put(letters.requests, thread.state === "asks") };
}

export const askLetters = (token: string): void => void latest.ask(token);

/** What is so now, from the social line or from an answer to the player. Where that is not enough to know all, the server is asked. */
function note(token: string, now: (known: Letters) => Letters): void {
  const known = latest.known(token);
  if (known === null || latest.isBehind) askLetters(token);
  else latest.note(token, now(known));
}

/** What a talk has become. */
export const noteThread = (token: string, thread: social.ThreadRow): void => note(token, (known) => withThread(known, thread));

/** The line has opened again: what was said meanwhile was missed. */
const isNews = ({ type }: social.ServerMessage): boolean => type === "SOCIAL_STATE";

export function useLetters(token: string): AnswerNow<Letters> {
  useSocialNews((message) => {
    if (message.type === "SOCIAL_LETTER" || message.type === "SOCIAL_THREAD") noteThread(token, message.thread);
  });
  return useLatestAnswer(latest, token, isNews);
}

/**
 * The player's choice who may write to them: shown as it is pressed, and kept by the server. `from`: what the server said last.
 * One goes after another, and of those that wait only the last, so that what the server keeps is what was pressed last.
 */
export function useLettersFrom(token: string, from: LettersFrom) {
  const [{ wanted, problem }, setNow] = useState<{ readonly wanted: LettersFrom | null; readonly problem: NoAnswer | null }>({ wanted: null, problem: null });
  const [presses, before] = [useRef(0), useRef(Promise.resolve())];
  const choose = (next: LettersFrom): void => {
    const nth = ++presses.current;
    const isLast = (): boolean => nth === presses.current;
    setNow({ wanted: next, problem: null });
    before.current = before.current.then(async () => {
      if (!isLast()) return;
      const why = await chooseFrom(token, next);
      if (why === null) note(token, (known) => ({ ...known, from: next }));
      if (isLast()) setNow({ wanted: null, problem: why });
    });
  };
  return { chosen: wanted ?? from, problem, choose };
}

const met = new LatestAnswer("/letters/met", metTodaySchema);

/** Whom the player sat at a table with lately, the last one first; null: not known. */
export const useMetToday = (token: string): readonly social.Person[] | null => useLatestAnswer(met, token, isNews).said?.met ?? null;
