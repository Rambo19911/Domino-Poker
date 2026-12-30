import type { Switches } from "../switches/SwitchBoard";

const CRYSTAL_EYE = "reward.eye.crystal";

/**
 * Whether a game against the computer that begins now has Crystal Eye. It is the player's as long as their team has it, so
 * what is not known yet counts as no, and so does a page without a connection, whose list of goods may be an old one.
 */
export const hasEyeNow = (owned: readonly string[] | null, { isSettled, isOn }: Switches): boolean =>
  (owned?.includes(CRYSTAL_EYE) ?? false) && isSettled && isOn("crystalEye") && navigator.onLine;
