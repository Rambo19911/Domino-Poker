import { PUZZLE_COINS, STARTING_COINS } from "@domino-poker/shared";
import { expect } from "vitest";

import type { PuzzleAnswered, PuzzleDay } from "../../../src/puzzles/PuzzleService.js";
import { BEST, somePuzzle } from "../../puzzles/somePuzzle.js";
import { adminOf, idOf } from "../admin.js";
import { purse } from "../friends.js";
import type { Account, Server } from "../server.js";
import { story } from "../story.js";
import { expectCoinsToAddUp, playGame } from "../teams.js";

const today = (server: Server, who: Account): Promise<PuzzleDay> => server.ask<PuzzleDay>(who, "/daily/puzzles");
const choicesOf = ({ puzzles }: PuzzleDay): readonly (number | undefined)[] => puzzles.map(({ answer }) => answer?.choice);

export default story("the puzzles of a day that is begun under one release and finished after the return: paid once", async function* (live, rows) {
  const [ann, bob] = [await live.register("ann"), await live.register("bob")];
  let coins = STARTING_COINS;

  const next = yield;
  // For more than one day, if midnight comes while the releases take turns. A live server that knows puzzles may have its own.
  for (let n = 1; n <= 9; n++) {
    await rows("INSERT INTO puzzles (id, engine, puzzle, practice, place, added_at) VALUES ($1, 1, $2, 0, $3, 1) ON CONFLICT DO NOTHING", [somePuzzle(n).id, JSON.stringify(somePuzzle(n)), n]);
  }
  const { day } = await today(next, ann);
  const answer = (server: Server, who: Account, nth: number, choice: number): Promise<PuzzleAnswered> => server.ask<PuzzleAnswered>(who, "/daily/puzzles/answer", { day, nth, choice });
  expect((await answer(next, ann, 1, BEST)).coins).toBe(0);
  expect((await answer(next, ann, 2, 0)).coins).toBe(0);
  await answer(next, bob, 1, BEST);

  const liveAgain = yield;
  expect(await purse(liveAgain, ann)).toBe(coins);
  coins = await playGame(liveAgain, rows, ann);
  // The live release may know nothing of puzzles, so the database lets go of the answers by itself.
  const deleted = await idOf(rows, bob);
  await (await adminOf(liveAgain, rows)).deleteAccount(bob);

  const nextAgain = yield;
  expect(await rows("SELECT 1 FROM puzzle_answers WHERE user_id = $1", [deleted]), "the answers of bob, who is gone").toEqual([]);
  const begun = await today(nextAgain, ann);
  if (begun.day !== day) {
    // Midnight came while the releases took turns: a day that was not finished pays nothing, and nothing of it is in the new one.
    expect(choicesOf(begun)).toEqual([undefined, undefined, undefined]);
    expect(await purse(nextAgain, ann)).toBe(coins);
    return expectCoinsToAddUp(rows);
  }
  expect(choicesOf(begun)).toEqual([BEST, 0, undefined]);
  // The first answer holds, whatever is chosen after the return.
  expect(choicesOf((await answer(nextAgain, ann, 2, BEST)).day)).toEqual([BEST, 0, undefined]);
  coins += PUZZLE_COINS;
  const last = await answer(nextAgain, ann, 3, BEST);
  expect(last).toMatchObject({ coins: PUZZLE_COINS, balance: coins, day: { totals: { answered: 3, right: 2, bestRun: 0 } } });
  expect(await answer(nextAgain, ann, 3, 0)).toMatchObject({ coins: 0, balance: coins });
  await nextAgain.restart();
  expect(await answer(nextAgain, ann, 3, BEST)).toMatchObject({ coins: 0, balance: coins });
  expect(await purse(nextAgain, ann)).toBe(coins);
  await expectCoinsToAddUp(rows);
});
