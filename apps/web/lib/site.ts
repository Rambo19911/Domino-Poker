// Publiskās vietnes vienotā konfigurācija (SEO/atrodamības slānis).
//
// Šis modulis ir TĪRS un serverim drošs: tikai konstantes, bez `window`,
// `localStorage`, React hookiem vai `"use client"`. To importē gan Server
// Components (`generateMetadata`), gan `robots.ts`/`sitemap.ts`, kuriem klienta
// API nav pieejami.
//
// Kanoniskais production domēns ir viens un zināms — bez `www.` un bez beigu
// slīpsvītras. Visas pārējās formas (`http://`, `www.`, `/en/`) ir redirect avoti,
// nevis alternatīvi canonical.

export const SITE_NAME = "Domino Poker";

export const SITE_URL = new URL("https://domino-poker.com");

// Indeksējamās valodas. APZINĀTI atsevišķi no 21 UI valodas (`lib/i18n`): UI
// valoda ir lietotāja izvēle `localStorage`, šī ir publiskā satura kopa, kurai ir
// pilns tulkojums, atsevišķas URL un `hreflang`.
export const INDEXED_LOCALES = ["en", "lv"] as const;
export type IndexedLocale = (typeof INDEXED_LOCALES)[number];

// `x-default` norāda uz angļu versiju. `/` (spēles čaula) šajā kopā neietilpst,
// jo tā nav `/en`/`/lv` valodas versija.
export const X_DEFAULT_LOCALE: IndexedLocale = "en";

export function isIndexedLocale(value: string): value is IndexedLocale {
  return (INDEXED_LOCALES as readonly string[]).includes(value);
}

/**
 * Sašaurina jebkuru no 21 UI valodas uz indeksējamo publiskā satura valodu.
 *
 * UI atbalsta 21 valodu, publiskās lapas — divas. Bez šī kartējuma saites uz publisko
 * sadaļu no, piemēram, poļu UI būtu nedefinētas. Atvasināts no `INDEXED_LOCALES`, nevis
 * ierakstīts kā ternārs, lai trešās indeksējamās valodas pievienošana (D2) šo funkciju
 * atjaunotu automātiski.
 *
 * APZINĀTI atsevišķs no `i18n.emailLocale`: e-pastu valodu kopa un publiskā satura
 * valodu kopa ir divi neatkarīgi lēmumi un laika gaitā var atšķirties.
 */
export function publicLocaleFor(uiLocale: string): IndexedLocale {
  return isIndexedLocale(uiLocale) ? uiLocale : X_DEFAULT_LOCALE;
}

// Publiskās lapas un to slug. Tukšs slug = valodas sākumlapa.
//
// `classicRules` is Classic Domino's rules page (J24), `fivesRules` All Fives' and
// `weeklyCup` the page about the Weekly Cup. Unlike the site's two-language section about Domino Poker
// (`SectionPage`), each is written in every language of the game and is live only in a
// build that has the parts of the game it needs (`publicPages`). `teams`, `league` and `dailyPyramid`, the
// pages about Teams, the weekly league and the Daily Pyramid, are in every language too, and every build has them.
// Which languages a page is written in is said where its content is
// (`publicDocuments.ts`), not here: an address has the same shape in any language, and
// no slug is translated.
export const PAGE_SLUGS = {
  home: "",
  rules: "rules",
  howToPlay: "how-to-play",
  strategy: "strategy",
  about: "about",
  teams: "teams",
  league: "league",
  dailyPyramid: "daily-pyramid",
  classicRules: "classic-domino-rules",
  fivesRules: "all-fives-rules",
  weeklyCup: "weekly-cup"
} as const;

export type PublicPage = keyof typeof PAGE_SLUGS;

/** The parts of the game a build is made with or without: each has a switch of its own. */
export interface BuildParts {
  readonly classic: boolean;
  readonly fives: boolean;
  readonly cup: boolean;
}

/** The pages that are about such parts, each with every part it needs: All Fives is a game of Classic Domino's module. */
const PARTS_OF_PAGE: Partial<Record<PublicPage, readonly (keyof BuildParts)[]>> = {
  classicRules: ["classic"],
  fivesRules: ["classic", "fives"],
  weeklyCup: ["cup"]
};

/**
 * A page of the two-language section about Domino Poker: written in exactly the indexed
 * languages. Named one by one: a page every build has can be written in more.
 */
export type SectionPage = "home" | "rules" | "howToPlay" | "strategy" | "about";

const ALL_PAGES = Object.keys(PAGE_SLUGS) as readonly PublicPage[];

/**
 * The public pages a build has. A page about a part of the game is there only with
 * that part on: a page that promises what the build does not have is not built, not
 * listed in the sitemap and not linked. The build's own list is `PUBLIC_PAGES` in
 * `publicPages.ts`; this module reads no switch, so a plain Node script can import it.
 */
export function publicPages(parts: BuildParts): readonly PublicPage[] {
  return ALL_PAGES.filter((page) => (PARTS_OF_PAGE[page] ?? []).every((part) => parts[part]));
}

