// Publisko, indeksējamo lapu satura kontrakts.
//
// Viena patiesības vieta metadatiem: no šejienes vēlāk tiek atvasināti
// `generateMetadata()` nosaukumi/apraksti, canonical un `hreflang` adreses, kā arī
// sitemap ieraksti. Maršruti NETIEK definēti no jauna — tie nāk no `site.ts`
// (`PUBLIC_ROUTES`), lai nevarētu rasties divi atšķirīgi maršrutu reģistri.
//
// Modulis ir tīrs un serverim drošs: bez `window`, `localStorage` un React hookiem.

import { classicRulesContent } from "./classic/rulesPage";
import { cupRulesContent } from "./cup/rulesPage";
import { fivesRulesContent } from "./fives/rulesPage";
import { GAME_ENTITY_ID } from "./gameStructuredData";
import { locales, type Locale } from "./i18n";
import { leaguePageContent } from "./league/rulesPage";
import { getPublicChrome } from "./publicNav";
import { PUBLIC_PAGES } from "./publicPages";
import { pyramidRulesContent } from "./pyramid/rulesPage";
import {
  GAME_PATH,
  OG_IMAGE,
  PAGE_SLUGS,
  SHARING_IMAGES,
  SITE_URL,
  isIndexedLocale,
  publicPath,
  type IndexedLocale,
  type PageImage,
  type PublicPage,
  type SectionPage
} from "./site";
import { teamsPageContent } from "./teams/rulesPage";

/** Where a page sends its reader to play: the link's words and its address. */
export type PlayLink = { readonly label: string; readonly href: string };

/**
 * What a page says in one language beyond its body: what `<head>` and the page's shell
 * read. A page is a document in every language it has this for.
 */
export type PageContent = {
  readonly title: string;
  readonly description: string;
  readonly heading: string;
  /** The sharing image the page shows of itself, and what it shows, in the page's language. */
  readonly image: PageImage;
  readonly play: PlayLink;
  readonly footerNote: string;
  /**
   * The entity (JSON-LD `@id`) the page is about, when this site describes that entity.
   * Left out where it does not: a link to an entity nobody describes would be a claim
   * without a ground.
   */
  readonly subject?: string;
};

/**
 * The addresses of a page's language versions, ITS OWN included (Google asks for the
 * self-reference). Every public page is written at least in the indexed languages; a
 * page of the game's every language has the others too.
 */
export type PublicAlternates = Readonly<Record<IndexedLocale, string>> & Readonly<Partial<Record<Locale, string>>>;

export type PublicDocument = PageContent & {
  readonly page: PublicPage;
  readonly locale: Locale;
  readonly slug: string;
  readonly path: string;
  /** Absolūtā kanoniskā adrese. Lapa kanonizējas pati uz sevi. */
  readonly url: string;
  readonly alternates: PublicAlternates;
  /**
   * Tikai tad, ja to iespējams uzturēt patiesu. Šobrīd APZINĀTI nav nevienam
   * dokumentam: bez uzticama satura izmaiņas datuma sitemap `lastmod` jāizlaiž,
   * nevis katrā build jāieraksta `new Date()` (sk. plāna 6.3 un 11.2).
   */
  readonly lastModified?: string;
};

type SectionContent = {
  readonly title: string;
  readonly description: string;
  readonly heading: string;
};

// `title` ir PILNS, gala lapas nosaukums, nevis veidnes fragments. Tāpēc metadatos
// to lieto kā `title.absolute`, lai `%s | Domino Poker` veidne nedublētu zīmolu.
const CONTENT: Record<IndexedLocale, Record<SectionPage, SectionContent>> = {
  en: {
    home: {
      title: "Domino Poker — Free Online Trick-Taking Domino Game",
      description:
        "Play Domino Poker free in your browser: bid, take tricks and score points against AI opponents or in real-time four-player tables. No download required.",
      heading: "Domino Poker"
    },
    rules: {
      title: "Domino Poker Rules",
      description:
        "The complete rules of Domino Poker: the double-six set, seven tiles per player, bidding from 0 to 7 tricks, trick play and how points are scored.",
      heading: "Domino Poker rules"
    },
    howToPlay: {
      title: "How to Play Domino Poker",
      description:
        "A short step-by-step guide to your first game of Domino Poker, from choosing single-player or multiplayer to reading the final scoreboard.",
      heading: "How to play Domino Poker"
    },
    strategy: {
      title: "Domino Poker Strategy",
      description:
        "Practical bidding and trick-play advice: counting the tricks you are sure of, when to bid low, and how to read what the other players are doing.",
      heading: "Domino Poker strategy"
    },
    about: {
      title: "About Domino Poker",
      description:
        "About the project: a free, open-source browser game with single-player and real-time four-player modes. Gold coins are virtual and have no cash value.",
      heading: "About Domino Poker"
    }
  },
  lv: {
    home: {
      title: "Domino Poker — bezmaksas domino stiķu spēle internetā",
      description:
        "Spēlē Domino Poker bez maksas pārlūkā: solī, ņem stiķus un krāj punktus pret botiem vai reāllaika četru spēlētāju galdos. Nekas nav jālejupielādē.",
      heading: "Domino Poker"
    },
    rules: {
      title: "Domino Poker noteikumi",
      description:
        "Pilni Domino Poker noteikumi: dubultsešinieku komplekts, septiņi kauliņi katram spēlētājam, solījumi no 0 līdz 7 stiķiem, stiķu spēle un punktu skaitīšana.",
      heading: "Domino Poker noteikumi"
    },
    howToPlay: {
      title: "Kā spēlēt Domino Poker",
      description:
        "Īsa soli pa solim pamācība pirmajai Domino Poker spēlei — no režīma izvēles un solīšanas līdz gala rezultāta nolasīšanai.",
      heading: "Kā spēlēt Domino Poker"
    },
    strategy: {
      title: "Domino Poker stratēģija",
      description:
        "Praktiski solīšanas un stiķu spēles padomi: kā saskaitīt drošos stiķus, kad solīt zemu un kā nolasīt pārējo spēlētāju rīcību pie galda.",
      heading: "Domino Poker stratēģija"
    },
    about: {
      title: "Par Domino Poker",
      description:
        "Par projektu: bezmaksas atvērtā pirmkoda pārlūka spēle pret botiem un reāllaika četru spēlētāju galdiem. Zelts ir virtuāls, bez reālas naudas vērtības.",
      heading: "Par Domino Poker"
    }
  }
};

