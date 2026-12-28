"use client";

import { friendListsSchema, inviteCodeSchema, type FriendLists, type social } from "@domino-poker/shared";

import type { Told } from "./deeds";
import { LatestAnswer, useKnown, useLatestAnswer, type AnswerNow } from "./latestAnswer";

/** Whom an account has to do with. The window opens with what is known, and the link to a table needs no question of its own. */
const latest = new LatestAnswer<FriendLists>("/friends", friendListsSchema);

/** What is known of the account already; null: nothing. */
export const knownLists = (token: string | null): FriendLists | null => latest.known(token);

/** The same for a component, which is drawn again when it changes. */
export const useKnownLists = (token: string | null): FriendLists | null => useKnown(latest, token);

/** Null: the server did not answer, or not with lists. */
export const fetchLists = (token: string): Promise<FriendLists | null> => latest.ask(token);

/** Shows what the player has just done, before the server is asked anew. */
export function noteDeed(token: string, person: social.Person, outcome: Told): void {
  const known = knownLists(token);
  if (known !== null) latest.note(token, afterDeed(known, person, outcome));
}

const LANDS = { asked: "asked", friends: "friends", already_friends: "friends", blocked: "blocked", you_blocked: "blocked" } as const satisfies Partial<Record<Told, keyof FriendLists>>;

/** Somebody is on one list at the most: that of what is between them and the player now. */
export function afterDeed(lists: FriendLists, person: social.Person, outcome: Told): FriendLists {
  const others = (list: readonly social.Person[]) => list.filter(({ u }) => u !== person.u);
  const left = { ...lists, friends: others(lists.friends), asked: others(lists.asked), asking: others(lists.asking), blocked: others(lists.blocked) };
  if (!(outcome in LANDS)) return left;
  const to = LANDS[outcome as keyof typeof LANDS];
  return { ...left, [to]: [...left[to], person] };
}

/** The code of the player's own link; null while it is not known. */
export const ownCodeIn = (lists: FriendLists | null): string | null => inviteCodeSchema.safeParse(lists?.code).data ?? null;

const isNews = ({ type }: social.ServerMessage): boolean => type === "SOCIAL_FRIEND" || type === "SOCIAL_STATE";

/** Everybody the player has to do with, asked again whenever the social line tells of a change, or may have missed one. */
export function useFriendLists(token: string | null): Omit<AnswerNow<FriendLists>, "said"> & { readonly lists: FriendLists | null } {
  const { said: lists, hasFailed, refresh } = useLatestAnswer(latest, token, isNews);
  return { lists, hasFailed, refresh };
}
