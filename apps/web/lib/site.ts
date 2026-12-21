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
// `classicRules` is Classic Domino's rules page (J24). Unlike the five pages before it,
// which are the site's two-language section about Domino Poker, it is written in every
// language of the game and is live only in a build that has Classic (`publicPages`).
// Which languages a page is written in is said where its content is
// (`publicDocuments.ts`), not here: an address has the same shape in any language.
export const PAGE_SLUGS = {
  home: "",
  rules: "rules",
  howToPlay: "how-to-play",
  strategy: "strategy",
  about: "about",
  classicRules: "classic-domino-rules"
} as const;

export type PublicPage = keyof typeof PAGE_SLUGS;

/** A page of the two-language section about Domino Poker: written in exactly the indexed languages. */
export type SectionPage = Exclude<PublicPage, "classicRules">;

const ALL_PAGES = Object.keys(PAGE_SLUGS) as readonly PublicPage[];

/**
 * The public pages a build has. Classic Domino's rules page is there only with Classic
 * on: a page that promises a game the build does not have is not built, not listed in
 * the sitemap and not linked. The build's own list is `PUBLIC_PAGES` in
 * `publicPages.ts`; this module reads no switch, so a plain Node script can import it.
 */
export function publicPages(classicOn: boolean): readonly PublicPage[] {
  return ALL_PAGES.filter((page) => page !== "classicRules" || classicOn);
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

/**
 * Kopīgošanas attēls (Open Graph / Twitter). VIENS statisks fails visai vietnei.
 *
 * Salikts no REĀLIEM projekta failiem — `domino-poker-trick-play-1440.webp` spēles skata
 * un `domino_poker_logo.png` emblēmas —, nevis zīmēts no jauna. Ikona kā vienīgais lielais
 * attēls netiek lietota: kopīgošanas kartītē tā izskatītos pēc tukša kvadrāta.
 *
 * `width`/`height` ir ĪSTIE faila izmēri, nevis vēlamie; tests to salīdzina ar failu uz
 * diska, lai deklarācija nevarētu klusi atšķirties no attēla.
 */
export const OG_IMAGE = {
  path: "/images/domino-poker-open-graph.jpg",
  width: 1200,
  height: 630,
  // Apraksta to, kas attēlā REDZAMS, tiem, kas to neredz.
  alt: {
    en: "The Domino Poker table mid-round: four hands of dominoes around a green table, the trick in the centre, the round scoreboard and the Domino Poker emblem.",
    lv: "Domino Poker galds partijas vidū: četras domino rokas ap zaļo galdu, stiķis centrā, raunda rezultātu tabula un Domino Poker emblēma."
  }
} as const satisfies {
  path: string;
  width: number;
  height: number;
  alt: Record<IndexedLocale, string>;
};

// Oficiālās ārējās adreses. GitHub ir spēles repozitorijs (`git remote origin`);
// atsevišķā bota repozitorija (`Domino_Poker_MAX_BOT`) šeit neietilpst, jo tā nav
// šīs spēles entītijas profils. YouTube ir spēles video, nevis profils — JSON-LD
// tas pieder pie `subjectOf`, ne `sameAs`.
export const GITHUB_REPO_URL = "https://github.com/Rambo19911/Domino-Poker";
export const YOUTUBE_VIDEO_URL = "https://youtu.be/QoCuoa6lhTo";

/**
 * Spēles emblēma (lobijs, galda ūdenszīme). WebP 881×881, ~84 KB — viena vieta visām
 * atsaucēm; agrākā PNG versija bija 441×441 un 290 KB.
 */
export const LOGO_SRC = "/assets/images/domino_poker_logo.webp";
