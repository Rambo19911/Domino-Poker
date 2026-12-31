import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { cupTexts } from "../lib/cup/texts";
import { buildPublicDocuments } from "../lib/publicDocuments";
import { publicPageMetadata } from "../lib/publicPage";
import { INDEXED_LOCALES, OG_IMAGE, SHARING_IMAGES, SITE_URL, isIndexedLocale, publicPages, type SharingImage } from "../lib/site";

// Kopīgošanas attēli (10.3). Deklarētie izmēri tiek salīdzināti ar ĪSTO failu uz diska:
// `width`/`height` metadatos ir apgalvojums, un nepareizs izmērs liek kopīgošanas kartītei
// izskatīties salauztai, nevis vienkārši citādi.
//
// Every sharing image the site declares is held to its file here, and every document of
// every build is held to one of the declared images: a page can not name a picture whose
// size nobody measured.

const IMAGES = Object.entries(SHARING_IMAGES) as [string, SharingImage][];
const fileOf = (image: SharingImage): string => fileURLToPath(new URL(`../public${image.path}`, import.meta.url));

/** The registry of a build with Classic Domino, All Fives and the Weekly Cup on: every document the site can have. */
const EVERY_DOCUMENT = buildPublicDocuments(publicPages({ classic: true, fives: true, cup: true }));

/**
 * JPEG izmēri no SOF marķiera. Apzināti bez attēlu bibliotēkas: `sharp` nav apps/web
 * atkarība, un šai pārbaudei pietiek ar dažām baitu nolasēm.
 */
