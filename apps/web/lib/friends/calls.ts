import { CALL_REFUSALS, calledFriendSchema, type CallRefusal, type PublicKey } from "@domino-poker/shared";

import { jsonInit, requestJson } from "../auth/authApi";
import { inTime } from "../daily/inTime";
import type { Locale } from "../i18n";
import type { FriendsMessages } from "../locales/friends/types";
import { updateTexts } from "../update/texts";
import { refusalIn, type NoAnswer } from "./deeds";
import type { FriendTexts } from "./texts";

/** Why nobody was called. */
export type CallProblem = CallRefusal | NoAnswer;

/** Calls a friend to the room the player waits in. */
export async function callFriend(token: string | null, player: PublicKey, room: string): Promise<"called" | CallProblem> {
  const answer = await requestJson<unknown>("/friends/call", inTime(jsonInit("POST", { player, room }, token ?? undefined)));
  if (!answer.ok) return refusalIn(answer, CALL_REFUSALS);
  return calledFriendSchema.safeParse(answer.data).data?.answer ?? "failed";
}

const WORDS = { offline: "offline", table_gone: "callGone", tooFast: "tooFast", noConnection: "noConnection", failed: "failed" } as const satisfies Record<Exclude<CallProblem, "later">, keyof FriendsMessages>;

export const saidOfCall = (problem: CallProblem, words: FriendTexts, locale: Locale): string => (problem === "later" ? updateTexts(locale)("startLater") : words(WORDS[problem]));
