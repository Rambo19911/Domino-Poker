import type { Locale } from "../i18n";
import { be } from "../locales/cupPage/be";
import { cs } from "../locales/cupPage/cs";
import { da } from "../locales/cupPage/da";
import { de } from "../locales/cupPage/de";
import { en } from "../locales/cupPage/en";
import { es } from "../locales/cupPage/es";
import { et } from "../locales/cupPage/et";
import { fi } from "../locales/cupPage/fi";
import { fr } from "../locales/cupPage/fr";
import { hu } from "../locales/cupPage/hu";
import { it } from "../locales/cupPage/it";
import { lt } from "../locales/cupPage/lt";
import { lv } from "../locales/cupPage/lv";
import { nl } from "../locales/cupPage/nl";
import { no } from "../locales/cupPage/no";
import { pl } from "../locales/cupPage/pl";
import { pt } from "../locales/cupPage/pt";
import { ro } from "../locales/cupPage/ro";
import { sk } from "../locales/cupPage/sk";
import { sv } from "../locales/cupPage/sv";
import { uk } from "../locales/cupPage/uk";
import type { CupPageMessages } from "../locales/cupPage/types";
import { translator, type Translate } from "../text/translate";

/**
 * The public cup page's own texts in every language of the game, apart from
 * the cup's texts (`texts.ts`): the page is read on the server only, so these
 * never reach the game's bundle. The compiler keeps all 21 to the English keys.
 */
const cupPageMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, CupPageMessages>;

export type CupPageTexts = Translate<CupPageMessages>;

export function cupPageMessagesOf(locale: Locale): CupPageMessages {
  return cupPageMessages[locale];
}

export function cupPageTexts(locale: Locale): CupPageTexts {
  return translator<CupPageMessages>(locale, cupPageMessages[locale]);
}
