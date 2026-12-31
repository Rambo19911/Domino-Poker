import { describe, expect, it } from "vitest";

import { PUBLIC_DOCUMENTS } from "../lib/publicDocuments";
import { PUBLIC_PAGES } from "../lib/publicPages";
import {
  GAME_PATH,
  GITHUB_REPO_URL,
  INDEXED_LOCALES,
  PAGE_SLUGS,
  PUBLIC_ROUTES,
  SITE_NAME,
  SITE_URL,
  X_DEFAULT_LOCALE,
  YOUTUBE_VIDEO_URL,
  publicLocaleFor,
  publicPages,
  publicPath
} from "../lib/site";
import { locales } from "../lib/i18n";
import { LANGUAGES } from "./publicPageKit";

// D1 maršrutu modelis, ierakstīts VERBĀLI. Ja kāds nomaina slug vai valodas
// prefiksu, canonical, `hreflang` un sitemap sāktu klusi novirzīties viens no otra —
// šis saraksts ir tas, pret ko tie visi vēlāk tiks salīdzināti.
const EXPECTED_ROUTES = [
  "/en",
  "/en/rules",
  "/en/how-to-play",
  "/en/strategy",
  "/en/about",
  "/en/teams",
  "/en/league",
  "/en/daily-pyramid",
  "/lv",
  "/lv/rules",
  "/lv/how-to-play",
  "/lv/strategy",
  "/lv/about",
  "/lv/teams",
  "/lv/league",
  "/lv/daily-pyramid"
];

// Faktiski ģenerētie ceļi. Invarianti jāpārbauda pret ŠO, nevis pret gaidīto sarakstu —
// citādi tests apliecinātu pats savu konstanti, nevis moduļa izvadu.
const ACTUAL_ROUTES = INDEXED_LOCALES.flatMap((locale) =>
  PUBLIC_PAGES.map((page) => PUBLIC_ROUTES[locale][page])
);

