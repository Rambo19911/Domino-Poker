"use client";

import { useCallback, useEffect, useState } from "react";

import { readLocalStorage, removeLocalStorage, writeLocalStorage } from "../../safeStorage";

import type { RoomsState } from "./roomsState";

/**
 * A seat at a Classic table holds the player at the rooms' screen, as the
 * cup's table holds its player: the screen is what keeps the connection, and a
 * seat without a connection is played by a bot.
 *
 * The cup learns "this account plays" from an HTTP read every lobby makes.
 * Classic's server tells it only on the connection, which a lobby does not
 * hold. So this device remembers that the server seated its player, and on
 * the next visit opens the rooms' screen, whose connection asks the server.
 * Another device, or a browser that keeps nothing, has no such memory.
 */

/**
 * - `none`: the address says which screen shows.
 * - `remembered`: the device remembers a seat the server has not confirmed on this visit.
 * - `seated`: the server seats the player now.
 */
export type SeatHold = "none" | "remembered" | "seated";

const seatStorageKey = "domino-poker-classic-seat";

/**
 * Whether the server seats the client, once it has said. A seated person's
 * room is sent as the connection opens, ahead of every answer, so a list with
 * no room says "no seat"; before either, nothing is known (`null`).
 */
export function seatKnown(state: RoomsState): boolean | null {
  if (state.room !== null) return state.room.you !== null;
  return state.list === null ? null : false;
}

export interface SeatHoldState {
  readonly hold: SeatHold;
  /** The server's word, as the rooms' screen heard it. */
  readonly told: (seated: boolean) => void;
  /** The player leaves the rooms' screen by its own way out; what the device remembers stays for the next visit. */
  readonly release: () => void;
}

/** The hold of this visit. Without Classic's switch there is none, and nothing is read or kept. */
export function useSeatHold(on: boolean): SeatHoldState {
  const [hold, setHold] = useState<SeatHold>("none");
  useEffect(() => {
    if (on && readLocalStorage(seatStorageKey) !== null) setHold("remembered");
  }, [on]);
  const told = useCallback((seated: boolean) => {
    if (seated) writeLocalStorage(seatStorageKey, "1");
    else removeLocalStorage(seatStorageKey);
    setHold(seated ? "seated" : "none");
  }, []);
  const release = useCallback(() => setHold("none"), []);
  return { hold: on ? hold : "none", told, release };
}
