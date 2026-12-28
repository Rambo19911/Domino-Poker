"use client";

import type { social } from "@domino-poker/shared";
import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import type { SocialLine } from "./SocialLine";
import type { Call, SocialState } from "./socialState";

export const SocialLineContext = createContext<SocialLine | null>(null);

const nothing = (): null => null;
const nobodyTells = () => (): void => undefined;

/**
 * What a component reads of the social line, anywhere and without props: `useSocial((now) => now?.unread.friends ?? 0)`.
 * It is drawn again only when what it reads has changed, so `read` takes as little as it needs.
 *
 * `read` gets null while nothing is known: for a guest, before the server's first word, after the line was let go or
 * ended, and outside the game. That is not the same as nobody being online.
 */
export function useSocial<T>(read: (state: SocialState | null) => T): T {
  const line = useContext(SocialLineContext);
  const get = useMemo(() => oncePerState(line?.get ?? nothing, read), [line, read]);
  return useSyncExternalStore(line?.subscribe ?? nobodyTells, get, get);
}

const NO_CALLS: readonly Call[] = [];

export interface Calls {
  /** Those that lead to a table now, the first first. */
  readonly calls: readonly Call[];
  /** It was seen: not news any more. */
  readonly note: (call: Call) => void;
  readonly putAway: (call: Call) => void;
}

/** The friends who call the player to their table. */
export function useCalls(): Calls {
  const line = useContext(SocialLineContext);
  const calls = useSocial((now) => now?.calls ?? NO_CALLS);
  return useMemo(() => ({ calls, note: (call) => line?.noteCall(call), putAway: (call) => line?.putCallAway(call) }), [line, calls]);
}

/**
 * Hears every message of the social line as it comes, for what is an event and not a state: a parcel, a line
 * of the chat. `SOCIAL_STATE` comes after each new connection: what was said meanwhile was missed, so whatever was
 * asked over HTTP is asked again.
 */
export function useSocialNews(hear: (message: social.ServerMessage) => void): void {
  const line = useContext(SocialLineContext);
  const latest = useRef(hear);
  useEffect(() => {
    latest.current = hear;
  }, [hear]);
  useEffect(() => line?.onNews((message) => latest.current(message)), [line]);
}

/** React asks more than once and draws again for another answer: a list `read` makes anew each time would never end. */
function oncePerState<T>(get: () => SocialState | null, read: (state: SocialState | null) => T): () => T {
  let last: { readonly state: SocialState | null; readonly value: T } | undefined;
  return () => {
    const state = get();
    if (last === undefined || last.state !== state) last = { state, value: read(state) };
    return last.value;
  };
}
