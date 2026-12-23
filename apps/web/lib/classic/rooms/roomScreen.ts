import type { Seat } from "@domino-poker/core/classic";
import type { PublicLoadout } from "@domino-poker/shared";

import type { Four, SeatLook } from "../scene";
import type { HeldRoom } from "./roomsState";
import { seatLooks, type SeatWords } from "./roomScene";

/**
 * What a room's table shows around its match (design 05, "Saskarne"): the seats
 * before a match with what the player may do at each, the room's clocks, and
 * what leaving costs. Pure: the room held and the time in. Seats are turned as
 * the match's are, the player's own at the bottom.
 */

/** What a free seat offers the player looking at it. */
export type FreeAction =
  /** Sit down here (a watcher, while the room waits). */
  | "sit"
  /** The owner puts a bot here (J3). */
  | "addBot"
  /** A guest at a room with a fee: sitting needs an account (J20). */
  | "signIn"
  | null;

export type SeatSlot =
  | { readonly kind: "person"; readonly seat: Seat; readonly look: SeatLook; readonly pending: boolean }
  | { readonly kind: "bot"; readonly seat: Seat; readonly look: SeatLook; readonly removable: boolean }
  | { readonly kind: "free"; readonly seat: Seat; readonly action: FreeAction };

/**
 * What follows a match's result, and in how many seconds. `choice`: the owner
 * chooses to play again or to close the room, or the room closes (J13).
 * `closing`: the owner left the match, so there is nobody to choose, and the
 * room closes once its result has been shown (J14).
 */
export interface AfterResult {
  readonly kind: "choice" | "closing";
  readonly seconds: number;
}

/**
 * What leaving the room means, and so what is asked first. `none`: nothing to
 * ask (a watcher, a player after the match); `refund`: the fee comes back;
 * `forfeit`: the fee is lost and a bot plays the seat (J9); `close`: the owner
 * closes the room for everyone (05, "Gaita" 6); `forfeitClose`: both (J14).
 */
export type LeaveKind = "none" | "refund" | "forfeit" | "close" | "forfeitClose";

export interface RoomScreen {
  /** `seats`: the seats and the room's moments; `match`: the match's table. */
  readonly stage: "seats" | "match";
  readonly owner: boolean;
  readonly seats: Four<SeatSlot>;
  readonly filled: number;
  /** Seconds to the start (`COUNTDOWN`) or the rematch (`REMATCH`). */
  readonly countdown: number | null;
  /** After the match (`RESULT`): what the room waits for; otherwise `null`. */
  readonly after: AfterResult | null;
  /** Seconds until a waiting room that does not fill closes (K13). */
  readonly expires: number | null;
  /** Seconds until the room closes unless its absent owner comes back (J4). */
  readonly ownerAway: number | null;
  readonly leave: LeaveKind;
}

export interface ScreenContext {
  readonly guest: boolean;
  readonly words: SeatWords;
}

const BEFORE_MATCH: ReadonlySet<string> = new Set(["WAITING", "COUNTDOWN", "REMATCH"]);

function seconds(time: number | undefined, at: number): number | null {
  return time === undefined ? null : Math.max(0, Math.ceil((time - at) / 1000));
}

export function roomScreen(room: HeldRoom, now: number, context: ScreenContext): RoomScreen {
  const { view, you } = room;
  const at = now + room.offset;
  const owner = you !== null && you === view.ownerSeat;
  const looks = seatLooks(view, null, context.words);
  const slot = (shown: Seat): SeatSlot => slotOf(room, seatAt(shown, you), looks, owner, context.guest);
  return {
    stage: stageOf(room),
    owner,
    seats: [slot(0), slot(1), slot(2), slot(3)],
    filled: view.seats.filter((one) => one.kind !== "free").length,
    ...timesOf(view, at),
    ownerAway: seconds(view.ownerAwayUntil, at),
    leave: leaveKind(room, owner)
  };
}

/** What the room's owner wears; nothing for a guest, and once the owner has left the match. */
export function ownerLoadout({ ownerSeat, seats }: HeldRoom["view"]): PublicLoadout | undefined {
  const owner = ownerSeat === null ? undefined : seats[ownerSeat];
  return owner?.kind === "human" ? owner.loadout : undefined;
}

/** The room's seat shown at a place of the table, the client's own at the bottom. */
function seatAt(shown: Seat, you: Seat | null): Seat {
  return ((shown + (you ?? 0)) % 4) as Seat;
}

/** What a seat shows: its person, its bot (the owner may take it away before the match), or a free place. */
function slotOf(room: HeldRoom, seat: Seat, looks: Four<SeatLook>, owner: boolean, guest: boolean): SeatSlot {
  const one = room.view.seats[seat];
  const look = looks[seat];
  if (one.kind === "human") return { kind: "person", seat, look, pending: one.pending };
  if (one.kind !== "free") return { kind: "bot", seat, look, removable: owner && BEFORE_MATCH.has(room.view.state) };
  return { kind: "free", seat, action: freeAction(room, owner, guest) };
}

/** The table's match is shown while it is played and while its result is; before, the seats. */
function stageOf(room: HeldRoom): RoomScreen["stage"] {
  const state = room.view.state;
  return (state === "PLAYING" || state === "RESULT") && room.table !== null ? "match" : "seats";
}

/** The seconds left of the room's moment: the countdown, what follows the result, or the wait before the room expires. */
function timesOf(view: HeldRoom["view"], at: number): Pick<RoomScreen, "countdown" | "after" | "expires"> {
  return {
    countdown: view.state === "COUNTDOWN" || view.state === "REMATCH" ? seconds(view.startsAt, at) : null,
    after: view.state === "RESULT" ? afterResult(view, at) : null,
    expires: view.state === "WAITING" ? seconds(view.expiresAt, at) : null
  };
}

/** A result with no owner's seat is the room's last (J14): its time is the time to the close. */
function afterResult(view: HeldRoom["view"], at: number): AfterResult {
  return { kind: view.ownerSeat === null ? "closing" : "choice", seconds: seconds(view.decideBy, at) ?? 0 };
}

function freeAction(room: HeldRoom, owner: boolean, guest: boolean): FreeAction {
  if (room.view.state !== "WAITING") return null;
  if (owner) return "addBot";
  if (room.you !== null) return null;
  return guest && room.view.entryFee > 0 ? "signIn" : "sit";
}

function leaveKind(room: HeldRoom, owner: boolean): LeaveKind {
  const state = room.view.state;
  if (room.you === null) return "none";
  if (state === "PLAYING") return owner ? "forfeitClose" : "forfeit";
  if (owner) return "close";
  return state === "RESULT" ? "none" : "refund";
}
