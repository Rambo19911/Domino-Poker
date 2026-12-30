// @vitest-environment happy-dom
import { CRYSTAL_BACK, CRYSTAL_LEVELS, TEAM_CONFIG, TEAM_PRICE } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import { isLevelTable, TEAM_NUMBERS, teamRules, type LevelTable, type TeamRuleNumbers, type TeamRuleSection } from "../../lib/teams/rulesDoc";
import { teamMessagesOf, teamTexts } from "../../lib/teams/texts";
import { asMember } from "./answers";
import { onClose, openLayer, play } from "./openLayer";
import { server, startServer } from "./server";

/** The rules of Teams as a player reads them, and the window they are read in. */

const rulesOf = (locale: Locale, numbers?: TeamRuleNumbers): readonly TeamRuleSection[] => teamRules(teamTexts(locale), locale, numbers);
/** A section as it is read: its heading and its texts, or the cells of its table. */
const linesOf = (section: TeamRuleSection): readonly string[] =>
  isLevelTable(section)
    ? [section.title, ...[section.heads, ...section.rows].flatMap(({ level, costs, days, pays }) => [level, costs, days, pays])]
    : [section.title, ...section.blocks.flatMap((block) => (block.kind === "text" ? [block.text] : block.items))];
/** The sentences alone: the table has numbers of its own. */
const read = (locale: Locale, numbers?: TeamRuleNumbers): string => rulesOf(locale, numbers).filter((section) => !isLevelTable(section)).flatMap(linesOf).join("\n");
const crystalIn = (locale: Locale): readonly string[] => linesOf(rulesOf(locale).find(({ id }) => id === "crystal")!).slice(1);
const tableIn = (locale: Locale): LevelTable => rulesOf(locale).find(isLevelTable)!;
/** Every number in the order it is read, however the language parts its thousands. */
const numbersIn = (text: string): number[] => (text.replace(/(\d)[.,\s](?=\d{3}(?!\d))/gu, "$1").match(/\d+/gu) ?? []).map(Number);

/** What the rules say once more is there: the bonuses, the league, the ratings. */
const LATER = ["rulesBonusesTitle", "rulesBonuses", "rulesEye", "rulesRating", "rulesWho", "rulesLeave"];

describe("the rules of Teams", () => {
  it("go from the team to its end, a lone text as a paragraph and several as a list", () => {
    const shapeOf = (section: TeamRuleSection) => (isLevelTable(section) ? ["table"] : section.blocks.map((block) => (block.kind === "text" ? "text" : block.items.length)));
    expect(rulesOf("en").map((section) => [section.id, section.title, ...shapeOf(section)])).toEqual([
      ["team", "The team", "text"],
      ["join", "Joining", "text"],
      ["bank", "Bank", "text"],
      ["requests", "Requests", "text"],
      ["crystal", "Crystal", 7],
      ["levels", "What each level costs and pays", "table"],
      ["who", "Who can deposit and invest", "text"],
      ["leader", "Leader", "text"],
      ["leave", "Leaving", 5],
      ["disband", "Disbanding", 3]
    ]);
  });

  it("have each text there is about them, once, but for those of what is still to come", () => {
    const messages = teamMessagesOf("en");
    const now = Object.keys(messages).filter((key) => /^rules[A-Z]/u.test(key) && !LATER.includes(key));
    const template = teamRules(((key: string) => String(messages[key as keyof typeof messages])) as unknown as ReturnType<typeof teamTexts>, "en");
    const said = template.flatMap((section) => (isLevelTable(section) ? linesOf({ ...section, rows: [] }) : linesOf(section)));
    // Bank, Requests, Crystal and Leader are called as everywhere in Teams, and a level as in the presentation.
    expect([...said].sort()).toEqual([...now, "bank", "requests", "tabCrystal", "showCrystalLevel", "leader"].map((key) => messages[key as keyof typeof messages]).sort());
    expect(read("en")).not.toMatch(/bonus|league|rating|soon/iu);
  });

  it("say the numbers Teams is played by", () => {
    const { maxMembers, requestDays, trustDays, trustGames, awayDays, rejoinDays, disbandDays } = TEAM_CONFIG;
    const crystal = [30, 0, 0, 46, 6, 10, 20, 90, 5, 10, 15, 20, 10, 960_000, 20, 3_970_000, 5, 10, 15, 20];
    expect(numbersIn(read("en"))).toEqual([maxMembers, TEAM_PRICE, requestDays, requestDays, ...crystal, trustDays, trustGames, awayDays, rejoinDays, disbandDays]);
    expect(read("en")).toContain("Creating one costs 10,000,000 coins.");
  });

  it("take them from the configuration: another price and other days are other words, in every language", () => {
    const others = { maxMembers: 11, price: 12_345_678, requestDays: 13, trustDays: 14, trustGames: 15, awayDays: 16, rejoinDays: 17, disbandDays: 18 };
    const crystal: TeamRuleNumbers["crystal"] = {
      levels: [{ price: 100, income: 1_000, days: 21 }, { price: 200, income: 2_000, days: 22 }, { price: 300, income: 2_000, days: 22 }],
      share: { base: 23, each: 24 },
      backAt: [25, 26],
      keepers: { emerald: { name: "One", level: 27, coins: 28_000 }, sapphire: { name: "Two", level: 29, coins: 30_000 } }
    };
    const said = [3, 0, 0, 47, 24, 11, 2, 22, 25, 26, 27, 28_000, 29, 30_000, 25, 26];
    expect(read("en", { ...others, crystal })).toContain("Creating one costs 12,345,678 coins.");
    for (const { code } of locales) {
      expect(read(code, { ...others, crystal }), code).not.toMatch(/[{}]/u);
      expect(numbersIn(read(code, { ...others, crystal })).sort((a, b) => a - b), code).toEqual([...Object.values(others), others.requestDays, ...said].sort((a, b) => a - b));
    }
  });

  it("tell that an application, as a request, ends by itself, and that one may ask again", () => {
    expect(read("en")).toContain("Without an answer an application ends after 7 days, and you can apply again.");
  });

  it("name the button for asking by the word that stands on it", () => {
    for (const { code } of locales) expect(teamMessagesOf(code).rulesRequests, code).toContain(teamMessagesOf(code).request);
  });
});

