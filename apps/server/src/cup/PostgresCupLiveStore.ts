import { cup, type PublicKey } from "@domino-poker/shared";
import type { Pool } from "pg";
import { z } from "zod";

import { patronBadgeSql } from "../storage/PatronStore.js";
import { readKeyedRows } from "../storage/publicKey.js";
import { readFields } from "./cupFields.js";
import type { ChampionFact } from "./CupLive.js";
import { avatarOf, integer, personColumns } from "./cupRows.js";

/**
 * What the cup's live topics and lists read, on the pool of the cup's store.
 * Nothing here selects a seed, an email or an address: every row it reads may
 * be shown to anyone but `balances`, which only the account's own `me` shows.
 */

/** The cup whose stages and tables are shown: the latest cup that was drawn. */
const PLAYED_CUP_SQL = `SELECT id, state FROM cups WHERE state IN ('running', 'finished', 'paid') ORDER BY starts_at DESC, id DESC LIMIT 1`;

/** The entries of a drawn field. */
const DRAWN: readonly cup.PlayerRow["state"][] = ["playing", "eliminated", "finalist"];
const FILTERS: Record<PlayerFilter, readonly cup.PlayerRow["state"][]> = { all: DRAWN, in: ["playing", "finalist"], out: ["eliminated"] };

export type PlayerFilter = "all" | "in" | "out";

export interface PlayersQuery {
  /** Part of the name, any case; empty for everyone. */
  readonly q: string;
  readonly filter: PlayerFilter;
  /** The public key of the account after which the page starts: the last of the page before. */
  readonly cursor: string | undefined;
  readonly limit: number;
}

export interface PlayersPage {
  readonly rows: readonly cup.PlayerRow[];
  readonly next: string | null;
}

const playedRow = z.object({ id: z.string(), state: z.enum(cup.CUP_STATES) });
const stageRow = z
  .object({
    idx: integer,
    rule: z.enum(["heats", "top2", "win", "final"]),
    players: integer,
    tables: integer,
    lucky: integer,
    rounds: integer,
    state: z.enum(["pending", "running", "complete"]),
    started_at: integer.nullable()
  })
  .transform(
    (row): cup.StageFact => ({ index: row.idx, rule: row.rule, players: row.players, tables: row.tables, lucky: row.lucky, rounds: row.rounds, state: row.state, startsAt: row.started_at })
  );
const tableRow = z.object({ stage_idx: integer, table_no: integer, state: z.enum(["seated", "running", "complete"]), round_no: integer });
const seatRow = z.object({
  stage_idx: integer,
  table_no: integer,
  seat: integer,
  user_id: z.string().nullable(),
  points: integer,
  exact_bids: integer,
  last_round_points: integer,
  place: integer.nullable(),
  advanced: integer.nullable()
});
/** Whether the person wears the badge of a patron of the cup: said of who does, and of nobody else. */
const patronColumn = z.boolean().transform((patron): { readonly patron?: true } => (patron ? { patron: true } : {}));
const playerRow = z.object({ ...personColumns, display_name: z.string(), state: z.enum(cup.ENTRY_STATES), patron: patronColumn });
const pageRow = z.object({
  ...personColumns,
  display_name: z.string(),
  state: z.enum(["playing", "eliminated", "finalist"]),
  final_place: integer.nullable(),
  stage_idx: integer,
  table_no: integer,
  patron: patronColumn
});
const paidCupRow = z.object({ id: z.string(), local_start: z.string(), tz: z.string(), entry_fee: integer, guarantee: integer });
const championRow = z.object({ ...personColumns, cup_id: z.string(), display_name: z.string() });
const countRow = z.object({ count: integer });
const balanceRow = z.object({ user_id: z.string(), balance: integer });

/** `personColumns`, beside the `user_id`. */
const PERSON_SQL = "u.public_key, u.avatar, u.updated_at AS avatar_version";
/** `patronColumn` of an entry `e`. */
const PATRON_SQL = `${patronBadgeSql("e.user_id", "e.cup_id")} AS patron`;

export class PostgresCupLiveStore {
  constructor(private readonly pool: Pool) {}

