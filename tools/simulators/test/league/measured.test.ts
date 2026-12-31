import { league } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { playDay } from "../../src/league/days";
import { aheadOf, missingGames, personOf, readMeasured, withGame, type Measured } from "../../src/league/measured";
import { errorOf, mean } from "../../src/league/numbers";

/** Epic has played two days, and one of the strong player is still missing. */
const measured: Measured = {
  days: { server: [70, 80, 90, 100], medium: [100, 120, 120, 140], epic: [110, 125], strong: [130, 100, null, 170] },
  tables: []
};

describe("the days that were played", () => {
  it("are compared one by one, where both have played", () => {
    expect(aheadOf(measured, "medium", "server")).toEqual([30, 40, 30, 40]);
    expect(aheadOf(measured, "strong", "medium")).toEqual([30, -20, 30]);
    expect(aheadOf(measured, "strong", "epic")).toEqual([20, -25]);
    expect(aheadOf(measured, "strong", "good")).toEqual([]);
  });

  it("give a person who is as good as was asked, and swings as the games did", () => {
    const { days, against } = personOf(measured, "strong", 15, 6);
    expect(days).toBe(6);
    // Epic is 7.5 over Medium.
    expect(against.medium.ahead).toBe(15);
    expect(against.epic.ahead).toBe(7.5);
    expect(against.epic.swings).toEqual([22.5, -22.5]);
    expect(against.medium.swings.map(Math.round)).toEqual([17, -33, 17]);
  });
});

describe("the games that are kept", () => {
  it("say which are still to be played", () => {
    expect(missingGames(measured, [["strong", 5], ["epic", 2], ["tables", 1], ["good", 1]])).toEqual([
      { who: "strong", nth: 2 },
      { who: "strong", nth: 4 },
      { who: "tables", nth: 0 },
      { who: "good", nth: 0 }
    ]);
  });

  it("take one more in any order, and what is skipped stays to be played", () => {
    const more = withGame(withGame(withGame(measured, { who: "epic", nth: 3 }, 0), { who: "strong", nth: 2 }, 95), { who: "tables", nth: 1 }, [1, 2, 3, 4]);
    expect(more.days).toEqual({ ...measured.days, epic: [110, 125, null, 0], strong: [130, 100, 95, 170] });
    expect(more.tables).toEqual([null, [1, 2, 3, 4]]);
    expect(missingGames(more, [["epic", 4], ["tables", 2]])).toEqual([{ who: "epic", nth: 2 }, { who: "tables", nth: 0 }]);
  });
});

describe("the days that are kept in the repository", () => {
  const kept = readMeasured();
  const { base, serverBotBase } = league.LEAGUE_CONFIG;

  it("carry the base of the league: with Medium as the club bot a day gives what it gave with the server's own", () => {
    const ahead = aheadOf(kept, "medium", "server");
    expect(ahead.length).toBeGreaterThanOrEqual(1_000);
    expect(Math.abs(serverBotBase + mean(ahead) - base)).toBeLessThan(2 * errorOf(ahead));
  });

  it("are what these people play today", async () => {
    for (const who of ["newcomer", "average", "good", "strong", "alike"] as const) {
      for (const nth of [0, 1]) expect([who, nth, await playDay(who, nth)]).toEqual([who, nth, kept.days[who]![nth]]);
    }
  }, 120_000);

  it("have a newcomer near 88 a day and a strong player near 135", () => {
    expect(Math.abs(base + mean(aheadOf(kept, "newcomer", "medium")) - 88)).toBeLessThan(5);
    expect(Math.abs(base + mean(aheadOf(kept, "strong", "medium")) - 135)).toBeLessThan(5);
  });
});
