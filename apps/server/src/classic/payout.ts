import type { Seat } from "./room.js";

/**
 * Who of the eligible gets what of the pot (design 07, "Izmaksa"; J16, J17,
 * J17a). Classic's own rule, though its numbers match MP's `splitPot`.
 *
 * The 2nd share is 30 % rounded down; the 1st share is the rest of the pot. A
 * share is by absolute place, so a lone eligible human behind a bot gets the
 * 2nd share and the 1st share burns. Shares and `burned` always add up to `pot`.
 */

export interface Payout {
  readonly shares: readonly { readonly seat: Seat; readonly amount: number }[];
  readonly burned: number;
}

/** In tenths, so the split is exact integer arithmetic. */
const SECOND_TENTHS = 3;

export function decidePayout(pot: number, standings: readonly Seat[], eligible: (seat: Seat) => boolean): Payout {
  const second = Math.floor((pot * SECOND_TENTHS) / 10);
  const winners = standings.filter(eligible).slice(0, 2);
  const shares = (winners.length === 1 ? alone(winners[0] as Seat, standings, pot, second) : shared(winners, pot, second)).filter(
    (share) => share.amount > 0
  );
  return { shares, burned: pot - shares.reduce((sum, share) => sum + share.amount, 0) };
}

type Shares = Payout["shares"];

/** Two or more eligible: the best two share the pot. */
function shared(winners: readonly Seat[], pot: number, second: number): Shares {
  return winners.map((seat, rank) => ({ seat, amount: rank === 0 ? pot - second : second }));
}

/** One eligible: by their absolute place, 1st takes all (J17), 2nd the 2nd share, 3rd and 4th nothing (J17a). */
function alone(seat: Seat, standings: readonly Seat[], pot: number, second: number): Shares {
  const byPlace = [pot, second];
  return [{ seat, amount: byPlace[standings.indexOf(seat)] ?? 0 }];
}
