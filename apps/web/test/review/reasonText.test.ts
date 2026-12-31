import type { DominoTile } from "@domino-poker/core";
import { describe, expect, it } from "vitest";

import { bidWords, moveWords, share, type Words } from "../../lib/review/reasonText";
import type { BidReason, MoveReason } from "../../lib/review/gameAnalysis";
import { en } from "../../lib/locales/shop/en";
import { foundBid, foundMove } from "./findings";
import { exampleReview } from "../../lib/review/exampleReview";

const tile = (side1: number, side2: number): DominoTile => ({ side1, side2 });
const review = exampleReview();
const names = ["You", "Marta", "Janis", "AI 4"];
const isTile = (value: object): value is DominoTile => "side1" in value;
/** The sentences as they are read: a tile is its two numbers. */
const read = (words: readonly Words[]): string[] =>
  words.map(({ key, values }) =>
    en[key].replace(/\{(\w+)\}/gu, (_all, name: string) => {
      const value = values[name]!;
      if (typeof value !== "object") return String(value);
      return (Array.isArray(value) ? value : [value]).map((one: object) => (isTile(one) ? `${one.side1}-${one.side2}` : `${(one as { tile: DominoTile }).tile.side1}-${(one as { tile: DominoTile }).tile.side2}`)).join(" ");
    })
  );

describe("why a tile was worse", () => {
  const at = review.decisions.findIndex(({ legal }) => legal.length > 2);
  const why = (reason: MoveReason): string => read(moveWords(review, foundMove(review, at, { before: 0.2, after: 0.6, why: [reason] }), names, "en"))[0]!;

  it.each<[MoveReason, RegExp]>([
    [{ kind: "otherNumber", number: 3, better: 5 }, /by 5, not by 3/u],
    [{ kind: "trumpWasted", trump: tile(0, 0), lower: tile(1, 2), took: true }, /1-2 .*0-0/u],
    [{ kind: "trumpWasted", trump: tile(1, 1), lower: tile(0, 1), took: false }, /1-1 .*0-1/u],
    [{ kind: "aceNotLed", ace: tile(5, 5), holds: 0.83 }, /5-5 .*85%/u],
    [{ kind: "aceLedInVain", ace: tile(5, 5), holds: 0.31 }, /5-5 .*30%/u],
    [{ kind: "freeTrickMissed", because: "bidZero", holds: 0.9 }, /bid of 0.*5 points.*90%/u],
    [{ kind: "freeTrickMissed", because: "bidPassed", holds: 0.9 }, /more tricks than you bid.*5 points/u],
    [{ kind: "freeTrickMissed", because: "bidLost", holds: 0.9 }, /no longer.*5 points/u],
    [{ kind: "neededTrickMissed", needed: 2, holds: 0.7 }, /needed 2 more.*70%/u],
    [{ kind: "extraTrickTaken", holds: 0.6 }, /all the tricks you bid.*60%/u],
    [{ kind: "dangerousTileKept", tile: tile(4, 4) }, /4-4/u],
    [{ kind: "opponentHelped", seat: 1, needed: 2, withTrick: true, makes: 0.6, bestMakes: 0.4 }, /gave the trick to Marta.*2/u],
    [{ kind: "opponentHelped", seat: 2, needed: 0, withTrick: false, makes: 0.6, bestMakes: 0.4 }, /Janis makes the bid about 60% of the time.*about 40%/u],
    [{ kind: "easyToBeat", beaters: 7, better: 2 }, /7.*2/u],
    [{ kind: "spentTooEarly", tile: tile(6, 6) }, /6-6/u]
  ])("%j", (reason, sentence) => {
    expect(why(reason)).toMatch(sentence);
    expect(why(reason)).not.toContain("{");
  });

  it("says nothing of a choice that was good, whatever the search noted", () => {
    const good = foundMove(review, at, { before: 0.2, after: 0.35, grade: "good", why: [{ kind: "extraTrickTaken", holds: 0.6 }] });
    expect(moveWords(review, good, names, "en")).toEqual([]);
  });

  const options = (played: object, best: object) => review.decisions[at]!.legal.map((_one, nth) => ({ points: 10, ahead: 10, makesBid: 0.5, takesTrick: 0.5, ...(nth === 0 ? played : nth === 1 ? best : {}) }));
  const without = (played: object, best: object, loss: number) => read(moveWords(review, foundMove(review, at, { played: 0, best: 1, loss, grade: "mistake", options: options(played, best) }), names, "en"));

  it("without a reason tells what the numbers do: the bid is made more often", () => {
    expect(without({ makesBid: 0.34 }, { makesBid: 0.79, points: 22 }, 12)).toEqual([expect.stringMatching(/80%.*35%/u)]);
  });

  it("or less often, and still pays more", () => {
    expect(without({ makesBid: 0.79 }, { makesBid: 0.5, points: 22 }, 12)).toEqual([en.reviewLessOften]);
  });

  it("or that the others lose by it", () => {
    expect(without({ points: 20 }, { points: 21 }, 6)).toEqual([en.reviewOthersLess]);
  });

  it("or that there is no one reason", () => {
    expect(without({ points: 20 }, { points: 26 }, 6)[0]).toMatch(/no single reason/u);
  });
});

describe("why a bid was worse", () => {
  const options = (made: Readonly<Record<number, number>>) => Array.from({ length: 8 }, (_none, bid) => ({ points: 10, ahead: 10, makesBid: made[bid] ?? 0.1 }));
  const why = (bid: number, best: number, reasons: readonly BidReason[], made = {}) => read(bidWords(foundBid(1, 6, { bid, best, reasons, options: options(made) }), "en"));

  it.each<[BidReason, RegExp]>([
    [{ kind: "seldomHold", tiles: [tile(1, 6), tile(1, 5)], holds: 0.32 }, /1-6 1-5.*30%/u],
    [{ kind: "sureTiles", tiles: [tile(0, 0), tile(1, 1)], holds: 0.97 }, /0-0 1-1/u],
    [{ kind: "seldomMade", makes: 0.46, bestMakes: 0.72 }, /bid of 3.*45%.*bid of 2.*70%/u],
    [{ kind: "zeroPays", tricks: 1.24 }, /bid of 0.*5 points.*1/u]
  ])("%j", (reason, sentence) => {
    expect(why(3, 2, [reason])[0]).toMatch(sentence);
  });

  it("without a reason: a higher bid that is made nearly as often pays more", () => {
    expect(why(3, 4, [], { 3: 0.58, 4: 0.62 })).toEqual([expect.stringMatching(/4 nearly as often/u)]);
  });
});

describe("a chance", () => {
  it.each([[0, "5%"], [0.385, "40%"], [0.72, "70%"], [0.73, "75%"], [0.99, "95%"], [1, "95%"]])("in a sentence, %s is told as %s", (value, text) => {
    expect(share(value, "en")).toBe(text);
  });
});
