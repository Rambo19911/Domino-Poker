import type { Locale } from "../i18n";
import { be } from "../locales/pyramidPage/be";
import { cs } from "../locales/pyramidPage/cs";
import { da } from "../locales/pyramidPage/da";
import { de } from "../locales/pyramidPage/de";
import { en } from "../locales/pyramidPage/en";
import { es } from "../locales/pyramidPage/es";
import { et } from "../locales/pyramidPage/et";
import { fi } from "../locales/pyramidPage/fi";
import { fr } from "../locales/pyramidPage/fr";
import { hu } from "../locales/pyramidPage/hu";
import { it } from "../locales/pyramidPage/it";
import { lt } from "../locales/pyramidPage/lt";
import { lv } from "../locales/pyramidPage/lv";
import { nl } from "../locales/pyramidPage/nl";
import { no } from "../locales/pyramidPage/no";
import { pl } from "../locales/pyramidPage/pl";
import { pt } from "../locales/pyramidPage/pt";
import { ro } from "../locales/pyramidPage/ro";
import { sk } from "../locales/pyramidPage/sk";
import { sv } from "../locales/pyramidPage/sv";
import { uk } from "../locales/pyramidPage/uk";
import type { PyramidPageMessages } from "../locales/pyramidPage/types";
import { translator, type Translate } from "../text/translate";

/**
 * The public Daily Pyramid page's own texts in every language of the game, apart from
 * the game's texts (`texts.ts`): the page is read on the server only, so these
 * never reach the game's bundle. The compiler keeps all 21 to the English keys.
 */
const pyramidPageMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, PyramidPageMessages>;

export type PyramidPageTexts = Translate<PyramidPageMessages>;

export function pyramidPageMessagesOf(locale: Locale): PyramidPageMessages {
  return pyramidPageMessages[locale];
}

export function pyramidPageTexts(locale: Locale): PyramidPageTexts {
  return translator<PyramidPageMessages>(locale, pyramidPageMessages[locale]);
}
