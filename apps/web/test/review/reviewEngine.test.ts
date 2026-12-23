import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { compare, REVIEW, reviewMove } from "../../lib/review/reviewEngine";
import { summarize, type ReviewedMove, type ReviewOutcome } from "../../lib/review/reviewedMove";
import { playBotGame } from "./botGames";
import { OBVIOUS_MISTAKES, reviewOf, TRICKS_WITH_BID_0, written, type Position } from "./obviousMistakes";

/** Less thought than a player's own game gets, which is `reviewQuality.test.ts`: these are clear enough. */
const LIGHT = { ...REVIEW, full: 2500 };
const look = (review: MatchReview, index: number): ReviewOutcome => reviewMove(review, index, LIGHT);
const lastOutcome = (review: MatchReview): ReviewOutcome => look(review, review.decisions.length - 1);

function lastMove(review: MatchReview): ReviewedMove {
  const outcome = lastOutcome(review);
  if (!("gap" in outcome)) throw new Error(`not looked at: ${outcome.skipped}`);
  return outcome;
}

const because = (reason: string) => OBVIOUS_MISTAKES.find(({ why }) => why === reason)!;

describe("an obvious mistake", () => {
  it.each(OBVIOUS_MISTAKES)("is found: $why", (position) => {
    const { best, before, after, gap, mistake, sureness } = lastMove(reviewOf(position));
    expect(mistake).toBe(position.kind);
    expect(position.better).toContain(written(best));
    expect(gap).toBeCloseTo(after - before);
    expect(sureness).toBeGreaterThan(1);
  });

  it("is found wherever the player sits, and costs the same", () => {
    const position = because("needs one trick and throws 1-1 under 0-0");
    const { gap } = lastMove(reviewOf(position));
    for (const seat of [1, 2, 3]) {
      const there = lastMove(reviewOf(position, { seat }));
      expect(there.mistake).toBe("trump");
      expect(there.gap).toBeCloseTo(gap, 1);
    }
  });
});

describe("the chance to make the bid", () => {
  it("is never with the wrong last tile, and always with the right one", () => {
    expect(lastMove(reviewOf(because("the last tile, the last trick needed, the wrong number")))).toMatchObject({ before: 0, after: 1, gap: 1 });
  });

  it("comes out the same every time for a game, and hardly differs in another one just like it", () => {
    const position = because("needs one trick and throws 1-5 under 1-1");
    const once = lastMove(reviewOf(position));
    expect(lastMove(reviewOf(position))).toEqual(once);
    const again = lastMove(reviewOf(position, { matchId: "another" }));
    expect(again.gap).not.toBe(once.gap);
    expect(again.gap).toBeCloseTo(once.gap, 1);
  });
});

describe("a gap between two moves", () => {
  it("is a mistake from 8 % on when the looks agree", () => {
    expect(compare([0.5, 0.5, 0.5], [0.59, 0.59, 0.59])).toEqual({ before: 0.5, after: expect.closeTo(0.59), gap: expect.closeTo(0.09), sureness: expect.closeTo(1.125) });
    expect(compare([0.5, 0.5, 0.5], [0.57, 0.57, 0.57]).sureness).toBeLessThan(1);
  });

  it("is none, however wide, when the looks disagree as much", () => {
    expect(compare([0.3, 0.5, 0.7], [0.5, 0.7, 0.9])).toMatchObject({ gap: expect.closeTo(0.2), sureness: expect.closeTo(0.2 / (2 * Math.sqrt(0.08))) });
  });
});

describe("tiles that lie face up", () => {
  /**
   * The last trump, 0-1, takes 6-6 unless its holder also has 0-6, the last six, and has to follow.
   * The player to the right has no trump: they did not follow 1-1.
   */
  const leads = (last: string, revealed?: string): Position => ({
    why: "needs one of the last two tricks",
    lead: 0,
    bids: "6000",
    hand: "00 11 55 44 33 66 45",
    plays: `00 12 13 14  11 15 16 26  55 56 35 25  44 46 24 34  33 36 23 03  ${last}`,
    ...(revealed === undefined ? {} : { revealed })
  });
  const bothInOneHand = "20:101 20:106";

  it("are where they lie: 6-6 may lose, but not once 0-1 and 0-6 are seen in one hand", () => {
    expect(lastMove(reviewOf(leads("66"))).before).toBeLessThan(0.5);
    expect(lastMove(reviewOf(leads("66", bothInOneHand))).before).toBe(1);
  });

  it("make a mistake of a tile that was none before they were seen", () => {
    expect(lastMove(reviewOf(leads("454"))).mistake).toBeNull();
    const seen = lastMove(reviewOf(leads("454", bothInOneHand)));
    expect(written(seen.best)).toBe("66");
    expect(seen.mistake).toBe("plain");
  });
});

describe("what is never called a mistake", () => {
  it("a tile the rules left no choice about", () => {
    const review = reviewOf({ why: "", lead: 1, bids: "0223", hand: "55 25 23 24 34 02 03", plays: "244 14 46 34" });
    const only = { ...review, decisions: [{ ...review.decisions[0]!, legal: [review.decisions[0]!.played] }] };
    expect(look(only, 0)).toEqual({ index: 0, skipped: "forced" });
  });

  it.each(TRICKS_WITH_BID_0)("a trick taken with a bid of 0, which brings points: $why", (position) => {
    expect(lastMove(reviewOf(position)).mistake).toBeNull();
  });

  it("a tile played when the bid was lost already, by too many tricks or by too few left", () => {
    const tooMany = { ...because("needs none and leads a double"), bids: "1221" };
    const tooFew = { ...because("needs one trick, last to play, and does not take it"), bids: "6321" };
    for (const position of [tooMany, tooFew]) expect(lastOutcome(reviewOf(position))).toEqual({ index: 2, skipped: "decided" });
  });

  it("a tile played when the bid could no longer be made, by either number of the last tile", () => {
    const position = because("the last tile, the last trick needed, the wrong number");
    const last = { ...position, hand: "00 11 55 66 44 33 02", plays: position.plays.replace(/066$/u, "020") };
    expect(lastOutcome(reviewOf(last))).toEqual({ index: 6, skipped: "decided" });
  });

  // The bot plays and the review searches: some seconds, and more on a busy computer.
  it("hardly any tile the bot itself chose", { timeout: 30_000 }, () => {
    const review = playBotGame({ seed: "quick", rounds: 2, iterations: 4000 });
    const { reviewed, mistakes, forced, decided } = summarize(review.decisions.map((_decision, index) => look(review, index)));
    expect(reviewed).toBeGreaterThan(5);
    expect(reviewed + forced + decided).toBe(14);
    expect(mistakes).toBeLessThanOrEqual(1);
  });
});
