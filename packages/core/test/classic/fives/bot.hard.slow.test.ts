import { expect, it } from "vitest";
import { chooseMove, type fives } from "../../../src/classic";
import { winsOf } from "./bots";

/** Even would be 25 %. The first measurement was 56 % (169 matches), with moves of up to 71 ms. */
it("hard wins more than 32 % of 300 matches against three normal, and thinks less than 250 ms about a move", () => {
  let worst = 0;
  const timed: typeof fives.chooseFivesMove = (view, level, rng) => {
    const from = performance.now();
    const play = chooseMove(view, level, rng);
    worst = Math.max(worst, performance.now() - from);
    return play;
  };
  const wins = winsOf("hard", "normal", 300, timed);
  console.info(`hard against three normal: ${wins} of 300 won, the longest move ${worst.toFixed(0)} ms`);
  expect(wins / 300).toBeGreaterThan(0.32);
  expect(worst).toBeLessThan(250);
});
