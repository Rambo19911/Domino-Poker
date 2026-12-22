/**
 * The draw: who sits at which table in a stage.
 *
 * Players are ordered by their draw key (smallest first) and the tables are
 * filled in that order, table 1 first. The key depends only on the seed, the
 * stage and the player's public key, so the order players registered or were
 * listed in changes nothing, and anyone holding the published seed can redo the
 * draw without knowing an account's id.
 */
import type { PublicKey } from "../avatarCatalog.js";
import type { Stage } from "./plan.js";
import { drawKey, type MasterSeed } from "./seed.js";

export type SeatNo = 0 | 1 | 2 | 3;

/**
 * A person the seed puts in order: the account, which the cup goes by, and its
 * public key, which the order is worked out from. The key never changes, so it
 * is the same at the draw, at the table and at the end of the stage.
 */
export interface KeyedPlayer {
  readonly userId: string;
  readonly publicKey: PublicKey;
}

export interface UserSeat {
  readonly kind: "user";
  readonly seat: SeatNo;
  readonly userId: string;
}

/** A bot filling an empty seat. It has no account, cannot advance, wins no prize. */
export interface FillerSeat {
  readonly kind: "filler";
  readonly seat: SeatNo;
}

export type Seat = UserSeat | FillerSeat;

export interface Table {
  /** Index of the stage, from 0. */
  readonly stage: number;
  /** From 1: the number a player sees ("table 39") and the one in the tie key. */
  readonly tableNo: number;
  /** People first, in draw order; bots in the seats left over. */
  readonly seats: readonly [Seat, Seat, Seat, Seat];
}

export function draw(seed: MasterSeed, stage: Pick<Stage, "index" | "tables">, players: readonly KeyedPlayer[]): Table[] {
  const ordered = inDrawOrder(seed, stage.index, players);
  const everyTable = Math.floor(ordered.length / stage.tables);
  const withOneMore = ordered.length % stage.tables;
  const tables: Table[] = [];
  let taken = 0;
  for (let tableNo = 1; tableNo <= stage.tables; tableNo += 1) {
    const size = everyTable + (tableNo <= withOneMore ? 1 : 0);
    tables.push({ stage: stage.index, tableNo, seats: seated(ordered.slice(taken, taken + size)) });
    taken += size;
  }
  return tables;
}

function inDrawOrder(seed: MasterSeed, stage: number, players: readonly KeyedPlayer[]): string[] {
  return players
    .map(({ userId, publicKey }) => ({ userId, key: drawKey(seed, stage, publicKey) }))
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map((entry) => entry.userId);
}

function seated(people: readonly string[]): Table["seats"] {
  const seatAt = (seat: SeatNo): Seat => {
    const userId = people[seat];
    return userId === undefined ? { kind: "filler", seat } : { kind: "user", seat, userId };
  };
  return [seatAt(0), seatAt(1), seatAt(2), seatAt(3)];
}
