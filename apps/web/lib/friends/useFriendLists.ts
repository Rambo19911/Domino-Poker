"use client";

import { friendListsSchema, inviteCodeSchema, type FriendLists } from "@domino-poker/shared";
import { useCallback, useEffect, useState } from "react";

import { jsonInit, requestJson } from "../auth/authApi";
import { inTime } from "../daily/inTime";
import { useSocialNews } from "../social/useSocial";

/** The answer to the latest question that has one: the window opens with it, and the link to a table needs no question of its own. */
let latest: { readonly nth: number; readonly token: string; readonly lists: FriendLists } | null = null;
let questions = 0;

/** What is known of the account already; null: nothing. */
export const knownLists = (token: string | null): FriendLists | null => (latest !== null && latest.token === token ? latest.lists : null);

/** Null: the server did not answer, or not with lists. */
export async function fetchLists(token: string): Promise<FriendLists | null> {
  const nth = ++questions;
  const answer = await requestJson<unknown>("/friends", inTime(jsonInit("GET", undefined, token)));
  const lists = answer.ok ? friendListsSchema.safeParse(answer.data).data : undefined;
  if (lists === undefined) return null;
  // An answer that was late, or of the account before, does not take the place of a newer one.
  if (latest === null || latest.nth < nth) latest = { nth, token, lists };
  return lists;
}

/** The code of the player's own link; null while it is not known. */
export const ownCodeIn = (lists: FriendLists | null): string | null => inviteCodeSchema.safeParse(lists?.code).data ?? null;

export interface FriendListsNow {
  /** Null: not known yet. */
  readonly lists: FriendLists | null;
  /** The last question was not answered. Lists that are known stay. */
  readonly hasFailed: boolean;
  /** Asks again, as after a deed of the player's own. */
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

  return { lists: knownLists(token), hasFailed: answer !== null && answer.token === token && answer.hasFailed, refresh };
}
