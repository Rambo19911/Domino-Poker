import { avatarKey, cup } from "@domino-poker/shared";
import type { Pool } from "pg";
import { z } from "zod";

import { integer } from "./cupRows.js";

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
  /** The account after which the page starts: the last of the page before. */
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
/** The avatar columns of `users`, as the key others are shown. */
const avatarColumns = { user_id: z.string(), avatar: z.string(), avatar_version: integer };
const keyOf = (row: { readonly user_id: string; readonly avatar: string; readonly avatar_version: number }): string => avatarKey(row.user_id, row.avatar, row.avatar_version);
const playerRow = z.object({ ...avatarColumns, display_name: z.string(), state: z.enum(cup.ENTRY_STATES) });
const pageRow = z.object({
  ...avatarColumns,
  display_name: z.string(),
  state: z.enum(["playing", "eliminated", "finalist"]),
  final_place: integer.nullable(),
  stage_idx: integer,
  table_no: integer
});
const championRow = z.object({ ...avatarColumns, id: z.string(), local_start: z.string(), tz: z.string(), field_size: integer.nullable(), display_name: z.string(), prize: integer });
const balanceRow = z.object({ user_id: z.string(), balance: integer });

const AVATAR_SQL = "u.avatar, u.updated_at AS avatar_version";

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
      this.pool.query(
        `SELECT e.user_id, e.display_name, e.state, ${AVATAR_SQL}
           FROM cup_entries e JOIN users u ON u.id = e.user_id
          WHERE e.cup_id = $1 AND e.state = ANY($2)`,
        [id, DRAWN]
      )
    ]);
    return {
      cupId: id,
      state,
      stages: stages.rows.map((row) => stageRow.parse(row)),
      tables: tablesWithSeats(
        tables.rows.map((row) => tableRow.parse(row)),
        seats.rows.map((row) => seatRow.parse(row))
      ),
      players: players.rows.map((row) => {
        const player = playerRow.parse(row);
        return { userId: player.user_id, name: player.display_name, avatar: keyOf(player), state: player.state };
      })
    };
  }

  /** The coins of each account that has a balance row. */
  async balances(userIds: readonly string[]): Promise<ReadonlyMap<string, number>> {
    const result = await this.pool.query(`SELECT user_id, balance FROM coin_balances WHERE user_id = ANY($1)`, [userIds]);
    return new Map(result.rows.map((row) => balanceRow.parse(row)).map((row) => [row.user_id, row.balance]));
  }

  /** One page of the played cup's field, by name and then account. */
  async players(query: PlayersQuery): Promise<PlayersPage> {
    const result = await this.pool.query(
      `WITH played AS (${PLAYED_CUP_SQL})
       SELECT e.user_id, e.display_name, e.state, e.final_place, s.stage_idx, s.table_no, ${AVATAR_SQL}
         FROM cup_entries e
         JOIN played p ON p.id = e.cup_id
         JOIN users u ON u.id = e.user_id
         JOIN LATERAL (SELECT stage_idx, table_no FROM cup_seats
                        WHERE cup_id = e.cup_id AND user_id = e.user_id ORDER BY stage_idx DESC LIMIT 1) s ON TRUE
        WHERE e.state = ANY($1)
          AND strpos(lower(e.display_name), lower($2)) > 0
          AND ($3::text IS NULL OR (lower(e.display_name), e.user_id) >
               (SELECT lower(c.display_name), c.user_id FROM cup_entries c WHERE c.cup_id = e.cup_id AND c.user_id = $3))
        ORDER BY lower(e.display_name), e.user_id
        LIMIT $4`,
      [FILTERS[query.filter], query.q, query.cursor ?? null, query.limit + 1]
    );
    const rows = result.rows.map((row) => {
      const entry = pageRow.parse(row);
      return { u: entry.user_id, n: entry.display_name, a: keyOf(entry), state: entry.state, stage: entry.stage_idx, tableNo: entry.table_no, place: entry.final_place };
    });
    const page = rows.slice(0, query.limit);
    return { rows: page, next: rows.length > query.limit ? page.at(-1)!.u : null };
  }

  /** The champion of each cup that was paid, the latest first. */
  async champions(limit: number): Promise<readonly cup.ChampionRow[]> {
    const result = await this.pool.query(
      `SELECT c.id, c.local_start, c.tz, c.field_size, e.user_id, e.display_name, e.prize, ${AVATAR_SQL}
         FROM cups c
         JOIN cup_entries e ON e.cup_id = c.id AND e.final_place = 1
         JOIN users u ON u.id = e.user_id
        WHERE c.state = 'paid'
        ORDER BY c.starts_at DESC, c.id DESC
        LIMIT $1`,
      [limit]
    );
    return result.rows.map((row) => {
      const champion = championRow.parse(row);
      return {
        cupId: champion.id,
        localStart: champion.local_start,
        timeZone: champion.tz,
        fieldSize: champion.field_size ?? 0,
        u: champion.user_id,
        n: champion.display_name,
        a: keyOf(champion),
        prize: champion.prize
      };
    });
  }
}

/** Each table with its four seats. A table without four is a broken row: it throws, and nothing is shown of it. */
function tablesWithSeats(tables: readonly z.infer<typeof tableRow>[], seats: readonly z.infer<typeof seatRow>[]): cup.TableFact[] {
  const bySeat = new Map(seats.map((row) => [`${row.stage_idx}/${row.table_no}/${row.seat}`, row]));
  return tables.map((table) => {
    const at = (seat: cup.SeatNo): cup.SeatFact => {
      const row = bySeat.get(`${table.stage_idx}/${table.table_no}/${seat}`);
      if (row === undefined) {
        throw new Error("A cup table has a seat missing.");
      }
      return {
        userId: row.user_id,
        points: row.points,
        exactBids: row.exact_bids,
        lastRoundPoints: row.last_round_points,
        place: row.place,
        advanced: row.advanced === null ? null : row.advanced === 1
      };
    };
    return { stage: table.stage_idx, tableNo: table.table_no, state: table.state, round: table.round_no, seats: [at(0), at(1), at(2), at(3)] };
  });
}
