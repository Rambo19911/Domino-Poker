import type { Locale } from "../i18n";
import { be } from "../locales/tree/be";
import { cs } from "../locales/tree/cs";
import { da } from "../locales/tree/da";
import { de } from "../locales/tree/de";
import { en } from "../locales/tree/en";
import { es } from "../locales/tree/es";
import { et } from "../locales/tree/et";
import { fi } from "../locales/tree/fi";
import { fr } from "../locales/tree/fr";
import { hu } from "../locales/tree/hu";
import { it } from "../locales/tree/it";
import { lt } from "../locales/tree/lt";
import { lv } from "../locales/tree/lv";
import { nl } from "../locales/tree/nl";
import { no } from "../locales/tree/no";
import { pl } from "../locales/tree/pl";
import { pt } from "../locales/tree/pt";
import { ro } from "../locales/tree/ro";
import { sk } from "../locales/tree/sk";
import { sv } from "../locales/tree/sv";
import { uk } from "../locales/tree/uk";
import type { TreeMessages } from "../locales/tree/types";
import { translator, type Translate } from "../text/translate";

/**
 * The Domino Tree's texts in every language of the app, apart from the flat
 * `AppStrings` like Classic Domino's. The compiler keeps all 21 to the English keys.
 */
const treeMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, TreeMessages>;

export type TreeTexts = Translate<TreeMessages>;

export function treeMessagesOf(locale: Locale): TreeMessages {
  return treeMessages[locale];
}

export function treeTexts(locale: Locale): TreeTexts {
  return translator<TreeMessages>(locale, treeMessages[locale]);
}
