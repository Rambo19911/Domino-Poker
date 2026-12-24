import { CLASSIC_CONFIG, type Rules } from "@domino-poker/core/classic";

import { fivesMessagesOf } from "../../fives/texts";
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
import type { TutorialHint } from "./hints";

/**
 * The first game's hints in every language of the app, apart from the game's
 * texts (`../texts.ts`): only the tutorial's own component reads them, and that
 * is loaded for a first match alone, so they never reach the game's bundle.
 * The compiler keeps all 21 to the English keys.
 */
const tutorialMessages = { en, lv, et, lt, pl, de, fr, es, sv, no, fi, da, it, nl, cs, uk, ro, pt, sk, hu, be } as const satisfies Record<Locale, TutorialMessages>;

/** A text for every hint of either game, and one for the way out. */
type HintMessages = Readonly<Record<TutorialHint | "skip", string>>;

export type TutorialTexts = Translate<HintMessages>;

export function tutorialMessagesOf(locale: Locale): TutorialMessages {
  return tutorialMessages[locale];
}

export function tutorialTexts(locale: Locale, rules: Rules = "classic"): TutorialTexts {
  return translator<HintMessages>(locale, hintMessagesOf(locale, rules));
}

/** All Fives has its own words, among the game's texts, for what it alone has and for what is not as in Classic. */
function hintMessagesOf(locale: Locale, rules: Rules): HintMessages {
  const classic = tutorialMessages[locale];
  const fives = fivesMessagesOf(locale);
  const messages = { ...classic, points: fives.hintPoints, ends: fives.hintEnds, spinner: fives.hintSpinner };
  return rules === "classic" ? messages : { ...messages, chooseEnd: fives.hintChooseEnd, roundWon: fives.hintRoundWon };
}

/** A hint's words at this table: the turn's time is the configuration's, the points to play to are the match's. `points`: what a tile of the hand can score, in All Fives. */
export function hintWords(hint: TutorialHint, t: TutorialTexts, table: { readonly target: number; readonly points?: number }): string {
  return t(hint, { seconds: CLASSIC_CONFIG.turnMs / 1000, ...table });
}
