/**
 * Golden tests of the independent referee (referee.ts). Every scenario below is
 * hand-built and its expected numbers are worked out by hand in the comments,
 * so the referee is checked against the rules, not against itself.
 *
 * R13 (the 20 s turn clock) is out of scope: the referee has no time.
 */
import { describe, expect, it } from "vitest";
import {
  refDeal,
  refLegalMoves,
  refNewMatch,
  refPass,
  refPlay,
  refView,
  type RefMove,
  type RefState,
  type RefTile
} from "./referee";

// ---------- helpers ----------

const tile = (s: string): RefTile => [Number(s[0]), Number(s[1])];
const tiles = (s: string): RefTile[] => s.split(" ").map(tile);

/** Four role hands; role 0 always leads. */
type Roles = readonly [RefTile[], RefTile[], RefTile[], RefTile[]];
const roles = (a: string, b: string, c: string, d: string): Roles => [tiles(a), tiles(b), tiles(c), tiles(d)];

/** Seat (role + r) % 4 receives the hand of role. */
function rotate(deal: Roles, r: number): RefTile[][] {
  const out: RefTile[][] = [[], [], [], []];
  deal.forEach((hand, role) => {
    out[(role + r) % 4] = hand;
  });
  return out;
}

/** Steps: "66L" plays [6,6] on the left, "06R" plays [0,6] on the right, "pass" passes. */
function play(state: RefState, steps: string): RefState {
  let s = state;
  for (const step of steps.split(" ").filter((x) => x.length > 0)) {
    if (step === "pass") s = refPass(s);
    else
      s = refPlay(s, {
        tile: tile(step),
        end: step[2] === "L" ? "left" : "right"
      });
  }
  return s;
}

function round(state: RefState, deal: Roles, r: number, script: string): RefState {
  return play(refDeal(state, rotate(deal, r)), script);
}

/** A copy of the deal with one tile replaced. */
function withTile(deal: RefTile[][], seat: number, index: number, t: RefTile): RefTile[][] {
  return deal.map((hand, s) => hand.map((old, i) => (s === seat && i === index ? t : old)));
}

const key = (m: RefMove): string => `${Math.min(m.tile[0], m.tile[1])}${Math.max(m.tile[0], m.tile[1])}${m.end}`;
const keys = (moves: readonly RefMove[]): string[] => moves.map(key).sort();

// ---------- scenarios ----------

/**
 * OUT: a 25-tile chain, every tile played on the left, no passes.
 * Left end runs 6 0 2 4 4 6 1 3 3 5 5 0 3 6 2 5 1 4 0 1 2 3 4 5 6.
 * Role 0 plays turns 1,5,...,25 and goes out with its 7th tile.
 * Left in hand: role1 0-0 (0), role2 1-1 (2), role3 2-2 (4) -> gain 6.
 */
const OUT = roles("66 44 33 03 15 12 56", "60 46 35 36 14 23 00", "02 16 55 26 04 34 11", "24 13 05 25 01 45 22");
const OUT_SCRIPT =
  "66L 60L 02L 24L 44L 46L 61L 13L 33L 35L 55L 50L 03L 36L 62L 25L 51L 14L 40L 01L 12L 23L 34L 45L 56L";

/**
 * BLOCK: 10 tiles put every 6 on the line and close both ends on 6:
 * 66, 60 01 16, 62 23 36, 64 45 56 (all on the left). Nobody else holds a 6,
 * so the next four seats pass. The 18 filler tiles decide who is lowest.
 */
const BLOCK_FIXED = ["66 62 45", "60 23 56", "01 36", "16 64"] as const;
const BLOCK_SCRIPT = "66L 60L 01L 16L 62L 23L 36L 64L 45L 56L pass pass pass pass";
const blockDeal = (f0: string, f1: string, f2: string, f3: string): Roles =>
  roles(`${BLOCK_FIXED[0]} ${f0}`, `${BLOCK_FIXED[1]} ${f1}`, `${BLOCK_FIXED[2]} ${f2}`, `${BLOCK_FIXED[3]} ${f3}`);

