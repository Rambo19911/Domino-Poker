import {
  CLAIM_REFUSALS,
  claimedFriendSchema,
  FRIEND_DEEDS,
  FRIEND_REFUSALS,
  foundPlayerSchema,
  friendDeedSchema,
  type ClaimedFriend,
  type ClaimRefusal,
  type FriendDeedDone,
  type FriendRefusal,
  type social
} from "@domino-poker/shared";

import { jsonInit, requestJson, type AuthResult } from "../auth/authApi";
import { retryUnanswered } from "../auth/retryUnanswered";
import { inTime } from "../daily/inTime";
import type { FriendsMessages } from "../locales/friends/types";
import type { FriendTexts } from "./texts";
import { fetchLists, noteDeed } from "./useFriendLists";

/** What a player does about another one. */
export type Deed = "ask" | "accept" | "decline" | "remove" | "block" | "unblock";

/** What comes of a deed: what the server says of it, or why it could not be asked. */
export type Outcome = FriendDeedDone | FriendRefusal | NoAnswer;
/** What may stop any question. */
export type NoAnswer = "tooFast" | "noConnection" | "failed";

const bodyOf = (deed: Deed, { u }: social.Person) => (deed === "accept" || deed === "decline" ? { player: u, accept: deed === "accept" } : { player: u });

/** Does it, and the lists the page knows show it at once. To do it again, after an answer that was lost, does no harm. */
export async function doDeed(token: string | null, deed: Deed, person: social.Person): Promise<Outcome> {
  const path = deed === "accept" || deed === "decline" ? "answer" : deed;
  const answer = await requestJson<unknown>(`/friends/${path}`, inTime(jsonInit("POST", bodyOf(deed, person), token ?? undefined)));
  const outcome = answer.ok ? (friendDeedSchema.safeParse(answer.data).data?.answer ?? "failed") : refusalIn(answer, FRIEND_REFUSALS);
  if (token !== null) noteOutcome(token, person, outcome);
  return outcome;
}

/** Without the social line nobody else would say what is so now. */
function noteOutcome(token: string, person: social.Person, outcome: Outcome): void {
  if (isTold(outcome)) noteDeed(token, person, outcome);
  if (isTold(outcome) || outcome === "own_full") void fetchLists(token);
}

/** Asks whoever has this name, in whatever case it is written, to be friends. `name`: as they write it themselves. */
export async function askByName(token: string | null, name: string): Promise<{ readonly outcome: Outcome; readonly name: string }> {
  const answer = await requestJson<unknown>(`/friends/find?name=${encodeURIComponent(name)}`, inTime(jsonInit("GET", undefined, token ?? undefined)));
  if (!answer.ok) return { outcome: refusalIn(answer, FRIEND_REFUSALS), name };
  const found = foundPlayerSchema.safeParse(answer.data).data;
  if (found === undefined) return { outcome: "failed", name };
  return found.player === null ? { outcome: "gone", name } : { outcome: await doDeed(token, "ask", found.player), name: found.player.name };
}

/** Whose link this is, for a guest too. Null: nobody's. Undefined: no answer. */
export async function ownerOf(code: string): Promise<social.Person | null | undefined> {
  const answer = await retryUnanswered(() => requestJson<unknown>(`/friends/invite/${code}`, inTime({})));
  return answer.ok ? foundPlayerSchema.safeParse(answer.data).data?.player : undefined;
}

const CLAIMS_REFUSED: ReadonlySet<string> = new Set(CLAIM_REFUSALS);
const isClaimRefusal = (error: string): error is ClaimRefusal => CLAIMS_REFUSED.has(error);

/** An account says by whose link it came. Null: no answer; to say it again does no harm. `waits`: before each new try. */
export async function claimLink(token: string, code: string, waits?: readonly number[]): Promise<ClaimedFriend | ClaimRefusal | null> {
  const answer = await retryUnanswered(() => requestJson<unknown>("/friends/claim", inTime(jsonInit("POST", { code }, token))), waits);
  if (!answer.ok) return isClaimRefusal(answer.error) ? answer.error : null;
  return claimedFriendSchema.safeParse(answer.data).data ?? null;
}

/** Why nothing was done: one of the `refusals` the server has for that question, or what may stop any. */
export function refusalIn<R extends string>({ status, error }: Extract<AuthResult<unknown>, { readonly ok: false }>, refusals: readonly R[]): R | NoAnswer {
  if (status === 0) return "noConnection";
  if (status === 429) return "tooFast";
  return refusals.find((refusal) => refusal === error) ?? "failed";
}

const DONE: ReadonlySet<Outcome> = new Set<Outcome>(FRIEND_DEEDS);
/** What the outcome tells of the two: what is between them now. */
export type Told = FriendDeedDone | "already_friends" | "you_blocked" | "gone";
const isTold = (outcome: Outcome): outcome is Told => DONE.has(outcome) || outcome === "already_friends" || outcome === "you_blocked" || outcome === "gone";

const WORDS = {
  asked: "wasAsked",
  already_friends: "alreadyFriends",
  you_blocked: "youBlocked",
  own_full: "yourListFull",
  their_full: "theirListFull",
  yourself: "yourself",
  gone: "notFound",
  tooFast: "tooFast",
  noConnection: "noConnection",
  failed: "failed"
} as const satisfies Partial<Record<Outcome, keyof FriendsMessages>>;

/** What the player reads of an outcome; null: the list itself shows it. */
export const saidOf = (outcome: Outcome, name: string, words: FriendTexts): string | null => (outcome in WORDS ? words(WORDS[outcome as keyof typeof WORDS], { name }) : null);
