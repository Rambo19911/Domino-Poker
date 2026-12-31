import { botChooser } from "@domino-poker/analyst/bots";
import { autoChooser, playToEnd, sha256, type Chooser, type MultiplayerRng } from "@domino-poker/core/multiplayer";
import { league } from "@domino-poker/shared";

import { createSimulationRng } from "../random.js";
import { collector, thinker, withSlips } from "./people.js";

/** Somebody who sees little ahead, and slips so often. */
const slipping = (share: number) => (rng: MultiplayerRng) => withSlips(thinker(30, 100, rng), share, rng);

/**
 * Who can sit in the seat of the league's player: the bots, and people as bots can play them. How
 * often those slip was found by trying, so that they come out near the points a day that the
 * concept gives them. A person has chance of their own; `alike` is as strong as `strong`, but
 * thinks as the club bots do.
 */
export const PLAYERS = {
  server: () => autoChooser,
  medium: () => botChooser("medium"),
  epic: () => botChooser("epic"),
  newcomer: slipping(0.47),
  average: slipping(0.32),
  good: slipping(0.13),
  strong: (rng) => collector(500, 2_000, rng),
  alike: (rng) => thinker(300, 2_000, rng)
} satisfies Record<string, (rng: MultiplayerRng) => Chooser>;
export type PlayerName = keyof typeof PLAYERS;

/** So many days of a week have tiles of one group. */
const WEEK = 7;
const FIRST_DAY = Date.UTC(2027, 0, 4);
const DAY_MS = 86_400_000;

/** The tiles and the dealers of a day, made as the league makes them. */
function gameOf(nth: number) {
  const seed = sha256(new TextEncoder().encode(`league-weeks|${Math.floor(nth / WEEK)}`));
  const day = league.dayOf(FIRST_DAY + nth * DAY_MS);
  return { gameId: "league", seed: league.daySeed(seed, day), numberOfRounds: league.LEAGUE_CONFIG.rounds, dealers: league.dayDealers(seed, day) };
}

const sit = (who: PlayerName, nth: number): Chooser => PLAYERS[who](createSimulationRng(`${who}|${nth}`));

/** The points of this player on a day of the league, against three of the server's bots. */
export async function playDay(who: PlayerName, nth: number): Promise<number> {
  const { coreState } = await playToEnd(gameOf(nth), [sit(who, nth), autoChooser, autoChooser, autoChooser]);
  return coreState.players[0]!.totalScore;
}

/** The points of four at one table, in the order they are given. Each game they sit one seat further on. */
export async function playTable(four: readonly PlayerName[], nth: number): Promise<number[]> {
  const seatOf = (index: number): number => (index + nth) % four.length;
  const seats: Chooser[] = [];
  four.forEach((who, index) => (seats[seatOf(index)] = sit(who, nth)));
  const { coreState } = await playToEnd(gameOf(nth), seats as [Chooser, Chooser, Chooser, Chooser]);
  return four.map((_, index) => coreState.players[seatOf(index)]!.totalScore);
}
