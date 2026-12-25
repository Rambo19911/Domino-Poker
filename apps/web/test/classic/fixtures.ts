import { NO_PASSES, type ClassicState, type End, type fives, type Hand, type PlacedTile, type Seat, type Tile } from "@domino-poker/core/classic";

import type { SpMatch } from "../../lib/classic/spMatch";

/** A tile as the engine holds it in a hand. */
export const tile = (side1: number, side2: number) => ({ side1, side2 }) as Tile;
/** A tile as it lies in the line; `seat`: who played it, unless the line does not say. */
export const placed = (left: number, right: number, seat?: Seat) => ({ left, right, ...(seat === undefined ? {} : { seat }) }) as PlacedTile;

export interface PlayingSetup {
  readonly hands: readonly [Hand, Hand, Hand, Hand];
  readonly line: readonly PlacedTile[];
  /** The ends the line's tiles were played at, in order: the first is always "left". Each later "left" moved the round's first tile one along. */
  readonly plays: readonly End[];
  readonly turn?: Seat;
  readonly totals?: readonly [number, number, number, number];
  readonly target?: number;
}

/** A match in the middle of a round, made by hand: the engine takes any state it could have made. */
export function midRound(setup: PlayingSetup): SpMatch {
  const turn = setup.turn ?? 0;
  const game: ClassicState = {
    rules: "classic",
    seed: "fixture",
    target: setup.target ?? 100,
    totals: setup.totals ?? [0, 0, 0, 0],
    round: 3,
    turnId: 40,
    gains: [],
    phase: {
      kind: "playing",
      hands: setup.hands,
      line: { tiles: setup.line, first: Math.max(0, setup.plays.filter((end) => end === "left").length - 1) },
      turn,
      passesInRow: 0,
      lead: 1,
      passedOn: NO_PASSES
    }
  };
  return {
    settings: { level: "normal", target: game.target, seed: "fixture" },
    game,
    lastEnd: setup.plays.at(-1) ?? null,
    beat: { kind: "turn", picked: null },
    revealed: []
  };
}

/** The same match, in which the player holds a tile charged with Lightning. */
export function withCharge(match: SpMatch, charged: Tile): SpMatch {
  return { ...match, game: { ...match.game, lightning: { seed: "fixture:lightning", charges: [{ seat: 0, fromRound: 1, tile: charged }], revealed: [] } } };
}

/**
 * The line 3-1 1-5 (its ends 3 and 5), played first 3-1 then 1-5 at the right, and the
 * human (seat 0) to play with: 3-5 (fits both ends), 0-3 (left only), 5-6 (right only),
 * 0-0 (neither). AI 1 holds 2-2 2-6, AI 2 holds 4-4 4-6, AI 3 holds 0-1 6-6.
 */
export function humanToPlay(): SpMatch {
  return midRound({
    hands: [
      [tile(3, 5), tile(0, 3), tile(5, 6), tile(0, 0)],
      [tile(2, 2), tile(2, 6)],
      [tile(4, 4), tile(4, 6)],
      [tile(0, 1), tile(6, 6)]
    ],
    line: [placed(3, 1), placed(1, 5)],
    plays: ["left", "right"]
  });
}

/**
 * The player's 0-3 blocks the line 0-…-5: nobody holds a 0 or a 5 after it. The player
 * keeps 6-6 (12), AI 2 4-4 4-6 (18), AI 3 1-6 2-4 (13); AI 1's hand is given.
 */
export const blocking = (ai1: readonly Tile[]) =>
  midRound({
    hands: [[tile(0, 3), tile(6, 6)], ai1, [tile(4, 4), tile(4, 6)], [tile(1, 6), tile(2, 4)]],
    line: [placed(3, 1), placed(1, 5)],
    plays: ["left", "right"]
  });

/** The player goes out with 5-6, the last tile, from these totals: AI 1 keeps 4, AI 2 8, AI 3 1. */
export const goingOut = (totals: readonly [number, number, number, number]) =>
  midRound({
    hands: [[tile(5, 6)], [tile(2, 2)], [tile(4, 4)], [tile(0, 1)]],
    line: [placed(3, 1), placed(1, 5)],
    plays: ["left", "right"],
    totals
  });

/**
 * All Fives' turn of the player: 3-1 and then 1-5 at its right are on the table, the ends 3 and 5, and AI 1 has a
 * tile for whatever the player puts down. 0-3 makes the ends 0 and 5: five points; 5-6 makes 3 and 6: none.
 */
export function fivesToPlay({ hands = FIVES_HANDS, ...more }: Partial<fives.FivesState> & { readonly hands?: fives.FivesPlayingPhase["hands"] } = {}): SpMatch<fives.FivesState> {
  const laid = [
    { arm: null, near: 3, far: 1, seat: 2 },
    { arm: "right", near: 1, far: 5, seat: 3 }
  ] as const;
  const game: fives.FivesState = {
    rules: "fives",
    seed: "fixture",
    target: 150,
    totals: [20, 0, 0, 0],
    scoredAt: [0, 0, 0, 0],
    round: 2,
    turnId: 40,
    gains: [],
    phase: { kind: "playing", hands, laid, turn: 0, passesInRow: 0, lead: 2, passedOn: NO_PASSES },
    ...more
  };
  return { settings: { rules: "fives", level: "normal", target: game.target, seed: "fixture" }, game, lastEnd: null, beat: { kind: "turn", picked: null }, revealed: [] };
}
const FIVES_HANDS = [[tile(0, 3), tile(5, 6), tile(2, 2)], [tile(3, 3), tile(0, 5), tile(6, 1)], [tile(4, 4)], [tile(0, 1)]] as const;
