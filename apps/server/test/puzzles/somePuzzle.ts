import { puzzleSchema, type Puzzle } from "@domino-poker/analyst/puzzleShape";

/** The move that is best in them, unless a test wants another. */
export const BEST = 1;

/** A puzzle that nobody has worked out: its numbers say nothing, only its shape is right. `n` names it; `best`: of three moves. */
export function somePuzzle(n: number, best = BEST): Puzzle {
  const [low, high] = [{ side1: 2, side2: 3 }, { side1: 4, side2: 5 }];
  const worse = { points: 1.5, ahead: -3.25, makesBid: 0.1, takesTrick: 0.4 };
  return puzzleSchema.parse({
    id: n.toString(16).padStart(16, "0"),
    decision: {
      round: 1,
      trick: 1,
      hand: [low, high],
      table: [],
      bids: [1, 2, 3, 1],
      tricksWon: [0, 0, 0, 0],
      revealed: [],
      legal: [{ tile: low, declaredNumber: 2 }, { tile: high, declaredNumber: 5 }, { tile: high, declaredNumber: 4 }]
    },
    options: [0, 1, 2].map((move) => (move === best ? { points: 12.5, ahead: 9, makesBid: 0.875, takesTrick: 0.5 } : worse)),
    best,
    reasons: [0, 1, 2].map((move) => (move === best ? [] : [{ kind: "easyToBeat", beaters: 4, better: move }]))
  });
}