function absoluteUrl(path: string): string {
  return new URL(path, SITE_URL).href;
}

/** A page of the two-language section: its words above, the rest the section's own. */
function sectionContent(page: SectionPage): (locale: Locale) => PageContent | undefined {
  return (locale) => {
    if (!isIndexedLocale(locale)) return undefined;
    const chrome = getPublicChrome(locale);
    return {
      ...CONTENT[locale][page],
      image: { ...SHARING_IMAGES.poker, alt: OG_IMAGE.alt[locale] },
      play: { label: chrome.playCta, href: GAME_PATH },
      footerNote: chrome.footerNote,
      // Katra sadaļas lapa redzami stāsta par spēli, kuras entītiju apraksta sākumlapa.
      subject: GAME_ENTITY_ID
    };
  };
}

/**
 * Each page's content by language; `undefined` where the page is not written. This is
 * where a page says which languages it has: a document exists where its content does.
 */
const WRITTEN: Record<PublicPage, (locale: Locale) => PageContent | undefined> = {
  home: sectionContent("home"),
  rules: sectionContent("rules"),
  howToPlay: sectionContent("howToPlay"),
  strategy: sectionContent("strategy"),
  about: sectionContent("about"),
  teams: teamsPageContent,
  league: leaguePageContent,
  dailyPyramid: pyramidRulesContent,
  classicRules: classicRulesContent,
  fivesRules: fivesRulesContent,
  weeklyCup: cupRulesContent
};

const LANGUAGES: readonly Locale[] = locales.map((entry) => entry.code);

/** The languages a page is written in, in the game's order of languages. */
export function writtenIn(page: PublicPage): readonly Locale[] {
  return LANGUAGES.filter((locale) => WRITTEN[page](locale) !== undefined);
}

function alternatesOf(page: PublicPage): PublicAlternates {
  const url = (locale: Locale): string => absoluteUrl(publicPath(locale, page));
  const written: Partial<Record<Locale, string>> = {};
  for (const locale of writtenIn(page)) written[locale] = url(locale);
  // Named one by one: a third indexed language does not compile until it is named here.
  return { ...written, en: url("en"), lv: url("lv") };
}

/**
 * The registry of the given pages: one document for each language a page is written
 * in. Language by language, so the indexed languages' documents come first and in the
 * navigation's order.
 */
export function buildPublicDocuments(pages: readonly PublicPage[]): readonly PublicDocument[] {
  const documents: PublicDocument[] = [];
  for (const locale of LANGUAGES) {
    for (const page of pages) {
      const content = WRITTEN[page](locale);
      if (content === undefined) continue;
      const path = publicPath(locale, page);
      documents.push({ page, locale, slug: PAGE_SLUGS[page], path, url: absoluteUrl(path), ...content, alternates: alternatesOf(page) });
    }
  }
  return documents;
}

export const PUBLIC_DOCUMENTS: readonly PublicDocument[] = buildPublicDocuments(PUBLIC_PAGES);

export function findPublicDocument(
  locale: Locale,
  page: PublicPage,
  documents: readonly PublicDocument[] = PUBLIC_DOCUMENTS
): PublicDocument | undefined {
  return documents.find((doc) => doc.locale === locale && doc.page === page);
}

const MIN_DESCRIPTION = 50;
const MAX_DESCRIPTION = 160;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const keyOf = (doc: Pick<PublicDocument, "locale" | "page">): string => `${doc.locale}:${doc.page}`;

