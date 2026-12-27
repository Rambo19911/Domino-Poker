"use client";

import { useEffect, useRef, useState, type FocusEvent } from "react";

import type { AppStrings } from "../../lib/i18n";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { AudioControls } from "../AudioControls";
import { ExitIcon } from "../GameDialogs";
import { HelpIcon } from "../RulesDialog";
import { IconButton } from "./IconButton";
import { ReliefIcon } from "./ReliefIcon";

interface Sound {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
}

interface WayOut {
  /** What leaving is at this table: "Exit", "Close room". */
  readonly exitLabel?: string | undefined;
  readonly onExit: () => void;
}

/**
 * The buttons in the upper right corner of a table on a computer: the sound, the rules, the way out, the same
 * three in the same order at every game. A phone's table has a way out of its own, and no more.
 */
export function TableControls({ audio, labels, onRules, exitLabel = labels.exit, onExit }: Sound & WayOut & { readonly onRules: () => void }) {
  return (
    <div className="safeControls">
      <SoundMenu audio={audio} labels={labels} />
      <IconButton className="gameHelpButton" label={labels.rules} title={labels.rules} onClick={onRules}>
        <HelpIcon />
      </IconButton>
      <ExitButton label={exitLabel} onExit={onExit} />
    </div>
  );
}

/** The way out alone, for a table that draws the rest of its corner itself. */
export function ExitButton({ label, onExit }: { readonly label: string; readonly onExit: () => void }) {
  return (
    <IconButton className="exitButton" label={label} onClick={onExit}>
      <ExitIcon />
    </IconButton>
  );
}

function SoundMenu({ audio, labels }: Sound) {
  const [isOpen, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => (isOpen ? closeFrom(menu.current!, () => setOpen(false)) : undefined), [isOpen]);
  /** The keyboard, or a window that opened, has the focus now. */
  const onBlur = ({ currentTarget, relatedTarget }: FocusEvent): void => {
    if (relatedTarget !== null && !currentTarget.contains(relatedTarget)) setOpen(false);
  };
  return (
    <div className="soundMenu" ref={menu} onBlur={onBlur}>
      <IconButton
        className="soundButton"
        label={audio.isMuted ? labels.mutedSoundSettings : labels.soundSettings}
        aria-expanded={isOpen}
        onClick={() => {
          audio.play("uiClick");
          setOpen(!isOpen);
        }}
      >
        <ReliefIcon name={audio.isMuted ? "sound_off" : "sound"} />
      </IconButton>
      {isOpen ? (
        <div className="soundPanel glass">
          <AudioControls audio={audio} labels={labels} />
        </div>
      ) : null}
    </div>
  );
}

/** Closes an open menu by Escape, which gives the focus back to its button, and by a press beside it, which still does what it does there. */
function closeFrom(menu: HTMLElement, close: () => void): () => void {
  const onPress = ({ target }: PointerEvent): void => {
    if (!menu.contains(target as Node)) close();
  };
  const onKey = ({ key }: KeyboardEvent): void => {
    if (key !== "Escape") return;
    if (menu.contains(document.activeElement)) menu.querySelector("button")!.focus();
    close();
  };
  document.addEventListener("pointerdown", onPress);
  document.addEventListener("keydown", onKey);
  return () => {
    document.removeEventListener("pointerdown", onPress);
    document.removeEventListener("keydown", onKey);
  };
}
