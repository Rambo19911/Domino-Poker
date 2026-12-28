"use client";

import { useSwitches } from "../switches/useSwitches";

/** Whether coins are given for inviting a friend: where they are not, and until that is known, nothing on the page says so. */
export function useAreCoinsPromised(): boolean {
  const { isSettled, isOn } = useSwitches();
  return isSettled && isOn("inviteBonus");
}
