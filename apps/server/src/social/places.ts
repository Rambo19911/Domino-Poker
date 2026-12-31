import type { PublicKey, social } from "@domino-poker/shared";

import type { ClassicRooms, OpenRoom } from "../classic/ClassicRooms.js";
import { holders } from "../classic/roomCell.js";
import type { CupTables } from "../cup/CupTables.js";
import type { WebSocketGateway } from "../net/WebSocketGateway.js";
import type { Room } from "../rooms/LobbyManager.js";
import type { RoomManager } from "../rooms/RoomManager.js";

/** The games of this server, as far as they are asked who sits where. */
export interface PlaceSources {
  readonly poker: Pick<RoomManager, "listRooms" | "findRoom">;
  /** Whose the seats of those rooms are. */
  readonly sessions: Pick<WebSocketGateway, "getSeatProfile" | "isOnline">;
  readonly classic?: Pick<ClassicRooms, "open"> | undefined;
  readonly cup?: Pick<CupTables, "playing"> | undefined;
  /** Who has their game of the day open and not over. */
  readonly league?: { readonly playing: () => readonly PublicKey[] } | undefined;
  /** Not while an update comes: then no table leads to a game, and nobody is called to one. */
  readonly mayStartGame: () => boolean;
}

/** A room of any game, in what matters to a friend of somebody there. Its code is never read. */
interface Table {
  readonly kind: Waiting["kind"];
  readonly roomId: string;
  readonly fee: number;
  readonly isPrivate: boolean;
  /** Else a match is on, or comes by itself. */
  readonly isWaiting: boolean;
  readonly seats: number;
  /** People, guests too; a bot is nobody. */
  readonly taken: number;
  /** Who comes now gets a seat. */
  readonly hasSeat: boolean;
  /** The accounts that sit there. */
  readonly who: readonly PublicKey[];
}

type Waiting = Extract<social.Place, { readonly state: "waiting" }>;

/** A place, and how much it says of where somebody with several of them is: the highest counts, and the first of equal ones. */
interface Shown {
  readonly place: social.Place;
  readonly weight: number;
}

/** A game holds a person; a room that waits only keeps a chair for them, and says most if a friend can come. */
const WEIGHT = { hidden: 0, waits: 1, open: 2, plays: 3 } as const;

/**
 * Where everybody with an account sits, by their public key; whoever is not named sits nowhere.
 *
 * A match keeps its people for as long as it keeps their seat, also while their connection is lost, so nobody jumps
 * out of it and back by loading the page anew. In a room that waits only those are who are there: a friend would
 * come to an empty table. A room after which nothing comes is no place any more, though its result is still shown.
 */
export function placesOf(sources: PlaceSources): ReadonlyMap<PublicKey, social.Place> {
  const best = new Map<PublicKey, Shown>();
  const sits = (who: PublicKey, shown: Shown): void => {
    const before = best.get(who);
    if (before === undefined || shown.weight > before.weight) best.set(who, shown);
  };
  sources.cup?.playing().forEach((who) => sits(who, { place: { kind: "cup" }, weight: WEIGHT.plays }));
  const mayJoin = sources.mayStartGame();
  for (const table of tablesOf(sources)) {
    const shown = shownOf(table, mayJoin);
    table.who.forEach((who) => sits(who, shown));
  }
  // The last: this game waits for its one player, and a match with others does not.
  sources.league?.playing().forEach((who) => sits(who, { place: { kind: "league" }, weight: WEIGHT.plays }));
  return new Map([...best].map(([who, { place }]) => [who, place]));
}

function tablesOf({ poker, sessions, classic }: PlaceSources): readonly Table[] {
  const rooms = classic?.open() ?? [];
  return [...poker.listRooms().map(({ id }) => pokerTable(poker.findRoom(id), sessions)), ...rooms.filter(({ room }) => room.state !== "LAST_RESULT").map(classicTable)];
}

/** Of a private room nothing is told, not even whether it waits. */
function shownOf({ kind, roomId, fee, isPrivate, isWaiting, seats, taken, hasSeat }: Table, mayJoin: boolean): Shown {
  if (isPrivate) return { place: { kind: "private" }, weight: isWaiting ? WEIGHT.hidden : WEIGHT.plays };
  if (!isWaiting) return { place: { kind, state: "playing" }, weight: WEIGHT.plays };
  const join = hasSeat && mayJoin ? { roomId, fee } : null;
  return { place: { kind, state: "waiting", taken, seats, join }, weight: join === null ? WEIGHT.waits : WEIGHT.open };
}

/** A friend may take a bot's seat here. */
function pokerTable({ id, entryFee, visibility, status, seats }: Pick<Room, "id" | "entryFee" | "visibility" | "status" | "seats">, sessions: PlaceSources["sessions"]): Table {
  const isWaiting = status === "WAITING";
  const people = seats.flatMap(({ kind, playerId }) => (kind === "human" && playerId !== undefined ? [playerId] : []));
  const there = people.filter((clientId) => !isWaiting || sessions.isOnline(clientId));
  return {
    kind: "poker",
    roomId: id,
    fee: entryFee,
    isPrivate: visibility === "private",
    isWaiting,
    seats: seats.length,
    taken: people.length,
    hasSeat: people.length < seats.length,
    who: there.flatMap((clientId) => sessions.getSeatProfile(clientId)?.publicKey ?? [])
  };
}

/** Classic Domino or All Fives: public rooms only, and only their owner takes a bot off its seat. */
function classicTable({ room, profiles }: OpenRoom): Table {
  // From the countdown to the last result nobody can sit down: for a friend all of it is one game.
  const isWaiting = room.state === "WAITING";
  const people = holders(room);
  // Whoever loses the connection to a room that waits loses the seat at once, but for the owner, who has some seconds to come back.
  const gone = isWaiting && room.ownerGoneAt !== null ? room.owner : undefined;
  return {
    kind: room.rules,
    roomId: room.id,
    fee: room.fee,
    isPrivate: false,
    isWaiting,
    seats: room.seats.length,
    taken: people.length,
    hasSeat: room.seats.some(({ kind }) => kind === "free"),
    who: people.filter((playerId) => playerId !== gone).flatMap((playerId) => profiles.get(playerId)?.publicKey ?? [])
  };
}
