import { describe, expect, it } from "vitest";

import { GAME_ENTITY_ID } from "../lib/gameStructuredData";
import { locales } from "../lib/i18n";
import {
  PUBLIC_DOCUMENTS,
  buildPublicDocuments,
  findPublicDocument,
  validatePublicDocuments,
  writtenIn,
  type PublicDocument
} from "../lib/publicDocuments";
import type { Locale } from "../lib/i18n";
import { leagueTexts } from "../lib/league/texts";
import { PUBLIC_PAGES } from "../lib/publicPages";
import { INDEXED_LOCALES, OG_IMAGE, SHARING_IMAGES, publicPages, type IndexedLocale, type PageImage, type PublicPage } from "../lib/site";

// Maināma dokumenta forma negatīvajiem scenārijiem. `lastModified` te nav vispār:
// projektā ir ieslēgts `exactOptionalPropertyTypes`, tāpēc neobligāta lauka izplešana
// (`{...doc}`) to padarītu par `string | undefined` un vairs neatbilstu kontraktam.
// Trūkstošs neobligāts lauks savukārt ir pilnīgi derīgs `PublicDocument`.
type MutableDocument = {
  page: PublicPage;
  locale: Locale;
  slug: string;
  path: string;
  url: string;
  title: string;
  description: string;
  heading: string;
  image: { -readonly [Key in keyof PageImage]: PageImage[Key] };
  play: { label: string; href: string };
  footerNote: string;
  alternates: Record<IndexedLocale, string> & Partial<Record<Locale, string>>;
};

function clone(documents: readonly PublicDocument[] = PUBLIC_DOCUMENTS): MutableDocument[] {
  return documents.map((doc) => ({
    page: doc.page,
    locale: doc.locale,
    slug: doc.slug,
    path: doc.path,
    url: doc.url,
    title: doc.title,
    description: doc.description,
    heading: doc.heading,
    image: { ...doc.image },
    play: { ...doc.play },
    footerNote: doc.footerNote,
    alternates: { ...doc.alternates }
  }));
}

/** Indeksēta piekļuve ar skaidru kļūdu (`noUncheckedIndexedAccess`). */
function at(documents: MutableDocument[], index: number): MutableDocument {
  const doc = documents[index];
  if (!doc) throw new Error(`testa fixture: nav dokumenta ar indeksu ${index}`);
  return doc;
}

describe("publisko dokumentu kontrakts", () => {
  it("reālais reģistrs ir derīgs", () => {
    expect(validatePublicDocuments(PUBLIC_DOCUMENTS)).toEqual([]);
  });

  it("aptver visu lapu x valodu reizinājumu", () => {
    // Of this build's pages those about Teams, the weekly league and the Daily Pyramid are written in every language of the game.
    expect(PUBLIC_DOCUMENTS).toHaveLength((PUBLIC_PAGES.length - 3) * INDEXED_LOCALES.length + 3 * locales.length);
    for (const locale of INDEXED_LOCALES) {
      for (const page of PUBLIC_PAGES) {
        expect(findPublicDocument(locale, page)).toBeDefined();
      }
    }
  });

  it("nevienam dokumentam nav lastModified", () => {
    // Bez uzticama satura izmaiņas datuma sitemap `lastmod` jāizlaiž, nevis jāimitē.
    for (const doc of PUBLIC_DOCUMENTS) {
      expect(doc.lastModified).toBeUndefined();
    }
  });

  it("nosaukumi un apraksti ir unikāli", () => {
    const titles = PUBLIC_DOCUMENTS.map((doc) => doc.title);
    const descriptions = PUBLIC_DOCUMENTS.map((doc) => doc.description);
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(descriptions).size).toBe(descriptions.length);
  });

  it("nosaukumos zīmols neatkārtojas divreiz", () => {
    // `title` ir gala nosaukums, tāpēc `%s | Domino Poker` veidne to nedrīkst dublēt.
    for (const doc of PUBLIC_DOCUMENTS) {
      expect(doc.title.split("Domino Poker").length - 1).toBeLessThanOrEqual(1);
    }
  });

  it("alternatīvas ir absolūtas HTTPS adreses un satur paš-atsauci", () => {
    for (const doc of PUBLIC_DOCUMENTS) {
      expect(doc.alternates[doc.locale]).toBe(doc.url);
      for (const locale of INDEXED_LOCALES) {
        expect(doc.alternates[locale].startsWith("https://domino-poker.com/")).toBe(true);
      }
    }
  });
});