/** Every text a reader or a crawler is shown must be there. */
function textProblems(doc: PublicDocument): string[] {
  const texts = {
    title: doc.title,
    description: doc.description,
    heading: doc.heading,
    "image.alt": doc.image.alt,
    "play.label": doc.play.label,
    "play.href": doc.play.href,
    footerNote: doc.footerNote
  };
  const problems = Object.entries(texts)
    .filter(([, text]) => text.trim().length === 0)
    .map(([field]) => `tukšs ${field}: ${keyOf(doc)}`);

  const length = doc.description.trim().length;
  if (length > 0 && (length < MIN_DESCRIPTION || length > MAX_DESCRIPTION)) {
    problems.push(`apraksta garums ${length} ārpus ${MIN_DESCRIPTION}–${MAX_DESCRIPTION}: ${keyOf(doc)}`);
  }
  if (doc.lastModified !== undefined && !ISO_DATE.test(doc.lastModified)) {
    problems.push(`nederīgs lastModified (gaidīts YYYY-MM-DD): ${keyOf(doc)}`);
  }
  return problems;
}

/** A document's address is the one the route registry gives its page and language. */
function addressProblems(doc: PublicDocument): string[] {
  const key = keyOf(doc);
  const expectedPath = publicPath(doc.locale, doc.page);
  const expectedUrl = absoluteUrl(expectedPath);
  const problems: string[] = [];
  if (doc.path !== expectedPath) {
    problems.push(`ceļš neatbilst maršrutu reģistram: ${key} (${doc.path} != ${expectedPath})`);
  }
  if (doc.url !== expectedUrl) {
    problems.push(`URL neatbilst maršrutu reģistram: ${key} (${doc.url} != ${expectedUrl})`);
  }
  if (doc.slug !== PAGE_SLUGS[doc.page]) {
    problems.push(`slug neatbilst lapai: ${key} (${doc.slug} != ${PAGE_SLUGS[doc.page]})`);
  }
  return problems;
}

/** A document names every language its page is written in, each at its address, itself among them. */
function alternateProblems(doc: PublicDocument): string[] {
  const key = keyOf(doc);
  const written = writtenIn(doc.page);
  if (Object.keys(doc.alternates).sort().join(",") !== [...written].sort().join(",")) {
    return [`nepilns valodu alternatīvu komplekts: ${key}`];
  }
  const problems = written
    .filter((locale) => doc.alternates[locale] !== absoluteUrl(publicPath(locale, doc.page)))
    .map((locale) => `nepareiza ${locale} alternatīva: ${key}`);
  if (doc.alternates[doc.locale] !== doc.url) {
    problems.push(`trūkst paš-atsauces: ${key}`);
  }
  return problems;
}

/** A page the build does not have, or a language the page is not written in: no document of the registry. */
function strangerProblem(doc: PublicDocument, pages: readonly PublicPage[]): string | undefined {
  if (!pages.includes(doc.page)) return `neatbalstīta lapa: ${doc.page}`;
  return writtenIn(doc.page).includes(doc.locale) ? undefined : `neatbalstīta valoda: ${doc.locale}`;
}

/**
 * Satura kontrakta izpildes pārbaude. Atgriež problēmu sarakstu; tukšs saraksts
 * nozīmē derīgu reģistru.
 *
 * Tas ir IZPILDLAIKA validators ar nolūku: TypeScript `Record` gan padara nepilnu
 * valodu pāri neizsakāmu, bet plāna pieņemšanas kritērijs prasa TESTU, kas reāli
 * krīt pie nepilna pāra. Tipa garantiju nevar palaist un parādīt.
 *
 * `pages` are the pages the registry is meant to hold: the build's own by default.
 */
export function validatePublicDocuments(
  documents: readonly PublicDocument[],
  pages: readonly PublicPage[] = PUBLIC_PAGES
): string[] {
  const problems: string[] = [];
  const seenKeys = new Set<string>();
  const seenUrls = new Set<string>();

  for (const doc of documents) {
    const stranger = strangerProblem(doc, pages);
    if (stranger !== undefined) {
      problems.push(stranger);
      continue;
    }
    if (seenKeys.has(keyOf(doc))) problems.push(`dublēts dokuments: ${keyOf(doc)}`);
    seenKeys.add(keyOf(doc));
    if (seenUrls.has(doc.url)) problems.push(`dublēts URL: ${doc.url}`);
    seenUrls.add(doc.url);

    problems.push(...textProblems(doc), ...addressProblems(doc), ...alternateProblems(doc));
  }

  // Nepilns valodu komplekts: katrai lapai jābūt visās valodās, kurās tā ir uzrakstīta.
  for (const page of pages) {
    for (const locale of writtenIn(page)) {
      if (!seenKeys.has(keyOf({ locale, page }))) problems.push(`trūkst dokumenta: ${keyOf({ locale, page })}`);
    }
  }

  return problems;
}
