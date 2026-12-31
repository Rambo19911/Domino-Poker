import { describe, expect, it } from "vitest";

import {
  ANALYST_CONFIG,
  CRYSTAL_BACK,
  CRYSTAL_KEEPERS,
  CRYSTAL_LEVELS,
  FRIENDS_CONFIG,
  INVITE_COINS,
  league,
  leagueReward,
  LETTERS_CONFIG,
  PUZZLE_COINS,
  PUZZLE_CONFIG,
  TEAM_PRICE,
  WALLET_LIMIT
} from "../src/index.js";

/** What the first so many levels of the crystal cost together. */
const costOf = (levels: number): number =>
  CRYSTAL_LEVELS.slice(0, levels).reduce((total, level) => total + level.price, 0);

describe("the prices of the crystal", () => {
  it("add up to 96, 397 and 1,000 million for the first 10, 20 and 30 levels", () => {
    expect([10, 20, 30].map((levels) => costOf(levels) / 1_000_000)).toEqual([96, 397, 1_000]);
    expect(CRYSTAL_LEVELS).toHaveLength(30);
  });

  it("are those of the plan, level by level, in millions", () => {
    expect(CRYSTAL_LEVELS.map((level) => level.price / 1_000_000)).toEqual([
      1, 2, 3, 4.5, 6.5, 9, 12, 15, 19, 24,
      25, 26, 27, 28, 29, 30, 31, 33, 35, 37,
      40, 44, 48, 52, 56, 60, 66, 72, 79, 86
    ]);
  });
});

describe("what the crystal gives a member on the way", () => {
  it("is a tenth of the own coins at 5, 10, 15 and 20", () => {
    expect(CRYSTAL_BACK).toEqual({ levels: [5, 10, 15, 20], percent: 10 });
  });

  it("is a trophy at 10 and 20, for 960,000 and 3,970,000 put in", () => {
    expect(CRYSTAL_KEEPERS.levels.map((level) => [level, (costOf(level) * CRYSTAL_KEEPERS.percent) / 100])).toEqual([
      [10, 960_000],
      [20, 3_970_000]
    ]);
  });
});

describe("the other coins of friends, Teams, the league and the puzzles", () => {
  it("are what was decided", () => {
    expect(TEAM_PRICE).toBe(10_000_000);
    expect(INVITE_COINS).toEqual({ joined: 5_000, played: 10_000, inviter: 25_000 });
    expect(PUZZLE_COINS).toBe(1_000);
  });

  it("leave a wallet room below what its 32 bits hold", () => {
    expect(WALLET_LIMIT).toBe(2_000_000_000);
    expect(WALLET_LIMIT).toBeLessThan(2 ** 31);
  });

  it("are 5,000 more for each level of the league, and a day's part of it is whole", () => {
    const rewards = league.LEAGUE_LEVELS.map((_, index) => leagueReward(index + 1));
    expect(rewards).toEqual([5_000, 10_000, 15_000, 20_000, 25_000, 30_000, 35_000, 40_000, 45_000, 50_000]);
    for (const reward of rewards) expect(reward % league.LEAGUE_CONFIG.prizeDays).toBe(0);
  });
});

describe("the numbers that are not coins", () => {
  it("of friends and their invitations", () => {
    expect(FRIENDS_CONFIG).toEqual({
      maxFriends: 100,
      inviteDays: 30,
      claimHours: 24,
      inviteGames: 5,
      inviteDaysPlayed: 3,
      paidFriends: 10,
      paidDays: 30,
      hostSteps: { title: 3, frame: 10, trophy: 25 },
      callSeconds: 30
    });
  });

  it("of letters", () => {
    expect(LETTERS_CONFIG).toEqual({
      letterLength: 500,
      keptDays: 90,
      meetingHours: 24,
      strangersADay: 10,
      pageLetters: 50,
      reportedLetters: 20,
      reasonLength: 200,
      reportKeptDays: 90
    });
  });

  it("of the Analyst's week and of the puzzles", () => {
    expect(ANALYST_CONFIG).toEqual({ leastRounds: 35, pullRounds: 20, meanRounds: 200, firstMean: 8, openFrom: 3, winners: 3 });
    expect(PUZZLE_CONFIG).toEqual({ aDay: 3, leastLoss: 8, searches: 3, leastLead: 2, titleAt: 100 });
  });
});
