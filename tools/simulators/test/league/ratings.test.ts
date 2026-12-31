import { league } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { rateWeeks, type RatedWorld } from "../../src/league/ratings";
import { createSimulationRng } from "../../src/random";

const rate = (world: Partial<RatedWorld>) =>
  rateWeeks({ strengths: [EVEN], each: 20, gamesAWeek: 5, gameFactor: 8, settle: 0, weeks: 20, ...world }, createSimulationRng("ratings"));

/** All points between 0 and 99, each as often. */
const upTo99 = Array.from({ length: 100 }, (_, points) => points);
const EVEN = { games: upTo99, days: upTo99 };
const BETTER = { games: upTo99.map((points) => points + 40), days: upTo99.map((points) => points + 40) };
/** Everybody the same, always. */
const EQUAL = { games: [50], days: [50] };

describe("ratings of people who play for weeks", () => {
  it("tell who is better, and stay round 1,000 together", () => {
    const { ratings, tellsBetter } = rate({ strengths: [EVEN, BETTER], settle: 20 });
    expect(ratings[1]! - ratings[0]!).toBeGreaterThan(80);
    expect((ratings[0]! + ratings[1]!) / 2).toBeCloseTo(league.RATING_CONFIG.start, -1);
    expect(tellsBetter).toBeGreaterThan(0.9);
  });

  it("tell nothing where nobody is better", () => {
    expect(rate({ strengths: [EVEN, EVEN], settle: 20 }).tellsBetter).toBeCloseTo(0.5, 0);
    expect(rate({ strengths: [EQUAL, EQUAL] })).toEqual({ ratings: [1_000, 1_000], swing: 0, tellsBetter: 0.5, atLimit: 0, unseen: 1 });
  });

  it("are looked at only after the first weeks, when they have settled", () => {
    // The same 31 weeks: all of them, and the last alone.
    const [all, last] = [{ settle: 0, weeks: 31 }, { settle: 30, weeks: 1 }].map((weeks) => rate({ strengths: [EVEN, BETTER], ...weeks }).ratings);
    expect(last![1]! - last![0]!).toBeGreaterThan(1.1 * (all![1]! - all![0]!));
  });

  it("move by online games alone, for the strong and the weak meet at drawn tables", () => {
    const even = { ...EVEN, days: [50] };
    const { ratings } = rate({ strengths: [even, { ...BETTER, days: [50] }], settle: 20 });
    expect(ratings[1]! - ratings[0]!).toBeGreaterThan(80);
  });

  it("move by the league alone too: by the sum of its seven days, so the better one is seldom beaten", () => {
    // By one day the better one of these would be ahead in 58 of 100 weeks, by seven in 70.
    const little = { games: [50], days: upTo99.map((points) => points + 8) };
    const { ratings, unseen } = rate({ strengths: [{ games: [50], days: upTo99 }, little], gamesAWeek: 1, gameFactor: 0, settle: 100, weeks: 200 });
    expect(unseen).toBe(1);
    expect(ratings[1]! - ratings[0]!).toBeGreaterThan(95);
  });

  it("reach the limit of the week by many games with much at stake, and then games are not seen", () => {
    const calm = rate({ gamesAWeek: 5, gameFactor: 3 });
    const wild = rate({ gamesAWeek: 50, gameFactor: 8 });
    // Four equals after 50 games of factor 8: 57 % by chance alone.
    expect(wild.atLimit).toBeGreaterThan(0.45);
    expect(wild.atLimit).toBeLessThan(0.7);
    expect(calm.atLimit).toBeLessThan(0.02);
    expect(wild.unseen).toBeGreaterThan(calm.unseen);
  });

  it("move as much as the factor of the game itself would move them", () => {
    // One week, one game, no luck in the league: only the game moves, and the place says how much.
    const { gameFactor } = league.RATING_CONFIG;
    const swing = (factor: number) => rate({ strengths: [{ games: upTo99, days: [50] }], each: 4, gamesAWeek: 1, weeks: 1, gameFactor: factor }).swing;
    expect(swing(gameFactor / 2)).toBeCloseTo(swing(gameFactor) / 2, 5);
  });
});
