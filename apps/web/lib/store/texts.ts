import type { SeasonId } from "@domino-poker/shared";

import { defaultLocale, isLocale, type Locale } from "../i18n";
import { en } from "../locales/shop/en";
import { lv } from "../locales/shop/lv";
import { et } from "../locales/shop/et";
import { lt } from "../locales/shop/lt";
import { pl } from "../locales/shop/pl";
import { de } from "../locales/shop/de";
import { fr } from "../locales/shop/fr";
import { es } from "../locales/shop/es";
import { sv } from "../locales/shop/sv";
import { no } from "../locales/shop/no";
import { fi } from "../locales/shop/fi";
import { da } from "../locales/shop/da";
import { it } from "../locales/shop/it";
import { nl } from "../locales/shop/nl";
import { cs } from "../locales/shop/cs";
import { uk } from "../locales/shop/uk";
import { ro } from "../locales/shop/ro";
import { pt } from "../locales/shop/pt";
import { sk } from "../locales/shop/sk";
import { hu } from "../locales/shop/hu";
import { be } from "../locales/shop/be";
import { ENDS_IN_DAYS } from "../locales/shop/endsInDays";
import type { ShopMessages } from "../locales/shop/types";
import { pluralForm, translator, type Translate } from "../text/translate";

/** The texts of the store's window in every language of the app; the compiler keeps all 21 to the English keys. */
const shopMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, ShopMessages>;

export type ShopTexts = Translate<ShopMessages>;

export function shopMessagesOf(locale: Locale): ShopMessages {
  return shopMessages[locale];
}

export function shopTexts(locale: Locale): ShopTexts {
  return translator<ShopMessages>(locale, shopMessages[locale]);
}

/** What a screen reader says for the eye of The Sage at a player's seat. `localeCode` is the one the app's labels carry. */
export function sageUsedText(localeCode: string, count: number): string {
  const text = shopTexts(isLocale(localeCode) ? localeCode : defaultLocale);
  return count === 1 ? text("sageUsedOne") : text("sageUsedOther", { count });
}

/** What a screen reader says for the seal of a patron. */
export function patronText(localeCode: string): string {
  return shopTexts(isLocale(localeCode) ? localeCode : defaultLocale)("patronBadge");
}

/** What a table says of Lightning. The name of the item is the same in every language. */
export function lightningTexts(localeCode: string) {
  const text = shopTexts(isLocale(localeCode) ? localeCode : defaultLocale);
  return {
    lightning: "Lightning",
    rule: text("lightningRule"),
    seen: (tile: string): string => text("tileSeen", { tile }),
    ownRevealed: (tile: string): string => text("tileRevealed", { tile })
  };
}

/** What a screen reader calls the button that ends the picture of a match's winner; nobody sees it. */
export function skipText(localeCode: string): string {
  return shopTexts(isLocale(localeCode) ? localeCode : defaultLocale)("skip");
}

/** What one who played in a cup's final and did not win it is called there. */
export function finalistText(localeCode: string): string {
  return shopTexts(isLocale(localeCode) ? localeCode : defaultLocale)("finalist");
}

interface SeasonTexts {
  readonly name: string;
  readonly collection: string;
  /** Said of one item that is not on sale now. */
  readonly returns: string;
  /** Said of the collection while it is. */
  readonly every: string;
  /** That the whole collection brings the season's look: over the collection, and beside one item of it. */
  readonly whole: string;
  readonly partOf: string;
  /** Said to who owns a part of the collection. */
  readonly toLook: (have: number, need: number) => string;
  /** Said to who owns all of it. */
  readonly yours: string;
  /** What the look is: before it is earned, and after. */
  readonly gives: string;
  readonly allYear: string;
}

/** Whole sentences for each season: in many languages the name of a month or a season changes with the words round it. */
const SEASON_KEYS: Readonly<Record<SeasonId, Readonly<Record<keyof SeasonTexts, keyof ShopMessages>>>> = {
  winter: {
    name: "seasonWinter", collection: "collectionWinter", returns: "returnsWinter", every: "everyWinter",
    whole: "wholeWinter", partOf: "partOfWinter", toLook: "toLookWinter", yours: "yoursWinter", gives: "givesWinter", allYear: "allYearWinter"
  },
  spring: {
    name: "seasonSpring", collection: "collectionSpring", returns: "returnsSpring", every: "everySpring",
    whole: "wholeSpring", partOf: "partOfSpring", toLook: "toLookSpring", yours: "yoursSpring", gives: "givesSpring", allYear: "allYearSpring"
  },
  summer: {
    name: "seasonSummer", collection: "collectionSummer", returns: "returnsSummer", every: "everySummer",
    whole: "wholeSummer", partOf: "partOfSummer", toLook: "toLookSummer", yours: "yoursSummer", gives: "givesSummer", allYear: "allYearSummer"
  },
  autumn: {
    name: "seasonAutumn", collection: "collectionAutumn", returns: "returnsAutumn", every: "everyAutumn",
    whole: "wholeAutumn", partOf: "partOfAutumn", toLook: "toLookAutumn", yours: "yoursAutumn", gives: "givesAutumn", allYear: "allYearAutumn"
  }
};

export function seasonTexts(locale: Locale, season: SeasonId): SeasonTexts {
  const text = shopTexts(locale);
  const keys = SEASON_KEYS[season];
  return {
    name: text(keys.name),
    collection: text(keys.collection),
    returns: text(keys.returns),
    every: text(keys.every),
    whole: text(keys.whole),
    partOf: text(keys.partOf),
    toLook: (have, need) => text(keys.toLook, { have, need }),
    yours: text(keys.yours),
    gives: text(keys.gives),
    allYear: text(keys.allYear)
  };
}

export function endsInDays(locale: Locale, days: number): string {
  return pluralForm(locale, ENDS_IN_DAYS[locale], days).replace("{count}", String(days));
}
