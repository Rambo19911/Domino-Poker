"use client";

import { roomCodeSchema } from "@domino-poker/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import type { AuthStatus } from "../auth/useAuthUser";
import type { LobbyGame } from "../classic/lobbyGame";
import type { OwnMatch } from "../cup/table/tableScreen";
import { inPlay, type CupData } from "../cup/useCup";
import { keepLink } from "../friends/inviter";
import { readSessionStorage, writeSessionStorage } from "../safeStorage";
import { endOnTheWay } from "./onTheWay";

/** A table to come to: one of Domino Poker by the code of a link or a typed one, one of any game by its id. */
export type Table = CodeTable | { readonly game: LobbyGame; readonly roomId: string };
interface CodeTable {
  readonly game: "poker";
  readonly code: string;
}

/** Why the player does not simply sit at the table. */
export type InviteWord =
  /** It costs coins, and a guest has none. */
  | "fee"
  /** It costs more coins than the player has. */
  | "tooDear"
  | "full"
  | "begun"
  | "gone"
  /** An update comes: no seat is given until it is over. */
  | "later"
  /** They sit at another one, which is shown. */
  | "other";

/** The one way to a table of any game: a friend's link names it, a code typed in the multiplayer lobby, or a place where a friend sits. */
export interface InviteLink {
  /** Where the player is on the way to; null: nowhere. */
  readonly table: Table | null;
  readonly ask: (table: Table) => void;
  /** The player is there, or goes elsewhere. */
  readonly end: () => void;
}
export const NOWHERE: InviteLink = { table: null, ask: () => undefined, end: () => undefined };

/** What the link of a friend that opened the page has brought. */
export interface OpenedLink extends InviteLink {
  /** It was the friend's own link, and not that to a table of theirs. */
  readonly isPersonal: boolean;
}

/**
 * The tab keeps the table until the player is there: an update, or a password manager on a phone, may load the
 * page again on the way. A room is closed an hour after it was made, so one kept longer leads nowhere.
 */
const KEPT_KEY = "domino-poker-invite";
const KEPT_MS = 60 * 60_000;

export function useInviteLink(): OpenedLink {
  const [table, setTable] = useState<Table | null>(null);
  const [isPersonal, setIsPersonal] = useState(false);
  const ask = useCallback((next: Table): void => {
    setTable(next);
    writeSessionStorage(KEPT_KEY, `${nameOf(next)} ${Date.now()}`);
  }, []);
  const end = useCallback((): void => {
    setTable(null);
    writeSessionStorage(KEPT_KEY, "");
    endOnTheWay();
  }, []);
  useEffect(() => {
    const { join, friend } = takeFromAddress();
    const named = join === null ? null : tableOfCode(join.toUpperCase());
    const wanted = named ?? readKept();
    if (named !== null) ask(named);
    else if (wanted !== null) setTable(wanted);
    else endOnTheWay();
    if (friend !== null) setIsPersonal(keepLink(friend) && join === null);
  }, [ask]);
  return { table, ask, end, isPersonal };
}

const nameOf = (table: Table): string => ("code" in table ? table.code : `${table.game}:${table.roomId}`);

function tableNamed(name = ""): Table | null {
  const [, game, roomId] = /^(poker|classic|fives):(\S+)$/u.exec(name) ?? [];
  return roomId === undefined ? tableOfCode(name) : { game: game as LobbyGame, roomId };
}

function tableOfCode(text: string): CodeTable | null {
  const { data: code } = roomCodeSchema.safeParse(text);
  return code === undefined ? null : { game: "poker", code };
}

const FROM_LINKS = ["join", "friend"] as const;

/**
 * What a friend's link has written into the address: `#join=<room>`, `#friend=<own code>` or both. It leaves the address at
 * once: whoever has the room's code can sit down, and a page that is loaded again would ask anew. Anybody can write an
 * address, so what is read here is still to be checked.
 */
