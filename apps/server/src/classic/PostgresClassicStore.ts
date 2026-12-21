import { Pool, type PoolClient } from "pg";
import { z } from "zod";

import { integer } from "../cup/cupRows.js";
import { CONNECT_TIMEOUT_MS, QUERY_TIMEOUT_MS } from "../cup/PostgresCupStore.js";
import { statsOf } from "./classicRecord.js";
import {
  OPEN_HOLD_STATES,
  type ClassicStore,
  type EntryFee,
  type MatchBegin,
  type MatchCancel,
  type MatchRecord,
  type MatchSettlement,
  type OpenHold,
  type PlannedPayout
} from "./ClassicStore.js";

/**
 * Classic Domino's rows in PostgreSQL, on a small pool of its own like the
 * cup's, so the storage layer of the rest of the game is not touched. The
 * tables are made by the storage layer's migrations at boot (0020).
 */

const POOL_SIZE = 4;
const OPEN = OPEN_HOLD_STATES.map((state) => `'${state}'`).join(", ");

const holdRow = z.object({
  entry_id: z.string(),
  user_id: z.string(),
  room_id: z.string(),
  seat: z.literal([0, 1, 2, 3]),
  fee: integer,
  state: z.enum(OPEN_HOLD_STATES)
});

const payoutsJson = z.array(z.object({ ref: z.string(), userId: z.string(), amount: z.number().int() }));

export class PostgresClassicStore implements ClassicStore {
  private constructor(private readonly pool: Pool) {}