describe("kontrakta validators krīt pie bojāta reģistra", () => {
  it("nepilns EN/LV pāris", () => {
    const broken = clone().filter((doc) => !(doc.locale === "lv" && doc.page === "rules"));
    expect(validatePublicDocuments(broken)).toContain("trūkst dokumenta: lv:rules");
  });

  it("tukšs apraksts", () => {
    const broken = clone();
    const target = at(broken, 0);
    target.description = "   ";
    expect(validatePublicDocuments(broken)).toContain(
      `tukšs description: ${target.locale}:${target.page}`
    );
  });

  it("dublēts URL", () => {
    const broken = clone();
    const first = at(broken, 0);
    at(broken, 1).url = first.url;
    expect(validatePublicDocuments(broken)).toContain(`dublēts URL: ${first.url}`);
  });

  it("neatbalstīta valoda", () => {
    const broken = clone();
    // The site's section is not written in German, though the game and the pages about Teams, the league and the Daily Pyramid are.
    broken.push({ ...at(broken, 0), locale: "de" });
    expect(validatePublicDocuments(broken)).toContain("neatbalstīta valoda: de");
  });

  it("trūkstoša paš-atsauce alternatīvās", () => {
    const broken = clone();
    const target = at(broken, 0);
    target.alternates[target.locale] = "https://domino-poker.com/wrong";
    const problems = validatePublicDocuments(broken);
    const key = `${target.locale}:${target.page}`;
    expect(problems).toContain(`nepareiza ${target.locale} alternatīva: ${key}`);
    expect(problems).toContain(`trūkst paš-atsauces: ${key}`);
  });

  it("apraksts ārpus pieļaujamā garuma", () => {
    const broken = clone();
    at(broken, 0).description = "Par īss.";
    expect(validatePublicDocuments(broken).join(" ")).toContain("apraksta garums");
  });

  it("URL neatbilst maršrutu reģistram", () => {
    const broken = clone();
    at(broken, 0).url = "https://domino-poker.com/en/wrong";
    expect(validatePublicDocuments(broken).join(" ")).toContain("URL neatbilst maršrutu reģistram");
  });

  it("ceļš neatbilst maršrutu reģistram", () => {
    const broken = clone();
    at(broken, 0).path = "/en/wrong";
    expect(validatePublicDocuments(broken).join(" ")).toContain("ceļš neatbilst maršrutu reģistram");
  });

  it("slug neatbilst lapai", () => {
    const broken = clone();
    at(broken, 0).slug = "wrong-slug";
    expect(validatePublicDocuments(broken).join(" ")).toContain("slug neatbilst lapai");
  });
});

// The registry of a build WITH Classic Domino: the site's two-language section and the
// rules page in every language of the game. Built here by the same function the build
// uses, so these cases do not depend on the switch the tests run under.
const ALL_PAGES = publicPages({ classic: true, fives: false, cup: false });
const WITH_CLASSIC = buildPublicDocuments(ALL_PAGES);
const GAME_LANGUAGES = locales.map((entry) => entry.code);

