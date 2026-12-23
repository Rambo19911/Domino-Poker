import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { cupFormat } from "../../lib/cup/format";
import { cupPageTexts } from "../../lib/cup/pageTexts";
import { cupRules, cupRulesOutsideArena, type CupRuleBlock } from "../../lib/cup/rulesDoc";
import { cupRulesContent, cupRulesPage, type CupPageTerms } from "../../lib/cup/rulesPage";
import { cupTexts } from "../../lib/cup/texts";
import { locales, type Locale } from "../../lib/i18n";

/**
 * The Weekly Cup as its public page says it: a lead, four facts and the
 * arena's own rules without the sentences that point at the arena. Every
 * number is the configuration's, so the page can not say what the cup does not do.
 */

const CONFIG = cup.CUP_CONFIG;

/** A Wednesday in December: the page is written then. */
const NOW = Date.parse("2026-12-16T09:00:00Z");
/** A Tuesday in July, when the cup's zone is on summer time. */
const SUMMER = Date.parse("2026-07-07T09:00:00Z");

const words = (block: CupRuleBlock): readonly string[] => {
  if (block.kind === "text") return [block.text];
  return block.kind === "list" ? block.items : block.terms.flat();
};
const read = (locale: Locale, terms?: CupPageTerms): string => {
  const page = cupRulesPage(locale, NOW, terms);
  return [page.lead, ...page.facts.flat(), ...page.sections.flatMap((section) => [section.title, ...section.blocks.flatMap(words)])].join("\n");
};
/** Every number of a text, a grouped one ("20,000", "20 000", "20.000") as the one number it is. */
const numbersIn = (text: string): number[] =>
  [...new Set((text.replace(/(\d)[,.\s\u00a0\u202f’](?=\d{3}(?!\d))/gu, "$1").match(/\d+/gu) ?? []).map(Number))].sort((a, b) => a - b);

const PATRONS = ["Patrons", "Until the start, any player with an account can give coins: half goes to the prizes, half leaves the game. Patrons wear a badge until the final ends and keep an emblem and a trophy. If the tournament is cancelled, every coin comes back."];

