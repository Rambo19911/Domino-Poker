import type { social } from "@domino-poker/shared";

import { sendWords } from "../effects/sendLetter";
import { notSentText } from "./refusals";
import type { TalkOfTwo } from "./TalkOfTwo";
import type { LetterTexts } from "./texts";

/**
 * Sends what was written in `place`, and the first letter to somebody flies off over the middle of it once it has gone.
 * `null`: it has gone; otherwise why not, in words. `id`: of this press.
 */
export async function sendFrom(place: HTMLElement | null, talk: TalkOfTwo, person: social.Person, t: LetterTexts, text: string, id: string): Promise<string | null> {
  const { letters, threadId } = talk.get();
  const isFirst = letters !== null && threadId === null;
  const why = await talk.say(text, id);
  if (why !== null) return notSentText(why, person.name, t);
  if (isFirst && place !== null) void sendWords(text, place);
  return null;
}
