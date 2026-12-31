import { useCallback, useState } from "react";

/**
 * Tells the purse how many coins the account has by the server's latest word: at the moment that comes, never later.
 * `prize`: so many of them are seen only when the returned function is called, because what brings them is still being
 * shown (the wheel turns). Whatever else comes meanwhile is seen at once. Below nothing: so many are gone, and that is not
 * to be seen yet either (a spin of the slots that wins less than its bet).
 */
export type TellPurse<Sum = number> = (sum: Sum, prize?: number) => () => void;

interface Purse {
  /** `null`: nobody knows yet, or a guest's. */
  readonly sum: number | null;
  /** What of it is not to be seen yet. */
  readonly unseen: readonly { readonly until: object; readonly coins: number }[];
}

const seenOf = ({ sum, unseen }: Purse): number | null => (sum === null ? null : Math.max(0, unseen.reduce((left, { coins }) => left - coins, sum)));

/** The player's coins as the page shows them. `sum` is all of them, also what is not to be seen yet. */
export function usePurse(): readonly [seen: number | null, tell: TellPurse<number | null>, sum: number | null] {
  const [purse, setPurse] = useState<Purse>({ sum: null, unseen: [] });
  const tell = useCallback<TellPurse<number | null>>((sum, prize = 0) => {
    const until = {};
    setPurse((before) => {
      // A prize that the last sum had already (its first answer was lost) is not taken off again, nor a loss put back.
      const brought = (sum ?? 0) - (before.sum ?? 0);
      const coins = prize < 0 ? Math.max(prize, Math.min(0, brought)) : Math.min(prize, Math.max(0, brought));
      return { sum, unseen: coins === 0 ? before.unseen : [...before.unseen, { until, coins }] };
    });
    return () => setPurse((now) => ({ ...now, unseen: now.unseen.filter((one) => one.until !== until) }));
  }, []);
  return [seenOf(purse), tell, purse.sum];
}
