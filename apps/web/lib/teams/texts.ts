import type { Locale } from "../i18n";
import { be } from "../locales/teams/be";
import { cs } from "../locales/teams/cs";
import { da } from "../locales/teams/da";
import { de } from "../locales/teams/de";
import { en } from "../locales/teams/en";
import { es } from "../locales/teams/es";
import { et } from "../locales/teams/et";
import { fi } from "../locales/teams/fi";
import { fr } from "../locales/teams/fr";
import { hu } from "../locales/teams/hu";
import { it } from "../locales/teams/it";
import { lt } from "../locales/teams/lt";
import { lv } from "../locales/teams/lv";
import { nl } from "../locales/teams/nl";
import { no } from "../locales/teams/no";
import { pl } from "../locales/teams/pl";
import { pt } from "../locales/teams/pt";
import { ro } from "../locales/teams/ro";
import { sk } from "../locales/teams/sk";
import { sv } from "../locales/teams/sv";
import { uk } from "../locales/teams/uk";
import type { TeamsMessages } from "../locales/teams/types";
import { translator, type Translate } from "../text/translate";

/** What the Teams screens, their windows and their rules say, in every language of the app. They come with the layer; what the lobby and the tables need is in `newsTexts.ts`. */
const teamMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, TeamsMessages>;

export type TeamTexts = Translate<TeamsMessages>;

export function teamMessagesOf(locale: Locale): TeamsMessages {
  return teamMessages[locale];
}

export function teamTexts(locale: Locale): TeamTexts {
  return translator<TeamsMessages>(locale, teamMessages[locale]);
}
