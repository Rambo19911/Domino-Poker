import type { Locale } from "../i18n";
import { be } from "../locales/parcels/be";
import { cs } from "../locales/parcels/cs";
import { da } from "../locales/parcels/da";
import { de } from "../locales/parcels/de";
import { en } from "../locales/parcels/en";
import { es } from "../locales/parcels/es";
import { et } from "../locales/parcels/et";
import { fi } from "../locales/parcels/fi";
import { fr } from "../locales/parcels/fr";
import { hu } from "../locales/parcels/hu";
import { it } from "../locales/parcels/it";
import { lt } from "../locales/parcels/lt";
import { lv } from "../locales/parcels/lv";
import { nl } from "../locales/parcels/nl";
import { no } from "../locales/parcels/no";
import { pl } from "../locales/parcels/pl";
import { pt } from "../locales/parcels/pt";
import { ro } from "../locales/parcels/ro";
import { sk } from "../locales/parcels/sk";
import { sv } from "../locales/parcels/sv";
import { uk } from "../locales/parcels/uk";
import type { ParcelsMessages } from "../locales/parcels/types";
import { translator, type Translate } from "../text/translate";

/** What the rewards that wait say, in every language of the app. The compiler keeps all 21 to the English keys. */
const parcelMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, ParcelsMessages>;

export type ParcelTexts = Translate<ParcelsMessages>;

export function parcelMessagesOf(locale: Locale): ParcelsMessages {
  return parcelMessages[locale];
}

export function parcelTexts(locale: Locale): ParcelTexts {
  return translator<ParcelsMessages>(locale, parcelMessages[locale]);
}
