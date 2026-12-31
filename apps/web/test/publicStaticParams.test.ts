import { describe, expect, it } from "vitest";

import * as about from "../app/(public)/[locale]/about/page";
import * as fivesRules from "../app/(public)/[locale]/all-fives-rules/page";
import * as classicRules from "../app/(public)/[locale]/classic-domino-rules/page";
import * as dailyPyramid from "../app/(public)/[locale]/daily-pyramid/page";
import * as howToPlay from "../app/(public)/[locale]/how-to-play/page";
import * as publicLayout from "../app/(public)/[locale]/layout";
import * as league from "../app/(public)/[locale]/league/page";
import * as home from "../app/(public)/[locale]/page";
import * as rules from "../app/(public)/[locale]/rules/page";
import * as strategy from "../app/(public)/[locale]/strategy/page";
import * as teams from "../app/(public)/[locale]/teams/page";
import * as weeklyCup from "../app/(public)/[locale]/weekly-cup/page";
import { PUBLIC_DOCUMENTS, buildPublicDocuments } from "../lib/publicDocuments";
import { publicStaticParams } from "../lib/publicPage";
import { PUBLIC_PAGES } from "../lib/publicPages";
import { publicPages, type PublicPage } from "../lib/site";
import { LANGUAGES } from "./publicPageKit";

// Which addresses exist is decided by each page, from the registry: a page is
// prerendered in the languages its documents are written in, and — with the
// layout's `dynamicParams = false` — is a 404 in every other.

type RouteModule = { readonly generateStaticParams?: () => readonly { readonly locale: string }[] };

const ROUTES: Readonly<Record<PublicPage, RouteModule>> = { home, rules, howToPlay, strategy, about, teams, league, dailyPyramid, classicRules, fivesRules, weeklyCup };

const localesOf = (page: PublicPage): string[] =>
  PUBLIC_DOCUMENTS.filter((doc) => doc.page === page).map((doc) => doc.locale);

describe("the addresses a public page is prerendered at", () => {
  it("are the languages of the page's own documents", () => {
    for (const page of PUBLIC_PAGES) {
      expect(publicStaticParams(page), page).toEqual(localesOf(page).map((locale) => ({ locale })));
      expect(publicStaticParams(page).length, page).toBeGreaterThan(0);
    }
  });

  it("are none for a page that has no documents", () => {
    expect(publicStaticParams("rules", [])).toEqual([]);
    expect(publicStaticParams("rules", PUBLIC_DOCUMENTS.filter((doc) => doc.page !== "rules"))).toEqual([]);
  });

  it("are what each route file itself gives to the build, a page the build does not have giving none", () => {
    for (const page of publicPages({ classic: true, fives: true, cup: true })) {
      expect(ROUTES[page].generateStaticParams?.(), page).toEqual(publicStaticParams(page));
    }
    expect(PUBLIC_PAGES).not.toContain("classicRules");
    expect(ROUTES.classicRules.generateStaticParams?.()).toEqual([]);
    expect(PUBLIC_PAGES).not.toContain("fivesRules");
    expect(ROUTES.fivesRules.generateStaticParams?.()).toEqual([]);
    expect(PUBLIC_PAGES).not.toContain("weeklyCup");
    expect(ROUTES.weeklyCup.generateStaticParams?.()).toEqual([]);
  });

  it("are, for the pages about Teams, the weekly league and the Daily Pyramid, the game's 21 languages in every build there is", () => {
    const everyLanguage = LANGUAGES.map((locale) => ({ locale }));
    for (const classic of [false, true]) {
      for (const fives of [false, true]) {
        for (const cup of [false, true]) {
          for (const page of ["teams", "league", "dailyPyramid"] as const) expect(publicStaticParams(page, buildPublicDocuments(publicPages({ classic, fives, cup }))), `${page}: classic ${classic}, fives ${fives}, cup ${cup}`).toEqual(everyLanguage);
        }
      }
    }
    for (const { generateStaticParams } of [teams, league, dailyPyramid]) expect(generateStaticParams()).toEqual(everyLanguage);
  });

  it("are not widened by the layout, which only refuses every other address", () => {
    // A layout's list would be handed down to a page that gives none of its own:
    // a page switched off would then still be built in those languages.
    expect("generateStaticParams" in publicLayout).toBe(false);
    expect(publicLayout.dynamicParams).toBe(false);
  });
});
