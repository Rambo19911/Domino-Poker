import { cup } from "@domino-poker/shared";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";

import { openPool } from "../storage/pgPool.js";
import { readKeyedRows } from "../storage/publicKey.js";
import { readFields } from "./cupFields.js";
import { DONATION_REF_SQL, ENTRY_REF_SQL } from "./cupLedger.js";
import type { CupStore, DonationFacts, DonationKey, EntryKey, WriteResult } from "./CupStore.js";
import { readPatrons } from "./cupPatrons.js";
import { CUP_COLUMNS, cupRow, donationAmountColumn, integer, publicKeyColumn } from "./cupRows.js";
import { PostgresCupAdminStore } from "./PostgresCupAdminStore.js";
import { PostgresCupLiveStore } from "./PostgresCupLiveStore.js";
import { PostgresCupPlayStore } from "./PostgresCupPlayStore.js";

/**
 * The Weekly Cup's tables in PostgreSQL. It has a small pool of its own, like
 * the event bus, so the storage layer of the rest of the game is not touched.
 *
 * Concurrency: every write of an entry or a donation runs in a transaction that first takes
 * the cup row `FOR SHARE`. Opening check-in updates that row, so it waits for
 * the entry writes in flight and they see its result: "withdraw only while the
 * cup is in registration" holds across servers, not just across calls. So does
 * "into the fund only while the cup is open": the start waits too.
 */

const accountRow = z.object({
  user_id: z.string(),
  attempt: integer,
  state: z.enum(cup.ENTRY_STATES),
  paid: integer.nullable(),
  paid_at: integer.nullable(),
  refunded: z.boolean(),
  out_stage: integer.nullable(),
  final_place: integer.nullable(),
  prize: integer.nullable(),
  seat_stage: integer.nullable(),
  seat_table: integer.nullable()
});

/** Where a drawn account stands, from its entry and its seat in the stage the cup is in. */
function standingOf(row: z.infer<typeof accountRow>): cup.CupStanding | undefined {
  if (row.state === "playing" && row.seat_stage !== null && row.seat_table !== null) {
    return { kind: "playing", stage: row.seat_stage, tableNo: row.seat_table };
  }
  if (row.state === "eliminated" && row.out_stage !== null) {
    return { kind: "eliminated", stage: row.out_stage };
  }
  if (row.state === "finalist" && row.final_place !== null) {
    return { kind: "finalist", place: row.final_place };
  }
  return undefined;
}

/** A cup that is over, as its row and the rows of its final hold it. Only here is a seed read. */
const overRow = z
  .object({ id: z.string(), local_start: z.string(), tz: z.string(), starts_at: integer, entry_fee: integer, guarantee: integer })
  .and(
    z.discriminatedUnion("state", [
      z.object({ state: z.literal("paid"), seed: z.string(), seed_commit: z.string() }),
      z.object({ state: z.literal("refunded"), seed: z.string().nullable(), seed_commit: z.string().nullable(), cancel_reason: z.enum(cup.CUP_CANCEL_REASONS) })
    ])
  );
const placeRow = z
  .object({ final_place: integer, public_key: publicKeyColumn, display_name: z.string(), prize: integer })
  .transform((row): cup.CupPlace => ({ place: row.final_place, publicKey: row.public_key, name: row.display_name, prize: row.prize }));
const keyRow = z.object({ cup_id: z.string(), user_id: z.string() });
const donationRow = z.object({
  cup_id: z.string(),
  amount: donationAmountColumn,
  state: z.enum(cup.DONATION_STATES),
  cup_state: z.enum(cup.CUP_STATES),
  taken: integer.nullable(),
  returned: z.boolean()
});
const donationKeyRow = z.object({ cup_id: z.string(), user_id: z.string(), id: z.string() });
const donatedByRow = z.object({ user_id: z.string(), donated: donationAmountColumn }).transform((row): [string, cup.DonationAmount] => [row.user_id, row.donated]);
const entryStateRow = z.object({ attempt: integer, state: z.enum(cup.ENTRY_STATES) });
const entryOfCupRow = z.object({ cup_state: z.enum(cup.CUP_STATES), entry_state: z.enum(cup.ENTRY_STATES) });

