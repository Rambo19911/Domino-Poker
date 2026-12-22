import type { classic, cup, PublicLoadout } from "@domino-poker/shared";

import type { ClosedRoom, LastResultRoom, MatchSeat, OpenSeat, PlayerId, ResultRoom, ResultSeat, Room, Seat } from "./room.js";
import { seatOf } from "./roomParts.js";

/**
 * What a room shows (design 05, "Reāllaiks"): the view its seated and its
 * viewers are sent, and the summary the lobby lists. Pure: a room and the
 * profiles of the people in it in, a message's body out. A seat shows a person
 * by their profile only, never an account or an entry id.
 */

/** A person as everyone sees them: the account's username or a guest's generated id, an avatar, and what they wear. */
export interface Profile {
  readonly name: string;
  readonly avatar: string | null;
  /** Missing for a guest, and until it has been read. */
  readonly loadout?: PublicLoadout | undefined;
}

export type Profiles = ReadonlyMap<PlayerId, Profile>;

export type LiveRoom = Exclude<Room, ClosedRoom>;

const NAMELESS: Profile = { name: "", avatar: null };

type AnySeat = OpenSeat | MatchSeat | ResultSeat;

type ProfileOf = (playerId: PlayerId) => Profile;

function seatView(seat: AnySeat, profileOf: ProfileOf): classic.ClassicRoomSeat {
  switch (seat.kind) {
    case "free":
    case "bot":
    case "leaverBot":
      return { kind: seat.kind };
    default:
      return { kind: "human", ...profileOf(seat.player.id), pending: seat.kind === "reserved", away: seat.kind === "human" && !seat.connected };
  }
}

function seatsView(room: LiveRoom, profileOf: ProfileOf): classic.ClassicRoomView["seats"] {
  const seats: readonly AnySeat[] = room.seats;
  const [a, b, c, d] = seats.map((seat) => seatView(seat, profileOf));
  return [a!, b!, c!, d!];
}

/** What a client is shown of the room's state: the instants it counts down to, a match's bank, a finished match's payout. */
function moments(room: LiveRoom): Partial<classic.ClassicRoomView> {
  const away = "ownerGoneAt" in room && room.ownerGoneAt !== null ? { ownerAwayUntil: room.ownerGoneAt } : {};
  switch (room.state) {
    case "WAITING":
      return { expiresAt: room.expiresAt, ...away };
    case "COUNTDOWN":
    case "REMATCH":
      return { startsAt: room.startsAt, ...away };
    case "RESULT":
      return { decideBy: room.decideBy, ...paid(room), ...away };
    case "LAST_RESULT":
      return { decideBy: room.closesAt, ...paid(room) };
    case "PLAYING":
      return { pot: room.pot };
  }
}

function paid(room: ResultRoom | LastResultRoom): Pick<classic.ClassicRoomView, "payout"> {
  return room.payout === null ? {} : { payout: room.payout };
}

/**
 * The state a client is told. A room's last result (J14) is a result to it,
 * one with no owner's seat: `decideBy` is then when the room closes.
 */
function shownState(room: LiveRoom): classic.ClassicRoomView["state"] {
  return room.state === "LAST_RESULT" ? "RESULT" : room.state;
}

export function roomView(room: LiveRoom, profiles: Profiles): classic.ClassicRoomView {
  return {
    id: room.id,
    state: shownState(room),
    target: room.target,
    entryFee: room.fee,
    ownerSeat: seatOf(room.seats, room.owner) ?? null,
    seats: seatsView(room, (playerId) => profiles.get(playerId) ?? NAMELESS),
    ...moments(room)
  };
}

/** `you` of a room message: the receiver's seat, if they hold one. */
export function seatOfPlayer(room: LiveRoom, playerId: PlayerId): Seat | null {
  return seatOf(room.seats, playerId) ?? null;
}

/** Without what people wear: the list goes to everyone in the lobby after every change, and shows no looks. */
export function roomSummary(room: LiveRoom, profiles: Profiles): classic.ClassicRoomSummary {
  const profileOf: ProfileOf = (playerId) => {
    const { name, avatar } = profiles.get(playerId) ?? NAMELESS;
    return { name, avatar };
  };
  return {
    id: room.id,
    owner: profileOf(room.owner),
    target: room.target,
    entryFee: room.fee,
    state: shownState(room),
    seats: seatsView(room, profileOf)
  };
}

function hasFreeSeat(room: LiveRoom): boolean {
  const seats: readonly AnySeat[] = room.seats;
  return seats.some((seat) => seat.kind === "free");
}

/** 05, "Saskarne": rooms with a free seat first, then the rest; newest first within each. */
export function listOrder(a: { readonly room: LiveRoom; readonly createdAt: number }, b: { readonly room: LiveRoom; readonly createdAt: number }): number {
  return Number(hasFreeSeat(b.room)) - Number(hasFreeSeat(a.room)) || b.createdAt - a.createdAt;
}

/** A line of the room's chat as Classic shows it: its author by name and seat, never by account. */
export function chatLine(line: cup.TableChatMessage): classic.ClassicChatLine {
  const { author } = line;
  return { id: line.id, at: line.at, text: line.text, author: { name: author.name, seat: author.role === "seat" ? author.seat : null } };
}