describe("the rules of the crystal", () => {
  it("say what it costs and that it is for good, when and how much it pays, what the days are, what comes back, the trophies and the crest", () => {
    expect(crystalIn("en")).toEqual([
      "Members invest their own coins in the crystal, which grows up to level 30. What each level costs and pays is listed below. Investing cannot be undone.",
      "At the end of each day, at 00:00 UTC, the crystal pays coins into the bank. One member who finished a game on that day brings 46% of the full amount of the level, each further one another 6%; 10 members bring all of it. If nobody finished a game, the crystal pays nothing. Games against bots count too.",
      "What counts are the level and the members at the end of the day. After level 20 the full amount no longer grows.",
      "A level also needs days with a game: days on which at least one member finished a game, counted since the team was created. No level needs more than 90. You can invest while days are missing: the level then comes by itself.",
      "At the levels 5, 10, 15 and 20 each member gets back a tenth of what they invested since the last of these levels, or since joining. It waits in the lobby as a gift. Whoever leaves before such a level loses this tenth.",
      "At level 10 each member who has invested at least 960,000 coins since joining gets the trophy Emerald Keeper, at level 20 the trophy Sapphire Keeper for at least 3,970,000. The trophies stay, even after leaving.",
      "At every table the crest of your team is on the edge of your avatar. At the levels 5, 10, 15 and 20 of the crystal it gets a richer setting, which everybody sees."
    ]);
    // "A tenth" is written out in every language.
    expect(CRYSTAL_BACK.percent).toBe(10);
  });

  it("list each level with its price, its days and the most it pays, as the language writes numbers", () => {
    const { heads, rows } = tableIn("en");
    expect(heads).toEqual({ level: "Level", costs: "Costs", days: "Days with a game", pays: "Pays a day, at most" });
    expect(rows).toHaveLength(CRYSTAL_LEVELS.length);
    expect([rows[0], rows[9], rows[19], rows[29]]).toEqual([
      { level: "1", costs: "1,000,000", days: "0", pays: "10,000" },
      { level: "10", costs: "24,000,000", days: "90", pays: "325,000" },
      { level: "20", costs: "37,000,000", days: "90", pays: "1,000,000" },
      { level: "30", costs: "86,000,000", days: "90", pays: "1,000,000" }
    ]);
    for (const { code } of locales)
      expect(tableIn(code).rows.map(({ level, costs, days, pays }) => [level, costs, days, pays].flatMap(numbersIn)), code).toEqual(TEAM_NUMBERS.crystal.levels.map(({ price, days, income }, nth) => [nth + 1, price, days, income]));
  });
});

describe("the window with the rules of Teams", () => {
  beforeEach(startServer);
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([["a guest", null], ["a member", "Ben"]])("is opened by the question mark for %s, whole and in the language of the page, and closed alone by its cross and by Escape, each with a click", async (_who, who) => {
    server.mine = asMember();
    await openLayer({ who, locale: "lv" });
    const title = teamTexts("lv")("rules");
    const closings = [
      (window: HTMLElement) => fireEvent.click(window.querySelector(`button[aria-label="${getAppStrings("lv").close}"]`)!),
      () => fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    ];
    for (const close of closings) {
      play.mockClear();
      act(() => void fireEvent.click(screen.getByRole("button", { name: title })));
      const window = screen.getByRole("dialog", { name: title });
      expect([...window.querySelectorAll("h3, p, li, th, td")].map(({ textContent }) => textContent)).toEqual(rulesOf("lv").flatMap(linesOf));
      const table = within(window).getByRole("table", { name: teamTexts("lv")("rulesLevelTable") });
      expect([within(table).getAllByRole("columnheader").length, within(table).getAllByRole("rowheader").length]).toEqual([4, CRYSTAL_LEVELS.length]);
      act(() => void close(window));
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(play.mock.calls).toEqual([["uiClick"], ["uiClick"]]);
    }
    expect(onClose).not.toHaveBeenCalled();
  });
});
