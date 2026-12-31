import { useCallback, useEffect, useRef, useState } from "react";

import { learn, NOTHING_KNOWN, type Known } from "./answer";
import type { Answer } from "./api";

type Asking<View> = readonly [known: Known<View>, ask: () => Promise<void>];

/** What a page knows of a question, and the way to ask it. `asked` tells one question from another. For a page that asks by a timer of its own. */
export function useKnown<View>(asked: string, question: () => Promise<Answer<View>>): Asking<View> {
  const [known, setKnown] = useState<Known<View>>(NOTHING_KNOWN);
  // Questions are numbered, so that a slow answer never takes the place of a newer one.
  const last = useRef(0);
  const lastAnswered = useRef(0);
  const ask = useCallback(async () => {
    const number = (last.current += 1);
    const answer = await question();
    if (number <= lastAnswered.current) return;
    lastAnswered.current = number;
    setKnown((before) => learn(before, answer, asked));
    // `question` is made from `asked`: it is another one only when that is.
  }, [asked]);
  // An answer to what is not asked any more comes to nobody.
  useEffect(() => () => void (lastAnswered.current = last.current), [asked]);
  return [known, ask];
}

/** Asks at once, and again when the question is another one. */
export function useAnswer<View>(asked: string, question: () => Promise<Answer<View>>): Asking<View> {
  const [known, ask] = useKnown(asked, question);
  useEffect(() => void ask(), [ask]);
  return [known, ask];
}
