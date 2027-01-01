import { LETTER_REFUSALS, sentLetterSchema, talkSchema, threadSchema, type LetterRefusal, type PublicKey, type social, type Talk } from "@domino-poker/shared";
import { z } from "zod";

import { jsonInit, requestJson, type AuthResult } from "../auth/authApi";
import { ONCE_MORE_MS, retryUnanswered, unanswered } from "../auth/retryUnanswered";
import { inTime } from "../daily/inTime";
import { refusalIn, type NoAnswer } from "../friends/deeds";

/** Why a letter did not go: the server's word, or what may stop any question. */
export type NotSent = LetterRefusal | NoAnswer;

/** What the page asks of `/letters` (`@domino-poker/shared`, letters.ts) as one account. */
const ask = (token: string, path: string, body?: object): Promise<AuthResult<unknown>> =>
  requestJson<unknown>(`/letters/${path}`, inTime(jsonInit(body === undefined ? "GET" : "POST", body, token)));

/** Sent once more by itself when no answer comes: whatever goes this way may come twice. */
const post = (token: string, path: string, body: object): Promise<AuthResult<unknown>> => retryUnanswered(() => ask(token, path, body), ONCE_MORE_MS);

/** A talk with its newest letters, or with those before the letter `before`. Null: it did not come. */
export async function fetchTalk(token: string, player: PublicKey, before?: number): Promise<Talk | null> {
  const answer = await ask(token, `with/${player}${before === undefined ? "" : `?before=${before}`}`);
  return answer.ok ? (talkSchema.safeParse(answer.data).data ?? null) : null;
}

/** The same `pressId` is the same letter, however often it comes. */
export async function sendLetter(token: string, letter: { readonly to: PublicKey; readonly pressId: string; readonly text: string }): Promise<z.infer<typeof sentLetterSchema> | NotSent> {
  const answer = await post(token, "send", letter);
  if (answer.ok) return sentLetterSchema.safeParse(answer.data).data ?? "failed";
  return unanswered(answer.status) ? "noConnection" : refusalIn(answer, LETTER_REFUSALS);
}

/** The player has seen the talk up to the letter `seq`. Null: nobody knows whether that was heard. */
export async function readLetters(token: string, upTo: { readonly threadId: string; readonly seq: number }): Promise<social.ThreadRow | null> {
  const answer = await post(token, "read", upTo);
  return answer.ok ? (threadSchema.safeParse(answer.data).data?.thread ?? null) : null;
}

const translatedSchema = z.object({ translatedText: z.string() });

/** The words of a letter in another language. Null: there is no translation, whatever the reason. */
export async function translateLetter(token: string, letter: { readonly threadId: string; readonly seq: number; readonly targetLanguage: string }): Promise<string | null> {
  const answer = await post(token, "translate", letter);
  return answer.ok ? (translatedSchema.safeParse(answer.data).data?.translatedText ?? null) : null;
}
