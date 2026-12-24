import type { Locale } from "../i18n";
import { be } from "../locales/fivesPage/be";
import { cs } from "../locales/fivesPage/cs";
import { da } from "../locales/fivesPage/da";
import { de } from "../locales/fivesPage/de";
import { en } from "../locales/fivesPage/en";
import { es } from "../locales/fivesPage/es";
import { et } from "../locales/fivesPage/et";
import { fi } from "../locales/fivesPage/fi";
import { fr } from "../locales/fivesPage/fr";
import { hu } from "../locales/fivesPage/hu";
import { it } from "../locales/fivesPage/it";
import { lt } from "../locales/fivesPage/lt";
import { lv } from "../locales/fivesPage/lv";
import { nl } from "../locales/fivesPage/nl";
import { no } from "../locales/fivesPage/no";
import { pl } from "../locales/fivesPage/pl";
import { pt } from "../locales/fivesPage/pt";
import { ro } from "../locales/fivesPage/ro";
import { sk } from "../locales/fivesPage/sk";
import { sv } from "../locales/fivesPage/sv";
import { uk } from "../locales/fivesPage/uk";
import type { FivesPageMessages } from "../locales/fivesPage/types";
import { translator, type Translate } from "../text/translate";

/**
 * The public All Fives page's own texts in every language of the game, apart from
 * the game's texts (`texts.ts`): the page is read on the server only, so these
 * never reach the game's bundle. The compiler keeps all 21 to the English keys.
 */
const fivesPageMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, FivesPageMessages>;

export type FivesPageTexts = Translate<FivesPageMessages>;

export function fivesPageMessagesOf(locale: Locale): FivesPageMessages {
  return fivesPageMessages[locale];
}

export function fivesPageTexts(locale: Locale): FivesPageTexts {
  return translator<FivesPageMessages>(locale, fivesPageMessages[locale]);
}
