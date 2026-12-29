import type { Locale } from "../i18n";
import { be } from "../locales/teamsPage/be";
import { cs } from "../locales/teamsPage/cs";
import { da } from "../locales/teamsPage/da";
import { de } from "../locales/teamsPage/de";
import { en } from "../locales/teamsPage/en";
import { es } from "../locales/teamsPage/es";
import { et } from "../locales/teamsPage/et";
import { fi } from "../locales/teamsPage/fi";
import { fr } from "../locales/teamsPage/fr";
import { hu } from "../locales/teamsPage/hu";
import { it } from "../locales/teamsPage/it";
import { lt } from "../locales/teamsPage/lt";
import { lv } from "../locales/teamsPage/lv";
import { nl } from "../locales/teamsPage/nl";
import { no } from "../locales/teamsPage/no";
import { pl } from "../locales/teamsPage/pl";
import { pt } from "../locales/teamsPage/pt";
import { ro } from "../locales/teamsPage/ro";
import { sk } from "../locales/teamsPage/sk";
import { sv } from "../locales/teamsPage/sv";
import { uk } from "../locales/teamsPage/uk";
import type { TeamsPageMessages } from "../locales/teamsPage/types";
import { translator, type Translate } from "../text/translate";

/**
 * The own texts of the public page about Teams in every language of the game, apart from
 * the game's texts (`texts.ts`): the page is read on the server only, so these
 * never reach the game's bundle. The compiler keeps all 21 to the English keys.
 */
const teamsPageMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, TeamsPageMessages>;

export type TeamsPageTexts = Translate<TeamsPageMessages>;

export function teamsPageMessagesOf(locale: Locale): TeamsPageMessages {
  return teamsPageMessages[locale];
}

export function teamsPageTexts(locale: Locale): TeamsPageTexts {
  return translator<TeamsPageMessages>(locale, teamsPageMessages[locale]);
}
