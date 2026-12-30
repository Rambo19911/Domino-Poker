/**
 * One table of a stage while its match is played: what it reports when the
 * match is over and what may be seen of it meanwhile. Pure: rows in, shapes out.
 *
 * The views are built from the game's own snapshots, which are already cut down
 * to what a viewer may know (`createPublicSnapshot`, `createPlayerSnapshot`).
 * Nothing here ever holds the full game state, so it has no hand to leak.
 */
import type { PlayerSnapshot, PublicSnapshot } from "@domino-poker/core/multiplayer";

import type { PublicKey } from "../avatarCatalog.js";
import type { PublicLoadout } from "../loadout.js";
import type { Control, Presence, SeatControl } from "./control.js";
import type { FillerSeat, KeyedPlayer, SeatNo, UserSeat } from "./draw.js";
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
 * draw, the account's avatar as others are told it (`publicAvatarKey`), control,
 * presence and what the person wears, once that is known; a bot's seat has none
 * of them. The look is only shown: nothing of it is in a result. The account's
 * id is the server's own: a view shows its public key in place of it.
 */
export type SeatAtTable =
  | (UserSeat & KeyedPlayer & {
      readonly displayName: string;
      readonly avatar: string;
      readonly loadout?: PublicLoadout | undefined;
      /** The person gave to the cup. Only shown, as the look is. */
      readonly patron?: true;
      readonly control: SeatControl;
      readonly presence: Presence;
    })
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

/**
 * Which moment of its match a table is in. Every instant in it is absolute (ms
 * on the server's clock), so a screen can count down to it without being told
 * again.
 */
export type TableMoment =
  /** Seated and not started: nobody holds a tile yet. Play starts at `startsAt`. */
  | { readonly kind: "countdown"; readonly startsAt: number }
  /** A round has just been dealt. Its first turn opens at `until`, and no move clock runs before. */
  | { readonly kind: "dealing"; readonly until: number }
  | { readonly kind: "play" }
  /**
   * Round `round` is over and its result is on show; the next round is dealt at
   * `until`. There is no `until` while the table still waits for the round to be
   * saved: until then nobody knows how long it will be.
   */
  | { readonly kind: "round_result"; readonly round: number; readonly until?: number }
  /** The match is over. */
  | { readonly kind: "over" };

/** What every seat shows of its round and match so far. */
interface SeatAtPlay {
  /** -1 until the seat has bid in this round. */
  readonly bid: number;
  readonly tricksWon: number;
  /** Points over the rounds that are finished. */
  readonly points: number;
  /** How many tiles the seat still holds: public at a table. 0 during the countdown. */
  readonly handCount: number;
}

export type SeatView =
  | (Omit<UserSeat, "userId"> & {
      readonly publicKey: PublicKey;
      readonly displayName: string;
      readonly avatar: string;
      readonly loadout?: PublicLoadout | undefined;
      readonly patron?: true;
      readonly control: Control;
      readonly presence: Presence;
    } & SeatAtPlay)
  | (FillerSeat & SeatAtPlay);

/**
 * The game as anyone at the table sees it. Every index in it is a seat number.
 * The game's own per-player rows are left out: `seats` says who sits where.
 * `deadlineAt` is there only while a player is waited for: a bot's seat and a
 * seat on autopilot move at the server's tempo, and the game's clock for their
 * turn is one nobody will see run out.
 */
export type PublicGame = Omit<PublicSnapshot, "gameId" | "players">;

/**
 * What a table tells beside its moment, each only while it holds. Codes and
 * numbers only: the words are the client's.
 */
export interface TableNotices {
  /**
   * The server was restarted and the table rebuilt: round `round` was dealt
   * anew (round 1 after a countdown that starts again), and the points of the
   * rounds before it are kept. There for the rest of the match.
   */
  readonly recovered?: { readonly round: number };
  /**
   * The server cannot save the table: it will not deal another round until it
   * can, and a move clock that runs out meanwhile hands no seat to the autopilot.
   */
  readonly paused?: true;
}

