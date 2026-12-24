import type { Locale } from "../i18n";
import { be } from "../locales/pyramid/be";
import { cs } from "../locales/pyramid/cs";
import { da } from "../locales/pyramid/da";
import { de } from "../locales/pyramid/de";
import { en } from "../locales/pyramid/en";
import { es } from "../locales/pyramid/es";
import { et } from "../locales/pyramid/et";
import { fi } from "../locales/pyramid/fi";
import { fr } from "../locales/pyramid/fr";
import { hu } from "../locales/pyramid/hu";
import { it } from "../locales/pyramid/it";
import { lt } from "../locales/pyramid/lt";
import { lv } from "../locales/pyramid/lv";
import { nl } from "../locales/pyramid/nl";
import { no } from "../locales/pyramid/no";
import { pl } from "../locales/pyramid/pl";
import { pt } from "../locales/pyramid/pt";
import { ro } from "../locales/pyramid/ro";
import { sk } from "../locales/pyramid/sk";
import { sv } from "../locales/pyramid/sv";
import { uk } from "../locales/pyramid/uk";
import type { PyramidMessages } from "../locales/pyramid/types";
import { translator, type Translate } from "../text/translate";

/**
 * The Daily Pyramid's texts in every language of the app, apart from the flat
 * `AppStrings` like Classic Domino's. The compiler keeps all 21 to the English keys.
 */
const pyramidMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, PyramidMessages>;

export type PyramidTexts = Translate<PyramidMessages>;

export function pyramidMessagesOf(locale: Locale): PyramidMessages {
  return pyramidMessages[locale];
}

export function pyramidTexts(locale: Locale): PyramidTexts {
  return translator<PyramidMessages>(locale, pyramidMessages[locale]);
}
