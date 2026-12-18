import { cup } from "@domino-poker/shared";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";

import { CupInvariantError, type CupInPlay, type CupPlayStore, type StageEndFacts, type StageToOpen, type StartFacts, type TableToOpen } from "./CupPlayStore.js";
import { CUP_COLUMNS, cupRow, integer } from "./cupRows.js";

/**
 * `CupPlayStore` in PostgreSQL, on the pool of the cup's other store. Rows are
 * parsed here, once; what leaves this file is typed and trusted.
 *
 * A transition's first statement updates the cup row. Every write of an entry
 * holds that row `FOR SHARE` (`PostgresCupStore`), so the start waits for the
 * entry writes in flight and those that come later see the cup started.
 */

const seedRow = z.object({ seed: z.string().regex(/^[0-9a-f]{64}$/u) }).transform((row): cup.MasterSeed => Uint8Array.from(Buffer.from(row.seed, "hex")));

const stageColumns = z.object({
  idx: integer,
  rule: z.enum(["heats", "top2", "win", "final"]),
  players: integer,
  tables: integer,
  lucky: integer,
  rounds: integer
});
const stageOf = (row: z.infer<typeof stageColumns>): cup.StageRow => ({
  index: row.idx,
  rule: row.rule,
  players: row.players,
  tables: row.tables,
  lucky: row.lucky,
  rounds: row.rounds
});
const stageRow = stageColumns.transform(stageOf);

const seatNo = integer.pipe(z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]));

const cupInPlayRow = z.object({ stage_idx: integer.nullable(), tables: integer.nullable(), complete: integer });

const startEntryRow = z
  .object({ user_id: z.string(), state: z.enum(["registered", "checked_in"]), username: z.string().min(1) })
  .transform((row): cup.StartEntry => ({ userId: row.user_id, state: row.state, name: row.username }));

const seatRow = z
  .object({
    table_no: integer,
    seat: seatNo,
    user_id: z.string().nullable(),
    points: integer,
    exact_bids: integer,
    last_round_points: integer
  })
  .transform(
    (row): cup.SeatRow => ({
      tableNo: row.table_no,
      seat: row.seat,
      userId: row.user_id,
      points: row.points,
      exactBids: row.exact_bids,
      lastRoundPoints: row.last_round_points
    })
  );

const stageCountsRow = z.object({
  tables: integer,
  people: integer,
  bots: integer,
  playing: integer,
  playing_seated: integer,
  advanced: integer
});
const finishedCountsRow = z.object({ playing: integer, places: z.array(integer) });

const openRow = stageColumns.extend({
  seed: z.string(),
  started_at: integer,
  table_no: integer,
  deal_attempt: integer,
  table_state: z.enum(["seated", "running", "complete"]),
  seat: seatNo,
  user_id: z.string().nullable(),
  display_name: z.string().nullable()
});
type OpenRow = z.infer<typeof openRow>;

const STAGE_COLUMNS = "idx, rule, players, tables, lucky, rounds";

export class PostgresCupPlayStore implements CupPlayStore {
  constructor(private readonly pool: Pool) {}

  async cupsInPlay(): Promise<readonly CupInPlay[]> {
    const result = await this.pool.query(
      `SELECT ${CUP_COLUMNS}, stage_idx,
              (SELECT s.tables FROM cup_stages s WHERE s.cup_id = cups.id AND s.idx = cups.stage_idx) AS tables,
              (SELECT COUNT(*) FROM cup_tables t
                WHERE t.cup_id = cups.id AND t.stage_idx = cups.stage_idx AND t.state = 'complete') AS complete
         FROM cups WHERE state IN ('check_in', 'running') ORDER BY starts_at`
    );
    return result.rows.map((row) => {
      const { stage_idx: index, tables, complete } = cupInPlayRow.parse(row);
      return { cup: cupRow.parse(row), stage: index === null || tables === null ? undefined : { index, tables, complete } };
    });
  }

