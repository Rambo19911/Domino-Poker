import { league } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { careerOf, levelAfter, playWeeks, RULES_OF_THE_GAME, type LeaguePerson } from "../../src/league/weeks";
import { createSimulationRng } from "../../src/random";

const { closeWeek, LEAGUE_LEVELS } = league;
const rules = { ...RULES_OF_THE_GAME, base: 135 };
const rng = () => createSimulationRng("weeks");

/** Somebody who is so far ahead of Medium each day, and 7 less of Epic. */
const person = (ahead: number, { days = 7, swings = [0] } = {}): LeaguePerson => ({
  days,
  against: { medium: { ahead, swings }, epic: { ahead: ahead - 7, swings } }
});

describe("a level after a week", () => {
  it("is the one the league itself gives", () => {
    const close = (level: number, points: number) =>
      closeWeek({ players: [{ userId: "p", level, away: 0, entry: { group: "g", days: 7, points } }], playable: true, bands: [] }).players[0]!.level;
    for (const level of LEAGUE_LEVELS.map((_, index) => index + 1)) {
      for (let points = 0; points <= 1_200; points += 25) {
        expect([level, points, levelAfter(level, points, LEAGUE_LEVELS)]).toEqual([level, points, close(level, points)]);
      }
    }
  });
});

describe("the weeks of somebody whose days are all the same", () => {
  it.each([
    // 88 a day: 616 a week lifts to level 5.
    ["a newcomer", person(-47), [1, 2, 3, 4, 5, 5, 5]],
    ["a newcomer with four days", person(-47, { days: 4 }), [1, 2, 3, 3, 3]],
    // 945 against Medium, 896 against Epic: 900 would lift from level 7.
    ["who is as good as Medium", person(0), [1, 2, 3, 4, 5, 6, 7, 7, 7]],
    ["the best, 157 a day", person(22), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10]]
  ])("%s", (_, who, levels) => {
    expect(playWeeks(who, rules, levels.length - 1, rng())).toEqual(levels);
  });

  it("have no day below 0: a very bad one takes nothing from a good one", () => {
    expect(playWeeks(person(-1_000), rules, 2, rng())).toEqual([1, 1, 1]);
    expect(playWeeks(person(-135, { swings: [900, -900] }), rules, 2, rng())).toEqual([1, 2, 3]);
  });
});

describe("what becomes of people", () => {
  it("is told by the first week on 0-0, the weeks there and the coins", () => {
    expect(careerOf(person(22), rules, rng(), { people: 3 })).toEqual({ usualLevel: 10, from: 10, to: 10, weeksToTop: 9, topIn150: 1, weeksOnTop: 52, coins: 50_000 });
    expect(careerOf(person(-47, { days: 4 }), rules, rng(), { people: 3 })).toEqual({ usualLevel: 3, from: 3, to: 3, weeksToTop: null, topIn150: 0, weeksOnTop: 0, coins: 12_000 });
  });

  it("depends on how far their days swing: only luck takes a strong player up", () => {
    const career = (swing: number) => careerOf(person(0, { swings: [swing, -swing] }), rules, rng(), { people: 300 });
    expect(career(10).weeksToTop).toBeNull();
    expect(career(60).weeksToTop).toBeLessThan(120);
    expect(career(60).topIn150).toBeGreaterThan(0.5);
  });

  it("names the levels they stand on in four weeks of five", () => {
    const { usualLevel, from, to } = careerOf(person(0, { swings: [60, -60] }), rules, rng(), { people: 300 });
    expect(from).toBeLessThan(usualLevel);
    expect(to).toBeGreaterThan(usualLevel);
  });

  it("counts the coins and the weeks on 0-0 up to week 150, however long one looks for the first of them", () => {
    const upTo = (weeks: number) => careerOf(person(0, { swings: [60, -60] }), rules, rng(), { people: 1, weeks });
    const { coins, weeksOnTop } = upTo(150);
    expect(weeksOnTop).toBeGreaterThan(0);
    expect(upTo(520)).toMatchObject({ coins, weeksOnTop });
  });

  it("is the same in every run", () => {
    const career = () => careerOf(person(0, { swings: [50, -50] }), rules, rng(), { people: 50 });
    expect(career()).toEqual(career());
  });
});
