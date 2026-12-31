import { puzzleSchema } from "@domino-poker/analyst/puzzleShape";
import { puzzleDaySchema } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { STAGES } from "../../lib/puzzles/layout";
import { ownTiles } from "../../lib/puzzles/ownTiles";
import { reasonsOf, trickOf } from "../../lib/puzzles/puzzleView";
import { answered, PUZZLES } from "./puzzles";

const NAMES = ["You", "Left", "Opposite", "Right"];
const said = (name: keyof typeof PUZZLES, choice: number) => reasonsOf(PUZZLES[name].question.decision, { choice, ...PUZZLES[name].solution }, NAMES, "en");

describe("why a choice was worse", () => {
  it("is told of the tile that was chosen, not of another wrong one", () => {
    expect(said("follow", 0)).toEqual([{ key: "reviewHelped", values: { name: "Right", played: { tile: { side1: 1, side2: 1 } }, made: "60%", best: { tile: { side1: 0, side2: 1 } }, makes: "35%" } }]);
    expect(said("follow", 1)).toEqual([{ key: "reviewTrumpSpent", values: { trump: { tile: { side1: 0, side2: 0 } }, lower: { tile: { side1: 0, side2: 1 } } } }]);
  });
});

describe("the trick at the moment of the choice", () => {
  const { decision } = PUZZLES.two.question;

  it("has everybody's bid and tricks in the order of play, the player's own too", () => {
    expect(trickOf(decision).places.map(({ seat, bid, taken, isOwn }) => [seat, bid, taken, isOwn])).toEqual([[2, 1, 1, false], [3, 3, 2, false], [0, 2, 1, true], [1, 0, 1, false]]);
  });

  it("is the last one alone, when there were others before it", () => {
    const earlier = [0, 1, 2, 3].map((seat) => ({ seat, tile: { side1: 5, side2: seat }, ...(seat === 0 && { declaredNumber: 5 }) }));
    const now = trickOf({ ...decision, table: [...earlier, ...decision.table] });
    expect(now).toEqual(trickOf(decision));
    expect(trickOf({ ...decision, table: earlier }).places.map(({ seat, move }) => [seat, move])).toEqual([[0, null], [1, null], [2, null], [3, null]]);
  });
});

describe("the player's tiles", () => {
  it.each(Object.entries(STAGES))("stand where a hand stands on the %s stage until one is chosen, and where the columns come up from then on", (_name, stage) => {
    const { question } = PUZZLES.follow;
    const spots = stage.handSpots([true, false, false, false, true, true, false]);
    expect(ownTiles(question, "ask", stage).map(({ at }) => at)).toEqual(spots);
    const making = ownTiles(question, "part", stage);
    making.forEach(({ at, ways }, nth) => (ways.length === 0 ? expect(at).toEqual(spots[nth]) : expect([at.y, at.w]).toEqual([stage.shelf, stage.answer.w])));
  });
});

describe("the puzzles of the tests", () => {
  it.each(Object.entries(PUZZLES))("%s is one the server could send", (_name, known) => {
    const parts = puzzleDaySchema(puzzleSchema.shape);
    const day = { day: "20261231", serverNow: 1, endsAt: 2, puzzles: [known.question, answered(known, 0)], totals: { answered: 1, right: 0, bestRun: 0 } };
    expect(parts.parse(day)).toEqual(day);
    const { question, solution } = known;
    expect(puzzleSchema.safeParse({ id: question.id, decision: question.decision, ...solution }).error).toBeUndefined();
  });
});
