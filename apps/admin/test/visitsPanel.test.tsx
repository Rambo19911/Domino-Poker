import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { VisitsPanel, type VisitsChoice } from "../app/(panel)/visits/VisitsPanel";
import type { VisitSummary } from "../lib/api";

const group = (key: string, visits: number, opened = 0, started = 0, finished = 0) => ({ key, visits, opened, started, finished });

const SUMMARY: VisitSummary = {
  total: { visits: 1_200, opened: 900, started: 300, finished: 150 },
  by: {
    day: [group("2026-12-26", 1_200, 900, 300, 150), group("2026-12-25", 0)],
    source: [group("google", 800), group("pagat", 400, 0, 1), group("friend", 2)],
    landing: [group("game", 1_000), group("classicRules", 200)],
    country: [group("DE", 700), group("LV", 400), group("Unknown", 100)],
    language: [group("de", 700), group("other", 500)],
    platform: [group("mobile", 1_200)]
  },
  games: [
    { key: "classic", started: 40, finished: 30 },
    { key: "online", started: 0, finished: 1 }
  ]
};

const CHOICE: VisitsChoice = { days: 7, by: "country", without: "" };
const htmlOf = (summary: VisitSummary | null | undefined, choice: Partial<VisitsChoice> = {}): string =>
  renderToStaticMarkup(<VisitsPanel summary={summary} choice={{ ...CHOICE, ...choice }} onChoice={() => undefined} />);

/** Every table of the panel, as the texts of its rows' cells. */
const tables = (html: string): string[][][] =>
  [...html.matchAll(/<table>(.*?)<\/table>/gu)].map((table) =>
    [...table[1]!.matchAll(/<tr>(.*?)<\/tr>/gu)].map((row) => [...row[1]!.matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/gu)].map((cell) => cell[1]!.replace(/<[^>]+>/gu, "")))
  );

describe("the visits on the analytics page", () => {
  it("shows how many visits came how far, each as a part of all visits", () => {
    const metrics = [...htmlOf(SUMMARY).matchAll(/metricValue">(.*?)<\/div><div class="metricLabel">(.*?)<\/div>/gu)].map(([, value, label]) => [value, label]);
    expect(metrics).toEqual([
      ["1,200", "Visits"],
      ["900 (75%)", "Opened the game"],
      ["300 (25%)", "Started a game"],
      ["150 (13%)", "Finished a game"]
    ]);
  });

  it("tells the visits apart by country, by name, and lists the games", () => {
    const [groups, games] = tables(htmlOf(SUMMARY));
    expect(groups).toEqual([
      ["Country", "Visits", "Opened the game", "Started a game", "Finished a game"],
      ["Germany", "700", "0", "0", "0"],
      ["Latvia", "400", "0", "0", "0"],
      ["Unknown", "100", "0", "0", "0"]
    ]);
    expect(games).toEqual([
      ["Game", "Started", "Finished"],
      ["Classic Domino", "40", "30 (75%)"],
      ["Online tables", "0", "1"]
    ]);
  });

  it("names every other way to tell them apart in words", () => {
    const names = (by: VisitsChoice["by"]) => tables(htmlOf(SUMMARY, { by }))[0]!.map(([name]) => name);
    expect(names("source")).toEqual(["Source", "Google", "Pagat", "A friend’s link"]);
    expect(names("landing")).toEqual(["First page", "The game", "Classic Domino rules"]);
    expect(names("language")).toEqual(["Browser language", "German", "Other"]);
    expect(names("platform")).toEqual(["Device", "Mobile"]);
    expect(names("day")).toEqual(["Date (UTC)", "2026-12-26", "2026-12-25"]);
  });

  it("offers each country to leave out, and keeps the one left out on the list", () => {
    const options = (html: string) => [...html.matchAll(/<option[^>]*value="(.*?)"/gu)].map(([, value]) => value);
    expect(options(htmlOf(SUMMARY))).toEqual(["", "DE", "LV", "Unknown"]);
    const without = { ...SUMMARY, by: { ...SUMMARY.by, country: [group("DE", 700)] } };
    expect(options(htmlOf(without, { without: "LV" }))).toEqual(["", "DE", "LV"]);
    expect(options(htmlOf(undefined, { without: "LV" }))).toEqual(["", "LV"]);
  });

  it("tells loading, a failed answer and no visits apart, without a table", () => {
    const none = { visits: 0, opened: 0, started: 0, finished: 0 };
    const empty: VisitSummary = { total: none, by: { day: [group("2026-12-26", 0)], source: [], landing: [], country: [], language: [], platform: [] }, games: [] };
    expect(htmlOf(undefined)).toContain("Loading…");
    expect(htmlOf(null)).toContain("Unavailable.");
    expect(htmlOf(empty)).toContain("No visits.");
    for (const summary of [undefined, null, empty]) expect(htmlOf(summary)).not.toContain("<table");
  });
});
