import type { Locale } from "../i18n";
import { en } from "../locales/shop/en";
import { lv } from "../locales/shop/lv";
import { et } from "../locales/shop/et";
import { lt } from "../locales/shop/lt";
import { pl } from "../locales/shop/pl";
import { de } from "../locales/shop/de";
import { fr } from "../locales/shop/fr";
import { es } from "../locales/shop/es";
import { sv } from "../locales/shop/sv";
import { no } from "../locales/shop/no";
import { fi } from "../locales/shop/fi";
import { da } from "../locales/shop/da";
import { it } from "../locales/shop/it";
import { nl } from "../locales/shop/nl";
import { cs } from "../locales/shop/cs";
import { uk } from "../locales/shop/uk";
import { ro } from "../locales/shop/ro";
import { pt } from "../locales/shop/pt";
import { sk } from "../locales/shop/sk";
import { hu } from "../locales/shop/hu";
import { be } from "../locales/shop/be";
import type { ShopMessages } from "../locales/shop/types";
import { translator, type Translate } from "../text/translate";

/** The texts of the store's window in every language of the app; the compiler keeps all 21 to the English keys. */
const shopMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, ShopMessages>;

export type ShopTexts = Translate<ShopMessages>;

export function shopMessagesOf(locale: Locale): ShopMessages {
  return shopMessages[locale];
}

export function shopTexts(locale: Locale): ShopTexts {
  return translator<ShopMessages>(locale, shopMessages[locale]);
}
