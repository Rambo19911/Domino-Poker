import type { Locale } from "../i18n";
import { be } from "../locales/letters/be";
import { cs } from "../locales/letters/cs";
import { da } from "../locales/letters/da";
import { de } from "../locales/letters/de";
import { en } from "../locales/letters/en";
import { es } from "../locales/letters/es";
import { et } from "../locales/letters/et";
import { fi } from "../locales/letters/fi";
import { fr } from "../locales/letters/fr";
import { hu } from "../locales/letters/hu";
import { it } from "../locales/letters/it";
import { lt } from "../locales/letters/lt";
import { lv } from "../locales/letters/lv";
import { nl } from "../locales/letters/nl";
import { no } from "../locales/letters/no";
import { pl } from "../locales/letters/pl";
import { pt } from "../locales/letters/pt";
import { ro } from "../locales/letters/ro";
import { sk } from "../locales/letters/sk";
import { sv } from "../locales/letters/sv";
import { uk } from "../locales/letters/uk";
import type { LettersMessages } from "../locales/letters/types";
import { translator, type Translate } from "../text/translate";

/** What the private letters between two players say, in their tab, on a player's card and in the rules, in every language of the app. The compiler keeps all 21 to the English keys. */
const letterMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, LettersMessages>;

export type LetterTexts = Translate<LettersMessages>;

export function letterMessagesOf(locale: Locale): LettersMessages {
  return letterMessages[locale];
}

export function letterTexts(locale: Locale): LetterTexts {
  return translator<LettersMessages>(locale, letterMessages[locale]);
}