describe("the registry of a build with Classic Domino", () => {
  it("is valid, and holds the build without Classic's documents unchanged and first in each language", () => {
    expect(validatePublicDocuments(WITH_CLASSIC, ALL_PAGES)).toEqual([]);
    expect(WITH_CLASSIC.filter((doc) => doc.page !== "classicRules")).toEqual(buildPublicDocuments(publicPages({ classic: false, fives: false, cup: false })));
    expect(buildPublicDocuments(publicPages({ classic: false, fives: false, cup: false }))).toEqual(PUBLIC_DOCUMENTS);
    expect(WITH_CLASSIC.slice(0, 9).map((doc) => `${doc.locale}:${doc.page}`)).toEqual([
      "en:home",
      "en:rules",
      "en:howToPlay",
      "en:strategy",
      "en:about",
      "en:teams",
      "en:league",
      "en:dailyPyramid",
      "en:classicRules"
    ]);
  });

  it("writes each page in its own languages: the section in the indexed two, those about Teams, the league and the Daily Pyramid and the rules page in all of the game's", () => {
    for (const page of publicPages({ classic: false, fives: false, cup: false })) expect(writtenIn(page), page).toEqual(page === "teams" || page === "league" || page === "dailyPyramid" ? GAME_LANGUAGES : [...INDEXED_LOCALES]);
    expect(writtenIn("classicRules")).toEqual(GAME_LANGUAGES);
    expect(GAME_LANGUAGES).toHaveLength(21);
    expect(WITH_CLASSIC.filter((doc) => doc.page === "classicRules").map((doc) => doc.locale)).toEqual(GAME_LANGUAGES);
  });

  it("gives every language version the same alternates: all the page's languages, each at its own address", () => {
    for (const doc of WITH_CLASSIC) {
      expect(Object.keys(doc.alternates).sort(), `${doc.locale}:${doc.page}`).toEqual([...writtenIn(doc.page)].sort());
      for (const locale of writtenIn(doc.page)) {
        expect(doc.alternates[locale]).toBe(findPublicDocument(locale, doc.page, WITH_CLASSIC)?.url);
      }
    }
    expect(findPublicDocument("uk", "classicRules", WITH_CLASSIC)?.alternates.be).toBe("https://domino-poker.com/be/classic-domino-rules");
  });

  it("has every title and every description once", () => {
    expect(new Set(WITH_CLASSIC.map((doc) => doc.title)).size).toBe(WITH_CLASSIC.length);
    expect(new Set(WITH_CLASSIC.map((doc) => doc.description)).size).toBe(WITH_CLASSIC.length);
  });

  it("finds a document only where the page is written", () => {
    expect(findPublicDocument("fi", "classicRules", WITH_CLASSIC)?.path).toBe("/fi/classic-domino-rules");
    expect(findPublicDocument("fi", "rules", WITH_CLASSIC)).toBeUndefined();
    expect(findPublicDocument("fi", "classicRules")).toBeUndefined();
  });
});

