import { getFullSet, tileKey } from "@domino-poker/core";
import { FRIENDS_CONFIG, NO_FACTS } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { earnedTrophies, type TrophyFacts } from "../../src/profile/trophies.js";

const NOTHING: TrophyFacts = { cupsWon: 0, ratedClassicWins: 0, longestWinRun: 0, hasFoundedTeam: false, keptLevels: [], bought: [], weeklyTaskClaims: [], ...NO_FACTS };
const earned = (facts: Partial<TrophyFacts>) => earnedTrophies({ ...NOTHING, ...facts });

const RELIC_VAULT = getFullSet().flatMap((tile) => [1, 2, 3].map((level) => `vault.${tileKey(tile)}.${level}`));

describe("trophies", () => {
  it("a new account has none", () => {
    expect(earned({})).toEqual([]);
  });

  it("each is earned at its number and not one before", () => {
    expect(earned({ cupsWon: 1 })).toEqual(["trophy.cup-champion"]);
    expect(earned({ ratedClassicWins: 24 })).toEqual([]);
    expect(earned({ ratedClassicWins: 25 })).toEqual(["trophy.classic-champion"]);
    expect(earned({ longestWinRun: 4 })).toEqual([]);
    expect(earned({ longestWinRun: 5 })).toEqual(["trophy.win-streak"]);
  });

  it("the bosses are beaten by a claimed boss task of any week, and by no other task", () => {
    expect(earned({ weeklyTaskClaims: ["weekly:20261207:mp_finish_20", "weekly:20261207:sp_epic50_x2"] })).toEqual([]);
    expect(earned({ weeklyTaskClaims: ["weekly:20261207:mp_finish_20", "weekly:20261214:boss30"] })).toEqual(["trophy.boss-slayer"]);
    expect(earned({ weeklyTaskClaims: ["weekly:20261221:boss50"] })).toEqual(["trophy.boss-slayer"]);
  });

  it("the bosses are beaten by the first point of a boss ticket", () => {
    expect(earned({ bossPoints: 1 })).toEqual(["trophy.boss-slayer"]);
    expect(earned({ bossPoints: 5, weeklyTaskClaims: ["weekly:20261221:boss50"] })).toEqual(["trophy.boss-slayer"]);
  });

  it("a gift to a cup that was played earns the patron's, and nothing else does", () => {
    expect(earned({ clubPatron: true })).toEqual(["trophy.club-patron"]);
  });

  it("the club's host has invited 25 friends who play", () => {
    const { trophy } = FRIENDS_CONFIG.hostSteps;
    expect(earned({ friendsPlayed: trophy - 1 })).toEqual([]);
    expect(earned({ friendsPlayed: trophy })).toEqual(["trophy.club-host"]);
    expect(earned({ friendsPlayed: 1_000 })).toEqual(["trophy.club-host"]);
  });

  it("who has founded a team has the founder's", () => {
    expect(earned({ hasFoundedTeam: true })).toEqual(["trophy.team-founder"]);
  });

  it("who keeps a level of a crystal has the trophy of that level, and not the other", () => {
    expect(earned({ keptLevels: [10] })).toEqual(["trophy.emerald-keeper"]);
    expect(earned({ keptLevels: [20] })).toEqual(["trophy.sapphire-keeper"]);
    expect(earned({ keptLevels: [10, 20] })).toEqual(["trophy.emerald-keeper", "trophy.sapphire-keeper"]);
  });

  it("who has been on the highest level of the league has its champion's, and nobody one level below it", () => {
    expect(earned({ leagueBest: 9 })).toEqual([]);
    expect(earned({ leagueBest: 10 })).toEqual(["trophy.league-champion"]);
  });

  it("the vault counts when its last tile is a relic", () => {
    expect(earned({ bought: RELIC_VAULT })).toContain("trophy.vault-master");
    expect(earned({ bought: RELIC_VAULT.slice(0, -1) })).not.toContain("trophy.vault-master");
  });

  it("goods are worth their prices in the catalogue, the old Sage what its three levels cost", () => {
    const nine = ["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage", "bot.sage.match-analyst", "bot.sage.grandmaster-lab"]; // 9,000,000
    const lightning = "slam.lightning"; // 800,000
    const frost = "back.sapphire-frost"; // 250,000
    expect(earned({ bought: [...nine, lightning] })).toEqual([]);
    expect(earned({ bought: [...nine, lightning, frost] })).toEqual(["trophy.high-roller"]);
    // Bought whole for 5,000,000 it still counts as 3,000,000, with its levels bought again or not.
    expect(earned({ bought: ["bot.supportHuman", "bot.sage.match-analyst", "bot.sage.grandmaster-lab", lightning] })).toEqual([]);
    expect(earned({ bought: ["bot.supportHuman", ...nine, lightning] })).toEqual([]);
    expect(earned({ bought: ["bot.supportHuman", "bot.sage.match-analyst", "bot.sage.grandmaster-lab", lightning, frost] })).toEqual(["trophy.high-roller"]);
  });

  it("the winter's four items give nothing while nobody can buy them", () => {
    const winter = ["back.sapphire-frost", "frame.sapphire-frost", "emblem.snowflake", "banner.crystal-palace"];
    expect(earned({ bought: winter })).toEqual([]);
  });
});
