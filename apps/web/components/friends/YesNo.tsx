"use client";

import { useId } from "react";

import { keyboardToField, useLeavesFocus } from "../../lib/friends/focus";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";

export interface SignProps {
  readonly is: "yes" | "no";
  /** What a press does, in a word. */
  readonly label: string;
  /** The element with the name of whom it is about. */
  readonly nameId: string;
  /** A press is on its way to the server. */
  readonly isBusy: boolean;
  readonly onPress: () => void;
}

/** Yes and no in a row: a green tick and a grey cross, without words and without a box. */
export function Sign({ is, label, nameId, isBusy, onPress }: SignProps) {
  const id = useId();
  useLeavesFocus(id, keyboardToField);
  return (
    <IconButton id={id} className="yesNo" data-is={is} label={label} title={label} aria-labelledby={`${id} ${nameId}`} aria-disabled={isBusy || undefined} onClick={onPress}>
      {is === "yes" ? <TickIcon /> : <CloseIcon />}
    </IconButton>
  );
}

function TickIcon() {
  return (
    <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
      <path d="m5 12.5 4.6 4.6L19 7.5" />
    </svg>
  );
}