describe("what a document says beyond its head", () => {
  it("a page of the section plays Domino Poker, is about its entity and describes the site's sharing image", () => {
    for (const doc of PUBLIC_DOCUMENTS.filter((candidate) => candidate.page !== "teams" && candidate.page !== "league" && candidate.page !== "dailyPyramid")) {
      expect(doc.play.href).toBe("/");
      expect(doc.play.label).toBe(doc.locale === "lv" ? "Spēlēt Domino Poker" : "Play Domino Poker");
      expect(doc.footerNote).toContain("Domino Poker");
      expect(doc.subject).toBe(GAME_ENTITY_ID);
      expect(doc.image).toEqual({ ...SHARING_IMAGES.poker, alt: OG_IMAGE.alt[doc.locale as IndexedLocale] });
    }
  });

  it("the page about Teams opens Teams and is about no entity the site describes", () => {
    const own = PUBLIC_DOCUMENTS.filter((candidate) => candidate.page === "teams");
    expect(own).toHaveLength(21);
    for (const doc of own) {
      expect(doc.play.href, doc.locale).toBe("/#teams");
      expect(doc.play.label, doc.locale).toContain("Teams");
      expect(doc.footerNote, doc.locale).toContain("Teams");
      expect(doc.footerNote, doc.locale).toContain("Domino Poker");
      expect(doc.image, doc.locale).toMatchObject(SHARING_IMAGES.teams);
      expect("subject" in doc, doc.locale).toBe(false);
    }
  });

  it("the page about the weekly league opens the league, is named as its window is, and is about no entity the site describes", () => {
    const own = PUBLIC_DOCUMENTS.filter((candidate) => candidate.page === "league");
    expect(own).toHaveLength(21);
    for (const doc of own) {
      const name = leagueTexts(doc.locale)("title");
      expect(doc.heading, doc.locale).toBe(name);
      expect(doc.play.href, doc.locale).toBe("/#league");
      expect(doc.footerNote, doc.locale).toContain(name);
      expect(doc.footerNote, doc.locale).toContain("Domino Poker");
      expect(doc.image, doc.locale).toMatchObject(SHARING_IMAGES.league);
      expect("subject" in doc, doc.locale).toBe(false);
    }
  });

  it("the Daily Pyramid's page plays the day's pyramid and is about no entity the site describes", () => {
    for (const doc of PUBLIC_DOCUMENTS.filter((candidate) => candidate.page === "dailyPyramid")) {
      expect(doc.play.href, doc.locale).toBe("/#daily-pyramid");
      expect(doc.play.label, doc.locale).toContain("Daily Pyramid");
      expect(doc.footerNote, doc.locale).toContain("Daily Pyramid");
      expect(doc.footerNote, doc.locale).toContain("Domino Poker");
      expect(doc.image, doc.locale).toMatchObject(SHARING_IMAGES.pyramid);
      expect("subject" in doc, doc.locale).toBe(false);
    }
  });

  it("Classic Domino's rules page plays Classic Domino and is about no entity the site describes", () => {
    for (const doc of WITH_CLASSIC.filter((candidate) => candidate.page === "classicRules")) {
      expect(doc.play.href, doc.locale).toBe("/#classic");
      expect(doc.play.label, doc.locale).toContain("Classic Domino");
      expect(doc.footerNote, doc.locale).toContain("Classic Domino");
      expect(doc.footerNote, doc.locale).toContain("Domino Poker");
      expect("subject" in doc, doc.locale).toBe(false);
    }
    // Its sharing image is the game's own, not the site's.
    expect(findPublicDocument("en", "classicRules", WITH_CLASSIC)?.image).toMatchObject(SHARING_IMAGES.classic);
    expect(findPublicDocument("lv", "classicRules", WITH_CLASSIC)?.image.alt).not.toBe(OG_IMAGE.alt.lv);
  });
});

describe("the registry of a build with All Fives too", () => {
  const PAGES = publicPages({ classic: true, fives: true, cup: true });
  const WITH_FIVES = buildPublicDocuments(PAGES);

  it("is valid, with one more page in each of the game's languages, and its other documents are the build's without it", () => {
    expect(validatePublicDocuments(WITH_FIVES, PAGES)).toEqual([]);
    expect(writtenIn("fivesRules")).toEqual(GAME_LANGUAGES);
    expect(WITH_FIVES.filter((doc) => doc.page !== "fivesRules")).toEqual(buildPublicDocuments(publicPages({ classic: true, fives: false, cup: true })));
    // No two pages of the site have one title or one description, All Fives' beside Classic's.
    expect(new Set(WITH_FIVES.map((doc) => doc.title)).size).toBe(WITH_FIVES.length);
    expect(new Set(WITH_FIVES.map((doc) => doc.description)).size).toBe(WITH_FIVES.length);
  });

  it("has a page that plays All Fives, shows its picture and is about no entity the site describes", () => {
    const own = WITH_FIVES.filter((doc) => doc.page === "fivesRules");
    expect(own).toHaveLength(21);
    for (const doc of own) {
      expect(doc.play.href, doc.locale).toBe("/#fives");
      expect(doc.play.label, doc.locale).toContain("All Fives");
      expect(doc.footerNote, doc.locale).toContain("All Fives");
      expect(doc.footerNote, doc.locale).toContain("Domino Poker");
      expect(doc.image, doc.locale).toMatchObject(SHARING_IMAGES.fives);
      expect("subject" in doc, doc.locale).toBe(false);
    }
  });
});