/** Role 0 lowest: pips 7 / 16 / 28 / 39 -> role 0 gains 16+28+39 = 83. */
const BLOCK_A = blockDeal("00 02 03 11", "04 05 12 13", "14 15 22 24 25", "33 34 35 44 55");
/** Role 1 lowest: pips 16 / 7 / 28 / 39 -> role 1 gains 83. */
const BLOCK_A2 = blockDeal("04 05 12 13", "00 02 03 11", "14 15 22 24 25", "33 34 35 44 55");
/** Role 3 lowest: pips 33 / 25 / 22 / 10 -> role 3 gains 33+25+22 = 80. */
const BLOCK_A3 = blockDeal("35 44 55 34", "25 33 24 15", "04 05 13 14 22", "00 02 03 11 12");
/** Tie: pips 12 / 12 / 27 / 39 -> nobody scores. */
const BLOCK_TIE = blockDeal("00 14 04 03", "02 11 12 05", "13 15 22 24 25", "33 34 35 44 55");

/** SIXES: role 0 holds all seven 6s, so after 6-6 the other three must pass. */
const SIXES = roles("66 60 61 62 63 64 65", "00 01 02 03 04 05 11", "12 13 14 15 22 23 24", "25 33 34 35 44 45 55");

// ---------- tests ----------

