"use client";

import type { ReactNode } from "react";

import { TitledDialog } from "./TitledDialog";
import type { AppStrings } from "../lib/i18n";
import { getSpRulesSections } from "../lib/rulesContent";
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
      <div className="rulesContent">{children}</div>
    </TitledDialog>
  );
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
    </RulesFrame>
  );
}

export function HelpIcon() {
  return (
    <span className="helpAssetIcon" aria-hidden="true">
      <img
        className="helpAssetIconFrame static"
        src="/assets/icons/circle-question_solid.svg"
        alt=""
      />
      <img
        className="helpAssetIconFrame animated"
        src="/assets/icons/circle-question_solid_flip.svg"
        alt=""
      />
    </span>
  );
}