describe("the validator falls on a broken registry of a build with Classic Domino", () => {
  const broken = (): MutableDocument[] => clone(WITH_CLASSIC);
  const rulesIn = (documents: MutableDocument[], locale: string): MutableDocument => {
    const doc = documents.find((candidate) => candidate.page === "classicRules" && candidate.locale === locale);
    if (!doc) throw new Error(`test fixture: no rules page in ${locale}`);
    return doc;
  };

  it("a language of the rules page is missing", () => {
    const documents = broken().filter((doc) => !(doc.page === "classicRules" && doc.locale === "fi"));
    expect(validatePublicDocuments(documents, ALL_PAGES)).toEqual(["trūkst dokumenta: fi:classicRules"]);
  });

  it("the rules page is in the registry of a build without Classic", () => {
    const problems = validatePublicDocuments(broken(), publicPages({ classic: false, fives: false, cup: false }));
    expect(problems).toHaveLength(GAME_LANGUAGES.length);
    expect(new Set(problems)).toEqual(new Set(["neatbalstīta lapa: classicRules"]));
  });

  it("a language version does not name one of the page's languages", () => {
    const documents = broken();
    delete rulesIn(documents, "de").alternates.uk;
    expect(validatePublicDocuments(documents, ALL_PAGES)).toEqual(["nepilns valodu alternatīvu komplekts: de:classicRules"]);
  });

  it("a language version names a language at another page's address", () => {
    const documents = broken();
    rulesIn(documents, "de").alternates.uk = "https://domino-poker.com/uk";
    expect(validatePublicDocuments(documents, ALL_PAGES)).toEqual(["nepareiza uk alternatīva: de:classicRules"]);
  });

  it("the link into the game has no words or no address, the footer or the image no words", () => {
    const documents = broken();
    const doc = rulesIn(documents, "pl");
    doc.play = { label: " ", href: "" };
    doc.footerNote = "";
    doc.image.alt = "  ";
    expect(validatePublicDocuments(documents, ALL_PAGES)).toEqual([
      "tukšs image.alt: pl:classicRules",
      "tukšs play.label: pl:classicRules",
      "tukšs play.href: pl:classicRules",
      "tukšs footerNote: pl:classicRules"
    ]);
  });

  it("a description of the rules page is too long for a search result", () => {
    const documents = broken();
    rulesIn(documents, "hu").description = "x".repeat(161);
    expect(validatePublicDocuments(documents, ALL_PAGES)).toEqual(["apraksta garums 161 ārpus 50–160: hu:classicRules"]);
    rulesIn(documents, "hu").description = "x".repeat(160);
    expect(validatePublicDocuments(documents, ALL_PAGES)).toEqual([]);
    rulesIn(documents, "hu").description = "x".repeat(49);
    expect(validatePublicDocuments(documents, ALL_PAGES)).toEqual(["apraksta garums 49 ārpus 50–160: hu:classicRules"]);
    rulesIn(documents, "hu").description = "x".repeat(50);
    expect(validatePublicDocuments(documents, ALL_PAGES)).toEqual([]);
  });

  it("a description that is not there is named once, as missing; one of a single letter, as too short", () => {
    const documents = broken();
    rulesIn(documents, "hu").description = "";
    expect(validatePublicDocuments(documents, ALL_PAGES)).toEqual(["tukšs description: hu:classicRules"]);
    rulesIn(documents, "hu").description = "x";
    expect(validatePublicDocuments(documents, ALL_PAGES)).toEqual(["apraksta garums 1 ārpus 50–160: hu:classicRules"]);
  });

  it("a document is there twice", () => {
    const documents = broken();
    documents.push({ ...rulesIn(documents, "sv") });
    expect(validatePublicDocuments(documents, ALL_PAGES)).toEqual([
      "dublēts dokuments: sv:classicRules",
      "dublēts URL: https://domino-poker.com/sv/classic-domino-rules"
    ]);
  });

  it("a date of change is not a date", () => {
    const documents: PublicDocument[] = [...WITH_CLASSIC];
    documents[0] = { ...WITH_CLASSIC[0]!, lastModified: "yesterday" };
    expect(validatePublicDocuments(documents, ALL_PAGES)).toEqual(["nederīgs lastModified (gaidīts YYYY-MM-DD): en:home"]);
    documents[0] = { ...WITH_CLASSIC[0]!, lastModified: "2026-12-21" };
    expect(validatePublicDocuments(documents, ALL_PAGES)).toEqual([]);
  });
});
