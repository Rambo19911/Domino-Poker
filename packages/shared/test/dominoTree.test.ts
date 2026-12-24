import { describe, expect, it } from "vitest";

import { paybackDays, TREE_STEPS, treeView } from "../src/index.js";

const at = (day: string, time: string): number => Date.parse(`2026-12-${day}T${time}Z`);
/** The Seedling, planted long before the days below. */
const PLANTED = at("01", "10:00:00");
const NOW = at("24", "20:00:00");

describe("the steps of the Domino Tree", () => {
  it("pay back in 100, 150, 234, 350 and 500 played days", () => {
    expect(TREE_STEPS.map((_, index) => paybackDays(index + 1))).toEqual([100, 150, 234, 350, 500]);
  });

  it("cost 5,000,000 together and ask for more played days each time", () => {
    expect(TREE_STEPS.reduce((total, step) => total + step.price, 0)).toBe(5_000_000);
    expect(TREE_STEPS.map((step) => step.days)).toEqual([0, 7, 21, 45, 90]);
  });

  it("are five: there is no payback for another", () => {
    for (const step of [0, 6]) expect(() => paybackDays(step)).toThrow(RangeError);
  });
});

describe("growing in the middle of a day", () => {
  const grownToday = [PLANTED, at("24", "12:00:00")];

  it("makes today's fruit worth the new step when it was not collected", () => {
    expect(treeView({ playedDays: ["20261224"], steps: grownToday, collected: [], now: NOW }).waiting).toEqual([
      { day: "20261224", coins: 3_000 }
    ]);
  });

  it("pays the new amount from the next played day when today's fruit was collected", () => {
    const collected = ["20261224"];
    expect(treeView({ playedDays: ["20261224"], steps: grownToday, collected, now: NOW }).waiting).toEqual([]);
    expect(
      treeView({ playedDays: ["20261224", "20261225"], steps: grownToday, collected, now: at("25", "09:00:00") }).waiting
    ).toEqual([{ day: "20261225", coins: 3_000 }]);
  });

  it("gives a fruit at once when the first step is planted after today's game", () => {
    const playedDays = ["20261223", "20261224"];
    expect(treeView({ playedDays, steps: [], collected: [], now: NOW }).waiting).toEqual([]);
    expect(treeView({ playedDays, steps: [at("24", "12:00:00")], collected: [], now: NOW }).waiting).toEqual([
      { day: "20261224", coins: 1_000 }
    ]);
  });

  it("leaves yesterday's fruit at yesterday's step", () => {
    expect(
      treeView({ playedDays: ["20261223", "20261224"], steps: grownToday, collected: [], now: NOW }).waiting
    ).toEqual([
      { day: "20261223", coins: 1_000 },
      { day: "20261224", coins: 3_000 }
    ]);
  });

  it("counts for the day up to its last moment, in UTC", () => {
    const fruitOf23 = (grownAt: number) =>
      treeView({ playedDays: ["20261223"], steps: [PLANTED, grownAt], collected: [], now: NOW }).waiting[0]?.coins;
    expect(fruitOf23(at("23", "23:59:59.999"))).toBe(3_000);
    expect(fruitOf23(at("24", "00:00:00.000"))).toBe(1_000);
  });
});

describe("what waits on the tree", () => {
  it("is the fruit of the last 3 played days, however long ago, without the collected", () => {
    const playedDays = ["20261202", "20261203", "20261205", "20261209"];
    const month = { playedDays, steps: [PLANTED], now: NOW };
    expect(treeView({ ...month, collected: [] }).waiting.map((fruit) => fruit.day)).toEqual(["20261203", "20261205", "20261209"]);
    // A collected fruit does not bring back the one that has fallen.
    expect(treeView({ ...month, collected: ["20261205"] }).waiting.map((fruit) => fruit.day)).toEqual(["20261203", "20261209"]);
  });

  it("comes with the step, all played days and whether today is one of them", () => {
    const playedDays = ["20261220", "20261221", "20261222", "20261224"];
    const steps = [PLANTED, at("22", "12:00:00"), at("24", "12:00:00")];
    expect(treeView({ playedDays, steps, collected: playedDays, now: NOW })).toEqual({
      step: 3,
      playedDays: 4,
      waiting: [],
      playedToday: true
    });
    expect(treeView({ playedDays, steps: [], collected: [], now: at("25", "00:00:00") })).toEqual({
      step: 0,
      playedDays: 4,
      waiting: [],
      playedToday: false
    });
  });
});
