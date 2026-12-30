import { league } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { dayScore } from "../../src/league/LeagueStore.js";

const { base, serverBotBase } = league.LEAGUE_CONFIG;

describe("what a game of the league brings", () => {
  it("is measured by the club bot of the own level", () => {
    const bots = { medium: 60, hard: 70, epic: 80 };
    expect([1, 5, 6, 10].map((level) => dayScore(100, bots, level))).toEqual([base + 40, base + 40, base + 20, base + 20]);
  });

  it("is not known before that bot has played, whatever the others had", () => {
    expect(dayScore(100, undefined, 1)).toBeUndefined();
    expect(dayScore(100, {}, 1)).toBeUndefined();
    expect(dayScore(100, { hard: 70, epic: 80 }, 1)).toBeUndefined();
    expect(dayScore(100, { medium: 60, hard: 70 }, 6)).toBeUndefined();
  });

  it("is measured by the server's own bot, with its base, only where the club bot is missing", () => {
    const bots = { medium: 60, server: 0 };
    expect([5, 6].map((level) => dayScore(100, bots, level))).toEqual([base + 40, serverBotBase + 100]);
  });

  it("counts a result of 0, and never less than nothing", () => {
    expect(dayScore(0, { medium: 0 }, 1)).toBe(base);
    expect(dayScore(-200, { medium: 60 }, 1)).toBe(0);
  });
});
