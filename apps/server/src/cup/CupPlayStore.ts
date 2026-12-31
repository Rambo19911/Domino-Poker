import type { PlayedRound } from "@domino-poker/analyst/playedRound";
import type { EyeSetup } from "@domino-poker/core/multiplayer";
import type { cup, PublicKey } from "@domino-poker/shared";

/**
 * What the database keeps of a cup that is played, as the conductor needs it:
 * the transitions of a cup (its start, the end of a stage, its settlement),
 * what a table writes (a checkpoint, its result), and the stage as its tables
 * are opened.
 *
 * A transition is one transaction. It first moves the cup's revision on, and
 * only if the cup is still as the caller saw it; then it reads the rows the
 * decision is made from, so nothing can change under the decision; then it
 * writes what `decide` says, counts what it wrote, and commits only if the
 * counts fit (`cup.invariantProblem`). Run again, or by a second process, it
 * finds the revision moved on and writes nothing.
 *
 * Everyone the seed puts in order comes with a public key, always the account's
 * own row's: at the draw, at the table and at the end of the stage. An account
 * that has none is given one before it is read, so a cup never waits for a key.
 *
 * The `MasterSeed` passes through here to the decisions and to the tables. It
 * is in no log line and in no error this store throws.
 */

/** A cup the conductor has work with, and how far its stage has come if it is running. */
export interface CupInPlay {
  readonly cup: cup.Cup;
  readonly stage: cup.StageProgress | undefined;
  /** Why a conductor stopped the cup, if one did: nothing more is done with it until someone has looked. */
  readonly halted: string | null;
}

/**
 * The conductor's lease, as one process asked for it. `kept`: the process held
 * it already, so what it has in memory is still the truth; otherwise it has just
 * taken it over. `aliveBefore`: the last instant any conductor wrote that it was
 * alive, before this one did; `undefined` if none ever had.
 */
export type Lease = { readonly held: false } | { readonly held: true; readonly kept: boolean; readonly aliveBefore: number | undefined };

/** A table claimed for one more opening: its deal attempt from now on, and its checkpoint if a round of it is saved. */
export interface ClaimedTable {
  readonly dealAttempt: number;
  readonly checkpoint: unknown;
  /** The seats that play with Lightning, as the first claim that named any wrote them; `undefined` if none has. */
  readonly lightningSeats: readonly cup.SeatNo[] | undefined;
  /** The same of Crystal Eye: with which team each seat has it. */
  readonly eyeTeams: EyeSetup["teams"] | undefined;
}

/** Who opens a table, from which attempt, and what its people play with, as whoever opens it first has asked. */
export interface TableClaim {
  readonly seen: number;
  readonly owner: string;
  readonly lightningSeats?: readonly cup.SeatNo[] | undefined;
  readonly eyeTeams?: EyeSetup["teams"] | undefined;
}

export interface StartFacts {
  readonly seed: cup.MasterSeed;
  /** Every entry that holds a place, read after the cup was closed to changes of entries. */
  readonly entries: readonly cup.StartEntry[];
}

export interface StageEndFacts {
  readonly seed: cup.MasterSeed;
  readonly stage: cup.StageRow;
  readonly next: cup.StageRow | undefined;
  readonly seats: readonly cup.SeatRow[];
}

/** One table of a stage, as the database holds what it is opened with. */
export interface TableToOpen {
  readonly table: cup.Table;
  readonly dealAttempt: number;
  /** Names frozen at the start, by user id: one for every person at the table. */
  readonly displayNames: Readonly<Record<string, string>>;
  /** Each person's avatar key as it is now, by user id: not frozen, unlike the name. */
  readonly avatars: Readonly<Record<string, string>>;
  /** Each person's public key, by user id. */
  readonly publicKeys: Readonly<Record<string, PublicKey>>;
  /** The people at the table who gave to the cup, by user id; left out when nobody did. */
  readonly patrons?: readonly string[];
}

/** What a table's match gave one seat. `away`: the autopilot played it at the end instead of its person; left out, it did not. */
export interface PlayedSeat extends cup.SeatScore {
  readonly away?: boolean;
}

/** The stage a running cup is in: all its tables are opened with. */
export interface StageToOpen {
  readonly cupId: string;
  readonly masterSeed: cup.MasterSeed;
  readonly stage: cup.StageRow;
  /** The instant play starts at every table of the stage: one gap after its draw, and it never moves. */
  readonly startsAt: number;
  readonly tables: readonly TableToOpen[];
}

/**
 * The rows a transition wrote do not fit what the cup must be. The transaction
 * was rolled back; the cup must not go on until someone has looked.
 */
