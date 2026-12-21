import { describe, expect, it } from "vitest";

import { cupFormat } from "../../lib/cup/format";
import { cupRules, cupRulesOutsideArena, type CupRuleSection } from "../../lib/cup/rulesDoc";
import { cupTexts } from "../../lib/cup/texts";
import { locales, type Locale } from "../../lib/i18n";

const en = cupRules(cupTexts("en"), cupFormat("en", "Europe/Riga"));
const plain = (text: string): string => text.replace(/\s/gu, " ");

function everyText(sections: readonly CupRuleSection[]): string[] {
  return sections.flatMap((section) => [
    section.title,
    ...section.blocks.flatMap((block) => {
      if (block.kind === "text") return [block.text];
      return block.kind === "list" ? [...block.items] : block.terms.flat();
    })
  ]);
}

const all = plain(everyText(en).join("\n"));

describe("cupRules: the rules as the owner decided them, numbers from the configuration", () => {
  it("has its sections in reading order, each with a title and something to read", () => {
    expect(en.map((section) => section.id)).toEqual([
      "format",
      "bracket",
      "race",
      "ties",
      "clocks",
      "after",
      "entry",
      "away",
      "bots",
      "watching",
      "fair",
      "prizes",
      "results",
      "break"
    ]);
    for (const section of en) {
      expect(section.title).not.toBe("");
      expect(section.blocks.length).toBeGreaterThan(0);
    }
  });

  it("the smallest field is 9 and fewer cancels the cup with refunds", () => {
    expect(all).toContain("Minimum number of players: 9.");
    expect(all).toContain("If fewer players than the minimum (9) check in, the challenge is cancelled and everyone is refunded");
    expect(all).not.toMatch(/from 5 to/u);
  });

  it("one who does not check in loses the fee", () => {
    expect(all).toContain("Not checked in at the start: you're taken out of the draw and the fee is not returned.");
  });

  it("30 seconds a move with no reserve, and autopilot after two missed moves until the player moves again", () => {
    expect(all).toContain("Time for a move: 30 secs, with no reserve.");
    expect(all).toContain("After 2 missed moves in a row autopilot plays for you until you make a move yourself.");
    expect(all).toContain("2 moves missed in a row");
  });

  it("play starts 60 seconds after the draw with the tiles hidden, with a deal pause and a round result", () => {
    expect(all).toContain("Your table opens at the draw, and play starts 60 secs later. Until then the tiles stay hidden.");
    expect(all).toContain("a pause of 3 secs for the deal, and the result of a round stays on screen for 8 secs");
  });

  it("no table and no stage has a time limit", () => {
    expect(all).toContain("There is no time limit on a table or on a stage.");
    expect(all).not.toMatch(/cut off/u);
  });

  it("a finished match's result stays 15 seconds and the player is taken back by the game", () => {
    expect(all).toContain("The result stays on your screen for 15 secs with a countdown.");
    expect(all).toContain("your next table opens by itself");
  });

  it("watching needs an account and comes after one's own table", () => {
    expect(all).toContain("Watching needs an account.");
    expect(all).toContain("only after your own table has finished");
    expect(all).not.toMatch(/Anyone can watch/u);
  });

  it("the table is open on every device of the account and either may move", () => {
    expect(all).toContain("Your table is open on every device where you're logged in to your account");
    expect(all).not.toMatch(/newest one takes over/u);
  });

  it("after a server restart the interrupted round is dealt again and earlier points are kept", () => {
    expect(all).toContain("the round that was interrupted is dealt again and the points of the rounds already played are kept");
    expect(all).toContain("If the challenge can't continue within 10 mins");
    expect(all).not.toMatch(/All clocks stop/u);
  });

  it("bots fill seats in the heats only, at most three, and are marked", () => {
    expect(all).toContain("Bots only fill empty seats in the heats. Bots in the whole challenge: at most 3. They are marked \"Bot\"");
  });

  it("the shuffle is the multiplayer one", () => {
    expect(all).toContain("the tiles are shuffled the same way as in multiplayer");
  });

  it("rounds, the pool and the split come from the configuration", () => {
    expect(all).toContain("heats 7, round-of stages 7, semifinals 20, final 40");
    expect(all).toContain("The pool is the guaranteed 200,000 plus every entry fee");
    expect(all).toContain("in percent: 50%, 25%, 15% and 10%.");
    expect(all).toContain("The entry fee of 20,000 is taken when you register.");
    expect(all).toContain("Check-in is open for the last 15 mins before the start.");
  });

  it("prizes and refunds are paid within seconds, and the last cup's result stays all week", () => {
    expect(all).toContain("Prizes are paid within seconds of the end of the final.");
    expect(all).toContain("every entry fee is returned within seconds");
    expect(all).toContain("The result of the last challenge stays on this page all week");
  });

  it("the table chat takes one line every 3 seconds from each person", () => {
    expect(all).toContain("Each person, player or spectator, can send one line every 3 secs.");
  });

  it("a cup with its own fee and guarantee is described with them", () => {
    const own = plain(everyText(cupRules(cupTexts("en"), cupFormat("en"), { entryFee: 5_000, guarantee: 70_000 })).join("\n"));
    expect(own).toContain("The entry fee of 5,000 is taken");
    expect(own).toContain("the guaranteed 70,000 plus");
  });

  it("marks the sentences that point at the arena's own screens, and only those", () => {
    const marked = en.flatMap((section) => section.blocks.map((block) => ({ section: section.id, block })))
      .filter(({ block }) => block.kind === "text" && block.inArena === true)
      .map(({ section, block }) => [section, block.kind === "text" ? plain(block.text) : ""]);
    expect(marked).toEqual([
      ["bracket", "The exact path is on the Overview and changes with every registration until the draw."],
      ["after", "The result stays on your screen for 15 secs with a countdown. Then you are taken back to this page by the game itself. If you advanced, your next table opens by itself."],
      ["results", "The result of the last challenge stays on this page all week, next to the registration for the next one: its champion, your place and your prize."]
    ]);
  });

  it.each(locales.map((entry) => entry.code as Locale))("leaves no placeholder unfilled in %s", (code) => {
    for (const line of everyText(cupRules(cupTexts(code), cupFormat(code)))) {
      expect(line).not.toMatch(/[{}]/u);
      expect(line.trim()).not.toBe("");
    }
  });
});

