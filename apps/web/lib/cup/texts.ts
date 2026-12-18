import type { Locale } from "../i18n";
import { en } from "../locales/cup/en";
import { lv } from "../locales/cup/lv";
import { et } from "../locales/cup/et";
import { lt } from "../locales/cup/lt";
import { pl } from "../locales/cup/pl";
import { de } from "../locales/cup/de";
import { fr } from "../locales/cup/fr";
import { es } from "../locales/cup/es";
import { sv } from "../locales/cup/sv";
import { no } from "../locales/cup/no";
import { fi } from "../locales/cup/fi";
import { da } from "../locales/cup/da";
import { it } from "../locales/cup/it";
import { nl } from "../locales/cup/nl";
import { cs } from "../locales/cup/cs";
import { uk } from "../locales/cup/uk";
import { ro } from "../locales/cup/ro";
import { pt } from "../locales/cup/pt";
import { sk } from "../locales/cup/sk";
import { hu } from "../locales/cup/hu";
import { be } from "../locales/cup/be";
import type { CupMessages } from "../locales/cup/types";
import { translator, type Translate } from "../text/translate";

/**
 * The cup's texts in every language of the app. They live apart from the flat
 * `AppStrings` because some of them are plural forms; the compiler still keeps
 * all 21 languages to the English keys.
 */
const cupMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, CupMessages>;

export type CupTexts = Translate<CupMessages>;

export function cupMessagesOf(locale: Locale): CupMessages {
  return cupMessages[locale];
}

export function cupTexts(locale: Locale): CupTexts {
  return translator<CupMessages>(locale, cupMessages[locale]);
}
