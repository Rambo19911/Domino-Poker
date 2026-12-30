import { describe, expect, it } from "vitest";

import { league } from "../../src/index.js";

const { clubBotOf, dayPoints, LEAGUE_CONFIG, LEAGUE_LEVELS } = league;
const { base, serverBotBase } = LEAGUE_CONFIG;

describe("the points of a day", () => {
  it.each([
    ["as good as the club bot", 60, 60, base, 135],
    ["better than the club bot", 90, 60, base, 165],
    ["worse than the club bot", 20, 67, base, 88],
    ["both below nothing", -40, -10, base, 105],
    ["measured by the server's own bot", 90, 60, serverBotBase, 130]
  ])("%s: %i against %i from %i is %i", (_, own, club, from, points) => {
    expect(dayPoints(own, club, from)).toBe(points);
  });

  it("are never below 0", () => {
    expect(dayPoints(-80, 54, base)).toBe(1);
    expect(dayPoints(-80, 55, base)).toBe(0);
    expect(dayPoints(-80, 56, base)).toBe(0);
    expect(dayPoints(-200, 150, base)).toBe(0);
  });
});

describe("the club bot", () => {
  it("is Medium on levels 1 to 5 and Epic on levels 6 to 10", () => {
    const bots = LEAGUE_LEVELS.map((_, index) => clubBotOf(index + 1));
    expect(bots).toEqual(["medium", "medium", "medium", "medium", "medium", "epic", "epic", "epic", "epic", "epic"]);
  });
});
