import type { MatchReview, ReviewEyeTile } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import type { BidAnalysis, MoveAnalysis } from "../src/gameAnalysis.ts";
import { tricksOf } from "../src/gameView.ts";
import { EFFORT, judgeBid, judgeMove } from "../src/reviewEngine.ts";
import { OBVIOUS_MISTAKES, reviewOf, TRICKS_WITH_BID_0, written, type Position } from "./obviousMistakes.ts";

/** Less thought than a player's own game gets, which is `apps/web/test/review/reviewQuality.test.ts`: these are clear enough. */
const LIGHT = { ...EFFORT, quick: 600, tile: 1500, bid: 1500 };
const lastMove = (review: MatchReview): MoveAnalysis => judgeMove(review, review.decisions.length - 1, "deep", LIGHT);
const because = (reason: string) => OBVIOUS_MISTAKES.find(({ why }) => why === reason)!;
const legalAt = (review: MatchReview, { index }: MoveAnalysis) => review.decisions[index]!.legal.map(written);

describe("an obvious mistake", () => {
  it.each(OBVIOUS_MISTAKES)("is found, with what there is to say of it: $why", (position) => {
    const review = reviewOf(position);
    const found = lastMove(review);
    expect(position.better).toContain(legalAt(review, found)[found.best]);
    expect(found.grade).toMatch(/inaccurate|mistake/u);
    expect(found.loss).toBeCloseTo(found.options[found.best]!.ahead - found.options[found.played]!.ahead, 0);
    expect(found.reasons.map(({ kind }) => kind)).toContain(position.kind);
    expect(found.reasons.length).toBeLessThanOrEqual(2);
  });

  it("is found wherever the player sits, and costs the same", () => {
    const position = because("needs one trick and throws 1-1 under 0-0");
    const { loss } = lastMove(reviewOf(position));
    for (const seat of [1, 2, 3]) {
      const there = lastMove(reviewOf(position, { seat }));
      expect(there.reasons[0]).toMatchObject({ kind: "trumpWasted", trump: { side1: 1, side2: 1 }, lower: { side1: 0, side2: 1 }, took: false });
      expect(Math.abs(there.loss - loss)).toBeLessThan(2);
    }
  });
});

describe("a trick with nothing to lose", () => {
  /** The last to play. 5-5 takes the trick for certain; two tricks were played and lost before it. */
  const leavesTheTrick = (bids: string): Position => ({ why: "5-5 would take the trick", lead: 1, bids, hand: "01 16 55 25 02 03 23", plays: "00 12 13 01  11 14 15 16  565 45 35 25" });

  it.each(TRICKS_WITH_BID_0)("is no mistake to take with a bid of 0: $why", (position) => {
    expect(lastMove(reviewOf(position)).grade).toMatch(/best|good/u);
  });

  it.each([
    { because: "bidZero", bids: "0222" },
    { because: "bidLost", bids: "6222" }
  ])("is a mistake to leave: $because", ({ because: why, bids }) => {
    const found = lastMove(reviewOf(leavesTheTrick(bids)));
    expect(found.reasons).toContainEqual({ kind: "freeTrickMissed", because: why, holds: 1 });
    expect(found.loss).toBeGreaterThan(3);
  });

  it.each<Position>([
    leavesTheTrick("7222"),
    { why: "2-2 would hold, and is not led", lead: 0, bids: "7200", hand: "06 14 16 11 13 23 22", plays: "060 03 02 15  44 14 04 34  16 00 35 24  01 45 33 11  13 12 46 25  232" },
    { why: "a lead that is easy to beat", lead: 0, bids: "7111", hand: "15 16 36 35 13 34 14", plays: "15 11 00 33  22 44 16 02  366" }
  ])("is worth nothing to who lost a bid of 7, so no tile is wrong for the trick it takes or leaves: $why", (position) => {
    const found = lastMove(reviewOf(position));
    expect(found.options.map(({ points }) => points)).toEqual(found.options.map(() => -50));
    expect(found.reasons.filter(({ kind }) => kind !== "opponentHelped")).toEqual([]);
  });

  it("but not for its own sake: once the bid is passed, a double that will hold later may be kept", () => {
    // Played out 160 times by The Sage, 0-2 brings a point or two more than 4-4.
    const found = lastMove(reviewOf({ why: "", lead: 0, bids: "1221", hand: "00 11 44 02 23 25 03", plays: "00 12 13 14  11 01 15 16  022" }));
    expect(found.grade).toMatch(/best|good/u);
  });
});

