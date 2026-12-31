/**
 * Who plays best in the cup that is played, over all its tables, from what was found in the rounds that are over.
 * Pure: the rows and the findings in, the list out. A round that still plays has no findings, so nothing of it is here.
 */
import type { SeatNo } from "./draw.js";
import type { BestPlayer } from "./live.js";
import { livePlayer, type PlayedFacts } from "./liveTopics.js";

/** So many are told. */
export const BEST_PLAYERS = 3;
/** From so many rounds on: one alone is luck. */
export const BEST_FROM_ROUNDS = 2;

/** What was found of one person in a round that is over. */
export interface JudgedSeat {
  readonly seat: SeatNo;
  /** How many of the person's own bids and tiles were looked at. */
  readonly choices: number;
  /** Points they gave away in all, in tenths at the finest. */
  readonly lost: number;
  /** What the round brought them. */
  readonly points: number;
}

export interface JudgedRound {
  readonly stage: number;
  readonly tableNo: number;
  readonly seats: readonly JudgedSeat[];
}

interface Tally {
  readonly rounds: number;
  readonly choices: number;
  /** In tenths, so that two who lost the same are the same. */
  readonly lost: number;
  readonly points: number;
}

/** The people still in the cup who gave away the least for a choice, the best first. Of two who gave away the same, who has more points; then the smaller key. */
export function bestPlay(played: PlayedFacts, rounds: readonly JudgedRound[]): BestPlayer[] {
  const tallies = talliesOf(played, rounds);
  const people = new Map(played.tables.flatMap(({ seats }) => seats.flatMap((seat) => (seat.userId === null ? [] : [[seat.userId, seat] as const]))));
  return played.players
    .flatMap((fact) => {
      const [tally, person] = [tallies.get(fact.userId), people.get(fact.userId)];
      const counts = fact.state === "playing" && tally !== undefined && tally.rounds >= BEST_FROM_ROUNDS;
      return counts && person !== undefined ? [{ ...tally, player: livePlayer(person, fact) }] : [];
    })
    .sort((a, b) => a.lost * b.choices - b.lost * a.choices || b.points - a.points || (a.player.u < b.player.u ? -1 : 1))
    .slice(0, BEST_PLAYERS)
    .map(({ player, lost, choices }) => ({ ...player, lost: Math.round(lost / choices) / 10 }));
}

/** By account. A seat with nothing to look at has no round to count. */
function talliesOf(played: PlayedFacts, rounds: readonly JudgedRound[]): ReadonlyMap<string, Tally> {
  const seatsAt = new Map(played.tables.map(({ stage, tableNo, seats }) => [`${stage}/${tableNo}`, seats]));
  const tallies = new Map<string, Tally>();
  for (const { stage, tableNo, seats } of rounds) {
    for (const { seat, choices, lost, points } of seats) {
      const userId = seatsAt.get(`${stage}/${tableNo}`)?.[seat].userId;
      if (typeof userId !== "string" || choices === 0) continue;
      const before = tallies.get(userId) ?? { rounds: 0, choices: 0, lost: 0, points: 0 };
      tallies.set(userId, { rounds: before.rounds + 1, choices: before.choices + choices, lost: before.lost + lost * 10, points: before.points + points });
    }
  }
  return tallies;
}