describe("the Weekly Cup's public page", () => {
  it("says the arena's rules, word for word, without the sentences that point at the arena, in every language", () => {
    for (const { code } of locales) {
      const arena = cupRules(cupTexts(code), cupFormat(code));
      expect(cupRulesPage(code, NOW).sections, code).toEqual(cupRulesOutsideArena(arena));
    }
    expect(cupRulesPage("en", NOW).sections.map((section) => section.id)).toEqual([
      "format",
      "bracket",
      "race",
      "ties",
      "clocks",
      "entry",
      "away",
      "bots",
      "watching",
      "fair",
      "prizes",
      "break"
    ]);
    expect(read("en")).not.toMatch(/this page|on the Overview/u);
  });

  it("opens with what the tournament is, by the name people read", () => {
    expect(cupRulesPage("en", NOW).lead).toBe(
      "Weekly Challenge is the weekly Domino Poker tournament: a live knockout open to every player with an account. The entry fee and the prizes are gold coins, the game's virtual currency with no real-world value."
    );
    expect(cupRulesPage("lv", NOW).lead).toBe(
      "Nedēļas izaicinājums ir iknedēļas Domino Poker turnīrs: izslēgšanas turnīrs reāllaikā, kurā var piedalīties ikviens spēlētājs ar kontu. Dalības maksa un balvas ir zelta monētas, spēles virtuālā valūta bez reālas vērtības."
    );
    for (const { code } of locales) {
      expect(cupRulesPage(code, NOW).lead, code).toContain(cupTexts(code)("title"));
      expect(cupRulesPage(code, NOW).lead, code).toContain("Domino Poker");
    }
  });

  it("says when it starts, what is played for and how one joins: the day, the hour and the zone of the schedule, the cup's guarantee and its fee", () => {
    expect(cupRulesPage("en", NOW).facts).toEqual([
      ["Starts every week", "Saturday 10:00 (Eastern European Time)"],
      ["Prize pool", "200,000 guaranteed, plus every entry fee of 20,000 and half of what patrons give."],
      ["Join this week's challenge", "Log in to register. The entry fee is 20,000."],
      PATRONS
    ]);
    expect(cupRulesPage("lv", NOW).facts[0]).toEqual(["Sākas katru nedēļu", "sestdiena, 10:00 (Austrumeiropas laiks)"]);
    expect(CONFIG.schedule).toEqual({ weekday: 6, hour: 10, minute: 0, timeZone: "Europe/Riga" });
    expect([CONFIG.guarantee, CONFIG.entryFee]).toEqual([200_000, 20_000]);
  });

  it("says the same start whenever it is written: the day and the hour of the schedule, and the zone's name for winter and summer alike", () => {
    expect(cupRulesPage("en", SUMMER).facts[0]).toEqual(cupRulesPage("en", NOW).facts[0]);
    // An hour after a start the next one is a week away, on the same day at the same hour.
    const start = cup.nextStart(CONFIG.schedule, CONFIG.schedule.timeZone, NOW);
    expect(cupRulesPage("en", start + 3_600_000).facts[0]).toEqual(cupRulesPage("en", NOW).facts[0]);
    expect(cupRulesPage("lv", SUMMER).facts[0]).toEqual(cupRulesPage("lv", NOW).facts[0]);
  });

  it("takes its facts' words from the cup's own texts, and only the start's label and what a patron is from the page's", () => {
    for (const { code } of locales) {
      const t = cupTexts(code);
      const [starts, pool, join, patrons] = cupRulesPage(code, NOW).facts;
      expect(starts?.[0], code).toBe(cupPageTexts(code)("starts"));
      expect(pool, code).toEqual([t("ovPrizePool"), t("ovPoolFormula", { guarantee: CONFIG.guarantee, fee: CONFIG.entryFee })]);
      expect(join, code).toEqual([t("youGuestTitle"), t("youGuestLine", { fee: CONFIG.entryFee })]);
      expect(patrons, code).toEqual([t("patTitle"), cupPageTexts(code)("patrons")]);
    }
  });

  it("takes the start, the fee and the guarantee from the cup it is given: another cup, other words", () => {
    const other: CupPageTerms = { entryFee: 7_500, guarantee: 91_000, schedule: { weekday: 3, hour: 18, minute: 45, timeZone: "Europe/Paris" } };
    expect(cupRulesPage("en", NOW, other).facts).toEqual([
      ["Starts every week", "Wednesday 18:45 (Central European Time)"],
      ["Prize pool", "91,000 guaranteed, plus every entry fee of 7,500 and half of what patrons give."],
      ["Join this week's challenge", "Log in to register. The entry fee is 7,500."],
      PATRONS
    ]);
    expect(read("en", other)).toContain("The entry fee of 7,500 is taken when you register.");
    expect(read("en", other)).toContain("The pool is the guaranteed 91,000 plus every entry fee");
    expect(numbersIn(read("en", other))).not.toContain(CONFIG.entryFee);
    expect(numbersIn(read("en", other))).not.toContain(CONFIG.guarantee);
  });

  it("says the numbers the cup is played by, and no other", () => {
    const seconds = (ms: number): number => ms / 1000;
    const minutes = (ms: number): number => ms / 60_000;
    // The sizes a stage can have are written out in the cup's own rule of the bracket.
    const stageSizes = [4, 8, 16, 32, 64, 128, 256];
    const fromConfig = [
      CONFIG.schedule.hour,
      CONFIG.schedule.minute,
      CONFIG.guarantee,
      CONFIG.entryFee,
      ...Object.values(CONFIG.roundsByStage),
      CONFIG.minField,
      seconds(CONFIG.moveClockMs),
      CONFIG.timeoutsToAutopilot,
      seconds(CONFIG.gapMs),
      seconds(CONFIG.dealPauseMs),
      seconds(CONFIG.roundPauseMs),
      minutes(CONFIG.checkInWindowMs),
      CONFIG.tableSize - 1,
      seconds(cup.CUP_TABLE_AUDIENCE.chat.authorIntervalMs),
      ...CONFIG.prizeWeights,
      minutes(CONFIG.recoveryLimitMs)
    ];
    expect(numbersIn(read("en"))).toEqual([...new Set([...stageSizes, ...fromConfig])].sort((a, b) => a - b));
  });

  it("is whole in every language: no blank left unfilled, and the same numbers as in English", () => {
    const english = numbersIn(read("en"));
    for (const { code } of locales) {
      const text = read(code);
      expect(text, code).not.toMatch(/[{}]/u);
      expect(numbersIn(text), code).toEqual(english);
    }
  });

  it("names the day and the zone in the page's language: no two languages' starts are the English one", () => {
    const english = cupRulesPage("en", NOW).facts[0]?.[1];
    for (const { code } of locales.filter((entry) => entry.code !== "en")) {
      const start = cupRulesPage(code, NOW).facts[0]?.[1] ?? "";
      expect(start, code).not.toBe(english);
      expect(start, code).toMatch(/10[:.]00/u);
    }
  });
});

describe("the Weekly Cup's public page, as the registry of documents holds it", () => {
  it("is headed by the tournament's name and titled with the site's, in every language", () => {
    expect(cupRulesContent("en")).toEqual({
      title: "Weekly Challenge — the Weekly Domino Poker Tournament",
      description:
        "The weekly Domino Poker tournament: how the live knockout is played, registration and check-in, the clocks, and how the finalists share the prize pool.",
      heading: "Weekly Challenge",
      image: {
        path: "/images/weekly-cup-open-graph.jpg",
        width: 1200,
        height: 630,
        alt: "Weekly Challenge: the tournament's overview with registration open, showing the countdown to the next start, the prize pool and how the finalists share it, the path from the heats to the final, and the Weekly Cup emblem."
      },
      play: { label: "Open the tournament in the game", href: "/#cup" },
      footerNote: "Weekly Challenge is part of Domino Poker, a free, open-source browser game."
    });
    expect(cupRulesContent("lv").title).toBe("Nedēļas izaicinājums — iknedēļas Domino Poker turnīrs");
    for (const { code } of locales) {
      const content = cupRulesContent(code);
      const name = cupTexts(code)("title");
      expect(content.heading, code).toBe(name);
      expect(content.title, code).toContain(name);
      expect(content.title, code).toContain("Domino Poker");
      expect(content.footerNote, code).toContain(name);
      expect(Object.values(content).flatMap((value) => (typeof value === "string" ? [value] : Object.values(value))).join("\n"), code).not.toMatch(/[{}]/u);
    }
  });

  it("names no entity it is about: the site describes Domino Poker as an entity, not the tournament", () => {
    expect("subject" in cupRulesContent("en")).toBe(false);
  });
});
