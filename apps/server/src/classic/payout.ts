/**
 * Who of the eligible gets what of the pot (design 07, "Izmaksa"; J16, J17,
 * J17a). Classic's own rule, though its numbers match MP's `splitPot`.
 *
 * The 2nd share is its percent of the pot (`CLASSIC_CONFIG.potSharePercent`,
 * the number the rules dialog shows) rounded down; the 1st share is the rest. A
 * lone eligible human is paid by absolute place, so behind a bot they get the
 * 2nd share and the 1st share burns. Shares and `burned` always add up to `pot`.
 */
import { CLASSIC_CONFIG } from "@domino-poker/core/classic";

/** One eligible human and their place in the standings, 0 = 1st (R12). */
export interface Ranked<T> {
  readonly place: number;
  readonly who: T;
}

export interface Payout<T> {
  readonly shares: readonly { readonly who: T; readonly amount: number }[];
  readonly burned: number;
}


/** `eligible` in the order of the standings. */
export function decidePayout<T>(pot: number, eligible: readonly Ranked<T>[]): Payout<T> {
  const second = Math.floor((pot * CLASSIC_CONFIG.potSharePercent.second) / 100);
  const shares = owed(pot, second, eligible).filter((share) => share.amount > 0);
  return { shares, burned: pot - shares.reduce((sum, share) => sum + share.amount, 0) };
}

function owed<T>(pot: number, second: number, eligible: readonly Ranked<T>[]): Payout<T>["shares"] {
  const [first, next] = eligible;
  if (first === undefined) {
    return [];
  }
  if (next === undefined) {
    return [{ who: first.who, amount: alone(first.place, pot, second) }];
  }
  return [
    { who: first.who, amount: pot - second },
    { who: next.who, amount: second }
  ];
}

/** A lone eligible human by absolute place: 1st takes all (J17), 2nd the 2nd share, 3rd and 4th nothing (J17a). */
function alone(place: number, pot: number, second: number): number {
  if (place === 0) {
    return pot;
  }
  return place === 1 ? second : 0;
}
