/**
 * One table of a stage while its match is played: what it reports when the
 * match is over and what may be seen of it meanwhile. Pure: rows in, shapes out.
 *
 * The views are built from the game's own snapshots, which are already cut down
 * to what a viewer may know (`createPublicSnapshot`, `createPlayerSnapshot`).
 * Nothing here ever holds the full game state, so it has no hand to leak.
 */
import type { PlayerSnapshot, PublicSnapshot } from "@domino-poker/core/multiplayer";

import type { Control, Presence, SeatControl } from "./control.js";
import type { FillerSeat, SeatNo, UserSeat } from "./draw.js";
import { rankTable, type RankedSeat, type Score, type SeatResult } from "./rank.js";
import { tieKey, type MasterSeed } from "./seed.js";

/** One value per seat, seat 0 first. */
export type Four<T> = readonly [T, T, T, T];

export interface TableKey {
  readonly cupId: string;
  /** Index of the stage, from 0. */
  readonly stage: number;
  /** From 1. */
  readonly tableNo: number;
}

/**
 * A seat while the match is played. A person's seat has a name frozen at the
 * draw, control and presence; a bot's seat has none of them.
 */
export type SeatAtTable =
  | (UserSeat & { readonly displayName: string; readonly control: SeatControl; readonly presence: Presence })
  | FillerSeat;

/** What one seat did in one round. */
export interface RoundSeat {
  readonly bid: number;
  readonly tricksWon: number;
  /** Points the round gave the seat; may be negative. */
  readonly points: number;
}

export interface RoundRecord {
  /** From 1. */
  readonly round: number;
  /** Which deal of the round was played: `dealSeed(seed, stage, tableNo, round, dealAttempt)`. */
  readonly dealAttempt: number;
  readonly seats: Four<RoundSeat>;
}

/** A finished match. */
export interface MatchResult extends TableKey {
  readonly rounds: readonly RoundRecord[];
  /** In seat order: exactly what `rankTable` takes. */
  readonly seats: readonly SeatResult[];
  /** `rankTable(seats)`: best first, people with their places. */
  readonly ranking: readonly RankedSeat[];
}

/** What every seat shows of its round and match so far. */
interface SeatAtPlay {
  /** -1 until the seat has bid in this round. */
  readonly bid: number;
  readonly tricksWon: number;
  /** Points over the rounds that are finished. */
  readonly points: number;
  /** How many tiles the seat still holds: public at a table. */
  readonly handCount: number;
}

export type SeatView =
  | (UserSeat & { readonly displayName: string; readonly control: Control; readonly presence: Presence } & SeatAtPlay)
  | (FillerSeat & SeatAtPlay);

/**
 * The game as anyone at the table sees it. Every index in it is a seat number.
 * The game's own per-player rows are left out: `seats` says who sits where.
 * `deadlineAt` is there only while a player is waited for: a bot's seat and a
 * seat on autopilot move at the server's tempo, and the game's clock for their
 * turn is one nobody will see run out.
 */
export type PublicGame = Omit<PublicSnapshot, "gameId" | "players">;

/** `PublicSnapshot` of the glossary: the table without anybody's tiles. */
export interface PublicTableView extends TableKey {
  readonly seats: Four<SeatView>;
  readonly game: PublicGame;
}

/** The public view and the viewer's own hand, for the account that owns the seat. */
export interface SeatTableView extends PublicTableView {
  readonly you: { readonly seat: SeatNo; readonly hand: PlayerSnapshot["hand"] };
}

export function matchResult(input: {
  readonly key: TableKey;
  readonly seats: Four<SeatAtTable>;
  readonly masterSeed: MasterSeed;
  readonly rounds: readonly RoundRecord[];
}): MatchResult {
  const { key, masterSeed, rounds } = input;
  const seats = input.seats.map((seat): SeatResult => {
    const score = scoreOf(rounds, seat.seat);
    return seat.kind === "user"
      ? { kind: "user", seat: seat.seat, userId: seat.userId, ...score, tieKey: tieKey(masterSeed, key.stage, key.tableNo, seat.userId) }
      : { kind: "filler", seat: seat.seat, ...score };
  });
  return { cupId: key.cupId, stage: key.stage, tableNo: key.tableNo, rounds, seats, ranking: rankTable(seats) };
}

function scoreOf(rounds: readonly RoundRecord[], seat: SeatNo): Score {
  const played = rounds.map((round) => round.seats[seat]);
  return {
    points: played.reduce((sum, round) => sum + round.points, 0),
    exactBids: played.filter((round) => round.bid === round.tricksWon).length,
    lastRoundPoints: played.at(-1)?.points ?? 0
  };
}

/** Whether the seat's moves are waited for from a person: the only seats the move clock runs for. */
function isWaitedFor(seat: SeatAtTable | undefined): boolean {
  return seat?.kind === "user" && seat.control.control === "player";
}

export function publicTableView(key: TableKey, seats: Four<SeatAtTable>, snapshot: PublicSnapshot): PublicTableView {
  const { gameId: _gameId, players, deadlineAt, ...game } = snapshot;
  const clockRuns = deadlineAt !== undefined && isWaitedFor(seats[snapshot.currentPlayerIndex]);
  const seatView = (seat: SeatAtTable): SeatView => {
    const { bid, tricksWon, totalScore: points, handCount } = players[seat.seat]!;
    const atPlay = { bid, tricksWon, points, handCount };
    return seat.kind === "user"
      ? {
          kind: "user",
          seat: seat.seat,
          userId: seat.userId,
          displayName: seat.displayName,
          control: seat.control.control,
          presence: seat.presence,
          ...atPlay
        }
      : { kind: "filler", seat: seat.seat, ...atPlay };
  };
  return {
    cupId: key.cupId,
    stage: key.stage,
    tableNo: key.tableNo,
    seats: [seatView(seats[0]), seatView(seats[1]), seatView(seats[2]), seatView(seats[3])],
    game: clockRuns ? { ...game, deadlineAt } : game
  };
}

/**
 * The seat is the one the game made the snapshot for, so a hand can never be
 * shown under another seat's number.
 */
export function seatTableView(key: TableKey, seats: Four<SeatAtTable>, snapshot: PlayerSnapshot): SeatTableView {
  const { viewerPlayerId, hand, ...publicSnapshot } = snapshot;
  const viewer = seats[snapshot.players.findIndex((player) => player.playerId === viewerPlayerId)];
  if (viewer === undefined) {
    throw new Error(`The viewer of the snapshot (${viewerPlayerId}) is not at the table.`);
  }
  return { ...publicTableView(key, seats, publicSnapshot), you: { seat: viewer.seat, hand } };
}