/** Registration is a few short statements per request; the pool can stay small. */
const POOL_SIZE = 4;

/**
 * A database that does not answer fails a call, instead of holding it for
 * ever: a renewal of the conductor's lease fails well inside the lease's
 * 15 s, so the tables are paused and another server may take over, as when
 * the database cannot be reached at all.
 */
export const CONNECT_TIMEOUT_MS = 5_000;
export const QUERY_TIMEOUT_MS = 10_000;

export class PostgresCupStore implements CupStore {
  /** The rows of a cup that is played, on the same pool. */
  readonly play: PostgresCupPlayStore;
  /** What the cup's live topics read, on the same pool. */
  readonly live: PostgresCupLiveStore;
  /** What the admin page reads, and the admin's two writes, on the same pool. */
  readonly admin: PostgresCupAdminStore;

  private constructor(private readonly pool: Pool) {
    this.play = new PostgresCupPlayStore(pool);
    this.live = new PostgresCupLiveStore(pool);
    this.admin = new PostgresCupAdminStore(pool);
  }

  /** The tables must exist already: the storage layer runs the migrations at boot. */
  static open(connectionString: string): PostgresCupStore {
    const pool = openPool({ connectionString, max: POOL_SIZE, connectionTimeoutMillis: CONNECT_TIMEOUT_MS, query_timeout: QUERY_TIMEOUT_MS });
    // An idle connection that breaks must not take the process down; the next query reconnects.
    pool.on("error", () => undefined);
    return new PostgresCupStore(pool);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async createCup(row: cup.Cup): Promise<void> {
    await this.pool.query(
      `INSERT INTO cups (id, game, local_start, tz, starts_at, state, rev, entry_fee, guarantee)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO NOTHING`,
      [row.id, row.game, row.localStart, row.timeZone, row.startsAt, row.state, row.rev, row.entryFee, row.guarantee]
    );
  }

  async getCup(cupId: string): Promise<cup.Cup | undefined> {
    const result = await this.pool.query(`SELECT ${CUP_COLUMNS} FROM cups WHERE id = $1`, [cupId]);
    return result.rows[0] === undefined ? undefined : cupRow.parse(result.rows[0]);
  }

  async cupsFrom(cupId: string): Promise<readonly cup.Cup[]> {
    const result = await this.pool.query(`SELECT ${CUP_COLUMNS} FROM cups WHERE id >= $1 ORDER BY id`, [cupId]);
    return result.rows.map((row) => cupRow.parse(row));
  }

  async lastSettled(): Promise<cup.OverCup | undefined> {
    const result = await this.pool.query(
      `SELECT id, local_start, tz, starts_at, entry_fee, guarantee, state, seed, seed_commit, cancel_reason
         FROM cups WHERE state IN ('paid', 'refunded') ORDER BY starts_at DESC, id DESC LIMIT 1`
    );
    if (result.rows[0] === undefined) {
      return undefined;
    }
    const row = overRow.parse(result.rows[0]);
    const common = { id: row.id, localStart: row.local_start, timeZone: row.tz, startsAt: row.starts_at, entryFee: row.entry_fee, guarantee: row.guarantee, field: await this.field(row.id) };
    if (row.state === "refunded") {
      return { ...common, state: row.state, seedCommitment: row.seed_commit, seed: row.seed, cancelReason: row.cancel_reason };
    }
    const held = await readKeyedRows(
      this.pool,
      `SELECT e.user_id, u.public_key, e.final_place, e.display_name, e.prize
         FROM cup_entries e JOIN users u ON u.id = e.user_id
        WHERE e.cup_id = $1 AND e.state = 'finalist' ORDER BY e.final_place`,
      [row.id]
    );
    const known = new Map(held.map((raw) => placeRow.parse(raw)).map((place) => [place.place, place]));
    // An account deleted since took its entry with it: its place stays, with the prize the pool gives it.
    const places = cup.prizes(common.field, common).map((prize, index): cup.CupPlace | cup.GonePlace => known.get(index + 1) ?? { gone: true, place: index + 1, name: cup.GONE_NAME, prize });
    return { ...common, state: row.state, seedCommitment: row.seed_commit, seed: row.seed, places };
  }

  async currentCup(): Promise<cup.Cup | undefined> {
    const result = await this.pool.query(
      `SELECT ${CUP_COLUMNS} FROM cups WHERE state NOT IN ('paid', 'refunded') ORDER BY starts_at LIMIT 1`
    );
    return result.rows[0] === undefined ? undefined : cupRow.parse(result.rows[0]);
  }

  async entriesNotOver(userId: string): Promise<readonly { readonly cupState: cup.CupState; readonly entryState: cup.EntryState }[]> {
    const result = await this.pool.query(
      `SELECT c.state AS cup_state, e.state AS entry_state
         FROM cup_entries e JOIN cups c ON c.id = e.cup_id
        WHERE e.user_id = $1 AND c.state NOT IN ('paid', 'refunded')`,
      [userId]
    );
    return result.rows.map((row) => {
      const parsed = entryOfCupRow.parse(row);
      return { cupState: parsed.cup_state, entryState: parsed.entry_state };
    });
  }

  async cupsInRegistration(): Promise<readonly cup.Cup[]> {
    const result = await this.pool.query(
      `SELECT ${CUP_COLUMNS} FROM cups WHERE state = 'registration' ORDER BY starts_at`
    );
    return result.rows.map((row) => cupRow.parse(row));
  }

  async openCheckIn(input: {
    readonly cupId: string;
    readonly rev: number;
    readonly seed: string;
    readonly seedCommitment: string;
  }): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE cups SET state = 'check_in', rev = rev + 1, seed = $3, seed_commit = $4
       WHERE id = $1 AND state = 'registration' AND rev = $2`,
      [input.cupId, input.rev, input.seed, input.seedCommitment]
    );
    return result.rowCount === 1;
  }

  async account(key: EntryKey): Promise<cup.AccountInCup> {
    return (await this.accounts(key.cupId, [key.userId])).get(key.userId) ?? { entry: undefined, payment: undefined, standing: undefined, prize: undefined };
  }

  /** `account` for many accounts of one cup in one statement. An account with no entry in the cup is not in the map. */
  async accounts(cupId: string, userIds: readonly string[]): Promise<ReadonlyMap<string, cup.AccountInCup>> {
    const result = await this.pool.query(
      `SELECT e.user_id, e.attempt, e.state, -paid.delta AS paid, paid.created_at AS paid_at, (refund.id IS NOT NULL) AS refunded,
              e.out_stage, e.final_place, e.prize, s.stage_idx AS seat_stage, s.table_no AS seat_table
         FROM cup_entries e
         JOIN cups c ON c.id = e.cup_id
         LEFT JOIN cup_seats s ON s.cup_id = e.cup_id AND s.user_id = e.user_id AND s.stage_idx = c.stage_idx
         LEFT JOIN coin_ledger paid
           ON paid.user_id = e.user_id AND paid.reason = 'cup_entry' AND paid.ref = ${ENTRY_REF_SQL}
         LEFT JOIN coin_ledger refund
           ON refund.user_id = e.user_id AND refund.reason = 'cup_refund' AND refund.ref = ${ENTRY_REF_SQL}
        WHERE e.cup_id = $1 AND e.user_id = ANY($2)`,
      [cupId, userIds]
    );
    return new Map(
      result.rows.map((raw) => {
        const row = accountRow.parse(raw);
        const account: cup.AccountInCup = {
          entry: { attempt: row.attempt, state: row.state },
          payment: row.paid === null || row.paid_at === null ? undefined : { at: row.paid_at, amount: row.paid, refunded: row.refunded },
          standing: standingOf(row),
          prize: row.prize ?? undefined
        };
        return [row.user_id, account];
      })
    );
  }

  async openAttempt(
    input: EntryKey & { readonly attempt: number; readonly cupStates: readonly cup.CupState[] }
  ): Promise<WriteResult> {
    return this.whileCupIn(input.cupId, input.cupStates, async (client) => {
      await client.query(
        `INSERT INTO cup_entries (cup_id, user_id, attempt, state) VALUES ($1, $2, 1, 'pending')
         ON CONFLICT (cup_id, user_id) DO UPDATE SET attempt = $3, state = 'pending'
         WHERE cup_entries.state = 'withdrawn' AND cup_entries.attempt = $3 - 1`,
        [input.cupId, input.userId, input.attempt]
      );
      const now = await client.query(`SELECT attempt, state FROM cup_entries WHERE cup_id = $1 AND user_id = $2`, [
        input.cupId,
        input.userId
      ]);
      const row = entryStateRow.parse(now.rows[0]);
      return row.state === "pending" && row.attempt === input.attempt ? "done" : "entry_changed";
    });
  }

  async moveEntry(input: EntryKey & cup.EntryMove): Promise<WriteResult> {
    return this.whileCupIn(input.cupId, input.cupStates, async (client) => {
      const result = await client.query(
        `UPDATE cup_entries SET state = $5
         WHERE cup_id = $1 AND user_id = $2 AND attempt = $3 AND state = $4`,
        [input.cupId, input.userId, input.attempt, input.from, input.to]
      );
      return result.rowCount === 1 ? "done" : "entry_changed";
    });
  }

  async field(cupId: string): Promise<cup.FieldCounts> {
    return (await readFields(this.pool, [cupId])).get(cupId) ?? { entries: 0, checkedIn: 0 };
  }

  async unsettled(): Promise<readonly EntryKey[]> {
    const result = await this.pool.query(
      `SELECT e.cup_id, e.user_id FROM cup_entries e
        WHERE e.state IN ('pending', 'withdrawn')
          AND EXISTS (SELECT 1 FROM coin_ledger l
                       WHERE l.user_id = e.user_id AND l.reason = 'cup_entry' AND l.ref = ${ENTRY_REF_SQL})
          AND NOT EXISTS (SELECT 1 FROM coin_ledger l
                           WHERE l.user_id = e.user_id AND l.reason = 'cup_refund' AND l.ref = ${ENTRY_REF_SQL})
        ORDER BY e.cup_id, e.user_id`
    );
    return result.rows.map((row) => {
      const key = keyRow.parse(row);
      return { cupId: key.cup_id, userId: key.user_id };
    });
  }

  async donation(key: DonationKey): Promise<DonationFacts | undefined> {
    const result = await this.pool.query(
      `SELECT d.cup_id, d.amount, d.state, c.state AS cup_state, -taken.delta AS taken, (back.id IS NOT NULL) AS returned
         FROM cup_donations d
         JOIN cups c ON c.id = d.cup_id
         LEFT JOIN coin_ledger taken
           ON taken.user_id = d.user_id AND taken.reason = 'cup_donation' AND taken.ref = ${DONATION_REF_SQL}
         LEFT JOIN coin_ledger back
           ON back.user_id = d.user_id AND back.reason = 'cup_donation_refund' AND back.ref = ${DONATION_REF_SQL}
        WHERE d.user_id = $1 AND d.id = $2`,
      [key.userId, key.donationId]
    );
    if (result.rows[0] === undefined) {
      return undefined;
    }
    const row = donationRow.parse(result.rows[0]);
    return {
      donation: { cupId: row.cup_id, amount: row.amount, state: row.state },
      cupState: row.cup_state,
      payment: row.taken === null ? undefined : { amount: row.taken, returned: row.returned }
    };
  }

  async openDonation(
    input: DonationKey & { readonly cupId: string; readonly amount: cup.DonationAmount; readonly at: number; readonly cupStates: readonly cup.CupState[] }
  ): Promise<WriteResult> {
    return this.whileCupIn(input.cupId, input.cupStates, async (client) => {
      // The account is held: one that is being deleted (`hardDeleteUser`) leaves no donation behind under its name.
      await client.query(
        `INSERT INTO cup_donations (user_id, id, cup_id, display_name, amount, state, created_at)
         (SELECT u.id, $2, $3, u.username, $4::integer, 'pending', $5::bigint FROM users u WHERE u.id = $1 FOR KEY SHARE)
         ON CONFLICT (user_id, id) DO NOTHING`,
        [input.userId, input.donationId, input.cupId, input.amount, input.at]
      );
      const same = await client.query(`SELECT 1 FROM cup_donations WHERE user_id = $1 AND id = $2 AND cup_id = $3 AND amount = $4 AND state = 'pending'`, [
        input.userId,
        input.donationId,
        input.cupId,
        input.amount
      ]);
      return same.rowCount === 1 ? "done" : "entry_changed";
    });
  }

  async moveDonation(input: DonationKey & { readonly cupId: string } & cup.DonationMove): Promise<WriteResult> {
    return this.whileCupIn(input.cupId, input.cupStates, async (client) => {
      const result = await client.query(`UPDATE cup_donations SET state = $5 WHERE user_id = $1 AND id = $2 AND cup_id = $3 AND state = $4`, [
        input.userId,
        input.donationId,
        input.cupId,
        input.from,
        input.to
      ]);
      return result.rowCount === 1 ? "done" : "entry_changed";
    });
  }

  async unsettledDonations(): Promise<readonly (DonationKey & { readonly cupId: string })[]> {
    const result = await this.pool.query(
      `SELECT d.cup_id, d.user_id, d.id FROM cup_donations d JOIN cups c ON c.id = d.cup_id
        WHERE (d.state = 'pending' OR (d.state = 'confirmed' AND c.state IN ('cancelled', 'refunded')))
          AND EXISTS (SELECT 1 FROM coin_ledger l
                       WHERE l.user_id = d.user_id AND l.reason = 'cup_donation' AND l.ref = ${DONATION_REF_SQL})
        ORDER BY d.cup_id, d.user_id, d.id`
    );
    return result.rows.map((row) => {
      const key = donationKeyRow.parse(row);
      return { cupId: key.cup_id, userId: key.user_id, donationId: key.id };
    });
  }

  async donatedBy(cupId: string, userIds: readonly string[]): Promise<ReadonlyMap<string, cup.DonationAmount>> {
    const result = await this.pool.query(
      `SELECT user_id, SUM(amount) AS donated FROM cup_donations WHERE cup_id = $1 AND user_id = ANY($2) AND state = 'confirmed' GROUP BY user_id`,
      [cupId, userIds]
    );
    return new Map(result.rows.map((raw) => donatedByRow.parse(raw)));
  }

  patrons(cupId: string, limit?: number): Promise<cup.TopPatrons | undefined> {
    return readPatrons(this.pool, cupId, limit);
  }

  /**
   * Runs `write` in a transaction that holds the cup row against a change of state,
   * and only if the cup is in one of `states`.
   */
  private async whileCupIn(
    cupId: string,
    states: readonly cup.CupState[],
    write: (client: PoolClient) => Promise<WriteResult>
  ): Promise<WriteResult> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const locked = await client.query(`SELECT 1 FROM cups WHERE id = $1 AND state = ANY($2) FOR SHARE`, [
        cupId,
        states
      ]);
      const result = locked.rowCount === 1 ? await write(client) : "cup_state";
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
