import type { Locale } from "../i18n";
import { be } from "../locales/teamNews/be";
import { cs } from "../locales/teamNews/cs";
import { da } from "../locales/teamNews/da";
import { de } from "../locales/teamNews/de";
import { en } from "../locales/teamNews/en";
import { es } from "../locales/teamNews/es";
import { et } from "../locales/teamNews/et";
import { fi } from "../locales/teamNews/fi";
import { fr } from "../locales/teamNews/fr";
import { hu } from "../locales/teamNews/hu";
import { it } from "../locales/teamNews/it";
import { lt } from "../locales/teamNews/lt";
import { lv } from "../locales/teamNews/lv";
import { nl } from "../locales/teamNews/nl";
import { no } from "../locales/teamNews/no";
import { pl } from "../locales/teamNews/pl";
import { pt } from "../locales/teamNews/pt";
import { ro } from "../locales/teamNews/ro";
import { sk } from "../locales/teamNews/sk";
import { sv } from "../locales/teamNews/sv";
import { uk } from "../locales/teamNews/uk";
import type { TeamNewsMessages } from "../locales/teamNews/types";
import { translator, type Translate } from "../text/translate";

/** What is told of a team where the Teams screens are not loaded: on the button in the lobby, in the notices over any screen and at the table. Small on purpose. */
const newsMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, TeamNewsMessages>;

export type TeamNewsTexts = Translate<TeamNewsMessages>;

export function teamNewsMessagesOf(locale: Locale): TeamNewsMessages {
  return newsMessages[locale];
}

export function teamNewsTexts(locale: Locale): TeamNewsTexts {
  return translator<TeamNewsMessages>(locale, newsMessages[locale]);
}
