import type { LettersMessages } from "../locales/letters/types";
import type { NotSent } from "./lettersApi";
import type { LetterTexts } from "./texts";

/** What each word of the server says to the player. Whose account is gone takes no letters either. */
const SAYS = {
  closed: "closed",
  gone: "closed",
  waits: "waits",
  not_allowed: "notAllowed",
  enough_new: "enoughNew",
  yourself: "notSent",
  tooFast: "tooFast",
  noConnection: "noConnection",
  failed: "notSent"
} as const satisfies Record<NotSent, keyof LettersMessages>;

/** Why a letter to `name` did not go. */
export const notSentText = (why: NotSent, name: string, words: LetterTexts): string => words(SAYS[why], { name });
