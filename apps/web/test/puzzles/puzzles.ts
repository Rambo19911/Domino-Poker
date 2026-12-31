import type { DominoTile } from "@domino-poker/core";
import type { PuzzleTally } from "@domino-poker/shared";

import type { DayPuzzle, PuzzleAnswer } from "../../lib/puzzles/puzzleView";

/** Small puzzles of our own, none of those that a player will ever get: for the tests. */

type Position = DayPuzzle["decision"];
type Reason = PuzzleAnswer["reasons"][number][number];

const tile = (name: string): DominoTile => ({ side1: Number(name[0]), side2: Number(name[2]) });

/** `2-4` or `2-4 by 4`, what it brings on average, how often the bid is made with it, and why it is worse than the best. */
type Option = readonly [move: string, points: number, makesBid: number, ...reasons: Reason[]];

export interface Known {
  readonly question: DayPuzzle;
  readonly solution: Omit<PuzzleAnswer, "choice">;
}

const moveOf = (name: string): Position["legal"][number] => {
  const [face, called] = name.split(" by ");
  return called === undefined ? { tile: tile(face!) } : { tile: tile(face!), declaredNumber: Number(called) };
};

/** `table`: the trick alone, each tile with the seat before it: `1: 3-5 by 3`. */
function known(id: string, { hand, table = [], bids, taken, options }: { readonly hand: string; readonly table?: readonly string[]; readonly bids: Position["bids"]; readonly taken: Position["tricksWon"]; readonly options: readonly Option[] }): Known {
  const tiles = hand.split(" ").map(tile);
  const prospects = options.map(([, points, makesBid]) => ({ points, ahead: points, makesBid, takesTrick: makesBid }));
  const best = prospects.reduce((one, { ahead }, other) => (ahead > prospects[one]!.ahead ? other : one), 0);
  return {
    question: {
      id: id.padEnd(16, "0"),
      decision: { round: 1, trick: 8 - tiles.length, hand: tiles, table: table.map((play) => ({ seat: Number(play[0]), ...moveOf(play.slice(3)) })), bids, tricksWon: taken, revealed: [], legal: options.map(([move]) => moveOf(move)) },
      answer: null
    },
    solution: { options: prospects, best, reasons: options.map(([, , , ...reasons]) => reasons) }
  };
}

const NOBODY: PuzzleTally = { answered: 0, right: 0 };

/** The puzzle as the server gives it once the player has chosen. `others`: those who have answered it too. */
export const answered = ({ question, solution }: Known, choice: number, others = NOBODY): DayPuzzle => ({
  ...question,
  answer: { choice, ...solution, found: { answered: others.answered + 1, right: others.right + (choice === solution.best ? 1 : 0) } }
});

const spares = (seat: number, needed: number): Reason => ({ kind: "opponentHelped", seat, needed, withTrick: false, makes: 0.6, bestMakes: 0.35 });
const needed: Reason = { kind: "neededTrickMissed", needed: 2, holds: 0.8 };

export const PUZZLES = {
  /** Three have played; three of seven tiles may follow. */
  follow: known("a1", {
    hand: "1-1 5-5 5-6 6-6 0-0 0-1 0-2",
    table: ["1: 3-5 by 3", "2: 3-3", "3: 2-3"],
    bids: [5, 0, 2, 3],
    taken: [0, 0, 0, 0],
    options: [
      ["1-1", 7.2, 0.2, spares(3, 3)],
      ["0-0", 6.8, 0.2, { kind: "trumpWasted", trump: tile("0-0"), lower: tile("0-1"), took: true }],
      ["0-1", 34.1, 0.5]
    ]
  }),
  /** Two tiles are left, and one player is still to come. */
  two: known("a2", {
    hand: "4-5 2-4",
    table: ["2: 3-4 by 4", "3: 0-4"],
    bids: [2, 0, 1, 3],
    taken: [1, 1, 1, 2],
    options: [
      ["4-5", 31.7, 0.9],
      ["2-4", 19.5, 0.3, { kind: "easyToBeat", beaters: 3, better: 1 }, needed]
    ]
  }),
  /** All seven may lead, four of them by either number. */
  seven: known("a3", {
    hand: "0-1 1-1 2-2 2-4 3-5 5-6 0-6",
    bids: [3, 1, 2, 0],
    taken: [0, 0, 0, 0],
    options: [
      ["0-1", 33.1, 0.4, needed],
      ["1-1", 36.8, 0.5, needed],
      ["2-2", 46.7, 0.8],
      ["2-4 by 2", 27.8, 0.35, needed],
      ["2-4 by 4", 27.9, 0.35, needed],
      ["3-5 by 3", 32.8, 0.45, needed],
      ["3-5 by 5", 33.3, 0.45, needed],
      ["5-6 by 5", 33.8, 0.45, needed],
      ["5-6 by 6", 36.3, 0.5, needed],
      ["0-6 by 0", 34.2, 0.5, needed],
      ["0-6 by 6", 31.9, 0.4, needed]
    ]
  }),
  /** Most of what can be chosen costs points. */
  below: known("a4", {
    hand: "1-3 4-4 2-3 0-5",
    bids: [4, 1, 2, 1],
    taken: [0, 1, 1, 1],
    options: [
      ["1-3", -0.3, 0.1, needed],
      ["4-4", 5.5, 0.2],
      ["2-3 by 2", -3.8, 0, needed],
      ["2-3 by 3", -3.4, 0, needed],
      ["0-5 by 0", -0.7, 0.1, needed],
      ["0-5 by 5", -2.6, 0, needed]
    ]
  }),
  /** The best tile is the wrong one too, called by its other number. */
  twice: known("a5", {
    hand: "2-4 0-3 1-6",
    bids: [2, 2, 1, 1],
    taken: [1, 1, 1, 1],
    options: [
      ["2-4 by 2", 12.4, 0.3, { kind: "otherNumber", number: 2, better: 4 }],
      ["2-4 by 4", 28.6, 0.85],
      ["0-3 by 0", 9.9, 0.2, needed],
      ["0-3 by 3", 11.2, 0.25, needed],
      ["1-6", 17.6, 0.45, { kind: "spentTooEarly", tile: tile("1-6") }]
    ]
  })
} as const;
