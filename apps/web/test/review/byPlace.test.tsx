// @vitest-environment happy-dom
import { judgeBid } from "@domino-poker/analyst/reviewEngine";
import { matchReviewSchema, type MatchReview } from "@domino-poker/shared";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { RoundReview } from "../../components/review/RoundReview";
import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import { EXAMPLE_FINDINGS } from "../../lib/review/exampleFindings";
import { exampleReview } from "../../lib/review/exampleReview";
import { analyseGame, type BidAnalysis, type Findings, type MoveAnalysis } from "../../lib/review/gameAnalysis";
import { unpackReview, type PackedReview } from "../../lib/review/packedReview";
import { shopTexts } from "../../lib/store/texts";
import { foundBid } from "./findings";

/** Two rounds that leave the player 60 points behind the third place, and a last one in which they bid 5. */
const ROUNDS: PackedReview["rounds"] = [
  { lead: 2, bids: "0322", hand: "22232425261213", plays: "01 16 12 11 14 00 35 13 454 34 24 04 464 55 23 15 666 02 36 26 066 03 56 22 333 25 05 44" },
  { lead: 1, bids: "3313", hand: "03044546555623", plays: "252 22 02 23 444 11 45 24 666 56 26 36 066 46 13 05 14 34 00 03 01 04 15 33 16 35 12 55" },
  { lead: 3, bids: "5010", hand: "15162204050611", plays: "14 11 12 00 363 03 15 13 16 46 26 01 066 56 44 24 454 34 25 04 555 35 02 05 666 33 23 22" }
];
const LAST = 3;
const behind = (more: Partial<MatchReview> = {}): MatchReview =>
  matchReviewSchema.parse({ ...(unpackReview({ matchId: "behind", seat: 0, names: ["A", "B", "C", "D"], rounds: ROUNDS }) as MatchReview), ...more });

function show(review: MatchReview, findings: Findings, round: number, locale: Locale = "en"): void {
  const labels = getAppStrings(locale);
  const found = analyseGame(review, findings).rounds.find((one) => one.round === round)!;
  render(<RoundReview review={review} round={found} names={["You", "B", "C", "D"]} at={{ kind: "bid", round }} onBack={() => {}} onStep={{ previous: null, next: null }} labels={labels} text={shopTexts(locale)} locale={locale} />);
}
const showBid = (review: MatchReview, bid: BidAnalysis, locale?: Locale): void => show(review, { bids: [bid], moves: [] }, bid.round, locale);
const words = () => document.querySelector(".reviewJudged")!.textContent!;
const marked = () => [...document.querySelectorAll(".reviewChart li")].flatMap((column, bid) => (column.querySelector(".reviewSign") === null ? [] : [`${bid} ${column.getAttribute("data-mark")}`]));

/** What each bid brings in the chart: `at` some of them so many points, the others none. */
const bringing = (at: Readonly<Record<number, number>>): BidAnalysis["options"] => Array.from({ length: 8 }, (_none, bid) => ({ points: at[bid] ?? 0, ahead: at[bid] ?? 0, makesBid: 0.5 }));
const RIGHT = { bid: 5, best: 5, options: bringing({ 4: 40, 5: 33 }) } as const;
const NONE_BRINGS_MORE = "With this hand no bid brings clearly more than 5.";

afterEach(cleanup);

describe("a bid in the last two rounds", () => {
  it("that gives up points for the place is called right for it, and the bid with more points is named", () => {
    const review = behind();
    const found = judgeBid(review, LAST, "deep", { looks: 4, quick: 600, tile: 1500, bid: 1500, contenders: 4 });
    showBid(review, found);
    const shown = within(screen.getByRole("list", { name: /^Average points/u })).getAllByRole("listitem").map(({ textContent }) => Number(/about (\S+) points/u.exec(textContent!)![1]!.replace("−", "-")));
    expect(shown.indexOf(Math.max(...shown))).toBe(4);
    expect(words()).toContain("The best choice");
    expect(words()).toContain("Right for the final place, though a bid of 4 brings more points.");
    expect(words()).not.toContain("no bid brings");
  });

  it("that is worse for the place is laid beside the best one for it, not beside the one with the most points", () => {
    showBid(behind(), foundBid(LAST, 12, { bid: 7, best: 4, options: bringing({ 2: 30, 4: 22, 7: 10 }) }));
    expect(words()).toContain("Mistake, about 12 points lost");
    expect(words()).toContain("For the final place a bid of 4 is better, though a bid of 2 brings more points.");
    expect(words()).not.toContain("With this hand");
  });

  it("that is good, though another is a little better for the place, is not called the right one for it", () => {
    showBid(behind(), foundBid(LAST, 1.5, { bid: 5, best: 4, grade: "good", options: bringing({ 2: 30, 4: 22, 5: 20.5 }) }));
    expect(words()).toContain("For the final place a bid of 4 is better, though a bid of 2 brings more points.");
  });

  it("reads as before where the best one for the place brings the most points too, or as good as", () => {
    showBid(behind(), foundBid(LAST, 0, { ...RIGHT, options: bringing({ 4: 33.9, 5: 33 }) }));
    expect(words()).toContain(NONE_BRINGS_MORE);
    cleanup();
    showBid(behind(), foundBid(LAST, 7, { bid: 5, best: 4, options: RIGHT.options }));
    expect(words()).toContain("With this hand a bid of 4 brings about 7 points more.");
  });
});

