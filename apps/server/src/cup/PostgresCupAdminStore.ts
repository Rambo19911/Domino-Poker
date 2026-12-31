import { cup } from "@domino-poker/shared";
import type { Pool } from "pg";
import { z } from "zod";

import type { AdminCupFacts, AdminLease, CupAdminStore } from "./CupAdmin.js";
import { CUP_LEDGER_SQL, cupLedgerRow } from "./cupLedger.js";
import { CUP_COLUMNS, cupRow, integer, settlementDonation } from "./cupRows.js";

/**
 * What the admin page reads of the cups, and the two writes an admin makes, on
 * the pool of the cup's store. A cup's rows are read in one read-only snapshot,
 * so its entries, its ledger and its tables are of one instant.
 *
 * A seed is read only of a cup that is paid or refunded. Addresses are read
 * from successful logins, for the admin alone.
 */

const adminCupRow = z.object({ halted: z.string().nullable(), field_size: integer.nullable(), seed: z.string().nullable() });
const stageRow = z.object({
  idx: integer,
  rule: z.enum(["heats", "top2", "win", "final"]),
  players: integer,
  tables: integer,
  lucky: integer,
  rounds: integer,
  state: z.enum(["pending", "running", "complete"]),
  started_at: integer.nullable(),
  done: integer
});
const entryRow = z.object({
  user_id: z.string(),
  name: z.string(),
  state: z.enum(cup.ENTRY_STATES),
  attempt: integer,
  out_stage: integer.nullable(),
  final_place: integer.nullable(),
  prize: integer.nullable()
});
const giverRow = z.object({ display_name: z.string(), created_at: integer, gone: z.boolean() }).transform((row) => ({ name: row.display_name, at: row.created_at, gone: row.gone }));
const seatRow = z.object({ stage_idx: integer, table_no: integer, user_id: z.string() });
const loginRow = z.object({ user_id: z.string(), ip: z.string() });
const leaseRow = z.object({ owner: z.string(), expires_at: integer, alive_at: integer });
const idRow = z.object({ id: z.string() });

export class PostgresCupAdminStore implements CupAdminStore {
  constructor(private readonly pool: Pool) {}

  async recentCups(limit: number): Promise<readonly string[]> {
    const result = await this.pool.query(`SELECT id FROM cups ORDER BY starts_at DESC, id DESC LIMIT $1`, [limit]);
    return result.rows.map((row) => idRow.parse(row).id);
  }

