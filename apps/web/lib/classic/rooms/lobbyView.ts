import type { Rules } from "@domino-poker/core/classic";
import type { classic } from "@domino-poker/shared";

import type { Four, Person } from "../scene";
import { personOf, type SeatWords } from "./roomScene";
import type { FreeAction } from "./roomScreen";

/**
 * The open rooms' list (design 05, "Saskarne"): a row per room of the lobby's
 * game, in the server's order (rooms with a free seat first, newest first), with
 * its owner, target, fee, state and four seat circles: a person's picture and
 * name, a bot, or a free seat with what it offers. Filtered to free rooms or rooms with a fee.
 */

export type LobbyFilter = "all" | "free" | "paid";

export type LobbySeat =
  | { readonly kind: "person"; readonly person: Person; readonly away: boolean }
  | { readonly kind: "bot"; readonly name: string }
  | { readonly kind: "free"; readonly action: Exclude<FreeAction, "addBot"> };

export interface LobbyRow {
  readonly id: string;
  readonly owner: Person;
  readonly target: number;
  readonly fee: number;
  readonly state: classic.ClassicRoomSummary["state"];
  readonly seats: Four<LobbySeat>;
}

export interface LobbyList {
  readonly rows: readonly LobbyRow[];
  readonly counts: { readonly [F in LobbyFilter]: number };
}

const KEEPS: { readonly [F in LobbyFilter]: (fee: number) => boolean } = {
  all: () => true,
  free: (fee) => fee === 0,
  paid: (fee) => fee > 0
};

interface LobbyContext {
  /** The game whose lobby it is: a room of the other one is not listed. */
  readonly game: Rules;
  readonly guest: boolean;
  readonly words: SeatWords;
}

export function lobbyRows(all: readonly classic.ClassicRoomSummary[], filter: LobbyFilter, context: LobbyContext): LobbyList {
  const rooms = all.filter((room) => (room.rules ?? "classic") === context.game);
  const count = (kept: LobbyFilter): number => rooms.filter((room) => KEEPS[kept](room.entryFee)).length;
  return {
    rows: rooms.filter((room) => KEEPS[filter](room.entryFee)).map((room) => rowOf(room, context)),
    counts: { all: rooms.length, free: count("free"), paid: count("paid") }
  };
}

function rowOf(room: classic.ClassicRoomSummary, context: LobbyContext): LobbyRow {
  const seat = (index: 0 | 1 | 2 | 3): LobbySeat => {
    const one = room.seats[index];
    if (one.kind === "human") return { kind: "person", person: personOf(one), away: one.away };
    if (one.kind !== "free") return { kind: "bot", name: `${context.words.bot} ${index + 1}` };
    if (room.state !== "WAITING") return { kind: "free", action: null };
    return { kind: "free", action: context.guest && room.entryFee > 0 ? "signIn" : "sit" };
  };
  const seats: Four<LobbySeat> = [seat(0), seat(1), seat(2), seat(3)];
  return {
    id: room.id,
    owner: personOf(room.owner),
    target: room.target,
    fee: room.entryFee,
    state: room.state,
    seats
  };
}
