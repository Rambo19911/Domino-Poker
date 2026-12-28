import { describe, expect, it } from "vitest";

import { TEAM_CONFIG } from "../../src/index.js";

describe("TEAM_CONFIG", () => {
  it("holds the numbers of the rules of Teams", () => {
    expect(TEAM_CONFIG).toEqual({
      maxMembers: 10,
      nameLength: { min: 3, max: 20 },
      tagLength: { min: 2, max: 4 },
      rejoinDays: 7,
      disbandDays: 7,
      requestDays: 7,
      reasonLength: 120,
      warnDays: 7,
      awayDays: 10,
      trustDays: 5,
      trustGames: 20,
      messageLength: 200,
      chatKept: 200,
      chatDays: 90,
      rankedMembers: 3,
      listedTeams: 50
    });
  });

  it("warns an absent leader some days before the team gets another", () => {
    expect(TEAM_CONFIG.awayDays - TEAM_CONFIG.warnDays).toBe(3);
  });
});