it("a tile that was not among the first to be compared is, once it looks better than those", () => {
  const review = reviewOf(OBVIOUS_MISTAKES.find(({ why }) => why === "needs one trick and does not lead the tile that cannot lose")!);
  const index = review.decisions.length - 1;
  expect(judgeMove(review, index, "deep", { ...LIGHT, contenders: 0 }).best).toBe(judgeMove(review, index, "deep", LIGHT).best);
});

describe("the other players", () => {
  /** The player to the left has taken the first five tricks. 3-3 takes the sixth, 0-3 does not. */
  const twoLeft = (bids: string, plays: string): Position => ({ why: "", lead: 1, bids, hand: "01 16 25 36 04 33 03", plays: `00 12 13 01  11 14 15 16  55 45 35 25  66 56 46 36  44 34 24 04  ${plays}` });

  it("a trick given to the one who needed exactly it is told of, with who it was", () => {
    const found = lastMove(reviewOf(twoLeft("7600", "233 22 02 03")));
    expect(found.reasons).toContainEqual(expect.objectContaining({ kind: "opponentHelped", seat: 1, needed: 1, withTrick: true }));
  });

  /** Whole rounds, and the choice to look at: the tile gives the trick to `helped` more often, and this time `took` has it. */
  it.each([
    { why: "seat 3", index: 4, helped: 1, took: 3, lead: 3, bids: "3201", hand: "14 66 00 01 02 03 04", plays: "11 00 15 26  14 16 22 12  444 34 13 04  055 01 45 25  020 46 23 06  355 03 56 24  555 33 36 66" },
    { why: "seat 1", index: 5, helped: 2, took: 1, lead: 2, bids: "1220", hand: "56 66 00 01 02 03 22", plays: "11 46 00 14  01 15 13 55  16 12 36 66  233 04 34 03  355 56 25 05  022 24 06 33  266 44 45 22" },
    { why: "the player themselves", index: 3, helped: 1, took: 0, lead: 0, bids: "3100", hand: "24 12 13 14 15 00 01", plays: "00 11 66 16  01 02 46 26  15 03 55 35  242 04 36 23  12 05 33 22  13 06 45 25  14 56 44 34" }
  ])("a trick that went to $why is not told to have been given to the one it helps the most", ({ index, helped, took, ...round }) => {
    const review = reviewOf(round);
    const { trick } = review.decisions[index]!;
    expect(tricksOf(review, { round: 1, moves: [] })[trick - 1]!.winner).toBe(took);
    const told = judgeMove(review, index, "deep", LIGHT).reasons.find(({ kind }) => kind === "opponentHelped");
    expect(told).toMatchObject({ seat: helped, withTrick: false });
    const { makes, bestMakes } = told as { readonly makes: number; readonly bestMakes: number };
    expect(makes).toBeGreaterThan(bestMakes + 0.1);
  });

  it("leaving them with one too many is no mistake", () => {
    expect(lastMove(reviewOf(twoLeft("7500", "233 22 02 03"))).grade).toBe("best");
  });
});

interface Bidding {
  readonly hand: string;
  readonly lead: number;
  readonly bids: readonly [number, number, number, number];
  readonly eyeTiles?: readonly ReviewEyeTile[];
}

