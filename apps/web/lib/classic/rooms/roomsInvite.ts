"use client";

import type { Seat } from "@domino-poker/core/classic";
import type { classic } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import type { InviteLink, InviteWord, Table } from "../../shell/useInviteLink";
import { useUpdateState } from "../../update/UpdateContext";
import type { ClassicLiveSnapshot } from "./classicLive";
import type { Notice, RoomsState, RoomView } from "./roomsState";
import { seatKnown } from "./seatHold";
import type { ClassicRooms } from "./useClassicRooms";

/**
 * The way of a player to a seat in a friend's room of Classic Domino or All Fives. This server takes the fee as somebody
 * sits down, so the room is looked at first: in one that costs nothing the page sits at the first free seat, and one
 * with a fee is only shown, for the player to press a seat of it.
 */

export type RoomsInviteStep =
  /** For the connection, or for an answer. */
  | { readonly kind: "wait" }
  | { readonly kind: "look" }
  | { readonly kind: "sit"; readonly seat: Seat }
  /** The player sits there, or sees the room and does the rest by themselves. */
  | { readonly kind: "over" }
  | { readonly kind: "say"; readonly what: InviteWord };

export interface RoomsInviteSight {
  /** Null: the player is on the way to none of these rooms. */
  readonly roomId: string | null;
  readonly snapshot: ClassicLiveSnapshot;
  /** The room was asked for: what the screen has to tell is an answer to that. */
  readonly asked: boolean;
  /** The room as it was when a seat of it was asked for. */
  readonly tried: RoomView | null;
  readonly guest: boolean;
  /** Null: not known yet. */
  readonly balance: number | null;
  /** An update comes, and holds every start. */
  readonly startsHeld: boolean;
}

const say = (what: InviteWord): RoomsInviteStep => ({ kind: "say", what });
const WAIT: RoomsInviteStep = { kind: "wait" };
const OVER: RoomsInviteStep = { kind: "over" };

export function roomsInviteStep(sight: RoomsInviteSight): RoomsInviteStep {
  const { roomId, snapshot, asked } = sight;
  if (roomId === null || !hasHeard(snapshot)) return WAIT;
  const { state } = snapshot;
  const { room } = state;
  const answer = asked ? state.notice : null;
  if (room === null) return beforeRoom(roomId, state, answer, sight);
  const isThere = room.view.id === roomId;
  if (room.you !== null) return isThere ? OVER : say("other");
  return isThere ? atRoom(room.view, state, answer, sight) : beforeRoom(roomId, state, answer, sight);
}

/** The server is there, and has said whether the player sits somewhere. */
const hasHeard = ({ link, state }: ClassicLiveSnapshot): boolean => link === "open" && seatKnown(state) !== null;

function beforeRoom(roomId: string, state: RoomsState, answer: Notice | null, { startsHeld }: RoomsInviteSight): RoomsInviteStep {
  if (answer !== null) return afterNotice(answer, startsHeld) ?? WAIT;
  return state.opening === roomId ? WAIT : { kind: "look" };
}

function atRoom(view: RoomView, state: RoomsState, answer: Notice | null, sight: RoomsInviteSight): RoomsInviteStep {
  if (view.state !== "WAITING" && view.state !== "COUNTDOWN") return say("begun");
  const seat = view.seats.findIndex(({ kind }) => kind === "free");
  if (seat === -1) return say("full");
  if (view.entryFee > 0) return beforePaying(view.entryFee, sight);
  const refused = answer === null ? null : afterNotice(answer, sight.startsHeld);
  if (refused !== null) return refused;
  return state.asked !== null || view === sight.tried ? WAIT : { kind: "sit", seat: seat as Seat };
}

/** The room itself asks a guest to sign in. */
function beforePaying(fee: number, { guest, balance }: RoomsInviteSight): RoomsInviteStep {
  if (guest) return OVER;
  if (balance === null) return WAIT;
  return balance < fee ? say("tooDear") : OVER;
}

const REFUSALS: Partial<Readonly<Record<classic.ClassicErrorCode, InviteWord>>> = { room_not_found: "gone", already_seated: "other", busy_elsewhere: "other" };

/** What a refusal means on the way; null: somebody was faster, and what the room is like now comes by itself. Any other one the rooms tell in their own words. */
function afterNotice(notice: Notice, startsHeld: boolean): RoomsInviteStep | null {
  if (notice.kind === "closed") return say("gone");
  if (notice.code === "wrong_state" && startsHeld) return say("later");
  if (notice.code === "seat_taken" || notice.code === "wrong_state") return null;
  const what = REFUSALS[notice.code];
  return what === undefined ? OVER : say(what);
}

/** The rooms' table of an invitation; null: none, or one of Domino Poker. */
export const roomOf = (table: Table | null): string | null => (table === null || table.game === "poker" ? null : table.roomId);

/** Takes the steps to the room of the invitation, and ends it there. It gives what the player is told instead; null: nothing. */
export function useRoomsInvite({ table, end }: InviteLink, { live, snapshot }: ClassicRooms, { guest, balance }: Pick<RoomsInviteSight, "guest" | "balance">): InviteWord | null {
  const { startsHeld } = useUpdateState();
  const [askedFor, setAskedFor] = useState<Table | null>(null);
  const [tried, setTried] = useState<RoomView | null>(null);
  const roomId = roomOf(table);
  const { state } = snapshot;
  const step = roomsInviteStep({ roomId, snapshot, asked: askedFor === table, tried, guest, balance, startsHeld });
  const seat = step.kind === "sit" ? step.seat : null;

  // `state`: what was held may be forgotten between two looks.
  useEffect(() => {
    if (step.kind !== "look" || roomId === null) return;
    live.local({ type: "dismiss" });
    live.view(roomId);
    setAskedFor(table);
  }, [step.kind, state, roomId, table, live]);
  useEffect(() => {
    if (seat === null || roomId === null) return;
    live.local({ type: "dismiss" });
    live.sit(roomId, seat);
    setTried(state.room?.view ?? null);
  }, [seat, state, roomId, live]);
  useEndWhen(step.kind === "over", end);

  return step.kind === "say" ? step.what : null;
}

function useEndWhen(isOver: boolean, end: () => void): void {
  useEffect(() => {
    if (isOver) end();
  }, [isOver, end]);
}