describe("where the points are what counts, a bid reads as before:", () => {
  const { playedRounds } = behind();
  it.each([
    ["in an earlier round", { rounds: LAST + 2 }],
    ["in a game of the league", { matchId: "league:20261230" }],
    ["in a game of which a round before is not there whole", { playedRounds: playedRounds!.filter(({ round }) => round !== 1) }]
  ] as const)("%s", (_where, more) => {
    showBid(behind(more), foundBid(LAST, 0, RIGHT));
    expect(words()).toContain(NONE_BRINGS_MORE);
  });
});

describe("a bid that is not judged", () => {
  const ownBid = (isOwn: boolean) => behind().playedRounds!.map((one) => ({ ...one, ownBid: isOwn }));
  it.each([
    ["the clock made it", { playedRounds: ownBid(false) }, "The clock or a bot made this bid, so it is not judged."],
    ["nobody wrote down who made it", { playedRounds: undefined }, "This game was saved before bids were judged, so only the tiles are."]
  ] as const)("has no best one in its chart, and no word of the place: %s", (_why, more, said) => {
    showBid(behind(more), foundBid(LAST, 0, { ...RIGHT, grade: null }));
    expect(words()).toBe(`Bid${said}`);
    expect(marked()).toEqual([]);
  });

  it("differs from a judged one, whose chart marks it", () => {
    showBid(behind({ playedRounds: ownBid(true) }), foundBid(LAST, 7, { bid: 5, best: 4, options: RIGHT.options }));
    expect(marked()).toEqual(["4 best", "5 mistake"]);
  });
});

describe("a tile in the last two rounds", () => {
  const example = exampleReview();
  /** In the last round, its fifth trick: 0-6 brings some 11 points more. */
  const [ROUND, TRICK] = [7, 5];
  const found = EXAMPLE_FINDINGS.moves.find(({ index }) => example.decisions[index]!.round === ROUND && example.decisions[index]!.trick === TRICK)!;
  const showTile = (move: MoveAnalysis, review = example): void => {
    show(review, { bids: [], moves: [move] }, ROUND);
    fireEvent.click(screen.getAllByRole("tab")[TRICK]!);
  };
  /** The tiles are drawn: what a screen reader says of each stands in their place. */
  const told = () => [...document.querySelectorAll(".reviewJudged p")].map((line) => {
    const copy = line.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[aria-hidden]").forEach((drawn) => drawn.remove());
    return copy.textContent;
  });

  it("that gives up points for the place is called right for it, and the tile with more points is shown", () => {
    showTile(found);
    expect(words()).toContain("The best choice");
    expect(told()).toEqual(["Right for the final place, though 0-6 (0) brings more points."]);
  });

  it("that is worse for the place is laid beside the best one for it", () => {
    const { legal } = example.decisions[found.index]!;
    const other = legal.findIndex(({ tile }) => tile.side1 === 1 && tile.side2 === 4);
    showTile({ ...found, played: other, loss: 10.3, grade: "mistake", reasons: [{ kind: "spentTooEarly", tile: legal[other]!.tile }] });
    expect(told()).toEqual(["For the final place 2-4 (4) is better, though 0-6 (0) brings more points.", expect.stringContaining("later trick"), "The costliest moment of the round."]);
  });

  it("has no such words where the points count, or where none brings clearly more", () => {
    showTile(found, { ...example, rounds: ROUND + 2 });
    expect(told()).toEqual([]);
    cleanup();
    showTile({ ...found, options: found.options.map((one, nth) => ({ ...one, points: nth === found.best ? 30 : 30.9 })) });
    expect(told()).toEqual([]);
  });
});

it("says it in every language, with the two bids in their places", () => {
  const said = locales.map(({ code: locale }) => {
    cleanup();
    showBid(behind(), foundBid(LAST, 0, RIGHT), locale);
    return document.querySelector(".reviewJudged p")!.textContent!;
  });
  expect(said.filter((text) => !/4/u.test(text) || /[{}5]/u.test(text))).toEqual([]);
  // Of two neighbours the words may be the same, but none is left in English.
  expect(said.filter((text) => text.includes("final place"))).toHaveLength(1);
});
