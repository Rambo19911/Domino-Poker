// @vitest-environment happy-dom
import { CLASSIC_CONFIG, FIVES_CONFIG, fives, type Hand, type Hands, type Pip } from "@domino-poker/core/classic";
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ClassicLobbyFace } from "../../components/classic/hub/ClassicLobbyFace";
import type { LobbyParts } from "../../components/classic/hub/lobbyParts";
import { classicRules, type ClassicRuleBlock, type ClassicRuleNumbers } from "../../lib/classic/rulesDoc";
import { classicTexts } from "../../lib/classic/texts";
import { fivesRules } from "../../lib/fives/rulesDoc";
import { fivesMessagesOf, fivesTexts } from "../../lib/fives/texts";
import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import type { LobbyClassic } from "../../lib/shell/useClassicStack";
import { lightningTexts } from "../../lib/store/texts";
import type { AudioSettings } from "../../lib/useAudioSettings";

/** All Fives' rules as a player reads them, the examples in them, and the window they are read in. */

const words = (block: ClassicRuleBlock): readonly string[] => (block.kind === "text" ? [block.text] : block.items);
const linesOf = (locale: Locale, numbers?: ClassicRuleNumbers): string[] =>
  fivesRules(locale, numbers).flatMap((section) => [section.title, ...section.blocks.flatMap(words)]);
const read = (locale: Locale, numbers?: ClassicRuleNumbers): string => linesOf(locale, numbers).join("\n");
const numbersIn = (text: string): number[] => [...new Set((text.match(/\d+/gu) ?? []).map(Number))].sort((a, b) => a - b);

describe("All Fives' rules", () => {
  it("go from the game to the coins, the two ends of a round as a list", () => {
    expect(fivesRules("en").map(({ id, title, blocks }) => [id, title, ...blocks.map((block) => (block.kind === "text" ? "text" : block.items.length))])).toEqual([
      ["game", "The game", "text"],
      ["deal", "The deal", "text"],
      ["start", "The start", "text"],
      ["turn", "Your turn", "text"],
      ["spinner", "The spinner", "text"],
      ["ends", "Points for the ends", "text", "text"],
      ["round", "The end of a round", 2],
      ["match", "The end of the match", "text", "text"],
      ["rooms", "Open rooms", "text", "text", "text", "text"],
      ["coins", "Entry fee and pot", "text", "text", "text", "text", "text"]
    ]);
  });

  it("have each of the game's texts about them, once, and Classic Domino's own sentences about the rooms", () => {
    const rooms = classicRules(classicTexts("en"), "en").filter(({ id }) => id === "rooms" || id === "coins");
    expect(fivesRules("en").slice(-2)).toEqual(rooms);
    // The title of the whole is the window's.
    const keys = Object.keys(fivesMessagesOf("en")).filter((key) => key.startsWith("guide") && key !== "guideTitle");
    const own = linesOf("en").slice(0, -rooms.flatMap(({ blocks }) => ["title", ...blocks]).length);
    expect(own).toHaveLength(keys.length);
    expect(new Set(own).size).toBe(keys.length);
  });

  it("say the numbers the game is played by", () => {
    const text = read("en");
    expect(text).toContain("All 28 tiles are dealt, 7 to each player.");
    expect(text).toContain("from 50 to 300, in steps of 50.");
    expect(text).toContain("Time for a turn: 20 seconds.");
    // "Rounded the same way" needs its rounding said before it.
    expect(text).toContain("13 becomes 15.\nIf nobody can play, the round is blocked");
    expect(text).not.toContain(`${FIVES_CONFIG.target.default}`);
  });

  it("take those numbers from the configuration: other numbers, other words", () => {
    const other: ClassicRuleNumbers = {
      ...CLASSIC_CONFIG,
      handSize: 9,
      target: { min: 110, max: 330, step: 55 },
      turnMs: 47_000,
      countdownMs: 13_000,
      idleMarkAfterTimeouts: 2,
      potSharePercent: { first: 61, second: 39 }
    };
    // Besides them only the numbers of the examples: 5, 10, 15, 20 and 6 + 4 + 10; 12 and 13.
    expect(numbersIn(read("en", other))).toEqual([2, 4, 5, 6, 9, 10, 12, 13, 15, 20, 36, 39, 47, 55, 61, 110, 330]);
  });

  it("are whole in every language, with the same numbers as in English", () => {
    // The game is about fives: a language may write that one number as a word.
    const typed = (locale: Locale): number[] => numbersIn(read(locale)).filter((number) => number !== 5);
    for (const { code } of locales) {
      expect(read(code), code).not.toMatch(/[{}]/u);
      expect(typed(code), code).toEqual(typed("en"));
    }
  });
});

