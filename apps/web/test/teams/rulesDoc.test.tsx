// @vitest-environment happy-dom
import { TEAM_CONFIG, TEAM_PRICE } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import { teamRules, type TeamRuleNumbers } from "../../lib/teams/rulesDoc";
import { teamMessagesOf, teamTexts } from "../../lib/teams/texts";
import { asMember } from "./answers";
import { onClose, openLayer, play } from "./openLayer";
import { server, startServer } from "./server";

/** The rules of Teams as a player reads them, and the window they are read in. */

const linesOf = (locale: Locale, numbers?: TeamRuleNumbers): string[] =>
  teamRules(teamTexts(locale), numbers).flatMap(({ title, blocks }) => [title, ...blocks.flatMap((block) => (block.kind === "text" ? [block.text] : block.items))]);
const read = (locale: Locale, numbers?: TeamRuleNumbers): string => linesOf(locale, numbers).join("\n");
/** Every number in the order it is read, however the language parts its thousands. */
const numbersIn = (text: string): number[] => (text.replace(/(\d)[.,\s](?=\d{3}(?!\d))/gu, "$1").match(/\d+/gu) ?? []).map(Number);

/** What the rules say once more is there: the crystal, the bonuses, the league, the ratings. */
const LATER = [
  "rulesLevelTable", "rulesTableCosts", "rulesTableDays", "rulesTablePays", "rulesCrystal", "rulesCrystalDays", "rulesBack", "rulesCrest",
  "rulesBonusesTitle", "rulesBonuses", "rulesEye", "rulesRating",
  "rulesWhoTitle", "rulesWho", "rulesLeave", "rulesLeaveCrystal", "rulesDisband"
];

describe("the rules of Teams", () => {
  it("go from the team to its end, a lone text as a paragraph and several as a list", () => {
    expect(teamRules(teamTexts("en")).map(({ id, title, blocks }) => [id, title, ...blocks.map((block) => (block.kind === "text" ? "text" : block.items.length))])).toEqual([
      ["team", "The team", "text"],
      ["join", "Joining", "text"],
      ["bank", "Bank", "text"],
      ["requests", "Requests", "text"],
      ["who", "Who can deposit", "text"],
      ["leader", "Leader", "text"],
      ["leave", "Leaving", 5],
      ["disband", "Disbanding", 3]
    ]);
  });

  it("have each text there is about them, once, but for those of what is still to come", () => {
    const messages = teamMessagesOf("en");
    const now = Object.keys(messages).filter((key) => /^rules[A-Z]/u.test(key) && !LATER.includes(key));
    const template = teamRules(((key: string) => String(messages[key as keyof typeof messages])) as unknown as ReturnType<typeof teamTexts>).flatMap(({ title, blocks }) => [title, ...blocks.flatMap((block) => (block.kind === "text" ? [block.text] : block.items))]);
    // Bank, Requests and Leader are called as everywhere in Teams.
    expect([...template].sort()).toEqual([...now, "bank", "requests", "leader"].map((key) => messages[key as keyof typeof messages]).sort());
    expect(read("en")).not.toMatch(/crystal|level|bonus|league|rating|soon/iu);
  });

  it("say the numbers Teams is played by", () => {
    const { maxMembers, requestDays, trustDays, trustGames, awayDays, rejoinDays, disbandDays } = TEAM_CONFIG;
    expect(numbersIn(read("en"))).toEqual([maxMembers, TEAM_PRICE, requestDays, requestDays, trustDays, trustGames, awayDays, rejoinDays, disbandDays]);
    expect(read("en")).toContain("Creating one costs 10,000,000 coins.");
  });

  it("take them from the configuration: another price and other days are other words, in every language", () => {
    const others = { maxMembers: 11, price: 12_345_678, requestDays: 13, trustDays: 14, trustGames: 15, awayDays: 16, rejoinDays: 17, disbandDays: 18 };
    expect(read("en", others)).toContain("Creating one costs 12,345,678 coins.");
    for (const { code } of locales) {
      expect(read(code, others), code).not.toMatch(/[{}]/u);
      expect(numbersIn(read(code, others)).sort((a, b) => a - b), code).toEqual([...Object.values(others), others.requestDays].sort((a, b) => a - b));
    }
  });

  it("tell that an application, as a request, ends by itself, and that one may ask again", () => {
    expect(read("en")).toContain("Without an answer an application ends after 7 days, and you can apply again.");
  });

  it("name the button for asking by the word that stands on it", () => {
    for (const { code } of locales) expect(teamMessagesOf(code).rulesRequests, code).toContain(teamMessagesOf(code).request);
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
      expect([...window.querySelectorAll("h3, p, li")].map(({ textContent }) => textContent)).toEqual(linesOf("lv"));
      act(() => void close(window));
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(play.mock.calls).toEqual([["uiClick"], ["uiClick"]]);
    }
    expect(onClose).not.toHaveBeenCalled();
  });
});