function takeFromAddress(): Readonly<Record<(typeof FROM_LINKS)[number], string | null>> {
  const { hash, pathname, search } = window.location;
  const said = new URLSearchParams(hash.slice(1));
  const taken = { join: said.get("join"), friend: said.get("friend") };
  if (taken.join === null && taken.friend === null) return taken;
  FROM_LINKS.forEach((name) => said.delete(name));
  const rest = said.toString();
  window.history.replaceState(window.history.state, "", pathname + search + (rest === "" ? "" : `#${rest}`));
  return taken;
}

function readKept(): Table | null {
  const [name, at] = (readSessionStorage(KEPT_KEY) ?? "").split(" ");
  const age = Date.now() - Number(at);
  return age >= 0 && age < KEPT_MS ? tableNamed(name) : null;
}

export interface WhereNow {
  /** The screen the shell shows. */
  readonly screen: string;
  /** The rooms of Classic Domino or All Fives have heard from the server that the player sits at a table of theirs. */
  readonly isSeatedInRooms: boolean;
  readonly account: AuthStatus;
  readonly cup: CupData;
  /** Of the cup: it ends before the stage that `cup` tells of. */
  readonly ownMatch: OwnMatch;
}

const WAY_BY_MATCH = { playing: "other", none: "go", unknown: "wait" } as const;

/**
 * How a player on the way to a table of the `game` gets to the screen of that game, which does the rest. `other`: they
 * play at another table, which is shown and not left behind.
 */
export function wayToTable({ game, account, cup, ownMatch, ...now }: WhereNow & { readonly game: LobbyGame }): "wait" | "go" | "other" {
  const { screen } = now;
  // On the way to a room of theirs the rooms tell of the other one by themselves.
  if (screen === "cup-table" || (game === "poker" && isAtRoomsTable(now))) return "other";
  if (screen !== "lobby" || account === "loading") return "wait";
  // Only an account can have a seat in the cup.
  if (account === "anonymous") return "go";
  if (cup.status === "loading") return "wait";
  return isDrawn(cup) ? WAY_BY_MATCH[ownMatch] : "go";
}

const isAtRoomsTable = ({ screen, isSeatedInRooms }: Pick<WhereNow, "screen" | "isSeatedInRooms">): boolean => screen === "classic-rooms" && isSeatedInRooms;

/** The screen where the tables of a game are. */
const screenOf = (game: LobbyGame): string => (game === "poker" ? "mp-lobby" : "classic-rooms");

export interface WayToTable {
  readonly isAtOther: boolean;
  /** Nothing the shell knows of stands between the lobby and a table. */
  readonly canAsk: boolean;
  readonly onRoomsSeat: (isSeated: boolean) => void;
}

/** Leads a player with an invitation on. `go` opens the screen of a game; who comes back from it to the lobby has given the table up. */
export function useWayToTable({ table, end }: InviteLink, where: Omit<WhereNow, "isSeatedInRooms">, go: (game: LobbyGame) => void): WayToTable {
  const [isSeatedInRooms, onRoomsSeat] = useState(false);
  const way = table === null ? "wait" : wayToTable({ ...where, game: table.game, isSeatedInRooms });
  const { screen } = where;
  const wasThereFor = useRef<Table | null>(null);
  const open = useRef(go);
  open.current = go;
  useEffect(() => {
    if (table === null) return;
    if (screen === screenOf(table.game)) wasThereFor.current = table;
    else if (way === "go" && wasThereFor.current === table) end();
    else if (way === "go") open.current(table.game);
  }, [table, screen, way, end]);
  return { isAtOther: way === "other", canAsk: wayToTable({ ...where, game: "poker", isSeatedInRooms }) !== "other", onRoomsSeat };
}

/** Who has only checked in may still play elsewhere until the cup begins. */
function isDrawn(cup: CupData): boolean {
  return inPlay(cup) && cup.status === "ready" && cup.cup.player.code !== "checked_in";
}
