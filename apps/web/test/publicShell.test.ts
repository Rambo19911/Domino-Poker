import { describe, expect, it } from "vitest";

import { locales } from "../lib/i18n";
import { leagueTexts } from "../lib/league/texts";
import { PUBLIC_DOCUMENTS, buildPublicDocuments, findPublicDocument, type PublicDocument } from "../lib/publicDocuments";
import { shellLanguages, shellLanguagesLabel, shellNav } from "../lib/publicShell";
import { publicPages } from "../lib/site";

// What the shell shows around a public document: the pages beside it and its other
// languages. In a build without Classic it is what the two-language section always had.

const WITH_CLASSIC = buildPublicDocuments(publicPages({ classic: true, fives: false, cup: false }));
const WITH_BOTH = buildPublicDocuments(publicPages({ classic: true, fives: false, cup: true }));
const WITH_ALL = buildPublicDocuments(publicPages({ classic: true, fives: true, cup: true }));

const doc = (locale: Parameters<typeof findPublicDocument>[0], page: Parameters<typeof findPublicDocument>[1], documents = PUBLIC_DOCUMENTS): PublicDocument => {
  const found = findPublicDocument(locale, page, documents);
  if (!found) throw new Error(`test fixture: no document ${locale}:${page}`);
  return found;
};

describe("a public page's navigation", () => {
  it("lists the pages written in its language, in the registry's order, with the page itself marked", () => {
    expect(shellNav(doc("en", "strategy"))).toEqual({
      label: "Domino Poker information",
      items: [
        { href: "/en", label: "Overview", current: false },
        { href: "/en/rules", label: "Rules", current: false },
        { href: "/en/how-to-play", label: "How to play", current: false },
        { href: "/en/strategy", label: "Strategy", current: true },
        { href: "/en/about", label: "About", current: false },
        { href: "/en/teams", label: "Teams", current: false },
        { href: "/en/league", label: "Weekly League", current: false },
        { href: "/en/daily-pyramid", label: "Daily Pyramid", current: false }
      ]
    });
    expect(shellNav(doc("lv", "home"))?.items.map((item) => item.href)).toEqual(["/lv", "/lv/rules", "/lv/how-to-play", "/lv/strategy", "/lv/about", "/lv/teams", "/lv/league", "/lv/daily-pyramid"]);
    expect(shellNav(doc("lv", "home"))?.label).toBe("Domino Poker informācija");
  });

  it("gains Classic Domino's rules page in a build that has it", () => {
    const nav = shellNav(doc("lv", "about", WITH_CLASSIC), WITH_CLASSIC);
    expect(nav?.items.at(-1)).toEqual({ href: "/lv/classic-domino-rules", label: "Classic Domino noteikumi", current: false });
    expect(nav?.items).toHaveLength(9);
    expect(nav?.items.filter((item) => item.current).map((item) => item.href)).toEqual(["/lv/about"]);
  });

  it("is not there for a page that is the only one written in its language", () => {
    for (const { code } of locales.filter((entry) => entry.code !== "en" && entry.code !== "lv")) {
      const alone = buildPublicDocuments(["dailyPyramid"]);
      expect(shellNav(doc(code, "dailyPyramid", alone), alone), code).toBeNull();
    }
  });

  it("leads, in a language the site's section is not written in, from each page of that language to the others, each named as it is headed", () => {
    for (const { code } of locales.filter((entry) => entry.code !== "en" && entry.code !== "lv")) {
      const rules = doc(code, "classicRules", WITH_BOTH);
      const cup = doc(code, "weeklyCup", WITH_BOTH);
      expect(shellNav(cup, WITH_BOTH), code).toEqual({
        label: "Domino Poker",
        items: [
          { href: `/${code}/teams`, label: "Teams", current: false },
          { href: `/${code}/league`, label: leagueTexts(code)("title"), current: false },
          { href: `/${code}/daily-pyramid`, label: "Daily Pyramid", current: false },
          { href: `/${code}/classic-domino-rules`, label: rules.heading, current: false },
          { href: `/${code}/weekly-cup`, label: cup.heading, current: true }
        ]
      });
      expect(shellNav(rules, WITH_BOTH)?.items.map((item) => item.current), code).toEqual([false, false, false, true, false]);
    }
    expect(shellNav(doc("de", "weeklyCup", WITH_BOTH), WITH_BOTH)?.items.map((item) => item.label)).toEqual(["Teams", "Wochenliga", "Daily Pyramid", "Regeln von Classic Domino", "Wochen-Challenge"]);
  });

  it("names, in the site's two languages, all ten pages of a build with both, the three about the games as they are headed", () => {
    for (const code of ["en", "lv"] as const) {
      const nav = shellNav(doc(code, "home", WITH_BOTH), WITH_BOTH);
      expect(nav?.items.map((item) => item.href), code).toEqual(WITH_BOTH.filter((other) => other.locale === code).map((other) => other.path));
      expect(nav?.items).toHaveLength(10);
      expect(nav?.items.slice(-3).map((item) => item.label), code).toEqual((["dailyPyramid", "classicRules", "weeklyCup"] as const).map((page) => doc(code, page, WITH_BOTH).heading));
    }
  });
});