export class CupInvariantError extends Error {
  constructor(
    readonly cupId: string,
    readonly problem: string
  ) {
    super(`Cup ${cupId}: ${problem}.`);
    this.name = "CupInvariantError";
  }
}

export interface CupPlayStore {
  /**
   * Every cup the conductor has work with, earliest start first: in `check_in`
   * or `running`, or `finished` or `cancelled` and waiting for its settlement.
   */
  cupsInPlay(): Promise<readonly CupInPlay[]>;

  /**
   * T3. `undefined` if the cup was no longer in `check_in` at `rev`: it has been
   * started already, and nothing was written. Otherwise what `decide` said, written.
   */
  start(input: {
    readonly cupId: string;
    readonly rev: number;
    readonly decide: (facts: StartFacts) => cup.StartDecision;
  }): Promise<cup.StartDecision | undefined>;

  /**
   * T5 and T6. `undefined` if the cup was no longer running stage `stage` at
   * `rev`, or a table of the stage is not complete. `at` is when the stage ended.
   */
  endStage(input: {
    readonly cupId: string;
    readonly rev: number;
    readonly stage: number;
    readonly at: number;
    readonly decide: (facts: StageEndFacts) => cup.StageEndDecision;
  }): Promise<cup.StageEndDecision | undefined>;

  /**
   * T7 and T8, one step of them. `undefined` if the cup was no longer `finished`
   * or `cancelled` at `rev`: it is settled already, and nobody is asked.
   * Otherwise the cup's row is held, `decide` is asked with the entries, the
   * donations and every ledger row of the cup as they are at that instant, and what it said
   * is handed back. Only `paid` (with the prizes written on the finalists'
   * entries) and `refunded` are written, and with them the cup moves on a
   * revision; any other answer leaves every row as it was.
   */
  settle(input: {
    readonly cupId: string;
    readonly rev: number;
    readonly decide: (facts: cup.SettlementFacts) => cup.Settlement;
  }): Promise<cup.Settlement | undefined>;

  /**
   * A cup in check-in or running that cannot go on is cancelled with `reason`,
   * at `rev` only. Whether this call cancelled it. Its fees go back in the
   * refund that follows.
   */
  cancel(input: { readonly cupId: string; readonly rev: number; readonly reason: cup.CancelReason }): Promise<boolean>;

  /** Records why a conductor stopped the cup. Every process after it leaves the cup alone too. */
  halt(cupId: string, problem: string): Promise<void>;

  /**
   * The lease of the one process that conducts, taken or kept by `owner` at
   * `now` for `ttlMs`, and with it the instant it is alive at. Refused while
   * another owner's lease runs.
   */
  lease(input: { readonly owner: string; readonly now: number; readonly ttlMs: number }): Promise<Lease>;

  /** Gives the lease up at `now`, if `owner` holds it, so that another process may take it at once. */
  release(owner: string, now: number): Promise<void>;

  /**
   * The stage the cup is in, with the tables of it that are not complete, as
   * they are opened; `undefined` unless the cup is running and has such a table.
   */
  stageToOpen(cupId: string): Promise<StageToOpen | undefined>;

  /**
   * Raises the table's deal attempt from `seen` and saves it, for `owner`, which
   * must hold the lease: nothing is dealt with an attempt that is not saved
   * first. `undefined`, and nothing written, if the table is complete, its
   * attempt is no longer `seen`, or `owner` does not hold the lease.
   * `lightningSeats` and `eyeTeams` are each written with it only if the table has
   * none written yet, so they stay what they were when the table was first opened.
   */
  claimTable(key: cup.TableKey, claim: TableClaim): Promise<ClaimedTable | undefined>;

  /**
   * A table opened with `dealAttempt` has finished `rounds` rounds: its
   * checkpoint and the round it is at, in one write. Safe to repeat. `false`,
   * and nothing written, if the table has been claimed again since, or is complete.
   * `played`: the last of these rounds, tile by tile, for whoever judges it. It is written with
   * the checkpoint, so a round that is played no more is always there, and none is that will be dealt anew.
   */
  saveCheckpoint(key: cup.TableKey, dealAttempt: number, rounds: number, stateJson: string, played?: PlayedRound): Promise<boolean>;

  /**
   * T4. A table's match is over: its seats' scores and places, who was away at
   * the end, and the table complete. A second call changes nothing and is
   * `true` again; `false`, and nothing written, if the table has been claimed
   * again since `dealAttempt`. `played`: the last round, as with a checkpoint.
   */
  saveResult(
    key: cup.TableKey,
    dealAttempt: number,
    result: { readonly rounds: number; readonly seats: readonly PlayedSeat[]; readonly at: number; readonly played?: PlayedRound | undefined }
  ): Promise<boolean>;
}