  start(input: { readonly cupId: string; readonly rev: number; readonly decide: (facts: StartFacts) => cup.StartDecision }): Promise<cup.StartDecision | undefined> {
    const { cupId } = input;
    return this.transaction(async (client) => {
      const guard = await client.query(`UPDATE cups SET rev = rev + 1 WHERE id = $1 AND state = 'check_in' AND rev = $2 RETURNING seed`, [
        cupId,
        input.rev
      ]);
      if (guard.rowCount !== 1) {
        return undefined;
      }
      const entries = await client.query(
        `SELECT e.user_id, e.state, u.username FROM cup_entries e JOIN users u ON u.id = e.user_id
          WHERE e.cup_id = $1 AND e.state IN ('registered', 'checked_in') ORDER BY e.user_id`,
        [cupId]
      );
      const decision = input.decide({ seed: seedRow.parse(guard.rows[0]), entries: entries.rows.map((row) => startEntryRow.parse(row)) });
      const write = writer(client, cupId);
      await write("no-shows", decision.noShows.length, `UPDATE cup_entries SET state = 'no_show' WHERE cup_id = $1 AND state = 'registered' AND user_id = ANY($2)`, [
        decision.noShows
      ]);
      if (decision.kind === "cancel") {
        await write("the cup", 1, `UPDATE cups SET state = 'cancelled', cancel_reason = $2 WHERE id = $1`, [decision.reason]);
        return decision;
      }
      const { players, stages, draw } = decision;
      await write(
        "players",
        players.length,
        `UPDATE cup_entries e SET state = 'playing', display_name = p.name
           FROM UNNEST($2::text[], $3::text[]) AS p(user_id, name)
          WHERE e.cup_id = $1 AND e.user_id = p.user_id AND e.state = 'checked_in'`,
        [players.map((player) => player.userId), players.map((player) => player.displayName)]
      );
      await write(
        "stages",
        stages.length,
        `INSERT INTO cup_stages (cup_id, ${STAGE_COLUMNS}, state)
         SELECT $1, s.idx, s.rule, s.players, s.tables, s.lucky, s.rounds, 'pending'
           FROM UNNEST($2::int[], $3::text[], $4::int[], $5::int[], $6::int[], $7::int[]) AS s(${STAGE_COLUMNS})`,
        [
          stages.map((stage) => stage.index),
          stages.map((stage) => stage.rule),
          stages.map((stage) => stage.players),
          stages.map((stage) => stage.tables),
          stages.map((stage) => stage.lucky),
          stages.map((stage) => stage.rounds)
        ]
      );
      await seat(write, draw);
      await write("the cup", 1, `UPDATE cups SET state = 'running', stage_idx = $2, field_size = $3 WHERE id = $1`, [draw.stage, players.length]);
      await this.check(client, cupId, draw.stage);
      return decision;
    });
  }

