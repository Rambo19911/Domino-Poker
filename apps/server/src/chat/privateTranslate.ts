import { createHash } from "node:crypto";

import { GAME_LANGUAGES, type GameLanguage } from "@domino-poker/shared";

import { failureKind } from "../cup/failureKind.js";
import { within } from "../releaseNotes/within.js";
import type { ChatTranslationService, TranslateTextInput, TranslateTextOutput } from "./ChatTranslationService.js";

/** Why there is no translation, each with its HTTP status. */
export const NOT_TRANSLATED = {
  switched_off: 503,
  /** The game itself does not speak it. */
  language_not_served: 400,
  /** There is no such message, or it is not for this account to read: which of the two is not told. */
  unknown_message: 404,
  too_long: 413,
  /** The characters of the day or of the month are used up, for all chats together. */
  quota_exceeded: 429,
  /** The outside service failed, or did not answer in time: it can be asked again. */
  translation_failed: 502
} as const;
export type NotTranslated = keyof typeof NOT_TRANSLATED;

/** The same form as the public chats get. */
export interface TranslatedMessage {
  readonly translatedText: string;
  readonly targetLanguage: GameLanguage;
  readonly detectedSourceLanguage: string | null;
}

/** Something that was said among a few. */
export interface PrivateMessage {
  /** Tells it from every other private message of the game. */
  readonly id: string;
  /** Its words, if whoever asks may read them now. Asked each time, also for what is remembered; the database is let go before the words are translated. */
  readonly read: () => Promise<string | undefined>;
}

export interface PrivateTranslationOptions {
  /** The one of the public chats, for its characters of a day and a month. `undefined`: this server has none. */
  readonly service: Pick<ChatTranslationService, "translateUnkept"> | undefined;
  /** The switch `privateTranslate`. */
  readonly isOn: () => boolean;
  /** So many translations are remembered at most. */
  readonly maxKept: number;
  readonly log: (line: string) => void;
}

/** Characters, as a player counts them: the longest that anybody writes to a few. */
const LONGEST = 500;
/** A page gives up after 10 seconds: it hears why before that. */
const ANSWER_WITHIN_MS = 8_000;
/** Long enough for those who read together, and no longer: these words belong to a few. */
const KEPT_MS = 60 * 60_000;

/**
 * Translates what is said among a few. Whoever asks names the message and never sends its words, and hears nothing of one
 * they can not read.
 *
 * What is remembered, so that the second reader waits for nothing, stays apart from the public chats: there anybody could
 * say the same words and see from a quick answer that somebody had said them in private. It is remembered for one message
 * alone, in memory only and for an hour, without the words it was made from. The log gets no word of either.
 */
export class PrivateTranslation {
  /** Also those that are still being made: two who ask at once are one question to the outside service. */
  private readonly kept = new Map<string, Promise<TranslateTextOutput | NotTranslated>>();

  constructor(private readonly options: PrivateTranslationOptions) {}

  /** `language`: as the page names it. Fails only if `read` does. */
  async translateFor({ id, read }: PrivateMessage, language: string): Promise<TranslatedMessage | NotTranslated> {
    if (!this.options.isOn()) return "switched_off";
    const targetLanguage = GAME_LANGUAGES.find((served) => served === language);
    if (targetLanguage === undefined) return "language_not_served";
    const text = await read();
    if (text === undefined) return "unknown_message";
    if ([...text].length > LONGEST) return "too_long";
    const answer = await this.once(id, { text, targetLanguage });
    if (typeof answer === "string") return answer;
    return { translatedText: answer.translatedText, targetLanguage, detectedSourceLanguage: answer.detectedSourceLanguage ?? null };
  }

  private once(id: string, input: TranslateTextInput): Promise<TranslateTextOutput | NotTranslated> {
    const key = createHash("sha256").update(JSON.stringify([id, input.targetLanguage, input.text])).digest("hex");
    const kept = this.kept.get(key);
    if (kept !== undefined) return kept;
    const answer = this.ask(input);
    this.kept.set(key, answer);
    if (this.kept.size > this.options.maxKept) this.kept.delete(this.kept.keys().next().value!);
    const forget = (): void => {
      if (this.kept.get(key) === answer) this.kept.delete(key);
    };
    void answer.then((made) => (typeof made === "string" ? forget() : setTimeout(forget, KEPT_MS).unref()));
    return answer;
  }

  private async ask(input: TranslateTextInput): Promise<TranslateTextOutput | NotTranslated> {
    const { service, log } = this.options;
    if (service === undefined) return "switched_off";
    try {
      const result = await within(service.translateUnkept(input), ANSWER_WITHIN_MS);
      if (result?.ok === false) return result.error;
      if (result !== undefined && result.translation.translatedText !== "") return result.translation;
      log(`[private-translate] ${result === undefined ? "no answer in time" : "an empty answer"}`);
    } catch (error) {
      // Never the error itself: it may quote what was to be translated.
      log(`[private-translate] the service failed: ${failureKind(error)}${googleCode(error)}`);
    }
    return "translation_failed";
  }
}

/** Google's errors have a number: 7 is "you may not", 8 "too much", 14 "not there". */
function googleCode(error: unknown): string {
  const { code } = error as { readonly code?: unknown };
  return typeof code === "number" ? ` ${code}` : "";
}
