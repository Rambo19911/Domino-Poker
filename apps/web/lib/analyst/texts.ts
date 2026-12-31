import type { Locale } from "../i18n";
import { be } from "../locales/analyst/be";
import { cs } from "../locales/analyst/cs";
import { da } from "../locales/analyst/da";
import { de } from "../locales/analyst/de";
import { en } from "../locales/analyst/en";
import { es } from "../locales/analyst/es";
import { et } from "../locales/analyst/et";
import { fi } from "../locales/analyst/fi";
import { fr } from "../locales/analyst/fr";
import { hu } from "../locales/analyst/hu";
import { it } from "../locales/analyst/it";
import { lt } from "../locales/analyst/lt";
import { lv } from "../locales/analyst/lv";
import { nl } from "../locales/analyst/nl";
import { no } from "../locales/analyst/no";
import { pl } from "../locales/analyst/pl";
import { pt } from "../locales/analyst/pt";
import { ro } from "../locales/analyst/ro";
import { sk } from "../locales/analyst/sk";
import { sv } from "../locales/analyst/sv";
import { uk } from "../locales/analyst/uk";
import type { AnalystMessages } from "../locales/analyst/types";
import { translator, type Translate } from "../text/translate";

/** What the ranking of the Analyst and the puzzles of the day say, in every language of the app. */
const analystMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, AnalystMessages>;

export type AnalystTexts = Translate<AnalystMessages>;

export function analystMessagesOf(locale: Locale): AnalystMessages {
  return analystMessages[locale];
}

export function analystTexts(locale: Locale): AnalystTexts {
  return translator<AnalystMessages>(locale, analystMessages[locale]);
}