  static open(connectionString: string): PostgresClassicStore {
    const pool = new Pool({ connectionString, max: POOL_SIZE, connectionTimeoutMillis: CONNECT_TIMEOUT_MS, query_timeout: QUERY_TIMEOUT_MS });
    // An idle connection that breaks must not take the process down; the next query reconnects.
    pool.on("error", () => undefined);
    return new PostgresClassicStore(pool);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async holdPending(fee: EntryFee, now: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO classic_entry_holds (entry_id, user_id, room_id, seat, fee, state, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'pending', $6, $6) ON CONFLICT (entry_id) DO NOTHING`,
      [fee.entryId, fee.userId, fee.roomId, fee.seat, fee.fee, now]
    );
  }

  async holdTaken(entryId: string, now: number): Promise<void> {
    await this.pool.query(`UPDATE classic_entry_holds SET state = 'held', updated_at = $2 WHERE entry_id = $1 AND state = 'pending'`, [entryId, now]);
  }

  async holdDropped(entryId: string): Promise<void> {
    await this.pool.query(`DELETE FROM classic_entry_holds WHERE entry_id = $1 AND state = 'pending'`, [entryId]);
  }

  async holdRefunded(entryId: string, now: number): Promise<void> {
    await this.pool.query(`UPDATE classic_entry_holds SET state = 'refunded', updated_at = $2 WHERE entry_id = $1 AND state IN (${OPEN})`, [entryId, now]);
  }

  async beginMatch(match: MatchBegin, now: number): Promise<void> {
    await this.inTransaction(async (client) => {
      await client.query(
        `INSERT INTO classic_matches (id, room_id, seed, target, fee, pot, started_at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING`,
        [match.matchId, match.roomId, match.seed, match.target, match.fee, match.pot, now]
      );
      await moveHolds(client, match.entryIds, "banked", match.matchId, now);
    });
  }

  async holdForfeited(matchId: string, entryId: string, now: number): Promise<void> {
    await moveHolds(this.pool, [entryId], "forfeited", matchId, now);
  }

  async settleMatch(settlement: MatchSettlement, now: number): Promise<void> {
    await this.inTransaction(async (client) => {
      await moveHolds(client, settlement.paid, "paid", settlement.matchId, now);
      await moveHolds(client, settlement.forfeited, "forfeited", settlement.matchId, now);
      const ended = await client.query(
        `UPDATE classic_matches SET ended_at = $2, ended_normally = 1, burned = $3, payouts = $4 WHERE id = $1 AND ended_at IS NULL`,
        [settlement.matchId, now, settlement.burned, JSON.stringify(settlement.payouts)]
      );
      // Only the settle that ended the match writes its results: once, and never for one cancelled or cut short (J21).
      if (ended.rowCount === 1 && settlement.record !== undefined) {
        await writeRecord(client, settlement.matchId, settlement.record, now);
      }
    });
  }

  async payoutsDone(matchId: string): Promise<void> {
    await this.pool.query(`UPDATE classic_matches SET paid_out = 1 WHERE id = $1`, [matchId]);
  }

  async cancelMatch(cancel: MatchCancel, now: number): Promise<void> {
    await this.inTransaction(async (client) => {
      await moveHolds(client, cancel.forfeited, "forfeited", cancel.matchId, now);
      await client.query(`UPDATE classic_matches SET ended_at = $2, ended_normally = 0, burned = $3 WHERE id = $1 AND ended_at IS NULL`, [cancel.matchId, now, cancel.burned]);
    });
  }

  async openHolds(): Promise<readonly OpenHold[]> {
    const result = await this.pool.query(`SELECT entry_id, user_id, room_id, seat, fee, state FROM classic_entry_holds WHERE state IN (${OPEN}) ORDER BY entry_id`);
    return result.rows.map((raw) => {
      const row = holdRow.parse(raw);
      return { entryId: row.entry_id, userId: row.user_id, roomId: row.room_id, seat: row.seat, fee: row.fee, state: row.state };
    });
  }

  async debitTaken(userId: string, entryId: string): Promise<boolean> {
    const result = await this.pool.query(`SELECT 1 FROM coin_ledger WHERE user_id = $1 AND reason = 'classic_entry' AND ref = $2`, [userId, entryId]);
    return result.rows.length > 0;
  }

  async unendedMatches(): Promise<readonly { readonly matchId: string; readonly roomId: string }[]> {
    const result = await this.pool.query<{ id: string; room_id: string }>(`SELECT id, room_id FROM classic_matches WHERE ended_at IS NULL ORDER BY id`);
    return result.rows.map((row) => ({ matchId: row.id, roomId: row.room_id }));
  }

  async unpaidMatches(): Promise<readonly { readonly matchId: string; readonly payouts: readonly PlannedPayout[] }[]> {
    const result = await this.pool.query<{ id: string; payouts: unknown }>(`SELECT id, payouts FROM classic_matches WHERE payouts IS NOT NULL AND paid_out = 0 ORDER BY id`);
    return result.rows.map((row) => ({ matchId: row.id, payouts: payoutsJson.parse(row.payouts) }));
  }

  async abandonMatch(matchId: string, now: number): Promise<void> {
    await this.pool.query(
      `UPDATE classic_matches SET ended_at = $2, ended_normally = 0,
         burned = (SELECT COALESCE(SUM(fee), 0) FROM classic_entry_holds WHERE match_id = $1 AND state = 'forfeited')
       WHERE id = $1 AND ended_at IS NULL`,
      [matchId, now]
    );
  }

  private async inTransaction(work: (client: PoolClient) => Promise<void>): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await work(client);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}

/** Open fees → `state`, in the match named. A fee already settled stays as it is. */
async function moveHolds(db: Pick<Pool, "query">, entryIds: readonly string[], state: "banked" | "paid" | "forfeited", matchId: string, now: number): Promise<void> {
  if (entryIds.length === 0) {
    return;
  }
  await db.query(`UPDATE classic_entry_holds SET state = $2, match_id = $3, updated_at = $4 WHERE entry_id = ANY($1) AND state IN (${OPEN})`, [entryIds, state, matchId, now]);
}

/**
 * A finished match's moves, its seats' results and what it adds to its
 * people's statistics (0021). An account deleted since it sat down keeps no
 * row and no statistics, but never stops the match's money settling.
 */
async function writeRecord(client: PoolClient, matchId: string, record: MatchRecord, now: number): Promise<void> {
  await client.query(`UPDATE classic_matches SET moves = $2 WHERE id = $1`, [matchId, JSON.stringify(record.moves)]);
  for (const seat of record.seats) {
    await client.query(
      `INSERT INTO classic_results (match_id, seat, player, user_id, place, points, rounds_won, outcome, payout)
       VALUES ($1, $2, $3, (SELECT id FROM users WHERE id = $4), $5, $6, $7, $8, $9)`,
      [
        matchId,
        seat.seat,
        seat.player,
        seat.player === "human" ? seat.userId : null,
        seat.place,
        seat.points,
        seat.roundsWon,
        seat.player === "bot" ? "finished" : seat.outcome,
        seat.player === "human" ? seat.payout : 0
      ]
    );
  }
  for (const stats of statsOf(record, now)) {
    const [p1, p2, p3, p4] = stats.places;
    await client.query(
      `INSERT INTO classic_user_stats AS s
         (user_id, games, place1, place2, place3, place4, left_games, points, rounds_won, rated_games, rated_wins, last_rated_win_at, updated_at)
       SELECT $1, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12 WHERE EXISTS (SELECT 1 FROM users WHERE id = $1)
       ON CONFLICT (user_id) DO UPDATE SET
         games = s.games + 1, place1 = s.place1 + $2, place2 = s.place2 + $3, place3 = s.place3 + $4, place4 = s.place4 + $5,
         left_games = s.left_games + $6, points = s.points + $7, rounds_won = s.rounds_won + $8,
         rated_games = s.rated_games + $9, rated_wins = s.rated_wins + $10,
         last_rated_win_at = COALESCE($11, s.last_rated_win_at), updated_at = $12`,
      [stats.userId, p1, p2, p3, p4, stats.left, stats.points, stats.roundsWon, stats.ratedGames, stats.ratedWins, stats.ratedWinAt, now]
    );
  }
}
