import type { DominoTile } from "@domino-poker/core";
import { describe, expect, it } from "vitest";

import { slamMoment, type PokerTable } from "../../lib/slam/moment";

const tile = (label: string): DominoTile => ({ side1: Number(label[0]), side2: Number(label[2]) });
/** Everyone bid 2, and four tricks are taken: nothing is decided yet. */
const table: PokerTable = { trick: [], seats: [1, 1, 1, 1].map((taken) => ({ bid: 2, taken })), taker: null };
const over = (...trick: string[]): PokerTable => ({ ...table, trick: trick.map(tile) });
/** The fourth tile gives seat 0 its trick, and it then has `taken` of its `bid`; the others have the rest of `all`. */
const whole = (bid: number, taken: number, all: number): PokerTable => ({
  trick: [tile("5-3"), tile("5-2"), tile("4-5")],
  seats: [{ bid, taken }, { bid: 5, taken: all - taken }, { bid: 5, taken: 0 }, { bid: 5, taken: 0 }],
  taker: 0
});

const ACE = { power: 0.4, shake: "none", reach: "trick" };
const TRUMP = { power: 0.75, shake: "light", reach: "trickAndHand" };
const TOP_TRUMP = { power: 1, shake: "full", reach: "table" };
const DECIDER = { power: 1.25, shake: "strong", reach: "table" };

describe("how hard a tile comes down in Domino Poker", () => {
  it("is not at all for a plain tile", () => {
    expect(slamMoment(tile("5-3"), over("5-2"))).toBeNull();
  });

  it("is lightly for an ace, 0-6 among them", () => {
    for (const ace of ["6-6", "2-2", "0-6", "6-0"]) expect(slamMoment(tile(ace), over("6-5"))).toEqual(ACE);
  });

  it("is harder for a trump, one that a better trump has already beaten too", () => {
    expect(slamMoment(tile("1-5"), over("5-3"))).toEqual(TRUMP);
    expect(slamMoment(tile("1-2"), over("1-6"))).toEqual(TRUMP);
    expect(slamMoment(tile("1-4"), over("1-2", "1-6"))).toEqual(TRUMP);
  });

  it("is with the whole table for a trump that beats the trumps before it, and for 0-0 and 1-1", () => {
    expect(slamMoment(tile("6-1"), over("5-3", "1-2", "1-5"))).toEqual(TOP_TRUMP);
    expect(slamMoment(tile("0-0"), over())).toEqual(TOP_TRUMP);
    expect(slamMoment(tile("1-1"), over("5-3"))).toEqual(TOP_TRUMP);
  });

  it("is the hardest for the fourth tile that decides its taker's bid", () => {
    expect(slamMoment(tile("5-6"), whole(3, 3, 7))).toEqual(DECIDER);
    expect(slamMoment(tile("0-0"), whole(3, 4, 5))).toEqual(DECIDER);
  });
});

describe("the fourth tile decides", () => {
  const plain = tile("5-6");

  it("when the last trick makes the bid exactly, and not when it falls short of it", () => {
    expect(slamMoment(plain, whole(2, 2, 7))).toEqual(DECIDER);
    expect(slamMoment(plain, whole(4, 2, 7))).toBeNull();
  });

  it("when the bid has just been passed by one, whichever trick it is", () => {
    expect(slamMoment(plain, whole(2, 3, 4))).toEqual(DECIDER);
    expect(slamMoment(plain, whole(0, 1, 1))).toEqual(DECIDER);
    expect(slamMoment(plain, whole(2, 3, 7))).toEqual(DECIDER);
  });

  it("not when the bid is made exactly with tricks still to come: it may yet be passed", () => {
    expect(slamMoment(plain, whole(2, 2, 6))).toBeNull();
  });

  it("not when its taker passed the bid long ago", () => {
    expect(slamMoment(plain, whole(2, 4, 7))).toBeNull();
    expect(slamMoment(plain, whole(2, 4, 5))).toBeNull();
  });

  it("never before the trick is whole", () => {
    expect(slamMoment(plain, { ...whole(2, 3, 4), trick: [tile("5-3")], taker: null })).toBeNull();
  });
});
