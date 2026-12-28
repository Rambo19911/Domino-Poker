"use client";

import { friendListsSchema, inviteCodeSchema, type FriendLists, type social } from "@domino-poker/shared";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { jsonInit, requestJson } from "../auth/authApi";
import { inTime } from "../daily/inTime";
import { Kept } from "../social/Kept";
import { useSocialNews } from "../social/useSocial";
import type { Told } from "./deeds";

/**
 * What the page knows of whom an account has to do with: the answer to the latest question that has one, and what the
 * player has done since. The window opens with it, and the link to a table needs no question of its own.
 */
class LatestLists extends Kept<{ readonly token: string; readonly lists: FriendLists } | null> {
  private questions = 0;
  private answered = 0;

  constructor() {
    super(null);
  }

  /** The number of what is asked, or done, now. */
  next(): number {
    return ++this.questions;
  }

  /** An answer that was late, or of the account before, does not take the place of a newer one. */
  tell(nth: number, token: string, lists: FriendLists): void {
    if (nth < this.answered) return;
    this.answered = nth;
    this.become({ token, lists });
  }
}
const latest = new LatestLists();

/** What is known of the account already; null: nothing. */
export function knownLists(token: string | null): FriendLists | null {
  const known = latest.get();
  return known !== null && known.token === token ? known.lists : null;
}

/** Null: the server did not answer, or not with lists. */
export async function fetchLists(token: string): Promise<FriendLists | null> {
  const nth = latest.next();
  const answer = await requestJson<unknown>("/friends", inTime(jsonInit("GET", undefined, token)));
  const lists = answer.ok ? friendListsSchema.safeParse(answer.data).data : undefined;
  if (lists === undefined) return null;
  latest.tell(nth, token, lists);
  return lists;
}

/** Shows what the player has just done, before the server is asked anew. An answer that was on its way meanwhile is older than that. */
export function noteDeed(token: string, person: social.Person, outcome: Told): void {
  const known = knownLists(token);
  if (known !== null) latest.tell(latest.next(), token, afterDeed(known, person, outcome));
}

const LANDS = { asked: "asked", friends: "friends", already_friends: "friends", blocked: "blocked" } as const satisfies Partial<Record<Told, keyof FriendLists>>;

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

export interface FriendListsNow {
  /** Null: not known yet. */
  readonly lists: FriendLists | null;
  /** The last question was not answered. Lists that are known stay. */
  readonly hasFailed: boolean;
  /** Asks again. */
  readonly refresh: () => void;
}

/** Everybody the player has to do with, asked again whenever the social line tells of a change, or may have missed one. */
export function useFriendLists(token: string | null): FriendListsNow {
  const [answer, setAnswer] = useState<{ readonly token: string; readonly hasFailed: boolean } | null>(null);
  const [times, setTimes] = useState(0);
  const refresh = useCallback(() => setTimes((before) => before + 1), []);

  useSocialNews(({ type }) => {
    if (type === "SOCIAL_FRIEND" || type === "SOCIAL_STATE") refresh();
  });
  useEffect(() => {
    if (token === null) return undefined;
    let isOver = false;
    void fetchLists(token).then((lists) => {
      if (!isOver) setAnswer({ token, hasFailed: lists === null });
    });
    return () => {
      isOver = true;
    };
  }, [token, times]);

  const lists = useSyncExternalStore(latest.subscribe, () => knownLists(token), () => null);
  return { lists, hasFailed: answer !== null && answer.token === token && answer.hasFailed, refresh };
}
