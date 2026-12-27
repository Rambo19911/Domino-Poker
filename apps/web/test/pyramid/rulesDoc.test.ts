// @vitest-environment happy-dom
import { getFullSet, tileKey } from "@domino-poker/core";
import { COVERS, LEVELS, replay, type Deal } from "@domino-poker/core/pyramid";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PyramidLayer } from "../../components/pyramid/PyramidLayer";
import { PyramidScreen } from "../../components/pyramid/PyramidScreen";
import { soundEffects } from "../../lib/audio/soundEffects";
import type { ClassicRuleBlock } from "../../lib/classic/rulesDoc";
import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import { PYRAMID_NUMBERS, pyramidRules, type PyramidRuleNumbers } from "../../lib/pyramid/rulesDoc";
import { pyramidMessagesOf, pyramidTexts } from "../../lib/pyramid/texts";
import { quietAudio } from "./audio";

/** The Daily Pyramid's rules as a player reads them, and the window they are read in. */

const words = (block: ClassicRuleBlock): readonly string[] => (block.kind === "text" ? [block.text] : block.items);
const linesOf = (locale: Locale, numbers?: PyramidRuleNumbers): string[] =>
  pyramidRules(pyramidTexts(locale), numbers).flatMap((section) => [section.title, ...section.blocks.flatMap(words)]);
const read = (locale: Locale, numbers?: PyramidRuleNumbers): string => linesOf(locale, numbers).join("\n");
/** Each number once, however the language parts its thousands. */
const numbersIn = (text: string): number[] =>
  [...new Set((text.replace(/(\d)[.,\s](?=\d{3}(?!\d))/gu, "$1").match(/\d+/gu) ?? []).map(Number))].sort((a, b) => a - b);

describe("the Daily Pyramid's rules", () => {
  it("go from the goal to practice, a lone sentence as a paragraph and several as a list", () => {
    const rules = pyramidRules(pyramidTexts("en"));
    expect(rules.map(({ id, title, blocks }) => [id, title, ...blocks.map((block) => (block.kind === "text" ? "text" : block.items.length))])).toEqual([
      ["goal", "The goal", "text"],
      ["take", "Taking tiles away", 3],
      ["pockets", "The pockets", 3],
      ["minimum", "The minimum", 2],
      ["daily", "The daily pyramid", 3],
      ["practice", "Practice", "text"]
    ]);
  });

  it("have each of the game's texts about them, once", () => {
    const keys = Object.keys(pyramidMessagesOf("en")).filter((key) => /^rule[A-Z]/u.test(key));
    expect(linesOf("en")).toHaveLength(keys.length);
    expect(new Set(linesOf("en")).size).toBe(keys.length);
  });

  it("say the numbers the game is played by", () => {
    const text = read("en");
    expect(text).toContain("All 28 tiles lie face up in a pyramid of 7 rows.");
    expect(text).toContain("Take two free tiles that make 12 together");
    expect(text).toContain("Pockets in the daily pyramid: 2.");
    expect(text).toContain("With an account you have one result a day, a place on the list and 1,000 coins for clearing the pyramid");
  });

  it("take those numbers from the game: other numbers, other words", () => {
    const text = read("en", { tiles: 91, rows: 83, make: 71, pockets: 67, coins: 53 });
    // What is left are the tiles of the examples.
    expect(numbersIn(text)).toEqual([0, 3, 4, 5, 6, 9, 53, 67, 71, 83, 91]);
  });

  it("are whole in every language, with the same numbers as in English", () => {
    const english = numbersIn(read("en"));
    for (const { code } of locales) {
      expect(read(code), code).not.toMatch(/[{}]/u);
      expect(numbersIn(read(code)), code).toEqual(english);
    }
  });
});

describe("what the rules say in words", () => {
  const BOTTOM = ["4-5", "0-3", "1-2", "0-4", "0-0", "6-6", "1-1"];
  const all = getFullSet();
  const deal: Deal = [...all.filter((tile) => !BOTTOM.includes(tileKey(tile))), ...BOTTOM.map((key) => all.find((tile) => tileKey(tile) === key)!)];
  const at = (key: string): number => deal.findIndex((tile) => tileKey(tile) === key);
  const answer = (...moves: string[]): string | null => replay(deal, 2, moves).error?.code ?? null;

  it("is what the game does: the bottom row is free, a 5-4 goes with any free tile of 3, the 6-6 and the 0-0 go alone", () => {
    expect(replay(deal, 2, []).position.free).toEqual(BOTTOM.map(at));
    expect(answer(`m${at("4-5")}+${at("0-3")}`)).toBeNull();
    expect(answer(`m${at("4-5")}+${at("1-2")}`)).toBeNull();
    expect(answer(`m${at("4-5")}+${at("0-4")}`)).toBe("not_twelve");
    expect(answer(`t${at("6-6")}`, `t${at("0-0")}`)).toBeNull();
    expect(PYRAMID_NUMBERS.make).toBe(9 + 3);
  });

  it("names the pockets practice has", () => {
    expect(read("en")).toContain("with three, two or one pocket");
    expect(Object.values(LEVELS)).toEqual([3, 2, 1]);
    // Every row has one tile more than the row above it.
    expect((PYRAMID_NUMBERS.rows * (PYRAMID_NUMBERS.rows + 1)) / 2).toBe(COVERS.length);
  });
});

describe("the window with the rules", () => {
  const onAway = vi.fn();
  const nothing = async (): Promise<void> => undefined;
  const day = { data: { status: "loading" }, serverNow: () => 0, refresh: nothing } as const;
  const openers = {
    "the layer": (locale: Locale) => createElement(PyramidLayer, { locale, viewer: "guest", own: null, day, origin: { branch: null, wheel: null }, onClose: onAway }),
    "the table": (locale: Locale) =>
      createElement(PyramidScreen, {
        locale,
        game: { kind: "practice", level: "easy" },
        serverNow: Date.now,
        results: { deliveries: {}, send: nothing },
        onPractice: onAway,
        me: null,
        audio: quietAudio,
        labels: getAppStrings(locale),
        onLeave: onAway
      })
  };

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it.each(["the layer", "the table"] as const)("opens from %s in the player's language, whole, and closes alone by its button and by Escape, each with a click", async (place) => {
    const play = vi.spyOn(soundEffects, "play");
    const t = pyramidTexts("lv");
    const opener = place === "the table" ? getAppStrings("lv").rules : t("howToPlay");
    render(openers[place]("lv"));
    expect(screen.queryByRole("dialog")).toBeNull();
    const closings = [() => fireEvent.click(screen.getByRole("button", { name: getAppStrings("lv").close })), () => fireEvent.keyDown(document.body, { key: "Escape" })];
    for (const close of closings) {
      fireEvent.click(screen.getByRole("button", { name: opener }));
      const dialog = screen.getByRole("dialog", { name: t("rulesTitle") });
      expect([...dialog.querySelectorAll("h3, p, li")].map((element) => element.textContent)).toEqual(linesOf("lv"));
      close();
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
    expect(play.mock.calls.filter(([name]) => name === "uiClick")).toHaveLength(4);
    expect(onAway).not.toHaveBeenCalled();
  });
});