/** The address of a page in a language: `/<language>` for the home page, `/<language>/<slug>` for the others. */
export function publicPath(locale: string, page: PublicPage): string {
  const slug = PAGE_SLUGS[page];
  return slug ? `/${locale}/${slug}` : `/${locale}`;
}

// Valodu pāru maršrutu kartējums. `Record` tips garantē, ka katrai indeksējamai
// valodai ir visas lapas — nepilns pāris nav izsakāms. Every public page is written
// at least in the indexed languages, so the game's lobby can link to any of them here.
export const PUBLIC_ROUTES: Record<IndexedLocale, Record<PublicPage, string>> = {
  en: buildRoutes("en"),
  lv: buildRoutes("lv")
};

function buildRoutes(locale: IndexedLocale): Record<PublicPage, string> {
  const routes = {} as Record<PublicPage, string>;
  for (const page of ALL_PAGES) {
    routes[page] = publicPath(locale, page);
  }
  return routes;
}

// Spēles adrese. Nav publiskā satura slāņa daļa un nesaņem valodu alternatīvas.
export const GAME_PATH = "/";

/** A sharing image (Open Graph / Twitter): a static file and its REAL size, which a test holds against the file. */
export interface SharingImage {
  readonly path: string;
  readonly width: number;
  readonly height: number;
}

/**
 * Kopīgošanas attēli (Open Graph / Twitter): statiski faili, pa vienam katrai spēlei
 * un viens turnīram.
 *
 * Katrs salikts no REĀLIEM projekta failiem — spēles galda (turnīram: tā pārskata)
 * ekrānattēla un emblēmas —, nevis zīmēts no jauna (`scripts/public-images.mjs`). Ikona kā vienīgais
 * lielais attēls netiek lietota: kopīgošanas kartītē tā izskatītos pēc tukša kvadrāta.
 *
 * `width`/`height` ir ĪSTIE faila izmēri, nevis vēlamie; tests to salīdzina ar failu uz
 * diska, lai deklarācija nevarētu klusi atšķirties no attēla.
 *
 * Which of them a page shares, and how the page's language describes it, the page's
 * document says (`PageContent.image`): a page about another game shows that game.
 */
export const SHARING_IMAGES = {
  poker: { path: "/images/domino-poker-open-graph.jpg", width: 1200, height: 630 },
  classic: { path: "/images/classic-domino-open-graph.jpg", width: 1200, height: 630 },
  cup: { path: "/images/weekly-cup-open-graph.jpg", width: 1200, height: 630 },
  pyramid: { path: "/images/daily-pyramid-open-graph.jpg", width: 1200, height: 630 },
  fives: { path: "/images/all-fives-open-graph.jpg", width: 1200, height: 630 },
  teams: { path: "/images/teams-open-graph.jpg", width: 1200, height: 630 },
  league: { path: "/images/league-open-graph.jpg", width: 1200, height: 630 },
  // What a messenger shows of a link between players (`app/(link)/`): a free seat, and an open door.
  table: { path: "/images/links/S01-room.jpg", width: 1200, height: 630 },
  friend: { path: "/images/links/S02-personal.jpg", width: 1200, height: 630 }
} as const satisfies Record<string, SharingImage>;

/** One of the declared sharing images, as a page's language describes it to those who do not see it. */
export type PageImage = (typeof SHARING_IMAGES)[keyof typeof SHARING_IMAGES] & { readonly alt: string };

/**
 * The game's own sharing image, with its description in the indexed languages: what
 * the game's address (`/`) and the pages about Domino Poker share.
 */
export const OG_IMAGE = {
  ...SHARING_IMAGES.poker,
  // Apraksta to, kas attēlā REDZAMS, tiem, kas to neredz.
  alt: {
    en: "The Domino Poker table mid-trick: three played tiles in the centre, the player's hand along the bottom, the round scoreboard and the Domino Poker emblem.",
    lv: "Domino Poker galds stiķa vidū: centrā trīs izspēlēti kauliņi, gar apakšmalu spēlētāja kauliņi, raunda rezultātu tabula un Domino Poker emblēma."
  }
} as const satisfies SharingImage & { alt: Record<IndexedLocale, string> };

// Oficiālās ārējās adreses. GitHub ir spēles repozitorijs (`git remote origin`);
// atsevišķā bota repozitorija (`Domino_Poker_MAX_BOT`) šeit neietilpst, jo tā nav
// šīs spēles entītijas profils. YouTube ir spēles video, nevis profils — JSON-LD
// tas pieder pie `subjectOf`, ne `sameAs`.
export const GITHUB_REPO_URL = "https://github.com/Rambo19911/Domino-Poker";
export const YOUTUBE_VIDEO_URL = "https://youtu.be/Qiqj2t-PROk";

/** What the game stores about a player, why and for how long: the owner's published document, which opens for everybody, to read only. */
export const PRIVACY_URL = "https://docs.google.com/document/d/101H6jCt_9T6wFH8XfixQA6oBpd-REvnXtSh5XwXeszA/preview";

/**
 * Spēles emblēma (lobijs, galda ūdenszīme). WebP 881×881, ~84 KB — viena vieta visām
 * atsaucēm; agrākā PNG versija bija 441×441 un 290 KB.
 */
export const LOGO_SRC = "/assets/images/domino_poker_logo.webp";