/** The bid of the first round of three, in which the player at seat 0 holds `hand`. `lead`: who opens it, and so bids last. */
function bidOf({ hand, lead, bids, eyeTiles }: Bidding, ownBid = true, depth: "quick" | "deep" = "deep"): BidAnalysis {
  const tiles = hand.split(" ").map((tile) => ({ side1: Number(tile[0]), side2: Number(tile[1]) }));
  // Tiles that others played before the player's first one: only who led matters.
  const spare = ["12", "13", "01", "16"].filter((tile) => !hand.includes(tile)).map((tile) => ({ tile: { side1: Number(tile[0]), side2: Number(tile[1]) } }));
  const table = Array.from({ length: (4 - lead) % 4 }, (_none, nth) => ({ seat: lead + nth, ...spare[nth]! }));
  const first = { round: 1, trick: 1, hand: tiles, table, bids: [...bids] as [number, number, number, number], tricksWon: [0, 0, 0, 0] as [number, number, number, number], revealed: [], legal: [{ tile: tiles[0]! }], played: { tile: tiles[0]! } };
  const review: MatchReview = { matchId: "bid", rounds: 3, seat: 0, names: ["A", "B", "C", "D"], decisions: [first], playedRounds: [{ round: 1, ownBid, plays: [...table, { seat: 0, tile: tiles[0]! }], ...(eyeTiles ? { eyeTiles: [...eyeTiles] } : {}) }] };
  return judgeBid(review, 1, depth, LIGHT);
}
const LEADS = 0;
const BIDS_FIRST = 3;
const OWNERS_SEVEN = "00 11 15 14 55 56 05";
const DOUBLES = "66 55 44 23 24 35 02";
const NOTHING = "02 03 24 25 34 35 46";

