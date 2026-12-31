import { playedRoundSchema, type PlayedRound } from "@domino-poker/analyst/playedRound";
import { cup, publicAvatarKey } from "@domino-poker/shared";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";

import { patronBadgeSql } from "../storage/PatronStore.js";
import {
  CupInvariantError,
  type ClaimedTable,
  type CupInPlay,
  type CupPlayStore,
  type Lease,
  type PlayedSeat,
  type StageEndFacts,
  type StageToOpen,
  type StartFacts,
  type TableClaim,
  type TableToOpen
} from "./CupPlayStore.js";
import type { KeptRound } from "./BestPlay.js";
import { CUP_LEDGER_SQL, cupLedgerRow } from "./cupLedger.js";
import { CUP_COLUMNS, cupRow, integer, publicKeyColumn, settlementDonation } from "./cupRows.js";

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

const cupInPlayRow = z.object({ stage_idx: integer.nullable(), tables: integer.nullable(), complete: integer, halted: z.string().nullable() });
const leaseRow = z.object({ held: z.boolean(), owner: z.string().nullable(), alive_at: integer.nullable() });
const eyeTeam = z.number().int().nullable();
const claimedRow = z.object({
  deal_attempt: integer,
  state_json: z.string().nullable(),
  lightning_seats: z.array(seatNo).nullable(),
  eye_teams: z.tuple([eyeTeam, eyeTeam, eyeTeam, eyeTeam]).nullable()
});
const keptRoundRow = z
  .object({ cup_id: z.string(), stage_idx: integer, table_no: integer, round_no: integer, tables: integer, seats: z.array(seatNo) })
  .transform((row): KeptRound => ({ cupId: row.cup_id, stage: row.stage_idx, tableNo: row.table_no, round: row.round_no, tables: row.tables, seats: row.seats }));
const writtenRow = z.object({ written: z.boolean() });

const startEntryRow = z
  .object({ user_id: z.string(), public_key: publicKeyColumn, state: z.enum(["registered", "checked_in"]), username: z.string().min(1) })
  .transform((row): cup.StartEntry => ({ userId: row.user_id, publicKey: row.public_key, state: row.state, name: row.username }));

