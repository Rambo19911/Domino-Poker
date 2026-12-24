import type { Locale } from "../i18n";
import { be } from "../locales/daily/be";
import { cs } from "../locales/daily/cs";
import { da } from "../locales/daily/da";
import { de } from "../locales/daily/de";
import { en } from "../locales/daily/en";
import { es } from "../locales/daily/es";
import { et } from "../locales/daily/et";
import { fi } from "../locales/daily/fi";
import { fr } from "../locales/daily/fr";
import { hu } from "../locales/daily/hu";
import { it } from "../locales/daily/it";
import { lt } from "../locales/daily/lt";
import { lv } from "../locales/daily/lv";
import { nl } from "../locales/daily/nl";
import { no } from "../locales/daily/no";
import { pl } from "../locales/daily/pl";
import { pt } from "../locales/daily/pt";
import { ro } from "../locales/daily/ro";
import { sk } from "../locales/daily/sk";
import { sv } from "../locales/daily/sv";
import { uk } from "../locales/daily/uk";
import type { DailyMessages } from "../locales/daily/types";
import { translator, type Translate } from "../text/translate";

/**
 * The texts of the window "Daily Rewards" and its wheel in every language of the app, apart from the flat
 * `AppStrings` like Classic Domino's. The compiler keeps all 21 to the English keys.
 */
const dailyMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, DailyMessages>;

export type DailyTexts = Translate<DailyMessages>;

export function dailyMessagesOf(locale: Locale): DailyMessages {
  return dailyMessages[locale];
}

export function dailyTexts(locale: Locale): DailyTexts {
  return translator<DailyMessages>(locale, dailyMessages[locale]);
}
