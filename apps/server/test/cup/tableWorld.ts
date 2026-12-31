import type { PlayedRound } from "@domino-poker/analyst/playedRound";
import { shuffleMultiplayerDominoSet } from "@domino-poker/core/multiplayer";
import { cup } from "@domino-poker/shared";

import {
  CupTableHost,
  type CupTableCheckpoint,
  type CupTableInput,
  type CupTableUpdate
} from "../../src/cup/CupTableHost.js";
import { FakeClock } from "./fakeClock.js";
import { publicKeysOf } from "./keys.js";

/**
 * One cup table on a fake clock, driven the way the cup's manager will drive it:
 * open, start, commands by user id, presence, resume, time. Tests read only what
 * that caller is given: updates, checkpoints, the result and the two views.
 */

export const SEED: cup.MasterSeed = Uint8Array.from({ length: 32 }, (_, i) => (i * 41 + 7) & 0xff);
export const OTHER_SEED: cup.MasterSeed = Uint8Array.from({ length: 32 }, (_, i) => (i * 43 + 11) & 0xff);
export const PACE = { botPaceMs: 800, trickPauseMs: 1700 } as const;
export const MOVE_CLOCK = cup.CUP_CONFIG.moveClockMs;
export const DEAL_PAUSE = cup.CUP_CONFIG.dealPauseMs;
export const ROUND_PAUSE = cup.CUP_CONFIG.roundPauseMs;
/** The move clock and the engine's 1 ms of grace: the first instant a turn has timed out. */
export const TIMED_OUT = MOVE_CLOCK + 1;

export type Tile = cup.SeatTableView["you"]["hand"][number];

export interface TableOptions {
  /** Who sits where, seat 0 first; `null` is a bot. Default: four people. */
  readonly people?: readonly (string | null)[];
  readonly seed?: cup.MasterSeed;
  readonly cupId?: string;
  readonly stage?: number;
  readonly tableNo?: number;
  readonly dealAttempt?: number;
  readonly lightningSeats?: readonly cup.SeatNo[];
  readonly eyeTeams?: CupTableInput["eyeTeams"];
  /** Who of them gave to the cup. */
  readonly patrons?: readonly string[];
  /** Rounds of the match. Default: 3, to keep the many whole matches of these tests short. */
  readonly rounds?: number;
  /** How long after the table is opened it starts. Default: 0, it starts as it is opened. */
  readonly startsIn?: number;
  /** Leave checkpoints unacknowledged, as while the database write is still under way. */
  readonly holdCheckpoints?: boolean;
  readonly clock?: FakeClock;
  /**
   * A listener with a fault: asked at every call it receives (the nth of its
   * kind, from 1), it throws when this says so. It has taken the call in by then
   * (the update is in `updates`), but a checkpoint it throws on is not acknowledged.
   */
  readonly listenerThrows?: (during: ListenerCall, nth: number) => boolean;
  /** Called inside every update the table tells, as a caller that sends the views on at once would look at it. */
  readonly atUpdate?: (table: CupTableHost, update: CupTableUpdate) => void;
  /** What stands in for the manager's error log: "none" leaves it out, "throws" is itself broken. */
  readonly errorHandler?: "records" | "none" | "throws";
}

export type ListenerCall = "update" | "checkpoint" | "result";

export interface World {
  readonly clock: FakeClock;
  readonly input: CupTableInput;
  readonly table: CupTableHost;
  readonly updates: CupTableUpdate[];
  readonly checkpoints: CupTableCheckpoint[];
  readonly results: cup.MatchResult[];
  /** Each round that is over, as it was handed out to be kept; `undefined` where nobody chose anything. */
  readonly played: (PlayedRound | undefined)[];
  /** What the table reported about its listener's failures. */
  readonly listenerErrors: { readonly error: unknown; readonly during: ListenerCall }[];
}

export const FOUR = ["ann", "ben", "cid", "dan"] as const;

