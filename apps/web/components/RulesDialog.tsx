"use client";

import type { ReactNode } from "react";

import { TitledDialog } from "./TitledDialog";
import { ReliefIcon } from "./ui/ReliefIcon";
import type { ClassicRuleSection } from "../lib/classic/rulesDoc";
import type { AppStrings } from "../lib/i18n";
import { getSpRulesSections } from "../lib/rulesContent";
import { lightningTexts } from "../lib/store/texts";
import type { AudioSettings } from "../lib/useAudioSettings";

/** A rules dialog's frame: its title, its way out, and the scrolling room for a game's rules. */
export function RulesFrame({
  audio,
  labels,
  title,
  description,
  className,
  onClose,
  children
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly title: string;
  readonly description?: string;
  /** A game's own mark on the frame, for what only its rules need of the style sheet. */
  readonly className?: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  return (
    <TitledDialog
      audio={audio}
      labels={labels}
      titleId="rules-title"
      icon={<HelpIcon />}
      title={title}
      description={description}
      className={className === undefined ? "rulesDialog" : `rulesDialog ${className}`}
      onClose={onClose}
    >
      <RulesContent titleId="rules-title">{children}</RulesContent>
    </TitledDialog>
  );
}

/** The scrolling room of a window with rules, whose title is `titleId`. A stop for the keyboard: its arrows move the text then. */
export const RulesContent = ({ titleId, children }: { readonly titleId: string; readonly children: ReactNode }) => (
  <div className="rulesContent" role="group" aria-labelledby={titleId} tabIndex={0}>
    {children}
  </div>
);

/** The rules of a game that has them as a document. */
export function RuleSections({ sections }: { readonly sections: readonly ClassicRuleSection[] }) {
  return sections.map(({ id, title, blocks }) => (
    <section className="rulesSection" key={id}>
      <h3>{title}</h3>
      {blocks.map((block, nth) =>
        block.kind === "text" ? (
          <p key={nth}>{block.text}</p>
        ) : (
          <ul key={nth}>
            {block.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )
      )}
    </section>
  ));
}

export function RulesDialog({
  audio,
  labels,
  onClose
}: {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly onClose: () => void;
}) {
  return (
    <RulesFrame audio={audio} labels={labels} title={labels.rules} description={labels.rulesDescription} onClose={onClose}>
      {getSpRulesSections(labels).map((section) => (
        <section className="rulesSection" key={section.title}>
          <h3>{section.title}</h3>
          {section.body.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </section>
      ))}
      <LightningRule labels={labels} />
    </RulesFrame>
  );
}

/** The one rule that only a player who owns something brings to the table: everyone at it is told. */
export function LightningRule({ labels }: { readonly labels: AppStrings }) {
  const { lightning, rule } = lightningTexts(labels.localeCode);
  return (
    <section className="rulesSection">
      <h3>{lightning}</h3>
      <p>{rule}</p>
    </section>
  );
}

export function HelpIcon() {
  return <ReliefIcon name="help" />;
}
