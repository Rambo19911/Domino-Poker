"use client";

import type { ReactNode } from "react";

import { Dialog } from "./Dialog";
import { CloseIcon } from "./ui/CloseIcon";
import { IconButton } from "./ui/IconButton";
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
  const handleClose = () => {
    audio.play("uiClick");
    onClose();
  };

  return (
    <Dialog
      ariaLabelledBy="rules-title"
      className={className === undefined ? "alertDialog rulesDialog" : `alertDialog rulesDialog ${className}`}
      onEscape={handleClose}
      resetScrollOnMount
    >
        <div className="settingsHeader">
          <div>
            <h2 id="rules-title"><HelpIcon /> {title}</h2>
            {description === undefined ? null : <p>{description}</p>}
          </div>
          <IconButton
            className="settingsCloseButton"
            label={labels.close}
            onClick={handleClose}
          >
            <CloseIcon />
          </IconButton>
        </div>

        <div className="rulesContent">{children}</div>
    </Dialog>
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
