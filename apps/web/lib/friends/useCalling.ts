"use client";

import { FRIENDS_CONFIG, type PublicKey, type social } from "@domino-poker/shared";
import { useEffect, useMemo, useState } from "react";

import type { Locale } from "../i18n";
import type { SocialState } from "../social/socialState";
import { useSocial } from "../social/useSocial";
import { callFriend, type CallProblem } from "./calls";
import { nearestFirst } from "./places";
import { fetchLists, useKnownLists } from "./useFriendLists";

/** What came of a call; `busy`: it is on its way. */
export type CallState = "busy" | "called" | CallProblem;

export interface Calling {
  /** Who can be called: online and at no table. By name; the same list for as long as nobody comes or goes. */
  readonly friends: readonly social.Person[];
  /** Undefined: not called, or so long ago that they can be called again. */
  readonly stateOf: (friend: social.Person) => CallState | undefined;
  readonly call: (friend: social.Person) => Promise<void>;
}

/** Calling friends to the room the player waits in. */
export function useCalling(token: string | null, room: string, locale: Locale): Calling {
  const friends = useFreeFriends(token, locale);
  const [states, setStates] = useState<ReadonlyMap<PublicKey, CallState>>(new Map());
  const become = (u: PublicKey, state: CallState | undefined): void =>
    setStates((before) => {
      const after = new Map(before);
      if (state === undefined) after.delete(u);
      else after.set(u, state);
      return after;
    });
  const call = async ({ u }: social.Person): Promise<void> => {
    become(u, "busy");
    const state = await callFriend(token, u, room);
    become(u, state);
    // The server passes on no other call to them before that.
    if (state === "called") setTimeout(() => become(u, undefined), FRIENDS_CONFIG.callSeconds * 1_000);
  };
  return { friends, stateOf: ({ u }) => states.get(u), call };
}

/** Another press would change nothing. */
export const isUnderWay = (state: CallState | undefined): state is "busy" | "called" => state === "busy" || state === "called";

/** The keys of the friends who are here and at no table, as one word: the same one for as long as it is the same friends. */
const freeKeys = (now: SocialState | null): string => [...(now?.online.values() ?? [])].filter(({ friend, place }) => friend && place === null).map(({ u }) => u).sort().join();

/** Those of the `free` whose name is not known. */
function strangersAmong(free: string, known: readonly social.Person[]): string {
  const keys = new Set<string>(known.map(({ u }) => u));
  return free.split(",").filter((u) => u !== "" && !keys.has(u)).join();
}

const NOBODY: readonly social.Person[] = [];

function useFreeFriends(token: string | null, locale: Locale): readonly social.Person[] {
  const free = useSocial(freeKeys);
  const known = useKnownLists(token)?.friends ?? NOBODY;
  const strangers = useMemo(() => strangersAmong(free, known), [free, known]);
  // The line names nobody. Who is a friend only since the lists were asked for has a name in newer ones.
  useEffect(() => {
    if (token !== null && strangers !== "") void fetchLists(token);
  }, [token, strangers]);
  return useMemo(() => {
    const keys = new Set(free.split(","));
    return nearestFirst(known.filter(({ u }) => keys.has(u)), null, locale);
  }, [free, known, locale]);
}