export function seatsOf(people: readonly (string | null)[]): cup.Table["seats"] {
  const seatAt = (seat: cup.SeatNo): cup.Seat => {
    const userId = people[seat];
    return typeof userId === "string" ? { kind: "user", seat, userId } : { kind: "filler", seat };
  };
  return [seatAt(0), seatAt(1), seatAt(2), seatAt(3)];
}

export function inputOf(options: TableOptions = {}): CupTableInput {
  const people = options.people ?? FOUR;
  const names = people.filter((userId): userId is string => typeof userId === "string");
  return {
    cupId: options.cupId ?? "cup-2026-W51",
    table: { stage: options.stage ?? 0, tableNo: options.tableNo ?? 7, seats: seatsOf(people) },
    masterSeed: options.seed ?? SEED,
    displayNames: Object.fromEntries(names.map((userId) => [userId, `${userId.toUpperCase()}!`])),
    // One uploaded picture among the presets: both kinds of key travel the same way.
    avatars: Object.fromEntries(names.map((userId) => [userId, userId === "ben" ? "custom:ben:7" : `avatar-${userId}`])),
    publicKeys: publicKeysOf(names),
    dealAttempt: options.dealAttempt ?? 0,
    ...(options.lightningSeats !== undefined ? { lightningSeats: options.lightningSeats } : {}),
    ...(options.eyeTeams !== undefined ? { eyeTeams: options.eyeTeams } : {}),
    ...(options.patrons !== undefined ? { patrons: options.patrons } : {}),
    // A test of a missing number must be able to pass `undefined` through.
    rounds: "rounds" in options ? (options.rounds as number) : 3,
    startsAt: (options.clock ?? new FakeClock()).now() + (options.startsIn ?? 0)
  };
}

function worldAround(
  options: TableOptions,
  input: CupTableInput,
  build: (deps: Parameters<typeof CupTableHost.open>[1]) => CupTableHost
): World {
  const clock = options.clock ?? new FakeClock();
  const updates: CupTableUpdate[] = [];
  const checkpoints: CupTableCheckpoint[] = [];
  const results: cup.MatchResult[] = [];
  const played: World["played"] = [];
  const listenerErrors: World["listenerErrors"] = [];
  const calls = { update: 0, checkpoint: 0, result: 0 };
  const fail = (during: ListenerCall): void => {
    calls[during] += 1;
    if (options.listenerThrows?.(during, calls[during]) === true) {
      throw new Error(`The listener failed during ${during} ${calls[during]}.`);
    }
  };
  const errorHandler = options.errorHandler ?? "records";
  const table: CupTableHost = build({
    clock: clock.now,
    createScheduler: clock.createScheduler,
    pace: PACE,
    listener: {
      onUpdate: (update) => {
        updates.push(update);
        options.atUpdate?.(table, update);
        fail("update");
      },
      onCheckpoint: (checkpoint, round) => {
        checkpoints.push(checkpoint);
        played.push(round);
        fail("checkpoint");
        if (options.holdCheckpoints !== true) {
          table.checkpointSaved(checkpoint.rounds.length);
        }
      },
      onResult: (result, round) => {
        results.push(result);
        played.push(round);
        fail("result");
      }
    },
    ...(errorHandler === "none"
      ? {}
      : {
          onListenerError: (error: unknown, during: ListenerCall) => {
            listenerErrors.push({ error, during });
            if (errorHandler === "throws") {
              throw new Error("The error handler failed too.");
            }
          }
        })
  });
  return { clock, input, table, updates, checkpoints, results, played, listenerErrors };
}

export function openTable(options: TableOptions = {}, openedBefore = false): World {
  const input = inputOf(options);
  return worldAround(options, input, (deps) => CupTableHost.open(input, deps, openedBefore));
}

/** A table rebuilt from a checkpoint as it comes back from the database: parsed JSON. */
export function restoreTable(checkpointJson: string, options: TableOptions = {}): World {
  const input = inputOf(options);
  return worldAround(options, input, (deps) => CupTableHost.restore(input, JSON.parse(checkpointJson), deps));
}

