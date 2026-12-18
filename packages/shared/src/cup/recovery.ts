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
 * How a server opens a table it does not host. Every opening first claims the
 * next deal attempt in the database, so no two openings, by two servers or by
 * one after a crash, ever deal the same attempt; that number is the database's
 * to give, not decided here.
 *   start       no round of it is saved: it starts at `startsAt`. If its play had
 *               begun before the server went down, that is the instant it began,
 *               and round 1 is dealt anew at once. Otherwise it counts down to
 *               the stage's start, or, if that instant is behind it, for a whole
 *               gap from now: nobody plays without a countdown;
 *   checkpoint  rebuilt from the last round saved: the points of the rounds
 *               played are kept, and the round after them is dealt anew.
 */
export type TableOpening = { readonly kind: "start"; readonly startsAt: number } | { readonly kind: "checkpoint" };

export function tableOpening(input: {
  /** Whether a server opened the table before: its deal attempt in the database is above 0. */
  readonly openedBefore: boolean;
  /** Whether a round of it is saved. */
  readonly checkpoint: boolean;
  /** When play starts at every table of the stage, as the draw wrote it. */
  readonly stageStartsAt: number;
  /** The last instant a conductor was alive before this one took over; `undefined` if it is the same conductor. */
  readonly downSince: number | undefined;
  readonly now: number;
}): TableOpening {
  const { stageStartsAt, now } = input;
  if (input.checkpoint) {
    return { kind: "checkpoint" };
  }
  const began = input.openedBefore && stageStartsAt <= (input.downSince ?? now);
  return { kind: "start", startsAt: began || stageStartsAt > now ? stageStartsAt : now + CUP_CONFIG.gapMs };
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
