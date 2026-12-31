import { matchReviewSchema, type MatchReview, type ReviewDecision } from "@domino-poker/shared";
import { beforeAll, describe, expect, it } from "vitest";

import { decideAsBot } from "../src/bots.ts";
import { digits, unpackReview } from "../src/packedReview.ts";
import { makePuzzle, puzzleFrom } from "../src/puzzle.ts";
import { positionId, puzzleSchema, tilesToChoose, type Position, type Puzzle } from "../src/puzzleShape.ts";
import { viewAtBid } from "../src/reviewEngine.ts";
import { reviewOf, written, type Position as MadeByHand } from "./obviousMistakes.ts";

/** Rounds are played and searched through for these. */
const LONG = 240_000;

const at = (position: Omit<MadeByHand, "why">): [Position, ReviewDecision["played"]] => {
  const { played, ...decision } = reviewOf({ why: "", ...position }).decisions.at(-1)!;
  return [decision, played];
};
const lost = ({ options, best }: Puzzle, by: "ahead" | "points"): number[] => options.map((one) => options[best]![by] - one[by]);

describe("a puzzle from a round of bots", () => {
  /** Of one seed that asks for a lead, and of one that asks for an answer. */
  let puzzle: Puzzle;
  let answer: Puzzle;
  beforeAll(async () => {
    puzzle = puzzleSchema.parse(await makePuzzle("test-8"));
    answer = puzzleSchema.parse(await makePuzzle("answer-26"));
  }, LONG);

  it("has one best move, and tells of every other why it is worse", () => {
    const { decision, options, best, reasons } = puzzle;
    expect(options).toHaveLength(decision.legal.length);
    for (const by of ["ahead", "points"] as const) expect(lost(puzzle, by).filter((loss) => loss < 1.95)).toEqual([0]);
    expect(Math.max(...lost(puzzle, "ahead"))).toBeGreaterThanOrEqual(8);
    expect(reasons.map((told) => told.length > 0)).toEqual(options.map((_one, move) => move !== best));
  });

  it("comes again from the same seed", { timeout: LONG }, async () => {
    expect(await makePuzzle("test-8")).toEqual(puzzle);
  });

  it("asks for an answer too, where the seed says so", () => {
    expect(puzzle.decision.table.length % 4).toBe(0);
    expect(tilesToChoose(puzzle.decision)).toBeGreaterThanOrEqual(3);
    // The second to play. The third and the last come up with other seeds.
    expect(answer.decision.table.length % 4).toBe(1);
  });

  it("is what the rules and the player's own seven tiles tell, and nothing of the other hands", () => {
    for (const { decision } of [puzzle, answer]) {
      const { played: _played, ...again } = playedAgain(decision).decisions.at(-1)!;
      expect(again).toEqual(decision);
      expect(decision.table.length).toBeGreaterThan(0);
    }
  });

  it("comes from a round in which the player bid as Medium does", () => {
    for (const { decision } of [puzzle, answer]) expect(decision.bids[0]).toBe(decideAsBot(viewAtBid(playedAgain(decision), 1), "medium").bid);
  });
});

/** The round up to the puzzle, told by the rules from the bids, what lay on the table and the player's own tiles. */
function playedAgain({ hand, table, bids, legal }: Position): MatchReview {
  const own = [...table.filter(({ seat }) => seat === 0).map(({ tile }) => tile), ...hand];
  const round = { lead: table[0]?.seat ?? 0, bids: bids.join(""), hand: own.map(digits).join(""), plays: [...table, legal[0]!].map(written).join(" ") };
  return matchReviewSchema.parse(unpackReview({ matchId: "again", seat: 0, names: [null, null, null, null], rounds: [round] }));
}

/** The player has led 0-0 and 1-1 and taken both tricks; no trump is left. */
const NO_TRUMPS_LEFT = "00 12 13 14  11 01 15 16";
const NEEDS_ONE = { lead: 0, bids: "3111", hand: "00 11 55 02 23 24 03", plays: `${NO_TRUMPS_LEFT}  233` };

