import type { Locale } from "../i18n";
import { be } from "../locales/fives/be";
import { cs } from "../locales/fives/cs";
import { da } from "../locales/fives/da";
import { de } from "../locales/fives/de";
import { en } from "../locales/fives/en";
import { es } from "../locales/fives/es";
import { et } from "../locales/fives/et";
import { fi } from "../locales/fives/fi";
import { fr } from "../locales/fives/fr";
import { hu } from "../locales/fives/hu";
import { it } from "../locales/fives/it";
import { lt } from "../locales/fives/lt";
import { lv } from "../locales/fives/lv";
import { nl } from "../locales/fives/nl";
import { no } from "../locales/fives/no";
import { pl } from "../locales/fives/pl";
import { pt } from "../locales/fives/pt";
import { ro } from "../locales/fives/ro";
import { sk } from "../locales/fives/sk";
import { sv } from "../locales/fives/sv";
import { uk } from "../locales/fives/uk";
import type { FivesMessages } from "../locales/fives/types";
import { translator, type Translate } from "../text/translate";

/**
 * All Fives' texts in every language of the app, apart from the flat
 * `AppStrings` like Classic Domino's. The compiler keeps all 21 to the English keys.
 */
const fivesMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, FivesMessages>;

export type FivesTexts = Translate<FivesMessages>;

export function fivesMessagesOf(locale: Locale): FivesMessages {
  return fivesMessages[locale];
}

export function fivesTexts(locale: Locale): FivesTexts {
  return translator<FivesMessages>(locale, fivesMessages[locale]);
}
