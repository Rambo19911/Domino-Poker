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
const noStore = (): (() => void) => () => undefined;
const idle = (): ClassicLiveSnapshot => IDLE;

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
  const { enabled, identity } = options;
  const connection = useLiveConnection();
  const live = useMemo(() => (enabled && connection !== null ? classicLiveOf(connection) : null), [enabled, connection]);
  const snapshot = useSyncExternalStore(live?.subscribe ?? noStore, live?.getSnapshot ?? idle, live?.getSnapshot ?? idle);
  const [now, setNow] = useState(() => Date.now());
  const inRoom = snapshot.state.room !== null;

  useEffect(() => {
    if (live === null || connection === null) return;
    return connection.hold("classic");
  }, [live, connection]);

  useEffect(() => {
    live?.identify(identity);
  }, [live, identity]);

  useEffect(() => {
    if (live === null) return;
    live.followList(!inRoom);
    return () => live.followList(false);
  }, [live, inRoom]);

  useEffect(() => {
    if (live === null) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [live]);

  return useMemo(() => (live === null ? null : { live, snapshot, now }), [live, snapshot, now]);
}