/**
 * `PublicSnapshot` of the glossary: the table without anybody's tiles, but for
 * those Lightning has turned up for everyone (`game.revealed`). Of the tiles opened
 * with Crystal Eye it has only how many there are (`game.eyed`).
 */
export interface PublicTableView extends TableKey, TableNotices {
  readonly moment: TableMoment;
  readonly seats: Four<SeatView>;
  readonly game: PublicGame;
}

/**
 * The public view and what only the account that owns the seat may see: its hand,
 * its charged tile (Lightning) if it has one, and what Crystal Eye tells it. During
 * the countdown the hand is empty and nothing is said of a charge.
 */
export interface SeatTableView extends PublicTableView {
  readonly you: { readonly seat: SeatNo } & Pick<PlayerSnapshot, "hand" | "chargedTile" | "eyeTiles" | "ownEyed" | "ownEye">;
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
      ? { kind: "user", seat: seat.seat, userId: seat.userId, ...score, tieKey: tieKey(masterSeed, key.stage, key.tableNo, seat.publicKey) }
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

/**
 * Whether the tiles are on the table. The game deals round 1 as it is made, so
 * that who deals and who bids first can be shown before play; the tiles
 * themselves are for nobody until the table starts.
 */
function isDealt(moment: TableMoment): boolean {
  return moment.kind !== "countdown";
}

export function publicTableView(
  key: TableKey,
  seats: Four<SeatAtTable>,
  snapshot: PublicSnapshot,
  moment: TableMoment,
  notices: TableNotices = {}
): PublicTableView {
  const { gameId: _gameId, players, deadlineAt, ...game } = snapshot;
  const clockRuns = isWaitedFor(seats[snapshot.currentPlayerIndex]);
  const seatView = (seat: SeatAtTable): SeatView => {
    const { bid, tricksWon, totalScore: points, handCount } = players[seat.seat]!;
    const atPlay = { bid, tricksWon, points, handCount: isDealt(moment) ? handCount : 0 };
    return seat.kind === "user"
      ? {
          kind: "user",
          seat: seat.seat,
          publicKey: seat.publicKey,
          displayName: seat.displayName,
          avatar: seat.avatar,
          ...(seat.loadout !== undefined ? { loadout: seat.loadout } : {}),
          ...(seat.patron !== undefined ? { patron: seat.patron } : {}),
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
    moment,
    ...(notices.recovered !== undefined ? { recovered: notices.recovered } : {}),
    ...(notices.paused === true ? { paused: true } : {}),
    seats: [seatView(seats[0]), seatView(seats[1]), seatView(seats[2]), seatView(seats[3])],
    game: clockRuns ? { ...game, deadlineAt } : game
  };
}

/**
 * The seat is the one the game made the snapshot for, so a hand can never be
 * shown under another seat's number.
 */
export function seatTableView(
  key: TableKey,
  seats: Four<SeatAtTable>,
  snapshot: PlayerSnapshot,
  moment: TableMoment,
  notices: TableNotices = {}
): SeatTableView {
  // By name: what is not taken out here goes into the part that everybody at the table is sent.
  const { viewerPlayerId, hand, chargedTile, eyeTiles, ownEyed, ownEye, ...publicSnapshot } = snapshot;
  const viewer = seats[snapshot.players.findIndex((player) => player.playerId === viewerPlayerId)];
  if (viewer === undefined) {
    throw new Error(`The viewer of the snapshot (${viewerPlayerId}) is not at the table.`);
  }
  return {
    ...publicTableView(key, seats, publicSnapshot, moment, notices),
    you: {
      seat: viewer.seat,
      hand: isDealt(moment) ? hand : [],
      ...(chargedTile !== undefined && isDealt(moment) ? { chargedTile } : {}),
      ...(eyeTiles !== undefined ? { eyeTiles } : {}),
      ...(ownEyed !== undefined ? { ownEyed } : {}),
      ...(ownEye !== undefined ? { ownEye } : {})
    }
  };
}
