"use client";

import type { Rules } from "@domino-poker/core/classic";

import { classicRules, type ClassicRuleSection } from "../../lib/classic/rulesDoc";
import { classicTexts } from "../../lib/classic/texts";
import { fivesRules } from "../../lib/fives/rulesDoc";
import { fivesTexts } from "../../lib/fives/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { LightningRule, RulesFrame, RuleSections } from "../RulesDialog";

/** Each game's rules, under their title. */
const RULES_OF: Readonly<Record<Rules, (locale: Locale) => { readonly title: string; readonly sections: readonly ClassicRuleSection[] }>> = {
  classic: (locale) => {
    const t = classicTexts(locale);
    return { title: t("guideTitle"), sections: classicRules(t, locale) };
  },
  fives: (locale) => ({ title: fivesTexts(locale)("guideTitle"), sections: fivesRules(locale) })
};

/** The rules of Classic Domino or of All Fives, in the frame every game's rules are read in. */
export function ClassicRulesDialog({
  audio,
  labels,
  locale,
  rules = "classic",
  onClose
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly rules?: Rules;
  readonly onClose: () => void;
}) {
  const { title, sections } = RULES_OF[rules](locale);
  return (
    <RulesFrame audio={audio} labels={labels} title={title} className="classicDialog" onClose={onClose}>
      <RuleSections sections={sections} />
      <LightningRule labels={labels} />
    </RulesFrame>
  );
}
