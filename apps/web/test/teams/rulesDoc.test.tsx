// @vitest-environment happy-dom
import { CRYSTAL_BACK, CRYSTAL_BONUSES, CRYSTAL_LEVELS, TEAM_CONFIG, TEAM_PRICE } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import { RING } from "../../lib/teams/bonuses";
import { isBonusList, isLevelTable, TEAM_NUMBERS, teamRules, type BonusList, type LevelTable, type TeamRuleNumbers, type TeamRuleSection } from "../../lib/teams/rulesDoc";
import { teamMessagesOf, teamTexts } from "../../lib/teams/texts";
import { LEAGUE } from "../league/word";
import { asMember } from "./answers";
import { onClose, openLayer, play } from "./openLayer";
import { server, startServer } from "./server";

/** The rules of Teams as a player reads them, and the window they are read in. */

const rulesOf = (locale: Locale, numbers?: TeamRuleNumbers): readonly TeamRuleSection[] => teamRules(teamTexts(locale), locale, numbers);
/** A section as it is read: its heading and its texts, the cells of its table, or the bonuses, each with its title and what it does. */
const linesOf = (section: TeamRuleSection): readonly string[] =>
  isLevelTable(section)
    ? [section.title, ...[section.heads, ...section.rows].flatMap(({ level, costs, days, pays }) => [level, costs, days, pays])]
    : isBonusList(section)
      ? [section.title, section.intro, ...section.bonuses.flatMap(({ title, says }) => [title, says])]
      : [section.title, ...section.blocks.flatMap((block) => (block.kind === "text" ? [block.text] : block.items))];
/** The sentences alone: the table has numbers of its own. */
const read = (locale: Locale, numbers?: TeamRuleNumbers): string => rulesOf(locale, numbers).filter((section) => !isLevelTable(section)).flatMap(linesOf).join("\n");
const crystalIn = (locale: Locale): readonly string[] => linesOf(rulesOf(locale).find(({ id }) => id === "crystal")!).slice(1);
const bonusesIn = (locale: Locale): BonusList => rulesOf(locale).find(isBonusList)!;
const tableIn = (locale: Locale): LevelTable => rulesOf(locale).find(isLevelTable)!;
/** Every number in the order it is read, however the language parts its thousands. */
const numbersIn = (text: string): number[] => (text.replace(/(\d)[.,\s](?=\d{3}(?!\d))/gu, "$1").match(/\d+/gu) ?? []).map(Number);

/** The first and the last level that opens something, and then the level of each bonus. */
const BONUS_LEVELS = [21, 30, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30];

