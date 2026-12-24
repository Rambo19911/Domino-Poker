import { NO_PASSES, type fives, type Hand, type Seat } from "@domino-poker/core/classic";

import type { SpMatch } from "../../../lib/classic/spMatch";
import { tile } from "../fixtures";

const laid = (arm: fives.Arm | null, near: number, far: number, seat: Seat) => ({ arm, near, far, seat }) as fives.LaidTile;

/** The bots' tiles while a round goes on: AI 1 can play next. */
const BOTS: readonly [Hand, Hand, Hand] = [[tile(3, 6), tile(1, 1)], [tile(4, 4), tile(0, 4)], [tile(0, 1), tile(6, 6)]];

/**
 * An All Fives match in its first round, the player to play. On the table is the double 5-5 with
 * 5-2 at its right: its ends are 10 and 2. The player's 3-5 goes to the double's other side: the
 * ends make 3 + 2, which scores 5, and the double, the round's spinner, has both sides then.
 */
export function fivesTurn({
  hand = [tile(3, 5), tile(2, 6)],
  bots = BOTS,
  table = [laid(null, 5, 5, 2), laid("right", 5, 2, 3)],
  totals = [0, 0, 0, 0],
  round = 1
}: {
  readonly hand?: Hand;
  readonly bots?: readonly [Hand, Hand, Hand];
  readonly table?: readonly fives.LaidTile[];
  readonly totals?: readonly [number, number, number, number];
  readonly round?: number;
} = {}): SpMatch<fives.FivesState> {
  return {
    settings: { rules: "fives", level: "normal", target: 150, seed: "fixture" },
    game: {
      rules: "fives",
      seed: "fixture",
      target: 150,
      totals,
      scoredAt: [0, 0, 0, 0],
      round,
      turnId: 40,
      gains: [],
      phase: { kind: "playing", hands: [hand, ...bots], laid: table, turn: 0, passesInRow: 0, lead: 2, passedOn: NO_PASSES }
    },
    lastEnd: null,
    beat: { kind: "turn", picked: null },
    revealed: []
  };
}

/** Nobody holds a 2, a 3 or a 5 after the player's 3-5: the round is blocked. */
export const NOBODY_FITS: readonly [Hand, Hand, Hand] = [[tile(1, 1)], [tile(4, 4), tile(0, 4)], [tile(6, 6)]];
