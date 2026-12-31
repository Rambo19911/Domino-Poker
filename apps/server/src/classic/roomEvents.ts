import type { CloseReason, Player, PlayerId, Rules, Seat, Seats } from "./room.js";

/**
 * What can happen to a room, already parsed (`roomInput.ts`). A command comes
 * from a player and may be refused, with the refusal sent to that player. A
 * signal comes from the shell and is never refused: a player's connection
 * count fell to or rose from zero, a debit settled, a timer woke, the table
 * finished, an admin or a deploy closed the room.
 */
export type Command =
  | { readonly type: "SIT"; readonly seat: Seat }
  | { readonly type: "ADD_BOT"; readonly seat: Seat }
  | { readonly type: "REMOVE_BOT"; readonly seat: Seat }
  | { readonly type: "LEAVE" }
  | { readonly type: "PLAY_AGAIN" };

export type RoomEvent =
  | { readonly type: "COMMAND"; readonly player: Player; readonly command: Command }
  | { readonly type: "DISCONNECT"; readonly playerId: PlayerId }
  | { readonly type: "RECONNECT"; readonly playerId: PlayerId }
  /** The debit of `entryId` finished: `ok` = the fee was taken (07, `ENTRY_SETTLED`). */
  | { readonly type: "ENTRY_SETTLED"; readonly entryId: string; readonly ok: boolean }
  /** A deadline may have come. Which one is the room's to know, so a stale timer is harmless. */
  | { readonly type: "TIMER" }
  /** The table's last round is over. `standings[0]` is 1st place (R12). `deleted`: who of the seated has no account any more. */
  | { readonly type: "MATCH_ENDED"; readonly matchId: string; readonly standings: readonly Seat[]; readonly deleted: readonly PlayerId[] }
  /** A deploy (J22, K10) or an admin (J25, K11) closes the room with a full refund. */
  | { readonly type: "CLOSE"; readonly reason: Extract<CloseReason, "maintenance" | "admin"> };

export type RoomEventType = RoomEvent["type"];

export type RejectCode =
  | "wrong_state"
  | "seat_taken"
  | "already_seated"
  | "not_seated"
  | "not_owner"
  | "not_a_bot"
  | "guests_free_only"
  | "insufficient_coins";

/** A human or a bot at the start of a match, for the table. Whether a human is registered decides their results (J21). */
export type MatchPlayer = { readonly kind: "human"; readonly playerId: PlayerId; readonly registered: boolean } | { readonly kind: "bot" };

/**
 * What the shell must do, as data. The order in the list is the order to do it in.
 * Money: `debit` takes a fee (`classic_entry`, ref `entryId`), `refund` returns it
 * (`classic_refund`, same ref); `bank`, `forfeit` and `settleBank` move hold rows
 * (`held` → `banked` → `forfeited` / `paid`) without moving coins; `payout` pays
 * (`classic_payout`, ref `<matchId>:<seat>`); `burn` records what nobody gets.
 */
export type Effect =
  | { readonly kind: "debit"; readonly entryId: string; readonly seat: Seat; readonly userId: PlayerId; readonly amount: number }
  | { readonly kind: "refund"; readonly entryId: string; readonly userId: PlayerId; readonly amount: number }
  | { readonly kind: "bank"; readonly matchId: string; readonly entryIds: readonly string[]; readonly pot: number }
  | { readonly kind: "forfeit"; readonly matchId: string; readonly entryId: string }
  | { readonly kind: "settleBank"; readonly matchId: string; readonly entryIds: readonly string[] }
  | { readonly kind: "payout"; readonly matchId: string; readonly ref: string; readonly userId: PlayerId; readonly amount: number }
  | { readonly kind: "burn"; readonly matchId: string; readonly amount: number }
  | { readonly kind: "startMatch"; readonly matchId: string; readonly rules: Rules; readonly target: number; readonly players: Seats<MatchPlayer> }
  | { readonly kind: "botTakesOver"; readonly matchId: string; readonly seat: Seat }
  | { readonly kind: "autopilot"; readonly matchId: string; readonly seat: Seat; readonly on: boolean }
  | { readonly kind: "cancelMatch"; readonly matchId: string }
  /** The room's one timer: wake it with `TIMER` at `at`; `null` = no timer. */
  | { readonly kind: "timer"; readonly at: number | null }
  /** Send the room view to the seated and the viewers. */
  | { readonly kind: "changed" }
  | { readonly kind: "closed"; readonly reason: CloseReason }
  /** The room is closed and owes nothing: drop it. */
  | { readonly kind: "forget" }
  | { readonly kind: "reject"; readonly playerId: PlayerId; readonly code: RejectCode };

export interface Step<R> {
  readonly room: R;
  readonly effects: readonly Effect[];
}
