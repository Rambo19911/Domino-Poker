"use client";

import { useId } from "react";

import { keyboardStays, useLeavesFocus } from "../../lib/friends/focus";
import { Button } from "../ui/Button";

export interface JoinButtonProps {
  readonly label: string;
  /** The element with the name of whose table it is. */
  readonly nameId: string;
  /** The element with what a seat there costs. */
  readonly feeId?: string | undefined;
  readonly onPress: () => void;
}

/** It goes when the seat does, and leaves the keyboard on its friend. */
export function JoinButton({ label, nameId, feeId, onPress }: JoinButtonProps) {
  const id = useId();
  useLeavesFocus(id, toItsFriend);
  return (
    <Button id={id} aria-labelledby={`${id} ${nameId}`} aria-describedby={feeId} onClick={onPress}>
      {label}
    </Button>
  );
}

function toItsFriend(button: HTMLElement): void {
  const friend = button.closest("li")?.querySelector<HTMLElement>(".openPlayer");
  if (friend) friend.focus({ preventScroll: true });
  else keyboardStays();
}
