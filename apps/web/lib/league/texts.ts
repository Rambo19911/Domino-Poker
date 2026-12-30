import type { Locale } from "../i18n";
import { be } from "../locales/league/be";
import { cs } from "../locales/league/cs";
import { da } from "../locales/league/da";
import { de } from "../locales/league/de";
import { en } from "../locales/league/en";
import { es } from "../locales/league/es";
import { et } from "../locales/league/et";
import { fi } from "../locales/league/fi";
import { fr } from "../locales/league/fr";
import { hu } from "../locales/league/hu";
import { it } from "../locales/league/it";
import { lt } from "../locales/league/lt";
import { lv } from "../locales/league/lv";
import { nl } from "../locales/league/nl";
import { no } from "../locales/league/no";
import { pl } from "../locales/league/pl";
import { pt } from "../locales/league/pt";
import { ro } from "../locales/league/ro";
import { sk } from "../locales/league/sk";
import { sv } from "../locales/league/sv";
import { uk } from "../locales/league/uk";
import type { LeagueMessages } from "../locales/league/types";
import { translator, type Translate } from "../text/translate";

/** What the weekly league says in the lobby, in its window, at its table and in its rules, in every language of the app. */
const leagueMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, LeagueMessages>;

export type LeagueTexts = Translate<LeagueMessages>;

export function leagueMessagesOf(locale: Locale): LeagueMessages {
  return leagueMessages[locale];
}

export function leagueTexts(locale: Locale): LeagueTexts {
  return translator<LeagueMessages>(locale, leagueMessages[locale]);
}