  async cupFacts(cupId: string, loginWindowMs: { readonly before: number; readonly after: number }): Promise<AdminCupFacts | undefined> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const found = await client.query(
        `SELECT ${CUP_COLUMNS}, halted, field_size, CASE WHEN state IN ('paid', 'refunded') THEN seed END AS seed FROM cups WHERE id = $1`,
        [cupId]
      );
      if (found.rows[0] === undefined) {
        await client.query("COMMIT");
        return undefined;
      }
      const row = found.rows[0] as unknown;
      const read = cupRow.parse(row);
      const { halted, field_size: fieldSize, seed } = adminCupRow.parse(row);
      const stages = await client.query(
        `SELECT s.idx, s.rule, s.players, s.tables, s.lucky, s.rounds, s.state, s.started_at,
                (SELECT COUNT(*) FROM cup_tables t WHERE t.cup_id = s.cup_id AND t.stage_idx = s.idx AND t.state = 'complete') AS done
           FROM cup_stages s WHERE s.cup_id = $1 ORDER BY s.idx`,
        [cupId]
      );
      const entries = await client.query(
        `SELECT e.user_id, COALESCE(e.display_name, u.username) AS name, e.state, e.attempt, e.out_stage, e.final_place, e.prize
           FROM cup_entries e JOIN users u ON u.id = e.user_id WHERE e.cup_id = $1 ORDER BY e.final_place NULLS LAST, name, e.user_id`,
        [cupId]
      );
      const ledger = await client.query(`SELECT user_id, reason, ref, delta FROM coin_ledger WHERE ${CUP_LEDGER_SQL} ORDER BY user_id, ref, reason`, [cupId]);
      const donations = await client.query(
        `SELECT d.user_id, d.id, d.amount, d.state, d.display_name, d.created_at, (u.id IS NULL) AS gone
           FROM cup_donations d LEFT JOIN users u ON u.id = d.user_id WHERE d.cup_id = $1 ORDER BY d.created_at, d.user_id, d.id`,
        [cupId]
      );
      const seats = await client.query(`SELECT stage_idx, table_no, user_id FROM cup_seats WHERE cup_id = $1 AND user_id IS NOT NULL ORDER BY stage_idx, table_no, seat`, [
        cupId
      ]);
      const logins = await client.query(
        `SELECT DISTINCT l.user_id, l.ip FROM login_attempts l
          WHERE l.success = 1 AND l.ip IS NOT NULL
            AND l.user_id IN (SELECT user_id FROM cup_entries WHERE cup_id = $1)
            AND l.created_at BETWEEN $2::bigint AND $3::bigint
          ORDER BY l.user_id, l.ip`,
        [cupId, read.startsAt - loginWindowMs.before, read.startsAt + loginWindowMs.after]
      );
      await client.query("COMMIT");
      const byTable = new Map<string, { stage: number; tableNo: number; userIds: string[] }>();
      for (const seat of seats.rows.map((raw) => seatRow.parse(raw))) {
        const key = `${seat.stage_idx}/${seat.table_no}`;
        const table = byTable.get(key) ?? { stage: seat.stage_idx, tableNo: seat.table_no, userIds: [] };
        table.userIds.push(seat.user_id);
        byTable.set(key, table);
      }
      return {
        cup: read,
        halted,
        fieldSize,
        seed,
        stages: stages.rows.map((raw) => {
          const stage = stageRow.parse(raw);
          return {
            index: stage.idx,
            rule: stage.rule,
            players: stage.players,
            tables: stage.tables,
            lucky: stage.lucky,
            rounds: stage.rounds,
            state: stage.state,
            startsAt: stage.started_at,
            tablesDone: stage.done
          };
        }),
        entries: entries.rows.map((raw) => {
          const entry = entryRow.parse(raw);
          return {
            userId: entry.user_id,
            name: entry.name,
            state: entry.state,
            attempt: entry.attempt,
            outStage: entry.out_stage,
            finalPlace: entry.final_place,
            prize: entry.prize
          };
        }),
        donations: donations.rows.map((raw) => ({ ...settlementDonation(raw), ...giverRow.parse(raw) })),
        ledger: ledger.rows.map((raw) => cupLedgerRow(cupId, raw)),
        tables: [...byTable.values()],
        logins: logins.rows.map((raw) => {
          const login = loginRow.parse(raw);
          return { userId: login.user_id, ip: login.ip };
        })
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async lease(): Promise<AdminLease | undefined> {
    const result = await this.pool.query(`SELECT owner, expires_at, alive_at FROM cup_conductor WHERE id = 1`);
    if (result.rows[0] === undefined) {
      return undefined;
    }
    const row = leaseRow.parse(result.rows[0]);
    return { owner: row.owner, expiresAt: row.expires_at, aliveAt: row.alive_at };
  }

  async resume(cupId: string, halted: string): Promise<boolean> {
    const result = await this.pool.query(`UPDATE cups SET halted = NULL WHERE id = $1 AND halted = $2`, [cupId, halted]);
    return result.rowCount === 1;
  }

  async cancel(cupId: string, seen: { readonly rev: number; readonly halted: string | null }): Promise<boolean> {
    // Only the row as the decision saw it: the same revision, and the same stop. Lifted, the stop goes with the cancellation.
    const result = await this.pool.query(
      `UPDATE cups SET state = 'cancelled', cancel_reason = 'admin', stage_idx = NULL, halted = NULL, rev = rev + 1
        WHERE id = $1 AND rev = $2 AND halted IS NOT DISTINCT FROM $3 AND state IN ('registration', 'check_in', 'running', 'finished')`,
      [cupId, seen.rev, seen.halted]
    );
    return result.rowCount === 1;
  }
}