/** 3-3 is the best to lead. */
const NEEDS_A_DOUBLE = { lead: 2, bids: "2301", hand: "15 35 16 26 33 34 22", plays: "020 12 15 00  565 05 25 35  55 14 45 16 " };

describe("a mistake", () => {
  it("is a puzzle when one move is clearly better than all others", () => {
    const [position, played] = at(NEEDS_ONE);
    const puzzle = puzzleSchema.parse(puzzleFrom(position, played));
    expect(written(position.legal[puzzle.best]!)).toBe("55");
    expect(puzzle.decision).toEqual(position);
    expect(puzzle.id).toBe(positionId(position));
    // 2-3 by 3: 5-5 was the tile to lead.
    expect(puzzle.reasons[position.legal.findIndex((move) => written(move) === "233")]!.map(({ kind }) => kind)).toContain("aceNotLed");
  });

  it("tells of the trick that an opponent was given, where the player's tile ends it", () => {
    // Left has taken five of the six it bid, and leads 2-3 by its 3; 3-3 takes the trick away, 0-3 leaves it.
    const [position, played] = at({ lead: 1, bids: "1600", hand: "01 16 25 36 04 33 03", plays: "00 12 13 01  11 14 15 16  55 45 35 25  66 56 46 36  44 34 24 04  233 22 02 03" });
    const { reasons, best } = puzzleFrom(position, played)!;
    expect(reasons[1 - best]).toContainEqual(expect.objectContaining({ kind: "opponentHelped", seat: 1, needed: 1, withTrick: true }));
  });

  it("is one when it costs 8 points or more", () => {
    expect(puzzleFrom(...at({ ...NEEDS_A_DOUBLE, plays: `${NEEDS_A_DOUBLE.plays} 343` }))).not.toBeNull();
  });

  it.each([
    ["the best was played", { ...NEEDS_ONE, plays: `${NO_TRUMPS_LEFT}  55` }],
    ["another double takes the trick as well", { ...NEEDS_ONE, hand: "00 11 55 66 23 24 03" }],
    ["what was played costs some 7 points, though others cost more", { ...NEEDS_A_DOUBLE, plays: `${NEEDS_A_DOUBLE.plays} 262` }],
    ["one computation finds the mistake large enough and the next does not", { lead: 2, bids: "3101", hand: "01 55 00 56 66 33 34", plays: "22 02 01 14  355 05 12 55  030 00 15 16  566" }],
    ["it can be told that a tile is worse, but not why", { lead: 1, bids: "2130", hand: "35 00 44 01 02 36 25", plays: "343 12 03 35  13 04 00 15  44 16 24 45  22 14 46 02" }],
    ["1-1 is the best only by what it takes from an opponent, and brings the player less than 1-3", { lead: 3, bids: "2031", hand: "06 12 55 45 11 13 46", plays: "040 06 23 14  262 22 12 34  55 35 25 05  454 44 24 01  020 13" }]
  ])("is none when %s", (_why, position) => {
    expect(puzzleFrom(...at(position))).toBeNull();
  });
});

describe("the id of a puzzle", () => {
  const idOf = (other: Partial<typeof NEEDS_ONE> = {}): string => positionId(at({ ...NEEDS_ONE, ...other })[0]);

  it("is that of the position, in whatever order the tiles stand in the hand", () => {
    // Written down from the first time: the same puzzle in two files is one.
    expect(idOf()).toBe("f9eb817a47ae9adf");
    expect(idOf({ hand: "03 24 23 02 55 11 00" })).toBe(idOf());
  });

  it("is another when a bid, a tile in the hand, a tile on the table or the number it was called by is another", () => {
    const others = [{ bids: "3112" }, { hand: "00 11 55 02 23 24 04" }, { plays: "00 12 13 14  11 01 16 15  233" }, ...["464", "466"].map((led) => ({ plays: `${NO_TRUMPS_LEFT}  233 34 35 33  ${led} 24` }))];
    expect(new Set([idOf(), ...others.map((other) => idOf(other))]).size).toBe(6);
  });
});
