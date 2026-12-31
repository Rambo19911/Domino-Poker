"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { soundEffects } from "../audio/soundEffects";
import type { TellPurse } from "../auth/usePurse";
import type { PuzzleAnswered } from "./puzzlesApi";

/** What an answer has paid, while the purse does not show it yet. */
interface Paid {
  readonly coins: number;
  readonly show: () => void;
}

/** Sends what the player chooses. The coins are seen in the purse once `onTold` says that the answer is, or the player has left. */
export function useAnswering(answer: (nth: number, choice: number) => Promise<PuzzleAnswered | null>, onBalanceChange: TellPurse) {
  const [sent, setSent] = useState<number | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [paid, setPaid] = useState<Paid | null>(null);
  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);
  useEffect(() => () => paid?.show(), [paid]);

  const choose = async (nth: number, choice: number): Promise<void> => {
    setSent(choice);
    setHasFailed(false);
    const said = await answer(nth, choice);
    if (said === null) return setHasFailed(true);
    // Told now, while it is the server's latest word: of coins that come while the answer rises this sum does not know.
    const show = onBalanceChange(said.balance, said.coins);
    if (isHere.current) setPaid({ coins: said.coins, show });
    else show();
  };
  const onTold = useCallback((): void => {
    if (paid === null) return;
    setPaid(null);
    if (paid.coins > 0 && !document.hidden) soundEffects.play("coinClaim");
  }, [paid]);

  return { sent, hasFailed, choose, onTold };
}
