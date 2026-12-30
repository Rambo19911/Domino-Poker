import type { TeamNewsMessages } from "../locales/teamNews/types";
import type { TeamNewsTexts } from "../teams/newsTexts";

/** Why the game opened nothing, by the code a room or the cup says it with. Each one that comes is an object of its own. */
export interface EyeRefusal {
  readonly code: string;
}

const WORDS: Readonly<Record<string, Extract<keyof TeamNewsMessages, `eye${string}`>>> = {
  eye_used: "eyeUsed",
  eye_no_such_back: "eyeGone",
  NOT_YOUR_TURN: "eyeNotYourTurn",
  ACTION_TOO_LATE: "eyeNotYourTurn",
  CUP_TABLE_NOT_YOUR_TURN: "eyeNotYourTurn",
  CUP_TABLE_TURN_PASSED: "eyeNotYourTurn"
};

/** Undefined for what no player can do anything about: the table is then as it was, and nothing is said. */
export function refusalWords(say: TeamNewsTexts, { code }: EyeRefusal): string | undefined {
  const words = WORDS[code];
  return words === undefined ? undefined : say(words as "eyeUsed");
}