describe("site konfigurācija", () => {
  it("kanoniskais origin ir bez www un bez porta", () => {
    expect(SITE_URL.origin).toBe("https://domino-poker.com");
    expect(SITE_URL.protocol).toBe("https:");
    expect(SITE_URL.hostname).toBe("domino-poker.com");
    // `new URL(...)` serializē saknes ceļu kā "/"; canonical adreses tiek būvētas no
    // `origin`, tāpēc pati bāze nedrīkst nest papildu ceļu, query vai fragmentu.
    expect(SITE_URL.pathname).toBe("/");
    expect(SITE_URL.search).toBe("");
    expect(SITE_URL.hash).toBe("");
  });

  it("nosaukums ir stabils", () => {
    expect(SITE_NAME).toBe("Domino Poker");
  });

  it("indeksējamās valodas ir tieši en un lv", () => {
    expect([...INDEXED_LOCALES]).toEqual(["en", "lv"]);
  });

  it("x-default norāda uz indeksējamu valodu", () => {
    expect(INDEXED_LOCALES).toContain(X_DEFAULT_LOCALE);
    expect(X_DEFAULT_LOCALE).toBe("en");
  });

  it("maršrutu kartējums precīzi atbilst D1 sarakstam", () => {
    expect(ACTUAL_ROUTES).toEqual(EXPECTED_ROUTES);
  });

  it("katrai valodai ir pilns lapu komplekts", () => {
    // Every page that has a route, whether this build has it or not: an address has the
    // same shape in any build.
    for (const locale of INDEXED_LOCALES) {
      expect(Object.keys(PUBLIC_ROUTES[locale]).sort()).toEqual(Object.keys(PAGE_SLUGS).sort());
      for (const page of publicPages({ classic: true, fives: true, cup: true })) {
        expect(PUBLIC_ROUTES[locale][page]).toBe(publicPath(locale, page));
      }
    }
  });

  it("a page about a part of the game is a page of the build only with that part on, after the site's own", () => {
    const site = ["home", "rules", "howToPlay", "strategy", "about", "teams", "league", "dailyPyramid"];
    expect(publicPages({ classic: false, fives: false, cup: false })).toEqual(site);
    expect(publicPages({ classic: true, fives: false, cup: false })).toEqual([...site, "classicRules"]);
    expect(publicPages({ classic: false, fives: false, cup: true })).toEqual([...site, "weeklyCup"]);
    expect(publicPages({ classic: true, fives: false, cup: true })).toEqual([...site, "classicRules", "weeklyCup"]);
    // Every page there is, is a page of the build that has every part.
    expect(publicPages({ classic: true, fives: true, cup: true })).toEqual(Object.keys(PAGE_SLUGS));
    // The tests run as a build without Classic and without the cup does.
    expect(PUBLIC_PAGES).toEqual(site);
  });

  it.each(["teams", "league"] as const)("the page about %s is a page of every build, at one address in each of the game's 21 languages", (about) => {
    for (const classic of [false, true]) for (const cup of [false, true]) expect(publicPages({ classic, fives: classic, cup })).toContain(about);
    expect(PUBLIC_DOCUMENTS.filter(({ page }) => page === about).map(({ path }) => path)).toEqual(LANGUAGES.map((code) => `/${code}/${about}`));
  });

  it("the page of All Fives' rules is a page of the build only with both Classic Domino and All Fives on, after Classic's", () => {
    const withFives = (classic: boolean, fives: boolean) => publicPages({ classic, fives, cup: false }).includes("fivesRules");
    expect([withFives(true, true), withFives(true, false), withFives(false, true), withFives(false, false)]).toEqual([true, false, false, false]);
    expect(publicPages({ classic: true, fives: true, cup: true }).slice(-3)).toEqual(["classicRules", "fivesRules", "weeklyCup"]);
  });

  it("a page's address is its slug under the language, and the language alone for the home page", () => {
    expect(publicPath("de", "classicRules")).toBe("/de/classic-domino-rules");
    expect(publicPath("lv", "classicRules")).toBe("/lv/classic-domino-rules");
    expect(publicPath("lv", "fivesRules")).toBe("/lv/all-fives-rules");
    // The cup's page has one address in every language: the slug is not translated.
    expect(publicPath("en", "weeklyCup")).toBe("/en/weekly-cup");
    expect(publicPath("lv", "weeklyCup")).toBe("/lv/weekly-cup");
    expect(publicPath("uk", "weeklyCup")).toBe("/uk/weekly-cup");
    expect(publicPath("lv", "dailyPyramid")).toBe("/lv/daily-pyramid");
    expect(publicPath("uk", "home")).toBe("/uk");
    expect(publicPath("en", "howToPlay")).toBe("/en/how-to-play");
  });

  it("ceļi ir unikāli, absolūti un bez beigu slīpsvītras", () => {
    expect(new Set(ACTUAL_ROUTES).size).toBe(ACTUAL_ROUTES.length);
    for (const path of ACTUAL_ROUTES) {
      expect(path.startsWith("/")).toBe(true);
      expect(path.endsWith("/")).toBe(false);
      expect(path).not.toContain("//");
    }
  });

  it("spēles adrese nav publiskā satura slāņa daļa", () => {
    expect(GAME_PATH).toBe("/");
    expect(ACTUAL_ROUTES).not.toContain(GAME_PATH);
  });

  it("katra no 21 UI valodas kartējas uz indeksējamu publisko valodu", () => {
    // UI atbalsta 21 valodu, publiskās ir divas. Bez pilnas kartes saites uz publisko
    // sadaļu no, piem., poļu UI būtu nedefinētas.
    expect(locales.length).toBeGreaterThan(INDEXED_LOCALES.length);
    for (const { code } of locales) {
      const mapped = publicLocaleFor(code);
      expect(INDEXED_LOCALES, code).toContain(mapped);
      // Indeksējamās valodas kartējas pašas uz sevi; visas pārējās — uz `x-default`.
      expect(mapped, code).toBe(
        (INDEXED_LOCALES as readonly string[]).includes(code) ? code : X_DEFAULT_LOCALE
      );
    }
  });

  it("lv paliek lv, un ne-indeksējama valoda grimst uz en", () => {
    expect(publicLocaleFor("lv")).toBe("lv");
    expect(publicLocaleFor("en")).toBe("en");
    expect(publicLocaleFor("pl")).toBe("en");
    expect(publicLocaleFor("uk")).toBe("en");
    expect(publicLocaleFor("zz")).toBe("en");
  });

  it("ārējās adreses ir oficiālās un HTTPS", () => {
    expect(GITHUB_REPO_URL).toBe("https://github.com/Rambo19911/Domino-Poker");
    expect(YOUTUBE_VIDEO_URL).toBe("https://youtu.be/Qiqj2t-PROk");
    for (const url of [GITHUB_REPO_URL, YOUTUBE_VIDEO_URL]) {
      expect(new URL(url).protocol).toBe("https:");
      expect(url.endsWith("/")).toBe(false);
    }
  });
});
