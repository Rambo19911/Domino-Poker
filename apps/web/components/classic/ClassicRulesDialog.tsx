"use client";

import { classicRules, type ClassicRuleBlock } from "../../lib/classic/rulesDoc";
import { classicTexts } from "../../lib/classic/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { LightningRule, RulesFrame } from "../RulesDialog";

/**
 * Classic Domino's rules, in the frame every game's rules are read in. The
 * words come from `classicRules`, the numbers in them from the configuration.
 */
export function ClassicRulesDialog({
  audio,
  labels,
  locale,
  onClose
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly onClose: () => void;
}) {
  const t = classicTexts(locale);
  return (
    <RulesFrame audio={audio} labels={labels} title={t("guideTitle")} className="classicDialog" onClose={onClose}>
      {classicRules(t, locale).map((section) => (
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