  async played(): Promise<cup.PlayedFacts | undefined> {
    const found = await this.pool.query(PLAYED_CUP_SQL);
    if (found.rows[0] === undefined) {
      return undefined;
    }
    const { id, state } = playedRow.parse(found.rows[0]);
    const [stages, tables, seats, players] = await Promise.all([
      this.pool.query(`SELECT idx, rule, players, tables, lucky, rounds, state, started_at FROM cup_stages WHERE cup_id = $1 ORDER BY idx`, [id]),
      this.pool.query(`SELECT stage_idx, table_no, state, round_no FROM cup_tables WHERE cup_id = $1 ORDER BY stage_idx, table_no`, [id]),
      this.pool.query(
        `SELECT stage_idx, table_no, seat, user_id, points, exact_bids, last_round_points, place, advanced
           FROM cup_seats WHERE cup_id = $1 ORDER BY stage_idx, table_no, seat`,
        [id]
      ),
      readKeyedRows(
        this.pool,
        `SELECT e.user_id, e.display_name, e.state, ${PERSON_SQL}, ${PATRON_SQL}
           FROM cup_entries e JOIN users u ON u.id = e.user_id
          WHERE e.cup_id = $1 AND e.state = ANY($2)`,
        [id, DRAWN]
      )
    ]);
    const people = players.map((row) => playerRow.parse(row));
    return {
      cupId: id,
      state,
      stages: stages.rows.map((row) => stageRow.parse(row)),
      tables: tablesWithSeats(
        tables.rows.map((row) => tableRow.parse(row)),
        seats.rows.map((row) => seatRow.parse(row)),
        new Map(people.map((player) => [player.user_id, player.public_key])),
        state === "paid"
      ),
      players: people.map((player) => ({ userId: player.user_id, name: player.display_name, avatar: avatarOf(player), state: player.state, ...player.patron }))
    };
  }

  /** The coins of each account that has a balance row. */
  async balances(userIds: readonly string[]): Promise<ReadonlyMap<string, number>> {
    const result = await this.pool.query(`SELECT user_id, balance FROM coin_balances WHERE user_id = ANY($1)`, [userIds]);
    return new Map(result.rows.map((row) => balanceRow.parse(row)).map((row) => [row.user_id, row.balance]));
  }

  /** One page of the played cup's field, by name and then account. */
  async players(query: PlayersQuery): Promise<PlayersPage> {
    const found = await readKeyedRows(
      this.pool,
      `WITH played AS (${PLAYED_CUP_SQL})
       SELECT e.user_id, e.display_name, e.state, e.final_place, s.stage_idx, s.table_no, ${PERSON_SQL}, ${PATRON_SQL}
         FROM cup_entries e
         JOIN played p ON p.id = e.cup_id
         JOIN users u ON u.id = e.user_id
         JOIN LATERAL (SELECT stage_idx, table_no FROM cup_seats
                        WHERE cup_id = e.cup_id AND user_id = e.user_id ORDER BY stage_idx DESC LIMIT 1) s ON TRUE
        WHERE e.state = ANY($1)
          AND strpos(lower(e.display_name), lower($2)) > 0
          AND ($3::text IS NULL OR (lower(e.display_name), e.user_id) >
               (SELECT lower(c.display_name), c.user_id FROM cup_entries c JOIN users k ON k.id = c.user_id
                 WHERE c.cup_id = e.cup_id AND k.public_key = $3))
        ORDER BY lower(e.display_name), e.user_id
        LIMIT $4`,
      [FILTERS[query.filter], query.q, query.cursor ?? null, query.limit + 1]
    );
    const rows = found.map((row) => {
      const entry = pageRow.parse(row);
      return { u: entry.public_key, n: entry.display_name, a: avatarOf(entry), ...entry.patron, state: entry.state, stage: entry.stage_idx, tableNo: entry.table_no, place: entry.final_place };
    });
    if (rows.length === 0 && query.cursor !== undefined && !(await this.inPlayedCup(query.cursor))) {
      // Deleted since the page before: where the list goes on is not known, and an empty page would say it is over.
      throw new Error("The person the page starts after is not in the cup.");
    }
    const page = rows.slice(0, query.limit);
    return { rows: page, next: rows.length > query.limit ? page.at(-1)!.u : null };
  }

