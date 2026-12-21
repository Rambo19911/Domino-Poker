import type { Locale } from "../i18n";
import { be } from "../locales/classicPage/be";
import { cs } from "../locales/classicPage/cs";
import { da } from "../locales/classicPage/da";
import { de } from "../locales/classicPage/de";
import { en } from "../locales/classicPage/en";
import { es } from "../locales/classicPage/es";
import { et } from "../locales/classicPage/et";
import { fi } from "../locales/classicPage/fi";
import { fr } from "../locales/classicPage/fr";
import { hu } from "../locales/classicPage/hu";
import { it } from "../locales/classicPage/it";
import { lt } from "../locales/classicPage/lt";
import { lv } from "../locales/classicPage/lv";
import { nl } from "../locales/classicPage/nl";
import { no } from "../locales/classicPage/no";
import { pl } from "../locales/classicPage/pl";
import { pt } from "../locales/classicPage/pt";
import { ro } from "../locales/classicPage/ro";
import { sk } from "../locales/classicPage/sk";
import { sv } from "../locales/classicPage/sv";
import { uk } from "../locales/classicPage/uk";
import type { ClassicPageMessages } from "../locales/classicPage/types";
import { translator, type Translate } from "../text/translate";

/**
 * The public rules page's own texts in every language of the game, apart from
 * the game's texts (`texts.ts`): the page is read on the server only, so these
 * never reach the game's bundle. The compiler keeps all 21 to the English keys.
 */
const classicPageMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, ClassicPageMessages>;

export type ClassicPageTexts = Translate<ClassicPageMessages>;

export function classicPageMessagesOf(locale: Locale): ClassicPageMessages {
  return classicPageMessages[locale];
}

export function classicPageTexts(locale: Locale): ClassicPageTexts {
  return translator<ClassicPageMessages>(locale, classicPageMessages[locale]);
}