describe("a public page's navigation in a build with All Fives", () => {
  it("names its rules after Classic Domino's, as the page is headed, in every language", () => {
    expect(shellNav(doc("lv", "home", WITH_ALL), WITH_ALL)?.items.slice(-3)).toEqual([
      { href: "/lv/classic-domino-rules", label: "Classic Domino noteikumi", current: false },
      { href: "/lv/all-fives-rules", label: "All Fives noteikumi", current: false },
      { href: "/lv/weekly-cup", label: "Nedēļas izaicinājums", current: false }
    ]);
    for (const { code } of locales) {
      const own = doc(code, "fivesRules", WITH_ALL);
      const items = shellNav(own, WITH_ALL)?.items;
      expect(items?.filter((item) => item.current), code).toEqual([{ href: `/${code}/all-fives-rules`, label: own.heading, current: true }]);
      expect(items?.at(-2)?.current, code).toBe(true);
    }
  });
});

describe("a public page's other languages", () => {
  it("are the one other language for a page of the two-language section, named the section's way", () => {
    expect(shellLanguages(doc("en", "rules"))).toEqual([{ locale: "lv", href: "/lv/rules", label: "Latviski" }]);
    expect(shellLanguages(doc("lv", "home"))).toEqual([{ locale: "en", href: "/en", label: "English" }]);
  });

  it("are the game's 20 other languages for Classic Domino's rules page, each as it names itself", () => {
    const languages = shellLanguages(doc("lv", "classicRules", WITH_CLASSIC));
    expect(languages).toHaveLength(20);
    expect(languages.map((language) => language.locale)).toEqual(locales.map((entry) => entry.code).filter((code) => code !== "lv"));
    expect(languages.slice(0, 2)).toEqual([
      { locale: "en", href: "/en/classic-domino-rules", label: "English" },
      { locale: "et", href: "/et/classic-domino-rules", label: "Eesti" }
    ]);
    expect(languages.at(-1)).toEqual({ locale: "be", href: "/be/classic-domino-rules", label: "Беларуская" });
    // Latvian as the game's own menu names it, not as the two-language section does.
    expect(shellLanguages(doc("en", "classicRules", WITH_CLASSIC))[0]).toEqual({ locale: "lv", href: "/lv/classic-domino-rules", label: "Latviešu" });
  });

  it("are called by the page's own word for a language", () => {
    expect(shellLanguagesLabel(doc("en", "classicRules", WITH_CLASSIC))).toBe("Language");
    expect(shellLanguagesLabel(doc("lv", "classicRules", WITH_CLASSIC))).toBe("Valoda");
    expect(shellLanguagesLabel(doc("de", "classicRules", WITH_CLASSIC))).toBe("Sprache");
  });
});
