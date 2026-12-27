"use client";

import { roomCodeSchema } from "@domino-poker/shared";
import { useCallback, useEffect, useState } from "react";

import type { AuthStatus } from "../auth/useAuthUser";
import { inPlay, type CupData } from "../cup/useCup";
import { readSessionStorage, writeSessionStorage } from "../safeStorage";

/** The table a player is on the way to: a friend's link names it, or a code typed in the multiplayer lobby. */
export interface InviteLink {
  /** Its code; null: none. */
  readonly room: string | null;
  readonly ask: (room: string) => void;
  /** The player is there, or goes elsewhere. */
  readonly end: () => void;
}

/**
 * The tab keeps the code until the player is at the table: an update, or a password manager on a phone, may load the
 * page again on the way. A room is closed an hour after it was made, so a code kept longer leads nowhere.
 */
const KEPT_KEY = "domino-poker-invite";
const KEPT_MS = 60 * 60_000;

export function useInviteLink(): InviteLink {
  const [room, setRoom] = useState<string | null>(null);
  const ask = useCallback((next: string): void => {
    setRoom(next);
    writeSessionStorage(KEPT_KEY, `${next} ${Date.now()}`);
  }, []);
  const end = useCallback((): void => {
    setRoom(null);
    writeSessionStorage(KEPT_KEY, "");
  }, []);
  useEffect(() => {
    const named = takeFromAddress();
    if (named === null) setRoom(readKept());
    else ask(named);
  }, [ask]);
  return { room, ask, end };
}

/**
 * The room of `#join=<room>`, or of `#join=<room>&friend=<own code>`. It leaves the address at once, for whoever has it
 * can sit down; what else stands there is for its own reader. Anybody can write an address: only the form of a code goes on.
 */
function takeFromAddress(): string | null {
  const { hash, pathname, search } = window.location;
  const said = new URLSearchParams(hash.slice(1));
  const typed = said.get("join");
  if (typed === null) return null;
  said.delete("join");
  const rest = said.toString();
  window.history.replaceState(window.history.state, "", pathname + search + (rest === "" ? "" : `#${rest}`));
  return roomCodeSchema.safeParse(typed.toUpperCase()).data ?? null;
}

function readKept(): string | null {
  const [room, at] = (readSessionStorage(KEPT_KEY) ?? "").split(" ");
  const age = Date.now() - Number(at);
  return age >= 0 && age < KEPT_MS ? (roomCodeSchema.safeParse(room).data ?? null) : null;
}

export interface WhereNow {
  /** The screen the shell shows. */
  readonly screen: string;
  /** The rooms of Classic Domino or All Fives have heard from the server that the player sits at a table of theirs. */
  readonly isSeatedInRooms: boolean;
  readonly account: AuthStatus;
  readonly cup: CupData;
}

/**
 * How a player with an invitation gets to the multiplayer lobby, which does the rest. `other`: they play at another
 * table, which is shown and not left behind; a table of the multiplayer lobby's own is met there.
 */
export function wayToTable({ screen, isSeatedInRooms, account, cup }: WhereNow): "wait" | "go" | "other" {
  if (screen === "cup-table" || (screen === "classic-rooms" && isSeatedInRooms)) return "other";
  if (screen !== "lobby" || account === "loading") return "wait";
  // Only an account can have a seat in the cup.
  if (account === "anonymous") return "go";
  if (cup.status === "loading") return "wait";
  return isAtCupTable(cup) ? "other" : "go";
}

/** Leads a player with an invitation on. */
export function useWayToTable(room: string | null, { screen, account, cup }: Omit<WhereNow, "isSeatedInRooms">, go: () => void): { readonly isAtOther: boolean; readonly onRoomsSeat: (isSeated: boolean) => void } {
  const [isSeatedInRooms, onRoomsSeat] = useState(false);
  const way = room === null ? "wait" : wayToTable({ screen, isSeatedInRooms, account, cup });
  useEffect(() => {
    if (way === "go") go();
  }, [way, go]);
  return { isAtOther: way === "other", onRoomsSeat };
}

/** Who has only checked in may still play elsewhere until the cup begins. */
function isAtCupTable(cup: CupData): boolean {
  return inPlay(cup) && cup.status === "ready" && cup.cup.player.code !== "checked_in";
}
