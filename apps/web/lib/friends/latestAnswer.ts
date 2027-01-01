"use client";

import type { social } from "@domino-poker/shared";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { z } from "zod";

import { jsonInit, requestJson } from "../auth/authApi";
import { inTime } from "../daily/inTime";
import { Kept } from "../social/Kept";
import { useSocialNews } from "../social/useSocial";

/** What the page knows of one thing the server tells an account: the answer to the latest question that has one, or what the page has made of it since. */
export class LatestAnswer<Said> extends Kept<{ readonly token: string; readonly said: Said } | null> {
  private questions = 0;
  private answered = 0;

  constructor(
    private readonly path: string,
    private readonly schema: z.ZodType<Said>
  ) {
    super(null);
  }

  /** What is known of the account already; null: nothing. */
  known(token: string | null): Said | null {
    const known = this.get();
    return known !== null && known.token === token ? known.said : null;
  }

  /** Asks the server. Null: it did not answer, or not with this. */
  async ask(token: string): Promise<Said | null> {
    const nth = this.next();
    const answer = await requestJson<unknown>(this.path, inTime(jsonInit("GET", undefined, token)));
    const said = answer.ok ? this.schema.safeParse(answer.data).data : undefined;
    if (said === undefined) return null;
    this.tell(nth, token, said);
    return said;
  }

  /** A question is on its way or was never answered: there may be more than what is known. */
  get isBehind(): boolean {
    return this.questions > this.answered;
  }

  /** What is so now, by what the player has just done: an answer that is on its way meanwhile is older than that. */
  note(token: string, said: Said): void {
    this.tell(this.next(), token, said);
  }

  private next(): number {
    return ++this.questions;
  }

  /** An answer that was late, or of the account before, does not take the place of a newer one. */
  private tell(nth: number, token: string, said: Said): void {
    if (nth < this.answered) return;
    this.answered = nth;
    this.become({ token, said });
  }
}

/** What is known of the account, and nothing is asked. */
export const useKnown = <Said>(latest: LatestAnswer<Said>, token: string | null): Said | null => useSyncExternalStore(latest.subscribe, () => latest.known(token), () => null);

export interface AnswerNow<Said> {
  /** Null: not known yet. */
  readonly said: Said | null;
  /** The last question was not answered. What is known stays. */
  readonly hasFailed: boolean;
  /** Asks again. */
  readonly refresh: () => void;
}

/** What is known, asked for as the reader comes and again after each word of the social line that `isNews`. */
export function useLatestAnswer<Said>(latest: LatestAnswer<Said>, token: string | null, isNews: (message: social.ServerMessage) => boolean): AnswerNow<Said> {
  const [answer, setAnswer] = useState<{ readonly token: string; readonly hasFailed: boolean } | null>(null);
  const [times, setTimes] = useState(0);
  const refresh = useCallback(() => setTimes((before) => before + 1), []);

  useSocialNews((message) => {
    if (isNews(message)) refresh();
  });
  useEffect(() => {
    if (token === null) return undefined;
    let isOver = false;
    void latest.ask(token).then((said) => {
      if (!isOver) setAnswer({ token, hasFailed: said === null });
    });
    return () => {
      isOver = true;
    };
  }, [latest, token, times]);

  const said = useKnown(latest, token);
  return { said, hasFailed: answer !== null && answer.token === token && answer.hasFailed, refresh };
}
