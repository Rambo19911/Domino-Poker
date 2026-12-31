import { describe, expect, it } from "vitest";

import { ANALYST_CONFIG, analystWeekSchema, type AnalystWeek } from "../src/index.js";

const KEY = "0123456789abcdef0123456789abcdef";
const row = { place: 1, publicKey: KEY, username: "Marta", avatar: "avatar-01", loadout: { frame: "frame.gold-casino" }, rounds: 100, score: 5.92 };
const week = {
  shown: "this",
  week: "20270118",
  endsAt: 1_800_835_200_000,
  serverNow: 1_800_500_000_000,
  isFinal: false,
  isPaused: false,
  leastRounds: ANALYST_CONFIG.leastRounds,
  top: [row],
  winners: [],
  me: { status: "short", rounds: 34 }
};

describe("the week's ranking of the Analyst, as it goes to a page", () => {
  it("is read as it was sent, for a guest, for who has too few rounds and for who is in it", () => {
    for (const me of [null, week.me, { status: "listed", row }]) expect(analystWeekSchema.parse({ ...week, me })).toEqual({ ...week, me });
  });

  it("lets nothing through that has no name here: an account's id in a row stays on the server", () => {
    const told = analystWeekSchema.parse({ ...week, top: [{ ...row, userId: "ann" }], winners: [{ ...row, userId: "ann" }], me: { status: "listed", row: { ...row, userId: "ann" } } });
    expect(JSON.stringify(told)).not.toContain("ann");
  });

  it("shows a player whose look can not be read without it", () => {
    const [read] = (analystWeekSchema.parse({ ...week, top: [{ ...row, loadout: "gold" }] }) as AnalystWeek).top;
    expect(read).toMatchObject({ place: 1, username: "Marta" });
    expect(read!.loadout).toBeUndefined();
  });

  it("has no row without a place, a round or a key", () => {
    for (const wrong of [{ place: 0 }, { rounds: 0 }, { score: -1 }, { publicKey: "ann" }]) expect(analystWeekSchema.safeParse({ ...week, top: [{ ...row, ...wrong }] }).success, JSON.stringify(wrong)).toBe(false);
  });
});
