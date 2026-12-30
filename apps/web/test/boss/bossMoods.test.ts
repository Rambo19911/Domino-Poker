import { makeBid, type DominoTile, type GameState, type PlayedTile } from "@domino-poker/core";
import { describe, expect, it } from "vitest";

import { bossMoods } from "../../lib/boss/bossMoods";
import { startSpTable } from "../../lib/sp/spTable";

/** What the three bosses' faces show at each moment of a round, by what everyone at the table sees. */

const start = (): GameState => startSpTable({ numberOfRounds: 2, playerName: "Me" }, { lightning: false, eye: false }, ["A", "W", "R"]).game;
const tile = (side1: number, side2: number): DominoTile => ({ side1, side2 }) as DominoTile;

/** A trick in full, seat 0 being the player: each seat's tile, in the order they came. */
const PLAYER_BEATS_RAIDER: readonly (readonly [number, DominoTile])[] = [[1, tile(6, 5)], [2, tile(6, 4)], [3, tile(6, 6)], [0, tile(0, 0)]];
const RAIDER_TAKES: typeof PLAYER_BEATS_RAIDER = [[0, tile(6, 5)], [1, tile(6, 4)], [2, tile(6, 3)], [3, tile(0, 0)]];
const PLAYER_LEADS_AND_TAKES: typeof PLAYER_BEATS_RAIDER = [[0, tile(0, 0)], [1, tile(6, 4)], [2, tile(6, 3)], [3, tile(6, 5)]];

/** A table on which `before` tricks are over and one more has all its tiles, not counted yet. */
function table({ before, bids, taken, trick }: { before: number; bids: readonly number[]; taken: readonly number[]; trick: typeof PLAYER_BEATS_RAIDER }): GameState {
  const game = start();
  const plays: PlayedTile[] = trick.map(([playerIndex, each]) => ({ playerIndex, tile: each }) as PlayedTile);
  return {
    ...game,
    phase: "playing",
    players: game.players.map((player, seat) => ({ ...player, bid: bids[seat]!, tricksWon: taken[seat]! })),
    completedTricks: Array.from({ length: before }, () => plays),
    trickWinners: taken.flatMap((count, seat) => Array.from({ length: count }, () => seat)),
    currentTrick: plays,
    leadTile: trick[0]![1],
    requiredNumber: 6
  };
}

/** All of them together, seats 1 to 3. */
const moods = (game: GameState) => bossMoods(game).moods;

describe("the player's bid", () => {
  const bid = (tricks: number) => {
    const game = start();
    return moods(makeBid({ ...game, currentPlayerIndex: 0 }, tricks));
  };

  it("of a few tricks troubles nobody, of three the Warden, and of five all of them", () => {
    expect(moods(start())).toEqual([null, null, null]);
    expect(bid(2)).toEqual([null, null, null]);
    expect(bid(3)).toEqual([null, "suspicious", null]);
    expect(bid(5)).toEqual(["suspicious", "suspicious", "suspicious"]);
  });
});

describe("a trick", () => {
  it("that the player takes from under a boss shocks that boss, as soon as the tile is down", () => {
    const game = table({ before: 1, bids: [2, 1, 1, 1], taken: [0, 1, 0, 0], trick: PLAYER_BEATS_RAIDER });
    expect(moods(game)).toEqual([null, null, "shock"]);
  });

  it("that the player leads and takes shocks nobody: no boss had it", () => {
    expect(moods(table({ before: 1, bids: [2, 1, 1, 1], taken: [0, 1, 0, 0], trick: PLAYER_LEADS_AND_TAKES }))).toEqual([null, null, null]);
  });

  it("after which a boss's bid is out of reach enrages that boss, once", () => {
    const lost = { bids: [1, 3, 0, 0], trick: PLAYER_LEADS_AND_TAKES };
    expect(moods(table({ ...lost, before: 4, taken: [2, 0, 1, 1] }))).toEqual(["rage", null, null]);
    expect(moods(table({ ...lost, before: 5, taken: [3, 0, 1, 1] }))).toEqual([null, null, null]);
  });

  it("with which a boss puts the player's bid out of reach makes that boss laugh", () => {
    expect(moods(table({ before: 4, bids: [3, 0, 0, 2], taken: [0, 2, 1, 1], trick: RAIDER_TAKES }))).toEqual([null, null, "laugh"]);
  });

  it("that takes the player over the bid makes the Warden laugh, but not over a bid of none: that one brings points", () => {
    expect(moods(table({ before: 3, bids: [1, 0, 0, 0], taken: [1, 1, 1, 0], trick: PLAYER_LEADS_AND_TAKES }))).toEqual([null, "laugh", null]);
    expect(moods(table({ before: 3, bids: [0, 0, 0, 0], taken: [0, 1, 1, 1], trick: PLAYER_LEADS_AND_TAKES }))).toEqual([null, null, null]);
  });
});

it("a round's end shows who kept the bid and who fell short; a bid of none and one passed show nothing", () => {
  const game = table({ before: 6, bids: [0, 2, 3, 0], taken: [1, 2, 2, 1], trick: PLAYER_LEADS_AND_TAKES });
  expect(moods(game)).toEqual(["triumph", "defeat", null]);
});

it("a match's end shows the winner's triumph and the others' defeat, all three's when the player has won", () => {
  const end = (scores: readonly number[]): GameState => {
    const game = start();
    return { ...game, phase: "gameEnd", players: game.players.map((player, seat) => ({ ...player, totalScore: scores[seat]! })) };
  };
  expect(moods(end([10, 90, 20, 30]))).toEqual(["triumph", "defeat", "defeat"]);
  expect(moods(end([100, 90, 20, 30]))).toEqual(["defeat", "defeat", "defeat"]);
});

it("one moment has one name: the same while its trick is counted, another with the next", () => {
  const whole = table({ before: 1, bids: [2, 1, 1, 1], taken: [0, 1, 0, 0], trick: PLAYER_BEATS_RAIDER });
  const counted: GameState = { ...whole, currentTrick: [], completedTricks: [...whole.completedTricks, whole.currentTrick], trickWinners: [...whole.trickWinners, 0], players: whole.players.map((player, seat) => (seat === 0 ? { ...player, tricksWon: 1 } : player)) };
  expect(bossMoods(counted).moment).toBe(bossMoods(whole).moment);
  const next = table({ before: 2, bids: [2, 1, 1, 1], taken: [1, 1, 0, 0], trick: PLAYER_BEATS_RAIDER });
  expect(bossMoods(next).moment).not.toBe(bossMoods(whole).moment);
});