/** Runs the clock until the table's match is over. */
export function playOut(world: World): cup.MatchResult {
  world.clock.runUntil(() => world.table.state() === "complete");
  const result = world.table.result();
  if (result === undefined) {
    throw new Error("A complete table has no result.");
  }
  return result;
}

let requests = 0;
const nextRequestId = (): string => `req-${(requests += 1)}`;

/** Whose turn is open, as anyone at the table can see. */
export function turnOf(world: World): { readonly seat: number; readonly turnId: string } | undefined {
  const { game } = world.table.publicView();
  return game.turnId === undefined ? undefined : { seat: game.currentPlayerIndex, turnId: game.turnId };
}

export function userAt(world: World, seat: number): string | undefined {
  const at = world.input.table.seats[seat];
  return at?.kind === "user" ? at.userId : undefined;
}

/**
 * A person plays their turn from what their own view shows: bids 1, or plays the
 * first tile of the hand that the table accepts. Returns false when it is not
 * their turn. A refused try changes nothing, so trying tiles in order is safe.
 */
export function act(world: World, userId: string): boolean {
  const view = world.table.seatView(userId);
  if (view === undefined || view.game.turnId === undefined || view.game.currentPlayerIndex !== view.you.seat) {
    return false;
  }
  const turnId = view.game.turnId;
  if (view.game.phase === "bidding") {
    return world.table.command(userId, { type: "bid", requestId: nextRequestId(), turnId, bid: 1 }).ok;
  }
  for (const tile of view.you.hand) {
    for (const declaredNumber of [undefined, tile.side1, tile.side2]) {
      const played = world.table.command(userId, {
        type: "move",
        requestId: nextRequestId(),
        turnId,
        tile,
        ...(declaredNumber !== undefined ? { declaredNumber } : {})
      });
      if (played.ok) return true;
    }
  }
  throw new Error(`${userId} holds no tile the table accepts.`);
}

/**
 * Runs the clock until `done()` holds. While it does not, `players` act as
 * soon as their turn opens; everyone else is left to the clock.
 */
export function playWith(world: World, players: readonly string[], done: () => boolean): void {
  const doneOrActed = (): boolean => {
    if (done()) return true;
    const turn = turnOf(world);
    const userId = turn === undefined ? undefined : userAt(world, turn.seat);
    if (userId !== undefined && players.includes(userId)) {
      act(world, userId);
    }
    return done();
  };
  world.clock.runUntil(doneOrActed);
}

/** The 28 tiles of a deal in dealing order: seat 0's seven first. */
export function expectedDeal(input: CupTableInput, round: number, dealAttempt = input.dealAttempt): Tile[] {
  return shuffleMultiplayerDominoSet(
    cup.dealSeed(input.masterSeed, input.table.stage, input.table.tableNo, round, dealAttempt)
  );
}

/** What the people at the table hold, by seat; a bot's seat cannot be asked. */
export function handsOf(world: World): (readonly Tile[] | undefined)[] {
  return world.input.table.seats.map((seat) =>
    seat.kind === "user" ? world.table.seatView(seat.userId)?.you.hand : undefined
  );
}

/** Everything the table shows right now, as it would be sent: the public view and each person's own. */
export function sightOf(world: World): string {
  const own = world.input.table.seats.map((seat) => (seat.kind === "user" ? world.table.seatView(seat.userId) : null));
  return JSON.stringify({ everyone: world.table.publicView(), own });
}

export const tileName = (tile: Tile): string => `${tile.side1}-${tile.side2}`;

/** Every `{ side1, side2 }` anywhere in a value, as "a-b". */
export function tilesIn(value: unknown): string[] {
  if (value === null || typeof value !== "object") {
    return [];
  }
  const fields = value as Record<string, unknown>;
  const own = typeof fields.side1 === "number" && typeof fields.side2 === "number" ? [`${fields.side1}-${fields.side2}`] : [];
  return [...own, ...Object.values(fields).flatMap(tilesIn)];
}

export const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