describe("classic domino referee", () => {
  it("R1 accepts the full double-six set in any tile orientation", () => {
    const flipped = OUT.map((hand) => hand.map(([a, b]) => [b, a] as RefTile)) as unknown as Roles;
    expect(refView(refDeal(refNewMatch(100), rotate(flipped, 0))).phase).toBe("playing");
  });

  it("R1 rejects a deal that is not exactly the 28 tiles 0-0..6-6", () => {
    const m = refNewMatch(100);
    const good = rotate(OUT, 0);
    expect(() => refDeal(m, withTile(good, 1, 6, [6, 6]))).toThrow(); // 0-0 replaced by a second 6-6
    expect(() => refDeal(m, withTile(good, 1, 6, [0, 7]))).toThrow();
    expect(() => refDeal(m, withTile(good, 1, 6, [0, 0.5]))).toThrow();
  });

  it("R2 deals 7 tiles to each of 4 players with no boneyard", () => {
    const m = refNewMatch(100);
    const good = rotate(OUT, 0);
    expect(() => refDeal(m, good.slice(0, 3))).toThrow();
    // 8 / 6 / 7 / 7, still the 28 tiles: seat 1's 6-0 moved to seat 0
    const uneven = [[...tiles("66 44 33 03 15 12 56"), tile("60")], tiles("46 35 36 14 23 00"), ...good.slice(2)];
    expect(() => refDeal(m, uneven)).toThrow();
    const v = refView(refDeal(m, good));
    expect(v.handSizes).toEqual([7, 7, 7, 7]);
    expect(v.round).toBe(1);
    expect(v.lineLength).toBe(0);
    expect(v.ends).toBeNull();
  });

  it("R3 the holder of 6-6 starts round 1 and must lead exactly 6-6", () => {
    const s = refDeal(refNewMatch(100), rotate(BLOCK_A, 2)); // 6-6 is at seat 2
    expect(refView(s).turn).toBe(2);
    expect(keys(refLegalMoves(s))).toEqual(["66left"]);
    expect(() => refPlay(s, { tile: [4, 5], end: "left" })).toThrow();
    expect(() => refPass(s)).toThrow();
    const after = refView(refPlay(s, { tile: [6, 6], end: "left" }));
    expect(after.ends).toEqual([6, 6]);
    expect(after.turn).toBe(3);
  });

  it("R4 the winner of the previous round starts the next and may lead any tile", () => {
    let s = round(refNewMatch(300), OUT, 0, OUT_SCRIPT); // seat 0 goes out
    expect(refView(s).nextLead).toBe(0);
    s = refDeal(s, rotate(BLOCK_A2, 0));
    expect(refView(s).turn).toBe(0);
    expect(keys(refLegalMoves(s))).toEqual(
      ["66left", "26left", "45left", "04left", "05left", "12left", "13left"].sort()
    );
    const v = refView(refPlay(s, { tile: [4, 5], end: "left" }));
    expect(v.ends).toEqual([4, 5]);
    expect(v.turn).toBe(1);
  });

  it("R4 after a tie the next round starts with the seat after the previous starter, not the 6-6 holder", () => {
    let s = round(refNewMatch(300), BLOCK_TIE, 0, BLOCK_SCRIPT); // started by seat 0, tied
    expect(refView(s).nextLead).toBe(1);
    s = refDeal(s, rotate(BLOCK_A, 0)); // 6-6 is at seat 0 again
    expect(refView(s).turn).toBe(1);
    expect(refLegalMoves(s)).toHaveLength(7); // free lead: every tile, left end
  });

  it("R4 a tie after a tie moves the start one more seat, wrapping 3 -> 0", () => {
    let s = round(refNewMatch(300), BLOCK_TIE, 0, BLOCK_SCRIPT);
    s = round(s, BLOCK_TIE, 1, BLOCK_SCRIPT);
    expect(refView(s).nextLead).toBe(2);
    s = round(s, BLOCK_TIE, 2, BLOCK_SCRIPT);
    s = round(s, BLOCK_TIE, 3, BLOCK_SCRIPT);
    expect(refView(s).nextLead).toBe(0);
    expect(refView(s).totals).toEqual([0, 0, 0, 0]);
  });

  it("R5 turns go round the table 0 -> 1 -> 2 -> 3 -> 0, passes included", () => {
    let s = refDeal(refNewMatch(100), rotate(BLOCK_A, 3)); // seat 3 starts
    const seen: (number | null)[] = [];
    for (const step of BLOCK_SCRIPT.split(" ").slice(0, 13)) {
      seen.push(refView(s).turn);
      s = play(s, step);
    }
    expect(seen).toEqual([3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3]);
  });

  it("R6 a tile goes on an end whose number matches; both ends update", () => {
    let s = play(refDeal(refNewMatch(100), rotate(OUT, 0)), "66L 06L");
    expect(refView(s).ends).toEqual([0, 6]);
    // seat 2 holds 02 16 55 26 04 34 11: 0-2 and 0-4 fit the left 0, 1-6 and 2-6 fit the right 6
    expect(keys(refLegalMoves(s))).toEqual(["02left", "04left", "16right", "26right"]);
    expect(() => refPlay(s, { tile: [0, 2], end: "right" })).toThrow();
    expect(() => refPlay(s, { tile: [5, 5], end: "left" })).toThrow();
    expect(() => refPlay(s, { tile: [2, 4], end: "left" })).toThrow(); // not in seat 2's hand
    s = play(s, "26R");
    expect(refView(s).ends).toEqual([0, 2]);
    expect(refView(s).lineLength).toBe(3);
  });

  it("R6 a double lies crosswise and opens no new end", () => {
    const s = play(refDeal(refNewMatch(100), rotate(OUT, 0)), "66L 60L 02L 24L");
    expect(refView(s).ends).toEqual([4, 6]);
    const v = refView(play(s, "44L"));
    expect(v.ends).toEqual([4, 6]);
    expect(v.lineLength).toBe(5);
  });

  it("R6 a tile that fits both ends is listed once per end", () => {
    const s = play(refDeal(refNewMatch(100), rotate(OUT, 0)), "66L");
    // seat 1 holds 60 46 35 36 14 23 00; ends are 6 and 6
    expect(keys(refLegalMoves(s))).toEqual(["06left", "06right", "46left", "46right", "36left", "36right"].sort());
  });

  it("R7 a seat that cannot play passes; a seat that can play may not pass", () => {
    let s = play(refDeal(refNewMatch(100), rotate(SIXES, 0)), "66L");
    expect(refLegalMoves(s)).toEqual([]);
    s = play(s, "pass pass");
    expect(refView(s).passesInRow).toBe(2);
    s = play(s, "pass");
    expect(refView(s).passesInRow).toBe(3);
    expect(refView(s).turn).toBe(0);
    s = play(s, "60L");
    expect(refView(s).passesInRow).toBe(0);
    expect(refView(s).turn).toBe(1);
    expect(() => refPass(s)).toThrow(); // seat 1 holds 0-tiles
  });

  it("R8 the round ends when a player plays their last tile", () => {
    const s = round(refNewMatch(100), OUT, 0, OUT_SCRIPT);
    const v = refView(s);
    expect(v.phase).toBe("roundOver");
    expect(v.turn).toBeNull();
    expect(v.handSizes).toEqual([0, 1, 1, 1]);
    expect(v.lastRound?.reason).toBe("out");
    expect(v.lastRound?.winner).toBe(0);
    expect(() => refPlay(s, { tile: [0, 0], end: "left" })).toThrow();
    expect(() => refPass(s)).toThrow();
    expect(() => refLegalMoves(s)).toThrow();
  });

  it("R8 the round ends blocked after four passes in a row, not before", () => {
    const steps = BLOCK_SCRIPT.split(" ");
    const s3 = play(refDeal(refNewMatch(100), rotate(BLOCK_A, 0)), steps.slice(0, 13).join(" "));
    expect(refView(s3).phase).toBe("playing");
    expect(refView(s3).passesInRow).toBe(3);
    const v = refView(play(s3, "pass"));
    expect(v.phase).toBe("roundOver");
    expect(v.passesInRow).toBe(4);
    expect(v.lastRound?.reason).toBe("blocked");
    expect(v.ends).toEqual([6, 6]);
    expect(v.lineLength).toBe(10);
  });

  it("R9 a blocked round is won by the lowest hand", () => {
    const v = refView(round(refNewMatch(300), BLOCK_A2, 0, BLOCK_SCRIPT));
    expect(v.lastRound).toEqual({
      reason: "blocked",
      winner: 1,
      gain: 83,
      handPips: [16, 7, 28, 39]
    });
    expect(v.nextLead).toBe(1);
  });

  it("R9 an equal lowest hand means nobody wins and nobody scores", () => {
    const v = refView(round(refNewMatch(300), BLOCK_TIE, 0, BLOCK_SCRIPT));
    expect(v.lastRound).toEqual({
      reason: "tie",
      winner: null,
      gain: 0,
      handPips: [12, 12, 27, 39]
    });
    expect(v.totals).toEqual([0, 0, 0, 0]);
  });

  it("R10 the player who went out scores the other three hands (0 + 2 + 4)", () => {
    const v = refView(round(refNewMatch(100), OUT, 0, OUT_SCRIPT));
    expect(v.lastRound).toEqual({
      reason: "out",
      winner: 0,
      gain: 6,
      handPips: [0, 0, 2, 4]
    });
    expect(v.totals).toEqual([6, 0, 0, 0]);
  });

  it("R10 a blocked winner scores the other three hands without subtracting their own", () => {
    const v = refView(round(refNewMatch(300), BLOCK_A, 1, BLOCK_SCRIPT));
    expect(v.lastRound).toEqual({
      reason: "blocked",
      winner: 1,
      gain: 83,
      handPips: [39, 7, 16, 28]
    });
    expect(v.totals).toEqual([0, 83, 0, 0]); // 83, not 83 - 7
  });

  it("R11 the target is 50..300 in steps of 50", () => {
    for (const ok of [50, 100, 150, 200, 250, 300]) expect(refView(refNewMatch(ok)).phase).toBe("awaitingDeal");
    for (const bad of [0, 25, 40, 75, 350, 100.5, -50, Number.NaN, Infinity]) expect(() => refNewMatch(bad)).toThrow();
    const v = refView(refNewMatch(100));
    expect(v).toMatchObject({
      round: 0,
      turn: null,
      ends: null,
      totals: [0, 0, 0, 0],
      lastRound: null,
      standings: null
    });
  });

  it("R11 the match ends when a total reaches the target exactly", () => {
    let s = refNewMatch(150);
    for (let i = 0; i < 24; i++) s = round(s, OUT, 0, OUT_SCRIPT); // seat 0 leads and wins 6 every round
    expect(refView(s)).toMatchObject({
      phase: "roundOver",
      round: 24,
      totals: [144, 0, 0, 0],
      nextLead: 0
    });
    s = round(s, OUT, 0, OUT_SCRIPT);
    expect(refView(s)).toMatchObject({
      phase: "matchOver",
      round: 25,
      totals: [150, 0, 0, 0],
      nextLead: null
    });
    expect(() => refDeal(s, rotate(OUT, 0))).toThrow();
  });

  it("R11 the match ends when a total passes the target, and not below it", () => {
    let s = round(refNewMatch(100), BLOCK_A, 0, BLOCK_SCRIPT);
    expect(refView(s)).toMatchObject({
      phase: "roundOver",
      totals: [83, 0, 0, 0],
      standings: null
    });
    s = round(s, BLOCK_A, 0, BLOCK_SCRIPT);
    expect(refView(s)).toMatchObject({
      phase: "matchOver",
      totals: [166, 0, 0, 0]
    });
  });

  it("R12 equal totals rank by who reached the total in the earlier round", () => {
    let s = refNewMatch(100);
    s = round(s, OUT, 0, OUT_SCRIPT); // R1: seat 0 +6 (reached 6 in round 1)
    s = round(s, BLOCK_TIE, 0, BLOCK_SCRIPT); // R2: tie, next 1
    s = round(s, OUT, 1, OUT_SCRIPT); // R3: seat 1 +6 (reached 6 in round 3)
    s = round(s, BLOCK_TIE, 1, BLOCK_SCRIPT); // R4: tie, next 2
    s = round(s, BLOCK_A2, 2, BLOCK_SCRIPT); // R5: seat 3 +83
    expect(refView(s)).toMatchObject({
      phase: "roundOver",
      totals: [6, 6, 0, 83],
      nextLead: 3
    });
    s = round(s, BLOCK_TIE, 3, BLOCK_SCRIPT); // R6: tie, next 0
    expect(refView(s).nextLead).toBe(0);
    s = round(s, BLOCK_A3, 0, BLOCK_SCRIPT); // R7: seat 0 starts, seat 3 +80 = 163
    const v = refView(s);
    expect(v).toMatchObject({
      phase: "matchOver",
      round: 7,
      totals: [6, 6, 0, 163]
    });
    // seat order after the last starter (0) would put seat 1 first; reaching 6 earlier puts seat 0 first
    expect(v.standings).toEqual([3, 0, 1, 2]);
  });

  it("R12 players on 0 rank by the last round's turn order, its starter first", () => {
    let s = round(refNewMatch(50), BLOCK_TIE, 0, BLOCK_SCRIPT); // tie, next 1
    s = round(s, BLOCK_A2, 1, BLOCK_SCRIPT); // seat 1 starts, seat 2 +83
    const v = refView(s);
    expect(v).toMatchObject({ phase: "matchOver", totals: [0, 0, 83, 0] });
    // the winner 2 first; then the zeros in the last round's turn order: starter 1, then 3, then 0
    expect(v.standings).toEqual([2, 1, 3, 0]);
  });

  it("state is plain JSON and every call leaves its input unchanged", () => {
    const s0 = refDeal(refNewMatch(100), rotate(OUT, 0));
    const before = JSON.stringify(s0);
    const s1 = refPlay(s0, { tile: [6, 6], end: "left" });
    expect(JSON.stringify(s0)).toBe(before);
    expect(JSON.parse(JSON.stringify(s1))).toEqual(s1);
    expect(refView(JSON.parse(JSON.stringify(s1)) as RefState)).toEqual(refView(s1));
  });
});
