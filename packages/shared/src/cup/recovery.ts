/**
 * A cup when its server stops: how long nobody conducted it and what that
 * means, how a table of the stage it is in is opened by a server, and when a
 * table that should have moved on is stuck. Pure: instants in, decisions out.
 *
 * "Down" is measured from the database alone: the conductor writes that it is
 * alive at every pass (`cup_conductor.alive_at`), so the time since the last
 * such write is the time nobody conducted a cup, whether the process was gone,
 * hung, or could not reach the database.
 */
import { CUP_CONFIG } from "./config.js";

/**
 * What a time without a conductor does to a running cup:
 *   none      shorter than `pauseAfterMs`: nobody notices;
 *   paused    from `pauseAfterMs` on: the tables say so, and a move clock that
 *             runs out meanwhile hands no seat to the autopilot;
 *   too_long  longer than `recoveryLimitMs`: the cup is cancelled and every
 *             fee goes back.
 */
export type Outage = "none" | "paused" | "too_long";

/** `aliveAt` is the last instant a conductor wrote that it was alive; `undefined` if none ever did. */
export function outage(aliveAt: number | undefined, now: number): Outage {
  const down = aliveAt === undefined ? 0 : now - aliveAt;
  if (down > CUP_CONFIG.recoveryLimitMs) {
    return "too_long";
  }
  return down >= CUP_CONFIG.pauseAfterMs ? "paused" : "none";
}

/**
 * How a server opens a table it does not host. Every opening claims the next
 * deal attempt and saves it before anything is dealt, so no two openings, by
 * two servers or by one after a crash, ever deal the same attempt.
 *   draw        the first opening: the players have seen nothing of it yet;
 *   again       opened before and no round of it is saved: it counts down again
 *               from now, or, if its play had begun, deals round 1 anew at once;
 *   checkpoint  rebuilt from the last round saved: the points of the rounds
 *               played are kept, and the round after them is dealt anew.
 */
export type TableOpening =
  | { readonly kind: "draw" | "again"; readonly dealAttempt: number; readonly startsAt: number }
  | { readonly kind: "checkpoint"; readonly dealAttempt: number };

export function tableOpening(input: {
  /** The deal attempt the database holds: 0 until a server first opened the table. */
  readonly dealAttempt: number;
  /** Whether a round of it is saved. */
  readonly checkpoint: boolean;
  /** When play starts at every table of the stage, as the draw wrote it. */
  readonly stageStartsAt: number;
  /** The last instant a conductor was alive before this one took over; `undefined` if it is the same conductor. */
  readonly downSince: number | undefined;
  readonly now: number;
}): TableOpening {
  const { stageStartsAt, now } = input;
  const dealAttempt = input.dealAttempt + 1;
  if (input.checkpoint) {
    return { kind: "checkpoint", dealAttempt };
  }
  if (input.dealAttempt === 0) {
    return { kind: "draw", dealAttempt, startsAt: stageStartsAt > now ? stageStartsAt : now + CUP_CONFIG.gapMs };
  }
  const began = stageStartsAt <= (input.downSince ?? now);
  return { kind: "again", dealAttempt, startsAt: began ? stageStartsAt : now + CUP_CONFIG.gapMs };
}

/**
 * What a live table waits for, and the instant it is due: its start, the end
 * of a deal pause, the next deal, a move the server makes, or a person's move
 * clock. `checkpoint`: the round is over and its save is awaited; it is due
 * when the round's result has been shown for its pause.
 */
export interface TableWait {
  readonly kind: "start" | "deal_pause" | "next_deal" | "server_move" | "move_clock" | "checkpoint";
  readonly at: number;
}

/** How long past what it waits for a table may be before it counts as stuck: a busy server is late by less. */
export const STALL_MARGIN_MS = 5_000;

export function isStalled(wait: TableWait, now: number): boolean {
  return now > wait.at + STALL_MARGIN_MS;
}
