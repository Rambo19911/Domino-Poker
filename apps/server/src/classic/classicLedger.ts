import type { Seat } from "./room.js";

/**
 * Every Classic key (design 07, "Atslēgas"), built here and nowhere else. The
 * ledger applies one `(userId, reason, ref)` once, so these formats are what
 * makes a fee, its refund and a payout happen exactly once.
 *
 * The room's id is a uuid the shell gives it, and a room counts its seat
 * takings and its matches, so both ids below are unique by construction: the
 * n-th seat taking of a room is never the m-th, whoever sits and wherever.
 */

/** `classic_entry` and `classic_refund`: one per seat taking, never reused. */
export function entryIdOf(roomId: string, seat: Seat, taking: number): string {
  return `${roomId}:e${taking}:s${seat}`;
}

/** One per match of a room. */
export function matchIdOf(roomId: string, match: number): string {
  return `${roomId}:m${match}`;
}

/** `classic_payout`: `<matchId>:<seat>`. */
export function payoutRef(matchId: string, seat: Seat): string {
  return `${matchId}:${seat}`;
}
