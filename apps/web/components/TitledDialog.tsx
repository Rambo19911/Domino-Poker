"use client";

import type { ReactNode } from "react";

import type { AppStrings } from "../lib/i18n";
import type { AudioSettings } from "../lib/useAudioSettings";
import { Dialog } from "./Dialog";
import { CloseIcon } from "./ui/CloseIcon";
import { IconButton } from "./ui/IconButton";

/**
 * A dialog with a head: an icon and a title, a line under them, and the way
 * out in the corner. What it is about goes under the head.
 */
export function TitledDialog({
  audio,
  labels,
  titleId,
  icon,
  title,
  description,
  className,
  onClose,
  children
}: {
  readonly audio: Pick<AudioSettings, "play">;
  readonly labels: AppStrings;
  readonly titleId: string;
  readonly icon: ReactNode;
  readonly title: string;
  readonly description?: string | undefined;
  readonly className: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const handleClose = () => {
    audio.play("uiClick");
    onClose();
  };

  return (
    <Dialog ariaLabelledBy={titleId} className={`alertDialog ${className}`} onEscape={handleClose} resetScrollOnMount>
      <div className="settingsHeader">
        <div>
          <h2 id={titleId}>
            {icon} {title}
          </h2>
          {description === undefined ? null : <p>{description}</p>}
        </div>
        <IconButton className="settingsCloseButton" label={labels.close} onClick={handleClose}>
          <CloseIcon />
        </IconButton>
      </div>
      {children}
    </Dialog>
  );
}
