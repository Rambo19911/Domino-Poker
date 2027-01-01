"use client";

import { lettersSchema, social, type Letters } from "@domino-poker/shared";
import { z } from "zod";

import { LatestAnswer, useLatestAnswer, type AnswerNow } from "../friends/latestAnswer";
import { useSocialNews } from "../social/useSocial";

/** The player's talks, as the server told them last and with all that has come since. */
const latest = new LatestAnswer<Letters>("/letters", lettersSchema);

/** The lists with this talk as it is now: in its place by its last letter, or off them. */
export function withThread(letters: Letters, thread: social.ThreadRow): Letters {
  const others = (list: readonly social.ThreadRow[]) => list.filter(({ id }) => id !== thread.id);
  const put = (list: readonly social.ThreadRow[], isHere: boolean) => (isHere ? [...others(list), thread].sort((a, b) => b.last.at - a.last.at) : others(list));
  return { ...letters, threads: put(letters.threads, thread.state === "open" || thread.state === "waits"), requests: put(letters.requests, thread.state === "asks") };
}

/** What a talk has become, from the social line or from an answer to the player. Where that is not enough to know all, the server is asked. */
export function noteThread(token: string, thread: social.ThreadRow): void {
  const known = latest.known(token);
  if (known === null || latest.isBehind) void latest.ask(token);
  else latest.note(token, withThread(known, thread));
}

/** The line has opened again: what was said meanwhile was missed. */
const isNews = ({ type }: social.ServerMessage): boolean => type === "SOCIAL_STATE";

export function useLetters(token: string): AnswerNow<Letters> {
  useSocialNews((message) => {
    if (message.type === "SOCIAL_LETTER" || message.type === "SOCIAL_THREAD") noteThread(token, message.thread);
  });
  return useLatestAnswer(latest, token, isNews);
}

const met = new LatestAnswer("/letters/met", z.object({ met: z.array(social.personSchema) }));

/** Whom the player sat at a table with lately, the last one first; null: not known. */
export const useMetToday = (token: string): readonly social.Person[] | null => useLatestAnswer(met, token, isNews).said?.met ?? null;
