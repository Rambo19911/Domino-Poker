"use client";

import type { Rules } from "@domino-poker/core/classic";

import { classicRules, type ClassicRuleBlock, type ClassicRuleSection } from "../../lib/classic/rulesDoc";
import { classicTexts } from "../../lib/classic/texts";
import { fivesRules } from "../../lib/fives/rulesDoc";
import { fivesTexts } from "../../lib/fives/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { LightningRule, RulesFrame } from "../RulesDialog";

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
      {sections.map((section) => (
        <section className="rulesSection" key={section.id}>
          <h3>{section.title}</h3>
          {section.blocks.map((block, index) => (
            <RuleBlock key={index} block={block} />
          ))}
        </section>
      ))}
      <LightningRule labels={labels} />
    </RulesFrame>
  );
}

function RuleBlock({ block }: { readonly block: ClassicRuleBlock }) {
  if (block.kind === "text") return <p>{block.text}</p>;
  return (
    <ul>
      {block.items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
