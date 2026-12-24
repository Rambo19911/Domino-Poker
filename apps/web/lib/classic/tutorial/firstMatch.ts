import type { Rules } from "@domino-poker/core/classic";

import { readLocalStorage, writeLocalStorage } from "../../safeStorage";

/**
 * The browser's note that its player has been through a first Classic Domino
 * match: one was begun here (played out, left or skipped), or an account that
 * has Classic games played at this browser. With the note the tutorial is used
 * up for good. `markTutorialUsed` is the note's one writer.
 */
export const TUTORIAL_USED_KEY = "domino-poker-classic-tutorial";
/** The same note of All Fives. Only a match begun in this browser leaves it. */
export const FIVES_TUTORIAL_USED_KEY = "domino-poker-fives-tutorial";

const KEYS: Readonly<Record<Rules, string>> = { classic: TUTORIAL_USED_KEY, fives: FIVES_TUTORIAL_USED_KEY };

/** The games whose note the browser could not keep (private browsing): the page keeps it, so the tutorial is still shown once, not in every match. */
const unstored = new Set<Rules>();

export function tutorialUsed(rules: Rules = "classic"): boolean {
  return unstored.has(rules) || readLocalStorage(KEYS[rules]) !== null;
}

/** Leaves the note. Asked twice, or after the note is there, it changes nothing. */
export function markTutorialUsed(rules: Rules = "classic"): void {
  if (tutorialUsed(rules)) return;
  if (!writeLocalStorage(KEYS[rules], "used")) unstored.add(rules);
}