  endStage(input: {
    readonly cupId: string;
    readonly rev: number;
    readonly stage: number;
    readonly at: number;
    readonly decide: (facts: StageEndFacts) => cup.StageEndDecision;
  }): Promise<cup.StageEndDecision | undefined> {
    const { cupId, stage } = input;
    return this.transaction(async (client) => {
      const guard = await client.query(
        `UPDATE cups SET rev = rev + 1
          WHERE id = $1 AND state = 'running' AND rev = $2 AND stage_idx = $3
            AND NOT EXISTS (SELECT 1 FROM cup_tables t WHERE t.cup_id = $1 AND t.stage_idx = $3 AND t.state <> 'complete')
        RETURNING seed`,
        [cupId, input.rev, stage]
      );
      if (guard.rowCount !== 1) {
        return undefined;
      }
      const stages = await stagesOf(client, cupId, [stage, stage + 1]);
      const ended = stages.find((row) => row.index === stage);
      if (ended === undefined) {
        throw new CupInvariantError(cupId, `stage ${stage} has no row`);
      }
      const seats = await client.query(
        `SELECT table_no, seat, user_id, points, exact_bids, last_round_points FROM cup_seats
          WHERE cup_id = $1 AND stage_idx = $2 ORDER BY table_no, seat`,
        [cupId, stage]
      );
      const decision = input.decide({
        seed: seedRow.parse(guard.rows[0]),
        stage: ended,
        next: stages.find((row) => row.index === stage + 1),
        seats: seats.rows.map((row) => seatRow.parse(row))
      });
      const write = writer(client, cupId);
      await write("the stage that ended", 1, `UPDATE cup_stages SET state = 'complete', completed_at = $3 WHERE cup_id = $1 AND idx = $2 AND state = 'running'`, [
        stage,
        input.at
      ]);
      if (decision.kind === "finish") {
        await write(
          "finalists",
          decision.places.length,
          `UPDATE cup_entries e SET state = 'finalist', final_place = p.place
             FROM UNNEST($2::text[], $3::int[]) AS p(user_id, place)
            WHERE e.cup_id = $1 AND e.user_id = p.user_id AND e.state = 'playing'`,
          [decision.places.map((entry) => entry.userId), decision.places.map((entry) => entry.place)]
        );
        await write("the cup", 1, `UPDATE cups SET state = 'finished', stage_idx = NULL WHERE id = $1`, []);
        const counted = await client.query(
          `SELECT (SELECT COUNT(*) FROM cup_entries WHERE cup_id = $1 AND state = 'playing') AS playing,
                  ARRAY(SELECT COALESCE(final_place, 0) FROM cup_entries WHERE cup_id = $1 AND state = 'finalist') AS places`,
          [cupId]
        );
        fits(cupId, ended, { kind: "finished", ...finishedCountsRow.parse(counted.rows[0]) });
        return decision;
      }
      const through = decision.advancers.map((advancer) => advancer.userId);
      await write(
        "people of the stage",
        decision.advancers.length + decision.eliminated.length,
        `UPDATE cup_seats SET advanced = CASE WHEN user_id = ANY($3) THEN 1 ELSE 0 END
          WHERE cup_id = $1 AND stage_idx = $2 AND user_id IS NOT NULL`,
        [stage, through]
      );
      await write(
        "eliminated",
        decision.eliminated.length,
        `UPDATE cup_entries SET state = 'eliminated', out_stage = $2 WHERE cup_id = $1 AND state = 'playing' AND user_id = ANY($3)`,
        [stage, decision.eliminated.map((standing) => standing.userId)]
      );
      await seat(write, decision.draw);
      await write("the cup", 1, `UPDATE cups SET stage_idx = $2 WHERE id = $1`, [decision.draw.stage]);
      await this.check(client, cupId, decision.draw.stage);
      return decision;
    });
  }

  async stageToOpen(cupId: string): Promise<StageToOpen | undefined> {
    const result = await this.pool.query(
      `SELECT c.seed, st.idx, st.rule, st.players, st.tables, st.lucky, st.rounds, st.started_at,
              t.table_no, t.deal_attempt, t.state AS table_state, s.seat, s.user_id, e.display_name
         FROM cups c
         JOIN cup_stages st ON st.cup_id = c.id AND st.idx = c.stage_idx
         JOIN cup_tables t ON t.cup_id = c.id AND t.stage_idx = st.idx
         JOIN cup_seats s ON s.cup_id = c.id AND s.stage_idx = st.idx AND s.table_no = t.table_no
         LEFT JOIN cup_entries e ON e.cup_id = c.id AND e.user_id = s.user_id
        WHERE c.id = $1 AND c.state = 'running'
        ORDER BY t.table_no, s.seat`,
      [cupId]
    );
    const rows = result.rows.map((row) => openRow.parse(row));
    const first = rows[0];
    if (first === undefined) {
      return undefined;
    }
    const byTable = new Map<number, OpenRow[]>();
    for (const row of rows) {
      byTable.set(row.table_no, [...(byTable.get(row.table_no) ?? []), row]);
    }
    return {
      cupId,
      masterSeed: seedRow.parse(first),
      stage: stageOf(first),
      startsAt: first.started_at,
      tables: [...byTable.values()].map((seats) => tableToOpen(cupId, first.idx, seats))
    };
  }

