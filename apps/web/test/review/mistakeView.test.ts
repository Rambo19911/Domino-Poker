import { describe, expect, it } from "vitest";

import { chance, mistakeView, whyBetter } from "../../lib/review/mistakeView";
import type { ReviewedMove, ReviewMove } from "../../lib/review/reviewedMove";
import { shopTexts } from "../../lib/store/texts";
import { OBVIOUS_MISTAKES, reviewOf, type Position } from "./obviousMistakes";

const TRICK: Position = { why: "", lead: 1, bids: "0223", hand: "55 25 23 24 34 02 03", plays: "355 45 05 55", revealed: "1:366" };
const TRUMP: Position = { why: "", lead: 1, bids: "1311", hand: "11 01 23 24 34 02 25", plays: "00 12 13 11" };
const ownLead = OBVIOUS_MISTAKES.find(({ kind }) => kind === "lead")!;
const better = (tile: string): ReviewMove => ({ tile: { side1: Number(tile[0]), side2: Number(tile[1]) }, ...(tile[2] === undefined ? {} : { declaredNumber: Number(tile[2]) }) });

function look(position: Position, best: string, seat = 0) {
  const review = reviewOf(position, { seat });
  const index = review.decisions.length - 1;
  const move: ReviewedMove = { index, played: review.decisions[index]!.played, best: better(best), before: 0.2, after: 0.8, gap: 0.6, mistake: "plain", sureness: 3 };
  return { move, view: mistakeView(review, move) };
}

describe("the table at the moment of a mistake", () => {
  it("is what the player saw: the trick, what it asked for, and what each had bid and taken", () => {
    const { view } = look(TRICK, "25");
    expect(view).toMatchObject({ round: 1, trick: 1, asked: 5 });
    expect(view.trickTiles.map(({ seat, tile }) => [seat, tile.side1, tile.side2])).toEqual([[1, 3, 5], [2, 4, 5], [3, 0, 5]]);
    expect(view.seats.map(({ seat, bid, taken }) => [seat, bid, taken])).toEqual([[1, 2, 0], [2, 2, 0], [3, 3, 0], [0, 0, 0]]);
    expect(view.hand.filter(({ isPlayed }) => isPlayed).map(({ tile }) => tile)).toEqual([{ side1: 5, side2: 5 }]);
    expect(view.hand.filter(({ isBest }) => isBest).map(({ tile }) => tile)).toEqual([{ side1: 2, side2: 5 }]);
    expect(view.hand.filter(({ mayPlay }) => mayPlay)).toHaveLength(2);
    expect(view.seats.map(({ revealed }) => revealed)).toEqual([[], [], [{ side1: 6, side2: 6 }], []]);
  });

  it("says that a trump was asked for, and nothing where the player led", () => {
    expect(look(TRUMP, "01").view.asked).toBe("trump");
    const { view } = look(ownLead, "55");
    expect([view.asked, view.trickTiles]).toEqual([null, []]);
  });

  it("puts the player last and the one to their left first, whatever their seat", () => {
    expect(look(TRICK, "25", 2).view.seats.map(({ seat }) => seat)).toEqual([3, 0, 1, 2]);
  });
});

describe("the sentence", () => {
  it("tells the two apart by the number, when it is the same tile called by another", () => {
    const wrongNumber = OBVIOUS_MISTAKES.find(({ why }) => why.includes("0-6 by the wrong number"))!;
    const { move } = look(wrongNumber, "060");
    expect(whyBetter({ ...move, mistake: "lead" }, 3, shopTexts("en"), "en").replaceAll("\u2011", "-").replaceAll("\u00a0", " ")).toBe(
      "Leading 0-6 (6) gave the others control. With 0-6 (0) you would make your bid of 3 more often: 80% instead of 20%."
    );
  });
});

describe("a chance", () => {
  it.each([[0, "<1%"], [0.0099, "<1%"], [0.01, "1%"], [0.385, "39%"], [0.99, "99%"], [0.991, ">99%"], [1, ">99%"]])("%s is %s", (value, text) => {
    expect(chance(value, "en")).toBe(text);
  });
});
