import { readLocalStorage, writeLocalStorage } from "../../safeStorage";

/**
 * The browser's note that its player has been through a first Classic Domino
 * match: one was begun here (played out, left or skipped), or an account that
 * has Classic games played at this browser. With the note the tutorial is used
 * up for good. `markTutorialUsed` is the note's one writer.
 */
export const TUTORIAL_USED_KEY = "domino-poker-classic-tutorial";

/** A browser that cannot keep the note (private browsing) keeps it for the page, so the tutorial is still shown once, not in every match. */
let unstored = false;

export function tutorialUsed(): boolean {
  return unstored || readLocalStorage(TUTORIAL_USED_KEY) !== null;
}

/** Leaves the note. Asked twice, or after the note is there, it changes nothing. */
export function markTutorialUsed(): void {
  if (tutorialUsed()) return;
  unstored = !writeLocalStorage(TUTORIAL_USED_KEY, "used");
}