  async saveCheckpoint(key: cup.TableKey, rounds: number, stateJson: string): Promise<void> {
    await this.pool.query(
      `WITH saved AS (
         INSERT INTO cup_checkpoints (cup_id, stage_idx, table_no, round_no, state_json) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (cup_id, stage_idx, table_no) DO UPDATE SET round_no = EXCLUDED.round_no, state_json = EXCLUDED.state_json
         RETURNING 1)
       UPDATE cup_tables SET round_no = $4, state = 'running'
        WHERE cup_id = $1 AND stage_idx = $2 AND table_no = $3 AND state <> 'complete' AND EXISTS (SELECT 1 FROM saved)`,
      [key.cupId, key.stage, key.tableNo, rounds, stateJson]
    );
  }

  async saveResult(key: cup.TableKey, result: { readonly rounds: number; readonly seats: readonly cup.SeatScore[]; readonly at: number }): Promise<void> {
    const { seats } = result;
    await this.pool.query(
      `WITH done AS (
         UPDATE cup_tables SET state = 'complete', completed_at = $4, round_no = $5
          WHERE cup_id = $1 AND stage_idx = $2 AND table_no = $3 AND state <> 'complete'
         RETURNING 1)
       UPDATE cup_seats s SET points = r.points, exact_bids = r.exact_bids, last_round_points = r.last_round_points, place = r.place
         FROM UNNEST($6::int[], $7::int[], $8::int[], $9::int[], $10::int[]) AS r(seat, points, exact_bids, last_round_points, place)
        WHERE s.cup_id = $1 AND s.stage_idx = $2 AND s.table_no = $3 AND s.seat = r.seat AND EXISTS (SELECT 1 FROM done)`,
      [
        key.cupId,
        key.stage,
        key.tableNo,
        result.at,
        result.rounds,
        seats.map((seat) => seat.seat),
        seats.map((seat) => seat.points),
        seats.map((seat) => seat.exactBids),
        seats.map((seat) => seat.lastRoundPoints),
        seats.map((seat) => seat.place)
      ]
    );
  }

  /** The rows of the stage the cup has just come to, counted, must fit that stage. */
  private async check(client: PoolClient, cupId: string, stage: number): Promise<void> {
    const [row] = await stagesOf(client, cupId, [stage]);
    if (row === undefined) {
      throw new CupInvariantError(cupId, `stage ${stage} has no row`);
    }
    const counted = await client.query(
      `SELECT (SELECT COUNT(*) FROM cup_tables WHERE cup_id = $1 AND stage_idx = $2) AS tables,
              (SELECT COUNT(*) FROM cup_seats WHERE cup_id = $1 AND stage_idx = $2 AND user_id IS NOT NULL) AS people,
              (SELECT COUNT(*) FROM cup_seats WHERE cup_id = $1 AND stage_idx = $2 AND user_id IS NULL) AS bots,
              (SELECT COUNT(*) FROM cup_entries WHERE cup_id = $1 AND state = 'playing') AS playing,
              (SELECT COUNT(*) FROM cup_entries e
                WHERE e.cup_id = $1 AND e.state = 'playing'
                  AND EXISTS (SELECT 1 FROM cup_seats s WHERE s.cup_id = $1 AND s.stage_idx = $2 AND s.user_id = e.user_id)) AS playing_seated,
              (SELECT COUNT(*) FROM cup_seats WHERE cup_id = $1 AND stage_idx = $2 - 1 AND advanced = 1) AS advanced`,
      [cupId, stage]
    );
    const { playing_seated: playingSeated, advanced, ...counts } = stageCountsRow.parse(counted.rows[0]);
    fits(cupId, row, { kind: "stage", ...counts, playingSeated, ...(stage > 0 ? { advanced } : {}) });
  }

