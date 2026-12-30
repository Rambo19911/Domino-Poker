import { SEATS } from "../classic/seats";
import type { Seat } from "../classic/types";
import { tileEquals } from "../dominoTile";
import { isSpent, mayOpen, openedByTeam, type EyeGame, type EyeState } from "../eye";
import type { RevealedTile } from "../reveal";
import type { DominoTile } from "../types";

/**
 * Crystal Eye on the Domino Poker state: how a game begins with it, and what
 * the players are told. An opened tile is told only while a back still lies over
 * it for the others: until it is played, or Lightning turns it up for everybody.
 */

/** Who plays with the Eye. The seed is a secret like the deal's; only people may be of a team. */
export type EyeSetup = Pick<EyeState, "seed" | "teams">;

/** The teams from outside; `undefined` if the seed is empty or not each of the four seats has a team's number or null. */
export function parseEyeSetup(input: unknown): EyeSetup | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const { seed, teams }: { readonly seed?: unknown; readonly teams?: unknown } = input;
  if (typeof seed !== "string" || seed.trim() === "" || !isFourTeams(teams)) return undefined;
  return { seed, teams };
}

function isFourTeams(teams: unknown): teams is EyeState["teams"] {
  return Array.isArray(teams) && teams.length === SEATS.length && teams.every((team) => team === null || Number.isInteger(team));
}

/** The start of a game. Where no seat has a team there is no Eye in the game at all. */
export function createEye(setup: EyeSetup | undefined): EyeState | undefined {
  if (setup === undefined || setup.teams.every((team) => team === null)) return undefined;
  return { seed: setup.seed, teams: setup.teams, opened: [] };
}

/** For everybody: how many tiles of each seat are open to somebody. Two teams with the same tile open are one. */
export function eyedCounts(game: EyeGame): readonly [number, number, number, number] {
  return [eyedOf(game, 0).length, eyedOf(game, 1).length, eyedOf(game, 2).length, eyedOf(game, 3).length];
}

/** For the seat itself: its tiles that are open to somebody, mates included. It is not told who opened them. */
export function eyedOf(game: EyeGame, seat: Seat): readonly DominoTile[] {
  const round = game.coreState.currentRound;
  const opened = (game.eye?.opened ?? []).filter((one) => one.round === round).map(({ tile }) => tile);
  return underBacks(game, seat).filter((tile) => isAmong(opened, tile));
}

/** For the seat itself: the tiles of others its team has open. Whoever draws the backs of a hand leaves these out. */
export function tilesSeenBy(game: EyeGame, seat: Seat): readonly RevealedTile[] {
  if (game.eye === undefined) return [];
  return openedByTeam(game.eye, game.coreState.currentRound, seat)
    .filter(({ target, tile }) => target !== seat && isAmong(underBacks(game, target), tile))
    .map(({ target, tile }) => ({ seat: target, tile }));
}

/** `ready`: a press is taken now. `spent`: used in the round being played. `waiting`: all the rest, between rounds too. */
export type OwnEye = "waiting" | "ready" | "spent";

/**
 * For the seat itself: how its Eye stands, or `undefined` if it plays without.
 * `isTurnRunning`: whether the game takes anything from the player to act; it
 * does not while the last trick is still being shown.
 */
export function ownEyeOf(game: EyeGame, seat: Seat, isTurnRunning: boolean): OwnEye | undefined {
  const { coreState, eye } = game;
  if (eye === undefined || eye.teams[seat] === null) return undefined;
  if (isSpent(eye, coreState, seat)) return "spent";
  return isTurnRunning && mayOpen(game, seat) ? "ready" : "waiting";
}

/** The tiles in a hand that Lightning has not turned up. */
function underBacks({ coreState, lightning }: EyeGame, seat: Seat): readonly DominoTile[] {
  const revealed = (lightning?.revealed ?? []).map(({ tile }) => tile);
  return (coreState.players[seat]?.hand ?? []).filter((tile) => !isAmong(revealed, tile));
}

function isAmong(tiles: readonly DominoTile[], one: DominoTile): boolean {
  return tiles.some((tile) => tileEquals(tile, one));
}
