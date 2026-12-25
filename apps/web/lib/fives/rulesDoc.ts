import { CLASSIC_CONFIG, FIVES_CONFIG, SEATS } from "@domino-poker/core/classic";

import { classicRules, type ClassicRuleBlock, type ClassicRuleNumbers, type ClassicRuleSection } from "../classic/rulesDoc";
import { classicTexts } from "../classic/texts";
import type { Locale } from "../i18n";

import { fivesTexts } from "./texts";

/** All Fives' own numbers, and Classic's for what the rooms of both games share: the mark (A) and the pot. */
export const FIVES_NUMBERS: ClassicRuleNumbers = { ...CLASSIC_CONFIG, ...FIVES_CONFIG };

/** The sections of Classic Domino's rules that are true of All Fives word for word: its rooms are the same rooms. */
const SHARED: readonly string[] = ["rooms", "coins"];

const text = (value: string): ClassicRuleBlock => ({ kind: "text", text: value });

/**
 * All Fives' rules as a document, for the rules window and the public page. The numbers
 * come from the configuration; those of the examples, which the texts have typed, are
 * held against the core by a test.
 */
export function fivesRules(locale: Locale, numbers: ClassicRuleNumbers = FIVES_NUMBERS): ClassicRuleSection[] {
  const t = fivesTexts(locale);
  return [
    { id: "game", title: t("guideGameTitle"), blocks: [text(t("guideGame"))] },
    { id: "deal", title: t("guideDealTitle"), blocks: [text(t("guideDeal", { tiles: numbers.handSize * SEATS.length, hand: numbers.handSize }))] },
    { id: "start", title: t("guideStartTitle"), blocks: [text(t("guideStart"))] },
    { id: "turn", title: t("guideTurnTitle"), blocks: [text(t("guideTurn"))] },
    { id: "spinner", title: t("guideSpinnerTitle"), blocks: [text(t("guideSpinner"))] },
    { id: "ends", title: t("guideEndsTitle"), blocks: [text(t("guideEnds")), text(t("guideEndsExample"))] },
    { id: "round", title: t("guideRoundTitle"), blocks: [{ kind: "list", items: [t("guideRoundOut"), t("guideRoundBlocked")] }] },
    { id: "match", title: t("guideMatchTitle"), blocks: [text(t("guideMatchTarget", numbers.target)), text(t("guideMatchPlaces"))] },
    ...classicRules(classicTexts(locale), locale, numbers).filter(({ id }) => SHARED.includes(id))
  ];
}
