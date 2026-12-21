import { CLASSIC_CONFIG } from "@domino-poker/core/classic";

import type { Locale } from "../../i18n";
import { be } from "../../locales/classicTutorial/be";
import { cs } from "../../locales/classicTutorial/cs";
import { da } from "../../locales/classicTutorial/da";
import { de } from "../../locales/classicTutorial/de";
import { en } from "../../locales/classicTutorial/en";
import { es } from "../../locales/classicTutorial/es";
import { et } from "../../locales/classicTutorial/et";
import { fi } from "../../locales/classicTutorial/fi";
import { fr } from "../../locales/classicTutorial/fr";
import { hu } from "../../locales/classicTutorial/hu";
import { it } from "../../locales/classicTutorial/it";
import { lt } from "../../locales/classicTutorial/lt";
import { lv } from "../../locales/classicTutorial/lv";
import { nl } from "../../locales/classicTutorial/nl";
import { no } from "../../locales/classicTutorial/no";
import { pl } from "../../locales/classicTutorial/pl";
import { pt } from "../../locales/classicTutorial/pt";
import { ro } from "../../locales/classicTutorial/ro";
import { sk } from "../../locales/classicTutorial/sk";
import { sv } from "../../locales/classicTutorial/sv";
import { uk } from "../../locales/classicTutorial/uk";
import type { TutorialMessages } from "../../locales/classicTutorial/types";
import { translator, type Translate } from "../../text/translate";
import type { HintId } from "./hints";

/**
 * The first game's hints in every language of the app, apart from the game's
 * texts (`../texts.ts`): only the tutorial's own component reads them, and that
 * is loaded for a first match alone, so they never reach the game's bundle.
 * The compiler keeps all 21 to the English keys.
 */
const tutorialMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, TutorialMessages>;

export type TutorialTexts = Translate<TutorialMessages>;

export function tutorialMessagesOf(locale: Locale): TutorialMessages {
  return tutorialMessages[locale];
}

export function tutorialTexts(locale: Locale): TutorialTexts {
  return translator<TutorialMessages>(locale, tutorialMessages[locale]);
}

/** A hint's words at this table: the turn's time is the configuration's, the points to play to are the match's. */
export function hintWords(hint: HintId, t: TutorialTexts, table: { readonly target: number }): string {
  return t(hint, { seconds: CLASSIC_CONFIG.turnMs / 1000, target: table.target });
}