function jpegSize(bytes: Buffer): { width: number; height: number } {
  expect(bytes.readUInt16BE(0), "nav JPEG SOI marķiera").toBe(0xffd8);

  let offset = 2;
  while (offset < bytes.length) {
    expect(bytes[offset], "sagaidīts marķiera sākums").toBe(0xff);
    const marker = bytes[offset + 1]!;
    const length = bytes.readUInt16BE(offset + 2);
    // SOF0/1/2/9/10 satur izmērus; SOF4 (0xc4) un SOF8 (0xc8) ir citi segmenti.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  throw new Error("JPEG SOF marķieris nav atrasts");
}

describe("kopīgošanas attēli", () => {
  it("the site declares the game's own image, one for each game beside it, one for Teams, one for the weekly league, and one for each kind of link between players", () => {
    expect(Object.keys(SHARING_IMAGES)).toEqual(["poker", "classic", "cup", "pyramid", "fives", "teams", "league", "table", "friend"]);
    expect(new Set(IMAGES.map(([, image]) => image.path)).size).toBe(IMAGES.length);
  });

  it.each(IMAGES)("%s: fails eksistē un ir tieši 1200×630", (_name, image) => {
    const bytes = readFileSync(fileOf(image));
    expect(jpegSize(bytes)).toEqual({ width: image.width, height: image.height });
    // Open Graph prasa 1200×630 lielajai kartītei.
    expect(image.width).toBe(1200);
    expect(image.height).toBe(630);
  });

  it.each(IMAGES)("%s: nav ne tukšs, ne absurdi liels", (_name, image) => {
    // Facebook ierobežojums ir 8 MB; par mazu fails nozīmētu, ka ģenerēšana neizdevās.
    // A sharing card is fetched once by a robot, yet the file is the site's: 200 KB is
    // twice what the first one weighed.
    const { size } = statSync(fileOf(image));
    expect(size).toBeGreaterThan(20_000);
    expect(size).toBeLessThan(200_000);
  });

  it.each(IMAGES)("%s: norāda uz atsevišķu failu, nevis atkārto ikonu", (_name, image) => {
    // Šis pārbauda TIKAI ceļu — pārsauktu ikonu tas nenoķertu. Ka attēls patiešām nav
    // ikona, pierāda 1200×630 izmērs (augstāk) un vizuāla apskate, nevis šis tests.
    expect(image.path).toMatch(/^\/images\/(?:links\/S\d\d-)?[a-z-]+\.jpg$/u);
    expect(image.path).not.toContain("icon");
  });

  it("the game's image is the site's, and is described in each indexed language", () => {
    expect(OG_IMAGE).toMatchObject(SHARING_IMAGES.poker);
    const alts = INDEXED_LOCALES.map((locale) => OG_IMAGE.alt[locale]);
    for (const alt of alts) {
      expect(alt.trim().length).toBeGreaterThan(40);
      // `alt` apraksta attēlu, nevis atkārto faila nosaukumu.
      expect(alt.toLowerCase()).not.toContain(".jpg");
    }
    expect(new Set(alts).size).toBe(alts.length);
  });
});

describe("publisko lapu og:image", () => {
  it("every page of every build shares one of the declared images: its own, absolute, with its real size and its own words", () => {
    expect(EVERY_DOCUMENT.length).toBeGreaterThan(10);
    for (const doc of EVERY_DOCUMENT) {
      const key = `${doc.locale}:${doc.page}`;
      const declared = IMAGES.find(([, image]) => image.path === doc.image.path)?.[1];
      expect(declared, key).toBeDefined();
      expect({ width: doc.image.width, height: doc.image.height }, key).toEqual({ width: declared?.width, height: declared?.height });
      expect(doc.image.alt.trim().length, key).toBeGreaterThan(40);

      // Relatīvs ceļš kopīgošanas robotam nav atrisināms.
      expect(publicPageMetadata(doc).openGraph?.images, key).toEqual([
        { url: new URL(doc.image.path, SITE_URL).href, width: doc.image.width, height: doc.image.height, alt: doc.image.alt }
      ]);
      expect(new URL(doc.image.path, SITE_URL).origin).toBe(SITE_URL.origin);
    }
  });

  it("a page about Domino Poker shares the game's image, described in the page's language", () => {
    const section = EVERY_DOCUMENT.filter((doc) => doc.page !== "classicRules" && doc.page !== "fivesRules" && doc.page !== "weeklyCup" && doc.page !== "teams" && doc.page !== "league" && doc.page !== "dailyPyramid");
    expect(section).toHaveLength(10);
    for (const doc of section) {
      expect(doc.image.path).toBe(SHARING_IMAGES.poker.path);
      if (isIndexedLocale(doc.locale)) expect(doc.image.alt).toBe(OG_IMAGE.alt[doc.locale]);
    }
  });

  it("Classic Domino's rules page shares the Classic Domino table, described in each of its languages in that language's own words", () => {
    const rules = EVERY_DOCUMENT.filter((doc) => doc.page === "classicRules");
    expect(rules).toHaveLength(21);
    for (const doc of rules) {
      expect(doc.image.path, doc.locale).toBe("/images/classic-domino-open-graph.jpg");
      expect(doc.image.alt, doc.locale).toContain("Classic Domino");
      // The picture has no Domino Poker in it: neither the table nor the emblem.
      expect(doc.image.alt, doc.locale).not.toContain("Domino Poker");
    }
    expect(new Set(rules.map((doc) => doc.image.alt)).size).toBe(rules.length);
  });

  it("the Weekly Cup's page shares the tournament's overview and emblem, described in each of its languages in that language's own words", () => {
    const pages = EVERY_DOCUMENT.filter((doc) => doc.page === "weeklyCup");
    expect(pages).toHaveLength(21);
    for (const doc of pages) {
      expect(doc.image.path, doc.locale).toBe("/images/weekly-cup-open-graph.jpg");
      // The tournament by the name people read, and the emblem by the words on it.
      expect(doc.image.alt, doc.locale).toContain(cupTexts(doc.locale)("title"));
      expect(doc.image.alt, doc.locale).toContain("Weekly Cup");
      // The picture has no table in it and no other game's emblem.
      expect(doc.image.alt, doc.locale).not.toContain("Classic Domino");
    }
    expect(new Set(pages.map((doc) => doc.image.alt)).size).toBe(pages.length);
  });

  it("All Fives' rules page shares its table and emblem, described in each of its languages in that language's own words", () => {
    const pages = EVERY_DOCUMENT.filter((doc) => doc.page === "fivesRules");
    expect(pages).toHaveLength(21);
    for (const doc of pages) {
      expect(doc.image.path, doc.locale).toBe("/images/all-fives-open-graph.jpg");
      // German joins the name to its noun with hyphens: "All-Fives-Tisch".
      expect(doc.image.alt, doc.locale).toMatch(/All[ -]Fives/u);
    }
    expect(new Set(pages.map((doc) => doc.image.alt)).size).toBe(pages.length);
  });

  it("the page about Teams shares a team's crest, described in each of its languages in that language's own words", () => {
    const pages = EVERY_DOCUMENT.filter((doc) => doc.page === "teams");
    expect(pages).toHaveLength(21);
    for (const doc of pages) expect(doc.image.path, doc.locale).toBe("/images/teams-open-graph.jpg");
    expect(new Set(pages.map((doc) => doc.image.alt)).size).toBe(pages.length);
  });

  it("the page about the weekly league shares its stairs of levels, described in each of its languages in that language's own words", () => {
    const pages = EVERY_DOCUMENT.filter((doc) => doc.page === "league");
    expect(pages).toHaveLength(21);
    for (const doc of pages) expect(doc.image.path, doc.locale).toBe("/images/league-open-graph.jpg");
    expect(new Set(pages.map((doc) => doc.image.alt)).size).toBe(pages.length);
  });

  it("the Daily Pyramid's page shares its table and emblem, described in each of its languages in that language's own words", () => {
    const pages = EVERY_DOCUMENT.filter((doc) => doc.page === "dailyPyramid");
    expect(pages).toHaveLength(21);
    for (const doc of pages) {
      expect(doc.image.path, doc.locale).toBe("/images/daily-pyramid-open-graph.jpg");
      expect(doc.image.alt, doc.locale).toContain("Daily Pyramid");
    }
    expect(new Set(pages.map((doc) => doc.image.alt)).size).toBe(pages.length);
  });
});