describe("a bid", () => {
  it("of 7 is the best with trumps from the top and a number of one's own, in the lead", () => {
    const found = bidOf({ hand: OWNERS_SEVEN, lead: LEADS, bids: [4, 1, 1, 1] });
    expect(found.best).toBe(7);
    // The verdict is right, the chance told is too low: The Sage, playing it 160 times, made it 94 times in 100.
    expect(found.options[7]!.makesBid).toBeGreaterThan(0.6);
    expect(found.grade).toBe("mistake");
    expect(found.reasons[0]).toMatchObject({ kind: "sureTiles" });
  });

  it("counts on no doubles when another leads, and on one or two in the lead", () => {
    const [first, last] = [BIDS_FIRST, LEADS].map((lead) => bidOf({ hand: DOUBLES, lead, bids: [3, 1, 2, 1] })) as [BidAnalysis, BidAnalysis];
    expect(first.loss).toBeGreaterThan(5);
    expect(first.reasons).toContainEqual(expect.objectContaining({ kind: "seldomHold", tiles: expect.arrayContaining([{ side1: 4, side2: 4 }]) }));
    expect(first.options[2]!.ahead - first.options[0]!.ahead).toBeLessThan(last.options[2]!.ahead - last.options[0]!.ahead);
  });

  it("of 0 is right with nothing in the hand, and costs nothing", () => {
    expect(bidOf({ hand: NOTHING, lead: LEADS, bids: [0, 1, 1, 1] })).toMatchObject({ best: 0, loss: 0, grade: "best", reasons: [] });
  });

  it("is too low with the two highest trumps and no trick bid on them", () => {
    const found = bidOf({ hand: "00 11 23 24 35 46 02", lead: 2, bids: [0, 2, 2, 1] });
    expect(found.best).toBe(2);
    expect(found.reasons[0]).toEqual({ kind: "sureTiles", tiles: [{ side1: 0, side2: 0 }, { side1: 1, side2: 1 }], holds: 1 });
  });

  it("knows only the bids made before it", () => {
    const [one, other] = [[2, 0, 0, 0], [2, 3, 3, 3]].map((bids) => bidOf({ hand: DOUBLES, lead: BIDS_FIRST, bids: bids as [number, number, number, number] })) as [BidAnalysis, BidAnalysis];
    expect(one).toEqual(other);
  });

  it("that the clock made is not judged, though the tiles are", () => {
    const found = bidOf({ hand: OWNERS_SEVEN, lead: LEADS, bids: [0, 1, 1, 1] }, false);
    expect(found).toMatchObject({ grade: null, loss: 0, best: 7, reasons: [] });
    expect(found.hand.worth).toBeGreaterThan(found.hand.usual + 50);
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
  const chanceOf = (position: Position): number => {
    const { options, played } = lastMove(reviewOf(position));
    return options[played]!.makesBid;
  };

  it("are where they lie: 6-6 may lose, but not once 0-1 and 0-6 are seen in one hand", () => {
    expect(chanceOf(leads("66"))).toBeLessThan(0.6);
    expect(chanceOf(leads("66", bothInOneHand))).toBeGreaterThan(0.95);
  });
});

describe("a tile just opened with Crystal Eye", () => {
  const eyeTile = (seat: 1 | 2 | 3, side1: number, side2: number, after: number | null): ReviewEyeTile => ({ seat, tile: { side1, side2 }, after });
  const withEye = (review: MatchReview, ...eyeTiles: ReviewEyeTile[]): MatchReview => ({ ...review, playedRounds: [{ ...review.playedRounds![0]!, eyeTiles }] });

  describe("before a tile", () => {
    /** The trumps are gone and one trick is still needed. With 0-4 in one hand 2-2 may be led at once: the other two tiles lose then. */
    const NEEDS_ONE = { why: "", lead: 0, bids: "4200", hand: "11 15 16 06 22 23 24", plays: "11 00 46 14  13 44 45 15  16 01 55 26  060 02 36 05  22" };
    const review = reviewOf({ ...NEEDS_ONE, revealed: "16:304" });
    const last = review.decisions.length - 1;
    // A first look that is long enough to tell the two apart.
    const judge = (game: MatchReview, depth: "quick" | "deep" = "deep") => judgeMove(game, last, depth, { ...LIGHT, quick: 4 * LIGHT.quick });

    it("tells which tile would have been better without it, and nothing else is another", () => {
      const { withoutEye, ...found } = judge(withEye(review, eyeTile(3, 0, 4, 16)));
      const legal = legalAt(review, found as MoveAnalysis);
      expect([legal[found.best], legal[withoutEye!]]).toEqual(["22", "233"]);
      expect(found).toEqual(judge(review));
      // It is what the very same search says of a player who knows no such tile.
      const blind = judge(reviewOf(NEEDS_ONE));
      expect(blind.options[withoutEye!]!.ahead).toBeGreaterThan(blind.options[found.best]!.ahead + 1);
    });

    it.each([
      ["what Lightning turned up", review, "deep"],
      ["a tile known since an earlier turn", withEye(review, eyeTile(3, 0, 4, 12)), "deep"],
      ["a first look", withEye(review, eyeTile(3, 0, 4, 16)), "quick"]
    ] as const)("is not asked about for %s", (_what, game, depth) => {
      expect(judge(game, depth)).not.toHaveProperty("withoutEye");
    });

    it("is asked about alone: what the player knew before stays known", () => {
      const both = reviewOf({ ...NEEDS_ONE, revealed: "16:304 16:156" });
      const found = judge(withEye(both, eyeTile(1, 5, 6, 16)));
      expect(legalAt(both, found)[found.best]).toBe("22");
      expect(found).not.toHaveProperty("withoutEye");
    });

    it("tells nothing where the best tile is the same without it", () => {
      const surely = reviewOf({ ...because("needs one trick, last to play, and does not take it"), revealed: "7:366" });
      const found = judgeMove(withEye(surely, eyeTile(3, 6, 6, 7)), 1, "deep", LIGHT);
      expect(found).not.toHaveProperty("withoutEye");
      expect(legalAt(surely, found)[found.best]).toBe("16");
    });
  });

  describe("before the bid", () => {
    /** Five trumps in a hand that bids last. The one who might have trumped highest with 1-1 bid 0. */
    const HAND = { hand: "01 12 15 16 22 44 55", lead: LEADS, bids: [6, 0, 0, 1] } as const;
    const SEEN = [eyeTile(2, 1, 1, null)];

    it("is gone by, and the review tells which bid would have been better without it", () => {
      const [seeing, blind] = [bidOf({ ...HAND, eyeTiles: SEEN }), bidOf(HAND)];
      expect(seeing).toMatchObject({ best: 6, loss: 0, grade: "best", withoutEye: 5 });
      // It is what the very same search says of a player who knows no such tile.
      expect(blind).toMatchObject({ best: 5 });
      expect(blind.loss).toBeGreaterThan(5);
      expect(blind).not.toHaveProperty("withoutEye");
    });

    it.each([
      ["a tile opened after it", bidOf({ ...HAND, eyeTiles: [eyeTile(2, 1, 6, 0)] })],
      ["a bid the clock made", bidOf({ ...HAND, eyeTiles: SEEN }, false)],
      ["a first look", bidOf({ ...HAND, eyeTiles: SEEN }, true, "quick")]
    ])("is not asked about for %s", (_what, found) => {
      expect(found).not.toHaveProperty("withoutEye");
    });

    it("tells nothing where the best bid is the same without it", () => {
      expect(bidOf({ hand: NOTHING, lead: LEADS, bids: [0, 1, 1, 1], eyeTiles: [eyeTile(1, 0, 0, null)] })).toMatchObject({ best: 0, grade: "best" });
      expect(bidOf({ hand: NOTHING, lead: LEADS, bids: [0, 1, 1, 1], eyeTiles: [eyeTile(1, 0, 0, null)] })).not.toHaveProperty("withoutEye");
    });
  });
});

/** What an experienced player goes by, by the numbers of `docs/game_strategy.md`, and what the search makes of it. */
describe("the rules of good play", () => {
  /** What the search tells of each tile the rules allowed in front of the last one of the position. */
  const outlooksAt = (position: Omit<Position, "why">) => {
    const review = reviewOf({ why: "", ...position });
    const found = lastMove(review);
    return { ...found, at: (name: string) => found.options[legalAt(review, found).indexOf(name)]! };
  };

  it("0: seven tricks are bid on trumps from the top and a number of one's own with the first lead, and six without it", () => {
    const bidAs = (lead: number) => bidOf({ hand: OWNERS_SEVEN, lead, bids: [6, 1, 1, 1] });
    const leading = bidAs(LEADS);
    expect(leading.best).toBe(7);
    expect(leading.options[7]!.makesBid).toBeGreaterThan(0.6);
    expect(leading.options[7]!.makesBid).toBeLessThan(0.8);
    expect([1, 2, 3].map((lead) => bidAs(lead).best)).toEqual([6, 6, 6]);
  });

  it("1: 6-6 mostly takes the trick it leads as the only six of the hand, and never beside three more", () => {
    const takes = (hand: string) => outlooksAt({ lead: 0, bids: "1222", hand, plays: "66" }).at("66").takesTrick;
    const alone = takes("66 02 23 24 35 45 03");
    expect(alone).toBeGreaterThan(0.65);
    expect(alone).toBeLessThan(0.8);
    expect(takes("66 26 36 46 23 45 03")).toBeLessThan(0.01);
  });

  it("6: 5-5 takes every other trick with the first lead, and without it is not to be counted on", () => {
    const hand = "55 05 23 24 36 46 03";
    const led = outlooksAt({ lead: 0, bids: "1222", hand, plays: "55" }).at("55").takesTrick;
    expect(led).toBeGreaterThan(0.48);
    expect(led).toBeLessThan(0.6);
    for (const lead of [1, 2, 3]) {
      const seldom = bidOf({ hand, lead, bids: [3, 2, 2, 2] }).reasons.find((reason) => reason.kind === "seldomHold")!;
      expect(seldom.tiles).toEqual([{ side1: 5, side2: 5 }]);
      expect(seldom.holds).toBeGreaterThan(0.25);
      expect(seldom.holds).toBeLessThan(0.42);
    }
  });

  it("9: once the bid is made 5-5 goes under 1-1, though any other tile costs next to nothing", () => {
    const { at, options, grade, loss } = outlooksAt({ lead: 1, bids: "1222", hand: "01 55 23 02 03 26 36", plays: "44 34 24 01  232 22 25 05  11 12 13 26" });
    const best = Math.max(...options.map(({ ahead }) => ahead));
    expect(at("55").ahead).toBe(best);
    expect(best - Math.min(...options.map(({ ahead }) => ahead))).toBeLessThan(2);
    expect({ grade, loss }).toEqual({ grade: "best", loss: 0 });
  });

  it("10: with a bid of 0 the better tile is kept to take a trick from somebody: 2-3 goes, 3-6 stays", () => {
    const { at, best, options } = outlooksAt({ lead: 1, bids: "0322", hand: "01 16 25 04 02 23 36", plays: "00 12 13 01  11 14 15 16  55 45 35 25  44 34 24 04  565 05 46 36" });
    expect(options[best]).toBe(at("23"));
    expect(at("23").ahead - at("36").ahead).toBeGreaterThan(1);
  });
});