  private async transaction<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await run(client);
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

type Write = (what: string, rows: number, sql: string, values: readonly unknown[]) => Promise<void>;

/**
 * Writes for one cup inside a transaction: `$1` is always the cup's id, and
 * every statement must touch exactly as many rows as the decision named. One
 * that does not means the rows are not what the decision was made from.
 */
function writer(client: PoolClient, cupId: string): Write {
  return async (what, rows, sql, values) => {
    const result = await client.query(sql, [cupId, ...values]);
    if (result.rowCount !== rows) {
      throw new CupInvariantError(cupId, `${what}: ${String(result.rowCount)} rows written, ${rows} decided`);
    }
  };
}

/** A drawn stage: it is the one that runs now, with its tables and their seats. */
async function seat(write: Write, draw: cup.StageDraw): Promise<void> {
  const { stage, tables } = draw;
  const seats = tables.flatMap((table) => table.seats.map((at) => ({ tableNo: table.tableNo, seat: at.seat, userId: at.kind === "user" ? at.userId : null })));
  await write("the stage that starts", 1, `UPDATE cup_stages SET state = 'running', started_at = $3 WHERE cup_id = $1 AND idx = $2 AND state = 'pending'`, [
    stage,
    draw.startsAt
  ]);
  await write("tables", tables.length, `INSERT INTO cup_tables (cup_id, stage_idx, table_no, state) SELECT $1, $2, t, 'seated' FROM UNNEST($3::int[]) AS t`, [
    stage,
    tables.map((table) => table.tableNo)
  ]);
  await write(
    "seats",
    seats.length,
    `INSERT INTO cup_seats (cup_id, stage_idx, table_no, seat, user_id)
     SELECT $1, $2, s.table_no, s.seat, s.user_id FROM UNNEST($3::int[], $4::int[], $5::text[]) AS s(table_no, seat, user_id)`,
    [stage, seats.map((at) => at.tableNo), seats.map((at) => at.seat), seats.map((at) => at.userId)]
  );
}

async function stagesOf(client: PoolClient, cupId: string, indices: readonly number[]): Promise<cup.StageRow[]> {
  const result = await client.query(`SELECT ${STAGE_COLUMNS} FROM cup_stages WHERE cup_id = $1 AND idx = ANY($2) ORDER BY idx`, [cupId, indices]);
  return result.rows.map((row) => stageRow.parse(row));
}

function fits(cupId: string, stage: cup.StageRow, counts: cup.CupCounts): void {
  const problem = cup.invariantProblem(stage, counts);
  if (problem !== undefined) {
    throw new CupInvariantError(cupId, problem);
  }
}

/** The four seat rows of one table as the table it is opened as. */
function tableToOpen(cupId: string, stage: number, rows: readonly OpenRow[]): TableToOpen {
  const { table_no: tableNo, deal_attempt: dealAttempt, table_state: state } = rows[0]!;
  const seatAt = (seat: cup.SeatNo): cup.Seat => {
    const row = rows[seat];
    if (rows.length !== 4 || row?.seat !== seat) {
      throw new CupInvariantError(cupId, `table ${tableNo} of stage ${stage} does not have its four seats`);
    }
    return row.user_id === null ? { kind: "filler", seat } : { kind: "user", seat, userId: row.user_id };
  };
  return {
    table: { stage, tableNo, seats: [seatAt(0), seatAt(1), seatAt(2), seatAt(3)] },
    dealAttempt,
    displayNames: Object.fromEntries(rows.flatMap((row) => (row.user_id !== null && row.display_name !== null ? [[row.user_id, row.display_name]] : []))),
    complete: state === "complete"
  };
}
