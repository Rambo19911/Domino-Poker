import type { Locale } from "../i18n";
import { be } from "../locales/classic/be";
import { cs } from "../locales/classic/cs";
import { da } from "../locales/classic/da";
import { de } from "../locales/classic/de";
import { en } from "../locales/classic/en";
import { es } from "../locales/classic/es";
import { et } from "../locales/classic/et";
import { fi } from "../locales/classic/fi";
import { fr } from "../locales/classic/fr";
import { hu } from "../locales/classic/hu";
import { it } from "../locales/classic/it";
import { lt } from "../locales/classic/lt";
import { lv } from "../locales/classic/lv";
import { nl } from "../locales/classic/nl";
import { no } from "../locales/classic/no";
import { pl } from "../locales/classic/pl";
import { pt } from "../locales/classic/pt";
import { ro } from "../locales/classic/ro";
import { sk } from "../locales/classic/sk";
import { sv } from "../locales/classic/sv";
import { uk } from "../locales/classic/uk";
import type { ClassicMessages } from "../locales/classic/types";
import { intlLocale, translator, type Translate } from "../text/translate";

/**
 * Classic Domino's texts in every language of the app, apart from the flat
 * `AppStrings` like the cup's. The compiler keeps all 21 to the English keys.
 */
const classicMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, ClassicMessages>;

export type ClassicTexts = Translate<ClassicMessages>;

export function classicMessagesOf(locale: Locale): ClassicMessages {
  return classicMessages[locale];
}

export function classicTexts(locale: Locale): ClassicTexts {
  return translator<ClassicMessages>(locale, classicMessages[locale]);
}

/** Names joined as the language joins a list: "AI 1 and AI 3". */
export function joinNames(locale: Locale, names: readonly string[]): string {
  return new Intl.ListFormat(intlLocale(locale), { style: "long", type: "conjunction" }).format(names);
}