const seatRow = z
  .object({
    table_no: integer,
    seat: seatNo,
    points: integer,
    exact_bids: integer,
    last_round_points: integer
  })
  .and(z.union([z.object({ user_id: z.null() }), z.object({ user_id: z.string(), public_key: publicKeyColumn })]))
  .transform(
    (row): cup.SeatRow => ({
      tableNo: row.table_no,
      seat: row.seat,
      ...(row.user_id === null ? { userId: null } : { userId: row.user_id, publicKey: row.public_key }),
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
  seat: seatNo,
  user_id: z.string().nullable(),
  display_name: z.string().nullable(),
  avatar: z.string().nullable(),
  avatar_version: integer.nullable(),
  public_key: publicKeyColumn.nullable(),
  patron: z.boolean()
});
type OpenRow = z.infer<typeof openRow>;

const settledCupRow = z
  .object({ state: z.enum(["finished", "cancelled"]), entry_fee: integer, guarantee: integer })
  .transform((row): cup.SettlementFacts["cup"] => ({ state: row.state, entryFee: row.entry_fee, guarantee: row.guarantee }));

/** One row of the entries of a cup joined with its ledger rows, where either side may be missing; or a donation alone. */
const settlementRow = z.object({
  entry_user: z.string().nullable(),
  attempt: integer.nullable(),
  state: z.enum(cup.ENTRY_STATES).nullable(),
  final_place: integer.nullable(),
  ledger_user: z.string().nullable(),
  reason: z.string().nullable(),
  ref: z.string().nullable(),
  delta: integer.nullable(),
  donation: z.unknown()
});

/**
 * The rounds of a cup table stand among the moves of the other games (`match_events`), one row for each, under a name of the table's
 * own. No match of a room has it, so nothing that reads those finds them.
 */
const matchOf = ({ cupId, stage, tableNo }: cup.TableKey): string => `cup/${cupId}/${stage}/${tableNo}`;
/** The same of a row of `cup_tables t`. */
const MATCH_SQL = "'cup/' || t.cup_id || '/' || t.stage_idx || '/' || t.table_no";
/** In a write of a table: its round `round`, if the write is made (`fence`) and there is something to keep. Written again it stays as it is. */
const keepRoundSql = (fence: string, match: string, round: string, played: string): string => `
       kept AS (
         INSERT INTO match_events (match_id, seq, event_json)
         SELECT ${match}::text, ${round}::int, ${played}::jsonb WHERE ${played}::jsonb IS NOT NULL AND EXISTS (SELECT 1 FROM ${fence})
         ON CONFLICT DO NOTHING)`;
const jsonOf = (played: PlayedRound | undefined): string | null => (played === undefined ? null : JSON.stringify(played));

const STAGE_COLUMNS = "idx, rule, players, tables, lucky, rounds";

/**
 * Gives a public key to every account of the cup that has none: one that the
 * release before keys, back after a rollback, registered. A key that is there is
 * never changed, so it can be run again. Inside a transition it comes after the
 * cup's row is taken, in the order a deletion of an account takes the two.
 */
const GIVE_KEYS_SQL = `
  UPDATE users u SET public_key = replace(gen_random_uuid()::text, '-', '')
    FROM cup_entries e WHERE e.cup_id = $1 AND u.id = e.user_id AND u.public_key IS NULL`;

export class PostgresCupPlayStore implements CupPlayStore {
  constructor(private readonly pool: Pool) {}

  async cupsInPlay(): Promise<readonly CupInPlay[]> {
    const result = await this.pool.query(
      `SELECT ${CUP_COLUMNS}, stage_idx, halted,
              (SELECT s.tables FROM cup_stages s WHERE s.cup_id = cups.id AND s.idx = cups.stage_idx) AS tables,
              (SELECT COUNT(*) FROM cup_tables t
                WHERE t.cup_id = cups.id AND t.stage_idx = cups.stage_idx AND t.state = 'complete') AS complete
         FROM cups WHERE state IN ('check_in', 'running', 'finished', 'cancelled') ORDER BY starts_at`
    );
    return result.rows.map((row) => {
      const { stage_idx: index, tables, complete, halted } = cupInPlayRow.parse(row);
      return { cup: cupRow.parse(row), stage: index === null || tables === null ? undefined : { index, tables, complete }, halted };
    });
  }

  async cancel(input: { readonly cupId: string; readonly rev: number; readonly reason: cup.CancelReason }): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE cups SET state = 'cancelled', cancel_reason = $3, stage_idx = NULL, rev = rev + 1
        WHERE id = $1 AND rev = $2 AND state IN ('check_in', 'running')`,
      [input.cupId, input.rev, input.reason]
    );
    return result.rowCount === 1;
  }

  async halt(cupId: string, problem: string): Promise<void> {
    await this.pool.query(`UPDATE cups SET halted = $2 WHERE id = $1`, [cupId, problem]);
  }

  async lease(input: { readonly owner: string; readonly now: number; readonly ttlMs: number }): Promise<Lease> {
    // `before` is the row as the statement found it; the row is taken only if it is ours or its lease has run out.
    const result = await this.pool.query(
      `WITH before AS (SELECT owner, alive_at FROM cup_conductor WHERE id = 1),
            taken AS (
              INSERT INTO cup_conductor (id, owner, expires_at, alive_at) VALUES (1, $1, $2::bigint + $3::bigint, $2)
              ON CONFLICT (id) DO UPDATE SET owner = EXCLUDED.owner, expires_at = EXCLUDED.expires_at, alive_at = EXCLUDED.alive_at
               WHERE cup_conductor.owner = EXCLUDED.owner OR cup_conductor.expires_at <= EXCLUDED.alive_at
              RETURNING 1)
       SELECT EXISTS (SELECT 1 FROM taken) AS held, (SELECT owner FROM before) AS owner, (SELECT alive_at FROM before) AS alive_at`,
      [input.owner, input.now, input.ttlMs]
    );
    const row = leaseRow.parse(result.rows[0]);
    return row.held ? { held: true, kept: row.owner === input.owner, aliveBefore: row.alive_at ?? undefined } : { held: false };
  }

  async release(owner: string, now: number): Promise<void> {
    await this.pool.query(`UPDATE cup_conductor SET expires_at = $2, alive_at = $2 WHERE id = 1 AND owner = $1`, [owner, now]);
  }

  async claimTable(key: cup.TableKey, claim: TableClaim): Promise<ClaimedTable | undefined> {
    const json = (value: unknown): string | null => (value === undefined ? null : JSON.stringify(value));
    const result = await this.pool.query(
      `UPDATE cup_tables t SET deal_attempt = t.deal_attempt + 1, lightning_seats = COALESCE(t.lightning_seats, $6::jsonb), eye_teams = COALESCE(t.eye_teams, $7::jsonb)
        WHERE t.cup_id = $1 AND t.stage_idx = $2 AND t.table_no = $3 AND t.deal_attempt = $4 AND t.state <> 'complete'
          AND EXISTS (SELECT 1 FROM cup_conductor WHERE id = 1 AND owner = $5)
       RETURNING t.deal_attempt, t.lightning_seats, t.eye_teams,
                 (SELECT c.state_json FROM cup_checkpoints c WHERE c.cup_id = t.cup_id AND c.stage_idx = t.stage_idx AND c.table_no = t.table_no) AS state_json`,
      [key.cupId, key.stage, key.tableNo, claim.seen, claim.owner, json(claim.lightningSeats), json(claim.eyeTeams)]
    );
    const row = result.rows[0];
    if (row === undefined) {
      return undefined;
    }
    const claimed = claimedRow.parse(row);
    return {
      dealAttempt: claimed.deal_attempt,
      checkpoint: claimed.state_json === null ? undefined : (JSON.parse(claimed.state_json) as unknown),
      lightningSeats: claimed.lightning_seats ?? undefined,
      eyeTeams: claimed.eye_teams ?? undefined
    };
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
      await client.query(GIVE_KEYS_SQL, [cupId]);
      const entries = await client.query(
        `SELECT e.user_id, u.public_key, e.state, u.username FROM cup_entries e JOIN users u ON u.id = e.user_id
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
      const heats = await seat(write, draw);
      await write("the cup", 1, `UPDATE cups SET state = 'running', stage_idx = $2, field_size = $3 WHERE id = $1`, [draw.stage, players.length]);
      await this.check(client, cupId, heats);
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
          WHERE id = $1 AND rev = $2 AND stage_idx = $3
            AND NOT EXISTS (SELECT 1 FROM cup_tables t WHERE t.cup_id = $1 AND t.stage_idx = $3 AND t.state <> 'complete')
        RETURNING seed`,
        [cupId, input.rev, stage]
      );
      if (guard.rowCount !== 1) {
        return undefined;
      }
      const write = writer(client, cupId);
      const [endedRow] = await write(
        "the stage that ended",
        1,
        `UPDATE cup_stages SET state = 'complete', completed_at = $3 WHERE cup_id = $1 AND idx = $2 AND state = 'running' RETURNING ${STAGE_COLUMNS}`,
        [stage, input.at]
      );
      const ended = stageRow.parse(endedRow);
      const next = await client.query(`SELECT ${STAGE_COLUMNS} FROM cup_stages WHERE cup_id = $1 AND idx = $2`, [cupId, stage + 1]);
      await client.query(GIVE_KEYS_SQL, [cupId]);
      const seats = await client.query(
        `SELECT s.table_no, s.seat, s.user_id, u.public_key, s.points, s.exact_bids, s.last_round_points
           FROM cup_seats s LEFT JOIN users u ON u.id = s.user_id
          WHERE s.cup_id = $1 AND s.stage_idx = $2 ORDER BY s.table_no, s.seat`,
        [cupId, stage]
      );
      const decision = input.decide({
        seed: seedRow.parse(guard.rows[0]),
        stage: ended,
        next: next.rows.map((row) => stageRow.parse(row))[0],
        seats: seats.rows.map((row) => seatRow.parse(row))
      });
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
      const drawn = await seat(write, decision.draw);
      await write("the cup", 1, `UPDATE cups SET stage_idx = $2 WHERE id = $1`, [decision.draw.stage]);
      await this.check(client, cupId, drawn);
      return decision;
    });
  }

  settle(input: {
    readonly cupId: string;
    readonly rev: number;
    readonly decide: (facts: cup.SettlementFacts) => cup.Settlement;
  }): Promise<cup.Settlement | undefined> {
    const { cupId } = input;
    return this.transaction(async (client) => {
      // The cup's row is held to the end: of two that settle at once the second waits here, and then finds the cup moved on.
      const held = await client.query(`SELECT state, entry_fee, guarantee FROM cups WHERE id = $1 AND rev = $2 AND state IN ('finished', 'cancelled') FOR UPDATE`, [
        cupId,
        input.rev
      ]);
      if (held.rowCount !== 1) {
        return undefined;
      }
      // One statement, so the entries, the donations and the ledger are read at one instant: a donation is returned while the cup's row is held.
      const read = await client.query(
        `SELECT * FROM (
           SELECT e.user_id AS entry_user, e.attempt, e.state, e.final_place, l.user_id AS ledger_user, l.reason, l.ref, l.delta, NULL::json AS donation
             FROM (SELECT user_id, attempt, state, final_place FROM cup_entries WHERE cup_id = $1) e
             FULL JOIN (SELECT user_id, reason, ref, delta FROM coin_ledger WHERE ${CUP_LEDGER_SQL}) l ON l.user_id = e.user_id
            UNION ALL
           SELECT NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, json_build_object('user_id', user_id, 'id', id, 'amount', amount, 'state', state)
             FROM cup_donations WHERE cup_id = $1) facts
          ORDER BY COALESCE(entry_user, ledger_user), ref, reason`,
        [cupId]
      );
      const decision = input.decide({ cup: settledCupRow.parse(held.rows[0]), ...settlementRows(cupId, read.rows) });
      const write = writer(client, cupId);
      if (decision.kind === "paid") {
        await write(
          "the finalists' prizes",
          decision.prizes.length,
          `UPDATE cup_entries e SET prize = p.amount
             FROM UNNEST($2::text[], $3::int[]) AS p(user_id, amount)
            WHERE e.cup_id = $1 AND e.user_id = p.user_id AND e.state = 'finalist'`,
          [decision.prizes.map((prize) => prize.userId), decision.prizes.map((prize) => prize.amount)]
        );
        await write("the cup", 1, `UPDATE cups SET state = 'paid', rev = rev + 1 WHERE id = $1 AND state = 'finished'`, []);
      }
      if (decision.kind === "refunded") {
        await write("the cup", 1, `UPDATE cups SET state = 'refunded', rev = rev + 1 WHERE id = $1 AND state = 'cancelled'`, []);
      }
      return decision;
    });
  }

  async stageToOpen(cupId: string): Promise<StageToOpen | undefined> {
    await this.pool.query(GIVE_KEYS_SQL, [cupId]);
    const result = await this.pool.query(
      `SELECT c.seed, st.idx, st.rule, st.players, st.tables, st.lucky, st.rounds, st.started_at,
              t.table_no, t.deal_attempt, s.seat, s.user_id, e.display_name, u.avatar, u.updated_at AS avatar_version, u.public_key,
              ${patronBadgeSql("s.user_id", "c.id")} AS patron
         FROM cups c
         JOIN cup_stages st ON st.cup_id = c.id AND st.idx = c.stage_idx
         JOIN cup_tables t ON t.cup_id = c.id AND t.stage_idx = st.idx
         JOIN cup_seats s ON s.cup_id = c.id AND s.stage_idx = st.idx AND s.table_no = t.table_no
         LEFT JOIN cup_entries e ON e.cup_id = c.id AND e.user_id = s.user_id
         LEFT JOIN users u ON u.id = s.user_id
        WHERE c.id = $1 AND t.state <> 'complete'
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

  async saveCheckpoint(key: cup.TableKey, dealAttempt: number, rounds: number, stateJson: string, played?: PlayedRound): Promise<boolean> {
    // The table's row first: it is the fence. A table claimed again since, or complete, takes no checkpoint.
    const result = await this.pool.query(
      `WITH held AS (
         UPDATE cup_tables SET round_no = $4, state = 'running'
          WHERE cup_id = $1 AND stage_idx = $2 AND table_no = $3 AND state <> 'complete' AND deal_attempt = $6
         RETURNING 1),
       saved AS (
         INSERT INTO cup_checkpoints (cup_id, stage_idx, table_no, round_no, state_json)
         SELECT $1, $2, $3, $4, $5 WHERE EXISTS (SELECT 1 FROM held)
         ON CONFLICT (cup_id, stage_idx, table_no) DO UPDATE SET round_no = EXCLUDED.round_no, state_json = EXCLUDED.state_json),${keepRoundSql("held", "$7", "$4", "$8")}
       SELECT EXISTS (SELECT 1 FROM held) AS written`,
      [key.cupId, key.stage, key.tableNo, rounds, stateJson, dealAttempt, matchOf(key), jsonOf(played)]
    );
    return writtenRow.parse(result.rows[0]).written;
  }

  async saveResult(
    key: cup.TableKey,
    dealAttempt: number,
    result: { readonly rounds: number; readonly seats: readonly PlayedSeat[]; readonly at: number; readonly played?: PlayedRound | undefined }
  ): Promise<boolean> {
    const { seats } = result;
    // Written now, or written before by the same attempt: the attempt's result is in either way.
    const written = await this.pool.query(
      `WITH done AS (
         UPDATE cup_tables SET state = 'complete', completed_at = $4, round_no = $5
          WHERE cup_id = $1 AND stage_idx = $2 AND table_no = $3 AND state <> 'complete' AND deal_attempt = $11
         RETURNING 1),
       scored AS (
         UPDATE cup_seats s SET points = r.points, exact_bids = r.exact_bids, last_round_points = r.last_round_points, place = r.place, away = r.away
           FROM UNNEST($6::int[], $7::int[], $8::int[], $9::int[], $10::int[], $12::int[]) AS r(seat, points, exact_bids, last_round_points, place, away)
          WHERE s.cup_id = $1 AND s.stage_idx = $2 AND s.table_no = $3 AND s.seat = r.seat AND EXISTS (SELECT 1 FROM done)),${keepRoundSql("done", "$13", "$5", "$14")}
       SELECT EXISTS (SELECT 1 FROM done)
           OR EXISTS (SELECT 1 FROM cup_tables WHERE cup_id = $1 AND stage_idx = $2 AND table_no = $3 AND state = 'complete' AND deal_attempt = $11) AS written`,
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
        seats.map((seat) => seat.place),
        dealAttempt,
        seats.map((seat) => (seat.away === true ? 1 : null)),
        matchOf(key),
        jsonOf(result.played)
      ]
    );
    return writtenRow.parse(written.rows[0]).written;
  }

  /** Of the cup that runs: each round of it that was kept and has somebody who is still in the cup, the oldest first. */
  async keptRounds(): Promise<readonly KeptRound[]> {
    const result = await this.pool.query(
      `SELECT * FROM (
         SELECT t.cup_id, t.stage_idx, t.table_no, e.seq AS round_no, st.tables,
                ARRAY(SELECT s.seat FROM cup_seats s JOIN cup_entries en ON en.cup_id = s.cup_id AND en.user_id = s.user_id
                       WHERE s.cup_id = t.cup_id AND s.stage_idx = t.stage_idx AND s.table_no = t.table_no AND en.state = 'playing' ORDER BY s.seat) AS seats
           FROM cup_tables t
           JOIN cup_stages st ON st.cup_id = t.cup_id AND st.idx = t.stage_idx
           JOIN match_events e ON e.match_id = ${MATCH_SQL}
          WHERE t.cup_id = (SELECT id FROM cups WHERE state = 'running' ORDER BY starts_at DESC, id DESC LIMIT 1)) kept
        WHERE seats <> '{}' ORDER BY stage_idx, round_no, table_no`
    );
    return result.rows.map((row) => keptRoundRow.parse(row));
  }

  async playedRound(key: KeptRound): Promise<PlayedRound> {
    const result = await this.pool.query(`SELECT event_json FROM match_events WHERE match_id = $1 AND seq = $2`, [matchOf(key), key.round]);
    return z.object({ event_json: playedRoundSchema }).parse(result.rows[0]).event_json;
  }

  /** The rows of the stage the cup has just come to, counted, must fit that stage. */
  private async check(client: PoolClient, cupId: string, stage: cup.StageRow): Promise<void> {
    const counted = await client.query(
      `SELECT (SELECT COUNT(*) FROM cup_tables WHERE cup_id = $1 AND stage_idx = $2) AS tables,
              (SELECT COUNT(*) FROM cup_seats WHERE cup_id = $1 AND stage_idx = $2 AND user_id IS NOT NULL) AS people,
              (SELECT COUNT(*) FROM cup_seats WHERE cup_id = $1 AND stage_idx = $2 AND user_id IS NULL) AS bots,
              (SELECT COUNT(*) FROM cup_entries WHERE cup_id = $1 AND state = 'playing') AS playing,
              (SELECT COUNT(*) FROM cup_entries e
                WHERE e.cup_id = $1 AND e.state = 'playing'
                  AND EXISTS (SELECT 1 FROM cup_seats s WHERE s.cup_id = $1 AND s.stage_idx = $2 AND s.user_id = e.user_id)) AS playing_seated,
              (SELECT COUNT(*) FROM cup_seats WHERE cup_id = $1 AND stage_idx = $2 - 1 AND advanced = 1) AS advanced`,
      [cupId, stage.index]
    );
    const { playing_seated: playingSeated, advanced, ...counts } = stageCountsRow.parse(counted.rows[0]);
    fits(cupId, stage, { kind: "stage", ...counts, playingSeated, ...(stage.index > 0 ? { advanced } : {}) });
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

type Write = (what: string, rows: number, sql: string, values: readonly unknown[]) => Promise<readonly unknown[]>;

/**
 * Writes for one cup inside a transaction: `$1` is always the cup's id, and
 * every statement must touch exactly as many rows as the decision named. One
 * that does not means the rows are not what the decision was made from. What
 * the statement returns is handed on.
 */
function writer(client: PoolClient, cupId: string): Write {
  return async (what, rows, sql, values) => {
    const result = await client.query(sql, [cupId, ...values]);
    if (result.rowCount !== rows) {
      throw new CupInvariantError(cupId, `${what}: ${String(result.rowCount)} rows written, ${rows} decided`);
    }
    return result.rows;
  };
}

/** A drawn stage: it is the one that runs now, with its tables and their seats. Returns the stage as it was planned. */
async function seat(write: Write, draw: cup.StageDraw): Promise<cup.StageRow> {
  const { stage, tables } = draw;
  const seats = tables.flatMap((table) => table.seats.map((at) => ({ tableNo: table.tableNo, seat: at.seat, userId: at.kind === "user" ? at.userId : null })));
  const [started] = await write(
    "the stage that starts",
    1,
    `UPDATE cup_stages SET state = 'running', started_at = $3 WHERE cup_id = $1 AND idx = $2 AND state = 'pending' RETURNING ${STAGE_COLUMNS}`,
    [stage, draw.startsAt]
  );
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
  return stageRow.parse(started);
}

/** The entries of a cup, its ledger rows and its donations, out of the rows they are read as: an entry once, however many ledger rows it has. */
function settlementRows(cupId: string, rows: readonly unknown[]): Pick<cup.SettlementFacts, "entries" | "donations" | "ledger"> {
  const entries = new Map<string, cup.SettlementEntry>();
  const donations: cup.SettlementDonation[] = [];
  const ledger: cup.CupLedgerRow[] = [];
  for (const row of rows.map((raw) => settlementRow.parse(raw))) {
    if (row.entry_user !== null && row.attempt !== null && row.state !== null) {
      entries.set(row.entry_user, { userId: row.entry_user, attempt: row.attempt, state: row.state, finalPlace: row.final_place });
    }
    if (row.ledger_user !== null) {
      ledger.push(cupLedgerRow(cupId, { user_id: row.ledger_user, reason: row.reason, ref: row.ref, delta: row.delta }));
    }
    if (row.donation !== null) {
      donations.push(settlementDonation(row.donation));
    }
  }
  return { entries: [...entries.values()], donations: donations.length > 0 ? donations : undefined, ledger };
}

function fits(cupId: string, stage: cup.StageRow, counts: cup.CupCounts): void {
  const problem = cup.invariantProblem(stage, counts);
  if (problem !== undefined) {
    throw new CupInvariantError(cupId, problem);
  }
}

/** The four seat rows of one table as the table it is opened as. */
function tableToOpen(cupId: string, stage: number, rows: readonly OpenRow[]): TableToOpen {
  const { table_no: tableNo, deal_attempt: dealAttempt } = rows[0]!;
  const seatAt = (seat: cup.SeatNo): cup.Seat => {
    const row = rows[seat];
    if (row?.seat !== seat) {
      throw new CupInvariantError(cupId, `table ${tableNo} of stage ${stage} does not have its four seats`);
    }
    return row.user_id === null ? { kind: "filler", seat } : { kind: "user", seat, userId: row.user_id };
  };
  const patrons = rows.flatMap((row) => (row.user_id !== null && row.patron ? [row.user_id] : []));
  return {
    table: { stage, tableNo, seats: [seatAt(0), seatAt(1), seatAt(2), seatAt(3)] },
    dealAttempt,
    displayNames: Object.fromEntries(rows.flatMap((row) => (row.user_id !== null && row.display_name !== null ? [[row.user_id, row.display_name]] : []))),
    avatars: Object.fromEntries(
      rows.flatMap((row) =>
        row.user_id !== null && row.public_key !== null && row.avatar !== null && row.avatar_version !== null
          ? [[row.user_id, publicAvatarKey(row.public_key, row.avatar, row.avatar_version)]]
          : []
      )
    ),
    publicKeys: Object.fromEntries(rows.flatMap((row) => (row.user_id !== null && row.public_key !== null ? [[row.user_id, row.public_key]] : []))),
    ...(patrons.length > 0 ? { patrons } : {})
  };
}
