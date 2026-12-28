import type { RoomStatus, RoomVisibility } from "@domino-poker/shared";

import { INVITE_GRACE_MS } from "../config.js";

/** Whether somebody with a seat is here, and since when that is so. */
export interface Presence {
  readonly isHere: boolean;
  readonly since: number;
}

/**
 * Until when the seat of somebody whose connection has been gone since `goneSince` is kept for them. A match keeps it
 * for `graceMs`, and so does a public room that waits while somebody else is here: nobody waits beside a ghost, and
 * whoever comes later has as long to meet the one who is away. A private room, and one with nobody in it, is kept longer.
 */
export function seatKeptUntil(room: { readonly visibility: RoomVisibility; readonly status: RoomStatus }, goneSince: number, others: readonly Presence[], graceMs: number): number {
  if (room.status === "IN_GAME") return goneSince + graceMs;
  const waiting = others.filter(({ isHere }) => isHere).map(({ since }) => since);
  if (room.visibility === "private" || waiting.length === 0) return goneSince + INVITE_GRACE_MS;
  return Math.max(goneSince, Math.min(...waiting)) + graceMs;
}