  private async inPlayedCup(publicKey: string): Promise<boolean> {
    const result = await this.pool.query(
      `WITH played AS (${PLAYED_CUP_SQL})
       SELECT 1 FROM cup_entries e JOIN played p ON p.id = e.cup_id JOIN users u ON u.id = e.user_id WHERE u.public_key = $1`,
      [publicKey]
    );
    return result.rows.length > 0;
  }

  /** How many champions of paid cups still have their account. */
  async championsLeft(): Promise<number> {
    const result = await this.pool.query(`SELECT COUNT(*) AS count FROM cup_entries e JOIN cups c ON c.id = e.cup_id WHERE c.state = 'paid' AND e.final_place = 1`);
    return countRow.parse(result.rows[0]).count;
  }

  /** The champion of each cup that was paid, the latest first. A cup whose champion deleted the account is there without one. */
  async champions(limit: number): Promise<readonly ChampionFact[]> {
    const result = await this.pool.query(`SELECT id, local_start, tz, entry_fee, guarantee FROM cups WHERE state = 'paid' ORDER BY starts_at DESC, id DESC LIMIT $1`, [limit]);
    const cups = result.rows.map((row) => paidCupRow.parse(row));
    const ids = cups.map(({ id }) => id);
    const [fields, found] = await Promise.all([
      readFields(this.pool, ids),
      readKeyedRows(
        this.pool,
        `SELECT e.cup_id, e.user_id, e.display_name, ${PERSON_SQL}
           FROM cup_entries e JOIN users u ON u.id = e.user_id WHERE e.cup_id = ANY($1) AND e.final_place = 1`,
        [ids]
      )
    ]);
    const champions = new Map(found.map((row) => championRow.parse(row)).map((row) => [row.cup_id, row]));
    return cups.map(({ id, local_start: localStart, tz: timeZone, entry_fee: entryFee, guarantee }): ChampionFact => {
      const field = fields.get(id)!;
      const paid: cup.PaidCupRow = { cupId: id, localStart, timeZone, fieldSize: field.checkedIn, prize: cup.prizes(field, { entryFee, guarantee })[0]! };
      const champion = champions.get(id);
      return champion === undefined
        ? { userId: null, row: { ...paid, ...cup.GONE_PLAYER } }
        : { userId: champion.user_id, row: { ...paid, u: champion.public_key, n: champion.display_name, a: avatarOf(champion) } };
    });
  }
}

/**
 * Each table with its four seats, and the key of each person in them. In a cup that is `paid` a
 * seat without its row, or without its person, is of a deleted account. Before that no account
 * of the cup can be deleted: a table without four seats, or a seat of someone who is not of the
 * field, is a broken row, it throws, and nothing is shown of it.
 */
function tablesWithSeats(
  tables: readonly z.infer<typeof tableRow>[],
  seats: readonly z.infer<typeof seatRow>[],
  keys: ReadonlyMap<string, PublicKey>,
  paid: boolean
): cup.TableFact[] {
  const without = (problem: string): cup.GoneSeat => {
    if (!paid) {
      throw new Error(problem);
    }
    return { gone: true, userId: null };
  };
  const bySeat = new Map(seats.map((row) => [`${row.stage_idx}/${row.table_no}/${row.seat}`, row]));
  return tables.map((table) => {
    const at = (seat: cup.SeatNo): cup.SeatFact | cup.GoneSeat => {
      const row = bySeat.get(`${table.stage_idx}/${table.table_no}/${seat}`);
      if (row === undefined) {
        return without("A cup table has a seat missing.");
      }
      const result = {
        points: row.points,
        exactBids: row.exact_bids,
        lastRoundPoints: row.last_round_points,
        place: row.place,
        advanced: row.advanced === null ? null : row.advanced === 1
      };
      if (row.user_id === null) {
        return { userId: null, ...result };
      }
      const publicKey = keys.get(row.user_id);
      return publicKey === undefined ? without("A cup table has a seat of someone who is not of the field.") : { userId: row.user_id, publicKey, ...result };
    };
    return { stage: table.stage_idx, tableNo: table.table_no, state: table.state, round: table.round_no, seats: [at(0), at(1), at(2), at(3)] };
  });
}
