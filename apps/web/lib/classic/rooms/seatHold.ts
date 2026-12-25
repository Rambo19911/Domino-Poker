"use client";

import type { Rules } from "@domino-poker/core/classic";
import { useCallback, useEffect, useState } from "react";

import { readLocalStorage, removeLocalStorage, writeLocalStorage } from "../../safeStorage";

import type { RoomsState } from "./roomsState";

/**
 * A seat at a room's table, of Classic Domino or All Fives, holds the player at
 * the rooms' screen, as the cup's table holds its player: the screen is what
 * keeps the connection, and a seat without a connection is played by a bot.
 *
 * The cup learns "this account plays" from an HTTP read every lobby makes.
 * Classic's server tells it only on the connection, which a lobby does not
 * hold. So this device remembers that the server seated its player, and in
 * which game, and on the next visit opens the rooms' screen, whose connection
 * asks the server. Another device, or a browser that keeps nothing, has no
 * such memory.
 */

const seatStorageKey = "domino-poker-classic-seat";

/** The game of the seat the device remembers; `null`: none. Before there was All Fives a seat was kept without its game. */
function rememberedSeat(): Rules | null {
  const kept = readLocalStorage(seatStorageKey);
  if (kept === null) return null;
  return kept === "fives" ? "fives" : "classic";
}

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
  /** The game of the seat that holds the player: the server seats them there now, or the device remembers it and the server has not answered yet. `null`: the address says which screen shows. */
  readonly held: Rules | null;
  /** The server's word, as the rooms' screen heard it, and the game of the seat. */
  readonly told: (seated: boolean, rules?: Rules) => void;
  /** The player leaves the rooms' screen by its own way out; what the device remembers stays for the next visit. */
  readonly release: () => void;
}

/** The hold of this visit. Without Classic's switch there is none, and nothing is read or kept. */
export function useSeatHold(on: boolean): SeatHoldState {
  const [held, setHeld] = useState<Rules | null>(null);
  useEffect(() => {
    if (on) setHeld(rememberedSeat());
  }, [on]);
  const told = useCallback((seated: boolean, rules: Rules = "classic") => {
    if (seated) writeLocalStorage(seatStorageKey, rules);
    else removeLocalStorage(seatStorageKey);
    setHeld(seated ? rules : null);
  }, []);
  const release = useCallback(() => setHeld(null), []);
  return { held: on ? held : null, told, release };
}
