import type { Locale } from "../i18n";
import { be } from "../locales/friends/be";
import { cs } from "../locales/friends/cs";
import { da } from "../locales/friends/da";
import { de } from "../locales/friends/de";
import { en } from "../locales/friends/en";
import { es } from "../locales/friends/es";
import { et } from "../locales/friends/et";
import { fi } from "../locales/friends/fi";
import { fr } from "../locales/friends/fr";
import { hu } from "../locales/friends/hu";
import { it } from "../locales/friends/it";
import { lt } from "../locales/friends/lt";
import { lv } from "../locales/friends/lv";
import { nl } from "../locales/friends/nl";
import { no } from "../locales/friends/no";
import { pl } from "../locales/friends/pl";
import { pt } from "../locales/friends/pt";
import { ro } from "../locales/friends/ro";
import { sk } from "../locales/friends/sk";
import { sv } from "../locales/friends/sv";
import { uk } from "../locales/friends/uk";
import type { FriendsMessages } from "../locales/friends/types";
import { translator, type Translate } from "../text/translate";

/** What friends, their window and the links between players say, in every language of the app. The compiler keeps all 21 to the English keys. */
const friendMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, FriendsMessages>;

export type FriendTexts = Translate<FriendsMessages>;

export function friendMessagesOf(locale: Locale): FriendsMessages {
  return friendMessages[locale];
}

export function friendTexts(locale: Locale): FriendTexts {
  return translator<FriendsMessages>(locale, friendMessages[locale]);
}
