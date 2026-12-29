import { WALLET_LIMIT } from "@domino-poker/shared";

/** An amount of coins that is chosen or typed. 0: none yet. */

/** So much one press can move out of `coins` at most, to so many `times` each: no purse takes more. */
export const mostOf = (coins: number, times = 1): number => Math.min(Math.floor(coins / times), WALLET_LIMIT);

/** What becomes of `coins` when a sum goes: how many are missing for it, and how many stay. `null`: there are too few, or nobody knows yet how many there are. */
export function takenFrom(coins: number | null, sum: number): { readonly missing: number; readonly left: number | null } {
  if (coins === null) return { missing: 0, left: null };
  const missing = Math.max(0, sum - coins);
  return { missing, left: missing > 0 ? null : coins - sum };
}

const STEPS = Array.from({ length: String(WALLET_LIMIT).length }, (_, zeros) => [1, 5].map((times) => times * 10 ** zeros)).flat();
const OFFERED = 3;

/** Round amounts to choose from: the largest that are not more than `most`, the smallest first. */
export const roundAmounts = (most: number): readonly number[] => STEPS.filter((step) => step <= most).slice(-OFFERED);

/** The amount in what was typed, with whatever stands between its digits. It ends where no purse could hold more. */
export const amountIn = (typed: string): number => Number(typed.replaceAll(/\D/gu, "").slice(0, String(WALLET_LIMIT).length));

const digitsIn = (text: string): number => text.replaceAll(/\D/gu, "").length;

/** Where the cursor goes when `typed`, with the cursor at `cursor`, is written as `shown`: right behind the same digit. */
export function cursorIn(shown: string, typed: string, cursor: number): number {
  const digits = digitsIn(typed.slice(0, cursor));
  let place = 0;
  while (place < shown.length && digitsIn(shown.slice(0, place)) < digits) place += 1;
  return place;
}