describe("the rules of Teams", () => {
  it("go from the team to its end, a lone text as a paragraph and several as a list", () => {
    const shapeOf = (section: TeamRuleSection) => (isLevelTable(section) ? ["table"] : isBonusList(section) ? ["bonuses", section.bonuses.length] : section.blocks.map((block) => (block.kind === "text" ? "text" : block.items.length)));
    expect(rulesOf("en").map((section) => [section.id, section.title, ...shapeOf(section)])).toEqual([
      ["team", "The team", "text"],
      ["join", "Joining", "text"],
      ["bank", "Bank", "text"],
      ["requests", "Requests", "text"],
      ["crystal", "Crystal", 7],
      ["levels", "What each level costs and pays", "table"],
      ["bonuses", "Bonuses", "bonuses", 10],
      ["eye", "Crystal Eye", 5],
      ["who", "Who can deposit and invest", "text"],
      ["leader", "Leader", "text"],
      ["leave", "Leaving", 5],
      ["disband", "Disbanding", 3],
      ["rating", "Rating", "text"]
    ]);
  });

  it("have each text there is about them, once", () => {
    const messages = teamMessagesOf("en");
    const now = Object.keys(messages).filter((key) => /^rules[A-Z]/u.test(key));
    const template = teamRules(((key: string) => String(messages[key as keyof typeof messages])) as unknown as ReturnType<typeof teamTexts>, "en");
    const said = template.flatMap((section) => (isLevelTable(section) ? linesOf({ ...section, rows: [] }) : isBonusList(section) ? [section.title, section.intro, ...section.bonuses.map(({ says }) => says)] : linesOf(section)));
    // Bank, Requests, Crystal, Leader and Rating are called as everywhere in Teams, and a level as in the presentation. The Eye has its name.
    expect([...said].sort()).toEqual([...[...now, "bank", "requests", "tabCrystal", "showCrystalLevel", "leader", "rating"].map((key) => messages[key as keyof typeof messages]), "Crystal Eye"].sort());
    expect(read("en")).not.toMatch(/soon/iu);
  });

  it("say the numbers Teams is played by", () => {
    const { maxMembers, requestDays, trustDays, trustGames, awayDays, rejoinDays, disbandDays, rankedMembers } = TEAM_CONFIG;
    const crystal = [30, 0, 0, 46, 6, 10, 20, 90, 5, 10, 15, 20, 10, 960_000, 20, 3_970_000, 5, 10, 15, 20];
    expect(numbersIn(read("en"))).toEqual([maxMembers, TEAM_PRICE, requestDays, requestDays, ...crystal, ...BONUS_LEVELS, trustDays, trustGames, awayDays, rejoinDays, disbandDays, 0, 0, rankedMembers, awayDays]);
    expect(read("en")).toContain("Creating one costs 10,000,000 coins.");
  });

  it("take them from the configuration: another price and other days are other words, in every language", () => {
    const others = { maxMembers: 11, price: 12_345_678, requestDays: 13, trustDays: 14, trustGames: 15, awayDays: 16, rejoinDays: 17, disbandDays: 18, rankedMembers: 19 };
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
      expect(numbersIn(read(code, { ...others, crystal })).sort((a, b) => a - b), code).toEqual([...Object.values(others), others.requestDays, 0, 0, others.awayDays, ...said, ...BONUS_LEVELS].sort((a, b) => a - b));
    }
  });

  it("tell that an application, as a request, ends by itself, and that one may ask again", () => {
    expect(read("en")).toContain("Without an answer an application ends after 7 days, and you can apply again.");
  });

  it("say which games count before one may put coins in, those of the league among them, and that Crystal Eye works there too", () => {
    expect(read("en")).toContain("you must have finished 20 games: in the online rooms of any game, in the league or in the Weekly Challenge.");
    for (const { code } of locales) {
      const [who, eye] = ["who", "eye"].map((id) => linesOf(rulesOf(code).find((section) => section.id === id)!).join("\n"));
      expect(who, code).toMatch(LEAGUE);
      expect(eye, code).toMatch(LEAGUE);
    }
  });

  it("say last what the laurel on a crest means, by the word the frame of a crest has for it", () => {
    expect(read("en")).toMatch(/is left out\. The first three teams of Monday wear a laurel on their crest for that week\.$/u);
    for (const { code } of locales) {
      const rating = linesOf(rulesOf(code).find(({ id }) => id === "rating")!).at(-1)!;
      expect(rating.split(/(?<=[.!?]) (?=\p{Lu})/u), code).toHaveLength(5);
      // By its first letters: a language can bend its end.
      expect(rating.toLowerCase(), code).toContain(teamMessagesOf(code).frameLaurel.slice(0, 3).toLowerCase());
    }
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

describe("the rules of the bonuses", () => {
  it("name each of the ten as the configuration does, with its level, its picture and what it does, in every language", () => {
    expect(CRYSTAL_BONUSES).toHaveLength(10);
    for (const { code } of locales) {
      const t = teamTexts(code);
      const { title, bonuses } = bonusesIn(code);
      expect(title, code).toBe(t("rulesBonusesTitle"));
      expect(bonuses.map((bonus) => bonus.title), code).toEqual(CRYSTAL_BONUSES.map(({ name, level }) => t("bonusOpen", { bonus: name, level })));
      expect(new Set(bonuses.map(({ says }) => says)).size, code).toBe(10);
      expect(bonuses.map(({ picture }) => picture), code).toEqual(RING.map(({ icon }) => icon.still));
    }
  });

  it("say what each does, and where it is not to be had", () => {
    const { intro, bonuses } = bonusesIn("en");
    expect([intro, ...bonuses.map((bonus) => `${bonus.title}: ${bonus.says}`)]).toEqual([
      "Each level from 21 to 30 opens one bonus for all members, also for new ones. You have the bonuses as long as you are in the team. Choose beside the crystal or in the Store which of them you wear.",
      "Frozen Crest, level 21: The backs of your tiles are cut from one crystal, with the crest of your team in each.",
      "Crystal Nameplate, level 22: Your name stands on a plate of crystal set in gold. It glows in your turn, and a spark runs round it when you win a trick.",
      "Living Frame, level 23: Crystals move round your avatar. They light up in your turn, and a wave runs through them when you win a trick. Where the avatar is small, as in lists, the frame is a still ring.",
      "Crest Hologram, level 24: The crest of your team stands in light over the middle of the table, in rooms you host and in your games against bots. If the host wears no emblem, it is the hologram of the first seated player who wears one. The tables of the Weekly Challenge keep their own emblem.",
      "Crystal Slam, level 25: Your aces, trumps and the tiles that decide a bid come down in a burst of crystals. In Classic Domino and All Fives these are doubles, tiles after which the next player must pass, and the winning tile. The whole table sees and hears it.",
      "Grand Entrance, level 26: As the table opens, you come to it through a gate of crystal and gold with the crest of your team. The whole table sees and hears it.",
      "Living Crystal, level 27: Your tiles are black crystal with light moving inside. The whole table sees it on every tile you play.",
      "Crystal Victory, level 28: When you win a match, the table freezes and shatters, and the crest of your team rises with your picture and your name. The whole table sees and hears it.",
      "Crystal Cave, level 29: A look for the whole game: a cave of crystal in the lobby and at the tables, with windows, colours and a Teams hall of its own. Only you see it.",
      "Crystal Eye, level 30: Once each round you can open one hidden tile of another player. It works only in Domino Poker."
    ]);
  });

  it("say of the Eye when it opens a tile, who sees what, where it works, how long one has it, and what The Sage makes of it", () => {
    const eye = rulesOf("en").find(({ id }) => id === "eye")!;
    expect(linesOf(eye)).toEqual([
      "Crystal Eye",
      "Once each round, in your own turn, before you bid or play a tile, you can open one hidden tile of any other player, also of a member of your team. Press the eye beside your avatar and then the tile. On a phone press the avatar of the player in between.",
      "You and the members of your team at the table see its value until it is played. Its owner sees which tile was opened. Everybody else sees only that a tile was opened, and nobody is told by whom.",
      "It works in Domino Poker: in online rooms, in the league, in the Weekly Challenge, against bots and in the Boss Arena. It does not work in Classic Domino and All Fives, nor in a game against bots that begins without a connection.",
      "Whoever has it when a game begins keeps it to the end of that game, also after leaving the team.",
      "The Sage takes an opened tile into account. Advice it gave earlier in that turn is taken back, and asking once more does not count as a hint. There is no Sage in the Weekly Challenge."
    ]);
  });

  it("say that who leaves loses them, and what counts for who comes back", () => {
    const leave = linesOf(rulesOf("en").find(({ id }) => id === "leave")!);
    expect(leave[1]).toBe(
      "What you put into the bank and the crystal stays with the team. You lose the bonuses, your place in the contributions and the team's crest at the tables. If you come back, only what you invest from then on counts for the contributions, the tenth and the trophies."
    );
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
      expect([...window.querySelectorAll("h3, p, li:not(:has(p)), b, th, td")].map(({ textContent }) => textContent)).toEqual(rulesOf("lv").flatMap(linesOf));
      expect([...window.querySelectorAll("section img")].map((picture) => picture.getAttribute("src"))).toEqual(bonusesIn("lv").bonuses.map(({ picture }) => picture));
      const table = within(window).getByRole("table", { name: teamTexts("lv")("rulesLevelTable") });
      expect([within(table).getAllByRole("columnheader").length, within(table).getAllByRole("rowheader").length]).toEqual([4, CRYSTAL_LEVELS.length]);
      act(() => void close(window));
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(play.mock.calls).toEqual([["uiClick"], ["uiClick"]]);
    }
    expect(onClose).not.toHaveBeenCalled();
  });
});
