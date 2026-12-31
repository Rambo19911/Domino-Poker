import type { Locale } from "../i18n";
import { be } from "../locales/leaguePage/be";
import { cs } from "../locales/leaguePage/cs";
import { da } from "../locales/leaguePage/da";
import { de } from "../locales/leaguePage/de";
import { en } from "../locales/leaguePage/en";
import { es } from "../locales/leaguePage/es";
import { et } from "../locales/leaguePage/et";
import { fi } from "../locales/leaguePage/fi";
import { fr } from "../locales/leaguePage/fr";
import { hu } from "../locales/leaguePage/hu";
import { it } from "../locales/leaguePage/it";
import { lt } from "../locales/leaguePage/lt";
import { lv } from "../locales/leaguePage/lv";
import { nl } from "../locales/leaguePage/nl";
import { no } from "../locales/leaguePage/no";
import { pl } from "../locales/leaguePage/pl";
import { pt } from "../locales/leaguePage/pt";
import { ro } from "../locales/leaguePage/ro";
import { sk } from "../locales/leaguePage/sk";
import { sv } from "../locales/leaguePage/sv";
import { uk } from "../locales/leaguePage/uk";
import type { LeaguePageMessages } from "../locales/leaguePage/types";
import { translator, type Translate } from "../text/translate";

/**
 * The own texts of the public page about the weekly league in every language of the game, apart from
 * the game's texts (`texts.ts`): the page is read on the server only, so these
 * never reach the game's bundle. The compiler keeps all 21 to the English keys.
 */
const leaguePageMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, LeaguePageMessages>;

export type LeaguePageTexts = Translate<LeaguePageMessages>;

export function leaguePageMessagesOf(locale: Locale): LeaguePageMessages {
  return leaguePageMessages[locale];
}

export function leaguePageTexts(locale: Locale): LeaguePageTexts {
  return translator<LeaguePageMessages>(locale, leaguePageMessages[locale]);
}
