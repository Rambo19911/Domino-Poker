"use client";

import { useId } from "react";

import { keyboardStays, useLeavesFocus } from "../../lib/friends/focus";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";

export interface SignProps {
  readonly is: "yes" | "no" | "add";
  /** What a press does, in a word. */
  readonly label: string;
  /** The element with the name of whom it is about. */
  readonly nameId: string;
  /** A press is on its way to the server. */
  readonly isBusy: boolean;
  readonly onPress: () => void;
}

/** What can be done about somebody in a row, without words and without a box: yes is a green tick, no a grey cross, and a head with a plus asks them to be friends. */
export function Sign({ is, label, nameId, isBusy, onPress }: SignProps) {
  const id = useId();
  useLeavesFocus(id, keyboardStays);
  return (
    <IconButton id={id} className="yesNo" data-is={is} label={label} title={label} aria-labelledby={`${id} ${nameId}`} aria-disabled={isBusy || undefined} onClick={onPress}>
      {SIGNS[is]}
    </IconButton>
  );
}

const drawn = (lines: string) => (
  <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
    <path d={lines} />
  </svg>
);

const SIGNS = {
  yes: drawn("m5 12.5 4.6 4.6L19 7.5"),
  no: <CloseIcon />,
  add: drawn("M9.5 11.5a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5ZM2.5 20c.4-3.5 3.2-5.5 7-5.5s6.6 2 7 5.5M18.5 7.5v6M15.5 10.5h6")
} as const;