describe("cupRulesOutsideArena: the rules for a reader who is not in the arena", () => {
  const outside = cupRulesOutsideArena(en);

  it("leaves out the sentences that point at the arena's screens, and a section that has nothing else", () => {
    expect(outside.map((section) => section.id)).toEqual(["format", "bracket", "race", "ties", "clocks", "entry", "away", "bots", "watching", "fair", "prizes", "break"]);
    const read = plain(everyText(outside).join("\n"));
    expect(read).not.toContain("on the Overview");
    expect(read).not.toContain("this page");
    expect(outside.flatMap((section) => section.blocks).some((block) => block.kind === "text" && block.inArena === true)).toBe(false);
  });

  it("says every other sentence as the arena does, in the arena's order", () => {
    const kept = en
      .map((section) => ({ ...section, blocks: section.blocks.filter((block) => !(block.kind === "text" && block.inArena === true)) }))
      .filter((section) => section.blocks.length > 0);
    expect(outside).toEqual(kept);
    expect(outside.find((section) => section.id === "bracket")?.blocks).toHaveLength(2);
    expect(everyText(en).length - everyText(outside).length).toBe(3 + 2);
  });

  it("is the same in every language: the same sections, the same number of sentences", () => {
    for (const { code } of locales) {
      const there = cupRulesOutsideArena(cupRules(cupTexts(code), cupFormat(code)));
      expect(there.map((section) => section.id), code).toEqual(outside.map((section) => section.id));
      expect(everyText(there).length, code).toBe(everyText(outside).length);
    }
  });

  it("keeps a section whole when none of its sentences is marked, and drops one made of marked sentences only", () => {
    const sections: CupRuleSection[] = [
      { id: "a", title: "A", blocks: [{ kind: "text", text: "kept" }, { kind: "list", items: ["one"] }] },
      { id: "b", title: "B", blocks: [{ kind: "text", text: "here", inArena: true }] },
      { id: "c", title: "C", blocks: [{ kind: "text", text: "here", inArena: true }, { kind: "terms", terms: [["t", "m"]] }] }
    ];
    expect(cupRulesOutsideArena(sections)).toEqual([sections[0], { id: "c", title: "C", blocks: [{ kind: "terms", terms: [["t", "m"]] }] }]);
    expect(cupRulesOutsideArena([])).toEqual([]);
  });
});
