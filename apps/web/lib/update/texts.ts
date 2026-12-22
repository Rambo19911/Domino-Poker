import type { Locale } from "../i18n";
import { en } from "../locales/update/en";
import { lv } from "../locales/update/lv";
import { et } from "../locales/update/et";
import { lt } from "../locales/update/lt";
import { pl } from "../locales/update/pl";
import { de } from "../locales/update/de";
import { fr } from "../locales/update/fr";
import { es } from "../locales/update/es";
import { sv } from "../locales/update/sv";
import { no } from "../locales/update/no";
import { fi } from "../locales/update/fi";
import { da } from "../locales/update/da";
import { it } from "../locales/update/it";
import { nl } from "../locales/update/nl";
import { cs } from "../locales/update/cs";
import { uk } from "../locales/update/uk";
import { ro } from "../locales/update/ro";
import { pt } from "../locales/update/pt";
import { sk } from "../locales/update/sk";
import { hu } from "../locales/update/hu";
import { be } from "../locales/update/be";
import type { UpdateMessages } from "../locales/update/types";
import { translator, type Translate } from "../text/translate";

/** What the client says about an update, in every language of the app; the compiler keeps all 21 to the English keys. */
const updateMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, UpdateMessages>;

export type UpdateTexts = Translate<UpdateMessages>;

export function updateMessagesOf(locale: Locale): UpdateMessages {
  return updateMessages[locale];
}

export function updateTexts(locale: Locale): UpdateTexts {
  return translator<UpdateMessages>(locale, updateMessages[locale]);
}
