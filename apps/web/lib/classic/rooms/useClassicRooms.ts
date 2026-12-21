"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { useLiveConnection } from "../../live/LiveConnection";
import type { SharedConnection } from "../../live/sharedConnection";

import { ClassicLive, type ClassicLiveSnapshot } from "./classicLive";
import { EMPTY_ROOMS } from "./roomsState";

/** How often the clocks on the screen move: often enough for a pass's 1.5 s pause. */
export const TICK_MS = 250;

const lives = new WeakMap<SharedConnection, ClassicLive>();

/** One Classic side per connection, however often React mounts what asks for it. */
function classicLiveOf(connection: SharedConnection): ClassicLive {
  const known = lives.get(connection);
  if (known !== undefined) return known;
  const live = new ClassicLive(connection);
  lives.set(connection, live);
  return live;
}

const IDLE: ClassicLiveSnapshot = { link: "idle", state: EMPTY_ROOMS };

/** What the screens read the rooms from: the Classic side, or a still one while there is none. */
interface RoomsStore {
  readonly subscribe: (listener: () => void) => () => void;
  readonly get: () => ClassicLiveSnapshot;
}

const STILL: RoomsStore = { subscribe: () => () => undefined, get: () => IDLE };

function storeOf(live: ClassicLive | null): RoomsStore {
  return live === null ? STILL : { subscribe: live.subscribe, get: live.getSnapshot };
}

function liveOf(enabled: boolean, connection: SharedConnection | null): ClassicLive | null {
  return enabled && connection !== null ? classicLiveOf(connection) : null;
}

export interface ClassicRooms {
  readonly live: ClassicLive;
  readonly snapshot: ClassicLiveSnapshot;
  /** This device's clock, moved every `TICK_MS`. */
  readonly now: number;
}

/**
 * The open rooms for the screens: it holds the app's connection while the
 * rooms' screen is open, follows the list while the lobby shows, forgets
 * what it held when the account changes, and moves the clock.
 */
export function useClassicRooms(options: { readonly enabled: boolean; readonly identity: string | null }): ClassicRooms | null {
  const connection = useLiveConnection();
  const live = useMemo(() => liveOf(options.enabled, connection), [options.enabled, connection]);
  const store = useMemo(() => storeOf(live), [live]);
  const snapshot = useSyncExternalStore(store.subscribe, store.get, store.get);
  const now = useClock(live !== null);

  useEffect(() => {
    if (live === null || connection === null) return;
    return connection.hold("classic");
  }, [live, connection]);
  useEffect(() => {
    live?.identify(options.identity);
  }, [live, options.identity]);
  useFollowedList(live, snapshot.state.room === null);

  return useMemo(() => (live === null ? null : { live, snapshot, now }), [live, snapshot, now]);
}

/** The list is followed while the lobby shows, and let go when a room shows or the screen closes. */
function useFollowedList(live: ClassicLive | null, inLobby: boolean): void {
  useEffect(() => {
    if (live === null) return;
    live.followList(inLobby);
    return () => live.followList(false);
  }, [live, inLobby]);
}

/** This device's clock, moved every `TICK_MS` while it runs. */
function useClock(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}