describe("the examples of the rules are what the game does", () => {
  const table = (...plays: readonly (readonly [Pip, Pip, fives.Arm])[]): readonly fives.LaidTile[] =>
    plays.reduce<readonly fives.LaidTile[]>((laid, [side1, side2, end]) => fives.lay(laid, { tile: { side1, side2 }, end }, 0), []);
  const hand = (...tiles: readonly (readonly [Pip, Pip])[]): Hand => tiles.map(([side1, side2]) => ({ side1, side2 }));
  const counted = (laid: readonly fives.LaidTile[]): number[] => Object.values(fives.openEnds(laid)).map(({ counts }) => counts);

  it("the ends 6, 4 and a double 5 make 6 + 4 + 10 = 20 and score 20", () => {
    // The spinner 1-1 with a 6 and a 4 on its sides, and 1-5 and 5-5 on the arm that they opened.
    const laid = table([1, 1, "left"], [1, 6, "left"], [1, 4, "right"], [1, 5, "up"], [5, 5, "up"]);
    // The arm with no tile yet counts nothing.
    expect(counted(laid)).toEqual([6, 4, 10, 0]);
    expect(fives.sumOf(laid)).toBe(20);
    expect(fives.playPoints(20)).toBe(20);
    expect(read("en")).toContain("the ends 6, 4 and a double 5 make 6 + 4 + 10 = 20, so you score 20.");
  });

  it("a round's winner gets 10 for 12 pips in the other three hands, and 15 for 13", () => {
    const left = (last: Pip): Hands => [[], hand([6, 1]), hand([2, 1]), hand([2, last])];
    expect([fives.handPoints(left(0), 0), fives.handPoints(left(1), 0)]).toEqual([10, 15]);
    expect(read("en")).toContain("12 becomes 10, 13 becomes 15.");
  });

  it("the spinner counts until both its sides are covered, and opens two arms then; no later double does", () => {
    const one = table([1, 1, "left"], [1, 6, "left"]);
    expect(counted(one)).toEqual([6, 2]);
    const both = table([1, 1, "left"], [1, 6, "left"], [1, 4, "right"], [6, 6, "left"], [6, 3, "left"]);
    expect(Object.keys(fives.openEnds(both))).toEqual(["left", "right", "up", "down"]);
    expect(counted(both)).toEqual([3, 4, 0, 0]);
  });
});

describe("the window with the rules", () => {
  afterEach(cleanup);

  const audio = { play: vi.fn() } as unknown as AudioSettings;
  const poker = { branches: [], rules: () => null } as unknown as LobbyParts;

  function open(game: "classic" | "fives", locale: Locale): HTMLElement {
    const classic = { game, flips: 0, setup: null, targets: { classic: 100, fives: 150 } } as unknown as LobbyClassic;
    render(
      createElement(ClassicLobbyFace, { classic, audio, labels: getAppStrings(locale), locale, user: null, getToken: () => undefined, poker, children: (parts: LobbyParts) => parts.rules(() => undefined) })
    );
    return screen.getByRole("dialog");
  }
  const saidIn = (dialog: HTMLElement) => [...dialog.querySelectorAll("h3, p, li")].map((element) => element.textContent);

  it.each(["en", "lv"] as const)("has, with the coin on All Fives, All Fives' own title and rules, and Lightning's: %s", (locale) => {
    const dialog = open("fives", locale);
    expect(screen.getByRole("dialog", { name: fivesTexts(locale)("guideTitle") })).toBe(dialog);
    const { lightning, rule } = lightningTexts(locale);
    expect(saidIn(dialog)).toEqual([...linesOf(locale), lightning, rule]);
  });

  it("has Classic Domino's with the coin on Classic Domino", () => {
    open("classic", "en");
    expect(screen.getByRole("dialog", { name: classicTexts("en")("guideTitle") })).toBeTruthy();
  });
});
