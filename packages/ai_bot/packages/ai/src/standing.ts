// What a round is worth to the game: the place it ends with. Near the end that is another thing than points.

import type { GameState, Seat, SeatTuple } from "@domino-poker/engine";
import { score } from "@domino-poker/engine";
import { USUAL_ROUNDS } from "./usualRounds.js";

// How the game stands as a round begins.
export type Standing = {
  // The points of each seat.
  totals: SeatTuple<number>;
  // How many rounds come after this one.
  roundsLeft: 0 | 1;
};

type Ended = Pick<GameState, "bids" | "taken" | "firstSeat">;
const SEATS = [0, 1, 2, 3] as const;

// The place of `seat`, 1 to 4, once `round` is played out. Where one more comes, a usual one is added; `nth` tells which,
// so that whoever counts up goes through all of them, and through all the seats. Two who are level then share their places.
export function placeAfter(round: Ended, seat: Seat, { totals, roundsLeft }: Standing, nth: number): number {
  const usual = USUAL_ROUNDS[nth % USUAL_ROUNDS.length]!;
  const endOf = (one: Seat): number => totals[one] + score(round.bids[one], round.taken[one]) + (roundsLeft === 0 ? 0 : usual[((one + nth) % 4) as Seat]);
  const own = endOf(seat);
  let place = 1;
  for (const other of SEATS) {
    const more = other === seat ? -1 : endOf(other) - own;
    if (more > 0) place += 1;
    else if (more === 0) place += roundsLeft === 1 ? 0.5 : Number(goesFirst(round, other, seat));
  }
  return place;
}

// Level at the end of the game: the higher bid of the last round goes first, then the more tricks, then who sits nearer after
// the one who led (`getStandings` of the game's own rules).
function goesFirst({ bids, taken, firstSeat }: Ended, one: Seat, other: Seat): boolean {
  const after = (seat: Seat): number => (seat - firstSeat + 3) % 4;
  return (bids[one] - bids[other] || taken[one] - taken[other] || after(other) - after(one)) > 0;
}
