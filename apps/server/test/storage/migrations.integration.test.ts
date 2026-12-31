import { parsePublicKey } from "@domino-poker/shared";
import { Pool } from "pg";
import { afterEach, beforeEach, expect, it } from "vitest";

import { MIGRATIONS, runMigrations, type MigratablePool, type Migration } from "../../src/storage/migrations.js";
import { statementSql } from "../../src/storage/script.js";
import { nextUnjudged } from "../../src/storage/VerdictStore.js";
import { createTestSchema, describeIfPostgres, type TestSchema } from "../cup/pgSchema.js";

/** What a process that dies or fails half way, or two processes that start at once, leave behind. */
describeIfPostgres("runMigrations on PostgreSQL", () => {
  let schema: TestSchema;
  const pools: Pool[] = [];

  const pool = (): Pool => {
    const opened = new Pool({ connectionString: schema.url, max: 2 });
    pools.push(opened);
    return opened;
  };
  const tables = async (): Promise<string[]> => {
    const found = await schema.sql.query<{ name: string }>(
      `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY 1`
    );
    return found.rows.map((row) => row.name);
  };
  const recorded = async (): Promise<string[]> =>
    (await schema.sql.query<{ id: string }>(`SELECT id FROM schema_migrations ORDER BY id`)).rows.map((row) => row.id);

  beforeEach(async () => {
    schema = await createTestSchema("migrations");
  });

  afterEach(async () => {
    await Promise.all(pools.splice(0).map((one) => one.end()));
    await schema.drop();
  });

  const good: Migration = { id: "0001_good", up: "CREATE TABLE good (id TEXT)" };
  const broken: Migration = { id: "0002_broken", up: "CREATE TABLE half (id TEXT); INSERT INTO half VALUES ('x'); SELECT 1 / 0;" };
  const mended: Migration = { id: "0002_broken", up: "CREATE TABLE half (id TEXT)" };

  it("a migration that fails half way leaves nothing behind, and the next start can run it again", async () => {
    await expect(runMigrations(pool(), { migrations: [good, broken] })).rejects.toThrow("division by zero");

    expect(await tables()).toEqual(["good", "schema_migrations"]);
    expect(await recorded()).toEqual(["0001_good"]);

    expect(await runMigrations(pool(), { migrations: [good, mended] })).toEqual(["0002_broken"]);
    expect(await recorded()).toEqual(["0001_good", "0002_broken"]);
  });

  it("a process that dies between a migration and its mark leaves neither", async () => {
    const real = pool();
    const dies = async (text: string, run: () => Promise<unknown>): Promise<never> => {
      if (text.includes("INSERT INTO schema_migrations")) throw new Error("the process died");
      return (await run()) as never;
    };
    const dying: MigratablePool = {
      connect: async () => {
        const client = await real.connect();
        return { query: (text, values) => dies(text, () => client.query(text, values as unknown[])), release: (error) => client.release(error) };
      }
    };

    await expect(runMigrations(dying, { migrations: [good] })).rejects.toThrow("the process died");

    expect(await tables()).toEqual(["schema_migrations"]);
    expect(await runMigrations(pool(), { migrations: [good] })).toEqual(["0001_good"]);
  });

  it("two processes that start at once run each migration once", async () => {
    // Neither statement can run twice, and the first process is still in the middle when the second one looks.
    const slow: Migration = { id: "0001_slow", up: "CREATE TABLE slow (id TEXT); SELECT pg_sleep(0.3);" };

    const ran = await Promise.all([pool(), pool(), pool()].map((one) => runMigrations(one, { migrations: [slow, good] })));

    expect(ran.flat().sort()).toEqual(["0001_good", "0001_slow"]);
    expect(await recorded()).toEqual(["0001_good", "0001_slow"]);
  });

  it("0026 gives every account there was its own public key; run again it changes none, and an account made without one is let in", async () => {
    const before = MIGRATIONS.filter((migration) => migration.id < "0026_public_key");
    const migrations = MIGRATIONS.filter((migration) => migration.id <= "0026_public_key");
    const keys = async (): Promise<unknown[]> => (await schema.sql.query<{ public_key: unknown }>("SELECT public_key FROM users ORDER BY id")).rows.map((row) => row.public_key);
    const add = (from: number, to: number) =>
      schema.sql.query(
        `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at)
         SELECT 'u' || n, 'u' || n, 'u' || n, 'h', 'avatar-01', 1, 1 FROM generate_series(${from}::int, ${to}::int) n`
      );
    await runMigrations(pool(), { migrations: before });
    await add(1, 50);

    expect(await runMigrations(pool(), { migrations })).toEqual(["0026_public_key"]);
    const given = await keys();
    expect(given.filter((key) => parsePublicKey(key) !== null)).toHaveLength(50);
    expect(new Set(given).size).toBe(50);

    expect(await runMigrations(pool(), { migrations })).toEqual([]);
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === "0026_public_key")!.up);
    expect(await keys()).toEqual(given);

    await add(51, 52);
    expect((await keys()).filter((key) => key === null)).toHaveLength(2);
  });

  it("0035 calls every match there was a Classic one, and leaves it and its statistics as they were; a match written without a game is Classic's too", async () => {
    const before = MIGRATIONS.filter((migration) => migration.id < "0035_all_fives");
    const migrations = MIGRATIONS.filter((migration) => migration.id <= "0035_all_fives");
    const add = (id: string) =>
      schema.sql.query(`INSERT INTO classic_matches (id, room_id, seed, target, fee, pot, started_at) VALUES ($1, 'r', 's', 100, 50, 200, 1)`, [id]);
    const rows = async (table: string): Promise<unknown[]> => (await schema.sql.query(`SELECT * FROM ${table} ORDER BY 1`)).rows;
    await runMigrations(pool(), { migrations: before });
    await schema.sql.query(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ('u', 'u', 'u', 'h', 'avatar-01', 1, 1)`);
    await schema.sql.query(`INSERT INTO classic_user_stats (user_id, games, place1, updated_at) VALUES ('u', 3, 3, 1)`);
    await add("old");
    const [match] = await rows("classic_matches");
    const stats = await rows("classic_user_stats");

    expect(await runMigrations(pool(), { migrations })).toEqual(["0035_all_fives"]);
    await add("written by the release before");

    expect(await rows("classic_matches")).toEqual([
      { ...(match as object), rules: "classic" },
      { ...(match as object), id: "written by the release before", rules: "classic" }
    ]);
    expect(await rows("classic_user_stats")).toEqual(stats);
    expect(await rows("fives_user_stats")).toEqual([]);
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === "0035_all_fives")!.up);
    expect(await rows("classic_matches")).toHaveLength(2);
  });

  it("0038 changes nothing of the accounts there were and says of none when it was here; run again it keeps what was written since", async () => {
    const before = MIGRATIONS.filter((migration) => migration.id < "0038_last_seen");
    const migrations = MIGRATIONS.filter((migration) => migration.id <= "0038_last_seen");
    // As the release before makes an account: it does not know the column.
    const add = (id: string) =>
      schema.sql.query(
        `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ($1, $1, $1, 'h', 'avatar-01', 1, 1)`,
        [id]
      );
    const accounts = async (): Promise<unknown[]> => (await schema.sql.query("SELECT * FROM users ORDER BY id")).rows;
    await runMigrations(pool(), { migrations: before });
    await add("a");
    const [a] = await accounts();

    expect(await runMigrations(pool(), { migrations })).toEqual(["0038_last_seen"]);
    await add("b");
    expect(await accounts()).toEqual([
      { ...(a as object), last_seen_at: null },
      { ...(a as object), id: "b", username: "b", username_norm: "b", last_seen_at: null }
    ]);

    await schema.sql.query("UPDATE users SET last_seen_at = 1766300000000 WHERE id = 'a'");
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === "0038_last_seen")!.up);
    expect((await accounts())[0]).toMatchObject({ id: "a", last_seen_at: "1766300000000" });
  });

  it("0043 says of no seat there was that its person was away, nor of one the release before writes; run again it keeps what was written since", async () => {
    const before = MIGRATIONS.filter((migration) => migration.id < "0043_cup_seat_away");
    const migrations = MIGRATIONS.filter((migration) => migration.id <= "0043_cup_seat_away");
    // As the release before seats somebody: it does not know the column.
    const seat = (n: number) => schema.sql.query(`INSERT INTO cup_seats (cup_id, stage_idx, table_no, seat, user_id, place) VALUES ('c', 0, 1, ${n}, 'u${n}', ${n + 1})`);
    const seats = async (): Promise<unknown[]> => (await schema.sql.query("SELECT * FROM cup_seats ORDER BY seat")).rows;
    await runMigrations(pool(), { migrations: before });
    await schema.sql.query(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) SELECT u, u, u, 'h', 'avatar-01', 1, 1 FROM UNNEST(ARRAY['u0', 'u1']) AS u`);
    await schema.sql.query(`INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee) VALUES ('c', 'poker', 'x', 'UTC', 1, 'registration', 1, 0)`);
    await schema.sql.query(`INSERT INTO cup_entries (cup_id, user_id, attempt, state) VALUES ('c', 'u0', 1, 'playing'), ('c', 'u1', 1, 'playing')`);
    await schema.sql.query(`INSERT INTO cup_stages (cup_id, idx, rule, players, tables, rounds, state) VALUES ('c', 0, 'heats', 4, 1, 7, 'running')`);
    await schema.sql.query(`INSERT INTO cup_tables (cup_id, stage_idx, table_no, state) VALUES ('c', 0, 1, 'running')`);
    await seat(0);
    const [old] = await seats();

    expect(await runMigrations(pool(), { migrations })).toEqual(["0043_cup_seat_away"]);
    await seat(1);
    expect(await seats()).toEqual([
      { ...(old as object), away: null },
      { ...(old as object), seat: 1, user_id: "u1", place: 2, away: null }
    ]);

    await schema.sql.query("UPDATE cup_seats SET away = 1 WHERE seat = 0");
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === "0043_cup_seat_away")!.up);
    expect((await seats())[0]).toMatchObject({ user_id: "u0", away: 1 });
  });

  it("0044 finds the teams there are by their crest, and keeps no half of a picture", async () => {
    const team = `INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, closed_through, created_at) VALUES ('owls', 'n', 'n', 't', 't', '1-1-1-1-2-1-v1', 'ann', 'c', '20270114', 1)`;
    await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id < "0044_team_crests") });
    await schema.sql.query(team);
    expect(await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id <= "0044_team_crests") })).toEqual(["0044_team_crests"]);

    await schema.sql.query("SET enable_seqscan = off");
    const plan = (await schema.sql.query<{ "QUERY PLAN": string }>("EXPLAIN SELECT 1 FROM teams WHERE crest IN ('1-1-1-1-2-1-v1', '1-1-1-1-2-6-v1')")).rows.map((row) => row["QUERY PLAN"]).join(" ");
    expect(plan).toContain("idx_teams_crest");

    const keep = (columns: string, values: string) => schema.sql.query(`INSERT INTO team_crests (code, created_at, ${columns}) VALUES ('a', 1, ${values})`);
    await expect(keep("bytes_96, bytes_256", "'x', 'x'")).rejects.toThrow("not-null");
    await keep("bytes_96, bytes_256, bytes_1024", "'x', 'x', 'x'");
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === "0044_team_crests")!.up);
    expect((await schema.sql.query("SELECT code FROM team_crests")).rows).toEqual([{ code: "a" }]);
  });

  it("0045 says of the teams there are that nothing was given back yet, and of their members and whom the release before lets in too; run again it keeps what was written since", async () => {
    const id = "0045_crystal_back";
    const before = MIGRATIONS.filter((migration) => migration.id < id);
    // As the release before lets somebody in: it does not know the column.
    const enter = (user: string) => schema.sql.query(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES ('${user}', 'owls', 1)`);
    const rows = async (sql: string): Promise<unknown[]> => (await schema.sql.query(sql)).rows;
    const members = () => rows("SELECT user_id, back_until FROM team_members ORDER BY user_id");
    await runMigrations(pool(), { migrations: before });
    await schema.sql.query(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) SELECT u, u, u, 'h', 'avatar-01', 1, 1 FROM UNNEST(ARRAY['ann', 'bob']) AS u`);
    await schema.sql.query(`INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, closed_through, created_at, level) VALUES ('owls', 'n', 'n', 't', 't', 'c', 'ann', 'c', '20270114', 1, 7)`);
    await enter("ann");
    expect(await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id <= id) })).toEqual([id]);
    await enter("bob");
    expect([await rows("SELECT level, back_level FROM teams"), await members()]).toEqual([[{ level: 7, back_level: 0 }], ["ann", "bob"].map((user_id) => ({ user_id, back_until: "0" }))]);

    await schema.sql.query("UPDATE teams SET back_level = 5");
    await schema.sql.query("UPDATE team_members SET back_until = 30000000000 WHERE user_id = 'ann'");
    await schema.sql.query("INSERT INTO crystal_keepers (user_id, level, team_id, created_at) VALUES ('ann', 10, 'owls', 1766300000000)");
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === id)!.up);
    expect([await rows("SELECT back_level FROM teams"), (await members())[0], await rows("SELECT user_id, level, created_at FROM crystal_keepers")]).toEqual([
      [{ back_level: 5 }],
      { user_id: "ann", back_until: "30000000000" },
      [{ user_id: "ann", level: 10, created_at: "1766300000000" }]
    ]);
  });

  it("0046 says of the cup tables and matches there are that nobody has Crystal Eye, and of those the release before writes too; run again it keeps what was written since", async () => {
    const id = "0046_crystal_eye";
    // As the release before writes them: it knows neither of the columns.
    const write = async (n: number): Promise<void> => {
      await schema.sql.query(`INSERT INTO cup_tables (cup_id, stage_idx, table_no, state) VALUES ('c', 0, ${n}, 'seated')`);
      await schema.sql.query(`INSERT INTO matches (match_id, seed, number_of_rounds, players_json, started_at) VALUES ('m${n}', 's', 7, '[]', 1)`);
    };
    const rows = async (sql: string): Promise<unknown[]> => (await schema.sql.query(sql)).rows;
    const teams = () => rows("SELECT eye_teams FROM cup_tables UNION ALL SELECT eye_teams FROM matches");
    await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id < id) });
    await schema.sql.query(`INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee) VALUES ('c', 'poker', '2026-12-19T10:00', 'Europe/Riga', 1, 'registration', 1, 1)`);
    await schema.sql.query(`INSERT INTO cup_stages (cup_id, idx, rule, players, tables, lucky, rounds, state) VALUES ('c', 0, 'heats', 9, 3, 1, 7, 'pending')`);
    await write(1);
    expect(await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id <= id) })).toEqual([id]);
    await write(2);
    expect(await teams()).toEqual(Array.from({ length: 4 }, () => ({ eye_teams: null })));

    await schema.sql.query("UPDATE cup_tables SET eye_teams = '[0,null,1,0]'");
    await schema.sql.query("INSERT INTO match_eyes (match_id, round, seat, target_seat, side1, side2, event_seq) VALUES ('m2', 1, 0, 2, 3, 6, 1766300000000)");
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === id)!.up);
    expect(await rows("SELECT eye_teams FROM cup_tables")).toEqual([{ eye_teams: [0, null, 1, 0] }, { eye_teams: [0, null, 1, 0] }]);
    expect(await rows("SELECT * FROM match_eyes")).toEqual([{ match_id: "m2", round: 1, seat: 0, target_seat: 2, side1: 3, side2: 6, event_seq: "1766300000000" }]);
  });

  it("0047 counts the sessions there are from the update on; the release before goes on writing and reading them", async () => {
    const id = "0047_session_use";
    // As the release before begins a session, and as it asks for one.
    const begin = (player: string, at: number) =>
      schema.sql.query(`INSERT INTO player_sessions (player_id, reconnect_token, display_id, created_at, updated_at) VALUES ($1, 't', '#' || $1, $2, $2)`, [player, at]);
    const lastUsed = async (): Promise<number[]> => (await schema.sql.query("SELECT updated_at FROM player_sessions ORDER BY player_id")).rows.map((row) => Number(row.updated_at));
    await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id < id) });
    await begin("a", 1);
    const before = Date.now();
    expect(await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id <= id) })).toEqual([id]);
    const [updated] = await lastUsed();
    expect(Math.abs(updated! - before)).toBeLessThan(60_000);

    await begin("b", before + 3_600_000);
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === id)!.up);
    expect((await lastUsed())[1]).toBe(before + 3_600_000);
    expect((await schema.sql.query("SELECT player_id, reconnect_token, display_id, created_at FROM player_sessions WHERE player_id = 'a'")).rows).toEqual([
      { player_id: "a", reconnect_token: "t", display_id: "#a", created_at: "1" }
    ]);
  });

  it("0049 begins with no week, leaves the accounts as they were, and lets the release before delete one that has played; run again it keeps what was written since", async () => {
    const id = "0049_league";
    const rows = async (sql: string): Promise<unknown[]> => (await schema.sql.query(sql)).rows;
    await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id < id) });
    await schema.sql.query(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) SELECT u, u, u, 'h', 'avatar-01', 1, 1 FROM UNNEST(ARRAY['ann', 'bob']) AS u`);
    const accounts = await rows("SELECT * FROM users ORDER BY id");

    expect(await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id <= id) })).toEqual([id]);
    expect(await rows("SELECT * FROM users ORDER BY id")).toEqual(accounts);
    expect(await rows("SELECT * FROM league_weeks")).toEqual([]);

    await schema.sql.query(`INSERT INTO league_weeks (week, state, bands, closed_at) VALUES ('20270111', 'closed', '[]', 1766300000000)`);
    await schema.sql.query(`INSERT INTO league_players (user_id, level, best_level, away, shown_week, updated_at) VALUES ('ann', 3, 4, 2, '20270111', 1766300000000), ('bob', 1, 1, 0, NULL, 1)`);
    const before = [await rows("SELECT * FROM league_weeks"), await rows("SELECT * FROM league_players ORDER BY user_id")];
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === id)!.up);
    expect([await rows("SELECT * FROM league_weeks"), await rows("SELECT * FROM league_players ORDER BY user_id")]).toEqual(before);

    // As the release before does it: it knows none of these tables.
    await schema.sql.query("DELETE FROM users WHERE id = 'ann'");
    expect(await rows("SELECT user_id FROM league_players")).toEqual([{ user_id: "bob" }]);
  });

  it("0050 says nothing of the games there are; the release before goes on writing results and deletes an account with verdicts; run again it keeps what was written since", async () => {
    const id = "0050_match_verdicts";
    const rows = async (sql: string): Promise<unknown[]> => (await schema.sql.query(sql)).rows;
    // As the release before writes a result.
    const play = (match: string) =>
      schema.sql.query(`INSERT INTO player_game_results (id, user_id, mode, placement, round_count, bid_met, bid_exceeded, bid_missed, completed_at) VALUES ('mp:${match}:ann', 'ann', 'mp', 1, 7, 7, 0, 0, 1766300000000)`);
    const judge = (user: string) =>
      schema.sql.query(`INSERT INTO match_verdicts (match_id, user_id, week, finished_at, engine, state, attempts, rounds, lost, findings, made_at) VALUES ('m', '${user}', '20251215', 1766300000000, 1, 'done', 1, 7, 12, '{"bids":[]}', 1766300000000)`);
    await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id < id) });
    await schema.sql.query(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) SELECT u, u, u, 'h', 'avatar-01', 1, 1 FROM UNNEST(ARRAY['ann', 'bob']) AS u`);
    await play("m");
    const results = await rows("SELECT * FROM player_game_results");

    expect(await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id <= id) })).toEqual([id]);
    expect([await rows("SELECT * FROM player_game_results"), await rows("SELECT * FROM match_verdicts")]).toEqual([results, []]);
    await play("later");

    for (const user of ["ann", "bob"]) await judge(user);
    const verdicts = await rows("SELECT * FROM match_verdicts ORDER BY user_id");
    expect(verdicts[0]).toEqual({ match_id: "m", user_id: "ann", week: "20251215", finished_at: "1766300000000", engine: 1, state: "done", attempts: 1, rounds: 7, lost: 12, findings: { bids: [] }, made_at: "1766300000000" });
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === id)!.up);
    expect(await rows("SELECT * FROM match_verdicts ORDER BY user_id")).toEqual(verdicts);

    await schema.sql.query("DELETE FROM users WHERE id = 'ann'");
    expect(await rows("SELECT user_id FROM match_verdicts")).toEqual([{ user_id: "bob" }]);
  });

  it("0050 finds the game that waits by an index, among all that were ever finished", async () => {
    // Noon of a Wednesday. 200 accounts, with 200 games in rooms and 100 in the league each, all judged but the latest.
    const now = Date.UTC(2027, 0, 20, 12);
    await runMigrations(pool());
    await schema.sql.query(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) SELECT 'u' || n, 'u' || n, 'u' || n, 'h', 'avatar-01', 1, 1 FROM generate_series(1, 200) n`);
    await schema.sql.query(`INSERT INTO matches (match_id, seed, number_of_rounds, players_json, started_at, finished_at) SELECT 'm' || n, 's', 7, '[]', 1, 2 FROM generate_series(1, 40000) n`);
    await schema.sql.query(
      `INSERT INTO player_game_results (id, user_id, mode, placement, round_count, bid_met, bid_exceeded, bid_missed, completed_at)
       SELECT 'mp:m' || n || ':u' || (n % 200 + 1), 'u' || (n % 200 + 1), 'mp', 1, 7, 7, 0, 0, ${now} - n::bigint * 1200000 FROM generate_series(1, 40000) n`
    );
    await schema.sql.query(`INSERT INTO league_weeks (week, state, bands) VALUES ('w', 'open', '[]')`);
    await schema.sql.query(`INSERT INTO league_groups (id, week, band, nr, seed) VALUES ('g', 'w', 0, 0, 's')`);
    const day = `to_char(timestamp '2027-01-20' - d * interval '1 day', 'YYYYMMDD')`;
    await schema.sql.query(`INSERT INTO league_days (group_id, day, seed, dealers) SELECT 'g', ${day}, 's', '[]' FROM generate_series(1, 100) d`);
    await schema.sql.query(
      `INSERT INTO league_runs (user_id, day, group_id, state, actions, hints, started_at, finished_at, points)
       SELECT 'u' || u, ${day}, 'g', 'finished', '[]', '[]', ${now} - d * 86400000::bigint, ${now} - d * 86400000::bigint, 1 FROM generate_series(1, 200) u, generate_series(1, 100) d`
    );
    await schema.sql.query(
      `INSERT INTO match_verdicts (match_id, user_id, week, finished_at, engine, state, attempts, rounds, lost, made_at)
       SELECT 'm' || n, 'u' || (n % 200 + 1), 'w', 1, 1, 'done', 1, 7, 1, 1 FROM generate_series(2, 40000) n
       UNION ALL SELECT 'league:' || day, user_id, 'w', 1, 1, 'done', 1, 7, 1, 1 FROM league_runs`
    );
    await schema.sql.query("ANALYZE");

    const statement = nextUnjudged(now, 1);
    const ask = async (before = ""): Promise<unknown[]> => (await schema.sql.query(before + statementSql(statement, "$"), [...statement.values])).rows;
    expect(await ask()).toEqual([{ match_id: "m1", user_id: "u2", finished_at: String(now - 1_200_000), league_day: null }]);
    const plan = JSON.stringify(await ask("EXPLAIN "));
    expect(plan).toContain("idx_pgr_mp_ended");
    expect(plan).toContain("idx_league_runs_state");
    expect(plan).not.toMatch(/Seq Scan on (?:player_game_results|league_runs)/u);
    // The deletion of an account looks for its rows like this.
    const { rows } = await schema.sql.query("EXPLAIN SELECT 1 FROM match_verdicts WHERE user_id = 'u7'");
    expect(JSON.stringify(rows)).toContain("match_verdicts_pkey");
  });

  it("0051 writes down no team by itself; the release before goes on with the days of teams and deletes accounts and teams; run again it keeps what was written since", async () => {
    const id = "0051_team_weeks";
    const rows = async (sql: string): Promise<unknown[]> => (await schema.sql.query(sql)).rows;
    await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id < id) });
    await schema.sql.query(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) SELECT u, u, u, 'h', 'avatar-01', 1, 1 FROM UNNEST(ARRAY['ann', 'bob']) AS u`);
    await schema.sql.query(`INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, level, closed_through, created_at) VALUES ('t', 'Owls', 'owls', 'OWL', 'owl', 'c', 'ann', 'i', 3, '20270110', 1)`);
    await schema.sql.query(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES ('ann', 't', 1), ('bob', 't', 2)`);

    expect(await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id <= id) })).toEqual([id]);
    const kept = async () => [await rows("SELECT * FROM team_weeks"), await rows("SELECT * FROM team_week_members ORDER BY user_id")];
    expect(await kept()).toEqual([[], []]);
    await schema.sql.query(`INSERT INTO team_weeks (team_id, week, level, is_awake) VALUES ('t', '20270111', 3, 1)`);
    const member = (user_id: string) => ({ user_id, week: "20270111", team_id: "t" });
    await schema.sql.query(`INSERT INTO team_week_members (user_id, week, team_id) VALUES ('ann', '20270111', 't'), ('bob', '20270111', 't')`);
    await expect(schema.sql.query(`INSERT INTO team_week_members (user_id, week, team_id) VALUES ('ann', '20270111', 't')`)).rejects.toThrow(/duplicate key/u);
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === id)!.up);
    expect(await kept()).toEqual([[{ team_id: "t", week: "20270111", level: 3, is_awake: 1 }], [member("ann"), member("bob")]]);

    // It knows none of these tables.
    await schema.sql.query("UPDATE teams SET closed_through = '20270117' WHERE id = 't'");
    await schema.sql.query("DELETE FROM users WHERE id = 'ann'");
    await schema.sql.query("DELETE FROM team_members WHERE team_id = 't'");
    await schema.sql.query("UPDATE teams SET closed_at = 5 WHERE id = 't'");
    expect((await kept())[1]).toEqual([member("bob")]);
  });

  it("0052 begins without a puzzle; the release before goes on paying coins and deletes an account with answers; run again it keeps what was written since", async () => {
    const id = "0052_puzzles";
    const rows = async (sql: string): Promise<unknown[]> => (await schema.sql.query(sql)).rows;
    const all = async () => [await rows("SELECT * FROM puzzles"), await rows("SELECT * FROM puzzle_days"), await rows("SELECT * FROM puzzle_answers ORDER BY user_id")];
    await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id < id) });
    await schema.sql.query(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) SELECT u, u, u, 'h', 'avatar-01', 1, 1 FROM UNNEST(ARRAY['ann', 'bob']) AS u`);

    expect(await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id <= id) })).toEqual([id]);
    expect(await all()).toEqual([[], [], []]);

    const at = "1766300000000";
    await schema.sql.query(`INSERT INTO puzzles (id, engine, puzzle, practice, place, added_at) VALUES ('p', 1, '{"id":"p"}', 0, 1, ${at})`);
    await schema.sql.query(`INSERT INTO puzzle_days (day, nth, puzzle_id) VALUES ('20270130', 1, 'p')`);
    const answer = (values: string) => schema.sql.query(`INSERT INTO puzzle_answers (user_id, day, nth, choice, is_right, answered_at) VALUES (${values}, ${at})`);
    const answered = (user_id: string) => ({ user_id, day: "20270130", nth: 1, choice: 2, is_right: 0, answered_at: at });
    await answer("'ann', '20270130', 1, 2, 0");
    await answer("'bob', '20270130', 1, 2, 0");
    // One answer to each, and only to a puzzle of a day.
    await expect(answer("'ann', '20270130', 1, 0, 1")).rejects.toThrow(/duplicate key/u);
    await expect(answer("'ann', '20270130', 2, 0, 1")).rejects.toThrow(/foreign key/u);
    await expect(schema.sql.query(`INSERT INTO puzzle_days (day, nth, puzzle_id) VALUES ('20270130', 4, 'p')`)).rejects.toThrow(/check constraint/u);
    const kept = [[{ id: "p", engine: 1, puzzle: { id: "p" }, practice: 0, place: 1, added_at: at }], [{ day: "20270130", nth: 1, puzzle_id: "p" }], [answered("ann"), answered("bob")]];
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === id)!.up);
    expect(await all()).toEqual(kept);

    // It knows none of these tables.
    await schema.sql.query(`INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) VALUES ('l', 'ann', 5, 'signup', 'ann', 1)`);
    await schema.sql.query("DELETE FROM users WHERE id = 'ann'");
    expect(await all()).toEqual([kept[0], kept[1], [answered("bob")]]);
  });

  it("0053 lets everybody write to the accounts there are; the release before goes on saving profiles and deletes an account with letters; run again it keeps what was written since", async () => {
    const id = "0053_letters";
    const rows = async (sql: string): Promise<unknown[]> => (await schema.sql.query(sql)).rows;
    // As the release before saves a profile: it does not know the column.
    const save = (user: string) =>
      schema.sql.query(`INSERT INTO user_profile (user_id, public_stats, showcase) VALUES ('${user}', false, '[]') ON CONFLICT (user_id) DO UPDATE SET public_stats = excluded.public_stats, showcase = excluded.showcase`);
    const profile = (user_id: string, letters_from: string) => ({ user_id, public_stats: false, showcase: "[]", letters_from });
    await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id < id) });
    await schema.sql.query(`INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) SELECT u, u, u, 'h', 'avatar-01', 1, 1 FROM UNNEST(ARRAY['ann', 'bob', 'cat']) AS u`);
    await save("ann");

    expect(await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id <= id) })).toEqual([id]);
    await save("bob");
    expect(await rows("SELECT * FROM user_profile ORDER BY user_id")).toEqual([profile("ann", "all"), profile("bob", "all")]);

    await schema.sql.query("UPDATE user_profile SET letters_from = 'none' WHERE user_id = 'bob'");
    await save("bob");
    const at = "1766300000000";
    await schema.sql.query(`INSERT INTO letter_threads (id, low_id, high_id, started_by, state, last_seq, last_at, created_at) VALUES ('t', 'ann', 'bob', 'bob', 'open', 1, ${at}, ${at}), ('u', 'bob', 'cat', 'cat', 'request', 1, ${at}, ${at})`);
    await schema.sql.query(`INSERT INTO letters (thread_id, seq, author_id, text, sent_id, created_at) VALUES ('t', 1, 'bob', 'Hello', 's', ${at}), ('u', 1, 'cat', 'Hi', 's', ${at})`);
    await schema.sql.query(`INSERT INTO table_meetings (user_id, other_id, met_at) VALUES ('ann', 'bob', ${at}), ('bob', 'cat', ${at})`);
    await schema.sql.query(`INSERT INTO letter_reports (id, reporter_id, reported_id, reason, copy, created_at) VALUES ('r', 'ann', 'bob', 'rude', '[{"text":"Hello"}]', ${at})`);
    const all = async () => [await rows("SELECT * FROM letter_threads ORDER BY id"), await rows("SELECT * FROM letters ORDER BY thread_id"), await rows("SELECT * FROM table_meetings ORDER BY user_id"), await rows("SELECT * FROM letter_reports"), await rows("SELECT * FROM user_profile ORDER BY user_id")];
    const before = await all();
    expect(before[4]).toEqual([profile("ann", "all"), profile("bob", "none")]);
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === id)!.up);
    expect(await all()).toEqual(before);

    // It knows none of these tables.
    await schema.sql.query("DELETE FROM users WHERE id = 'ann'");
    expect([await rows("SELECT id FROM letter_threads"), await rows("SELECT text FROM letters"), await rows("SELECT user_id, other_id FROM table_meetings"), await rows("SELECT * FROM letter_reports")]).toEqual([
      [{ id: "u" }],
      [{ text: "Hi" }],
      [{ user_id: "bob", other_id: "cat" }],
      [{ id: "r", reporter_id: null, reported_id: "bob", reason: "rude", note: null, copy: [{ text: "Hello" }], created_at: at, closed_at: null }]
    ]);
  });

  // Parts are written side by side, so a lower number can come later than a higher one.
  it.each([
    ["0037_visit_counts", "visit_counts", ["friendships", "user_blocks"]],
    ["0050_match_verdicts", "match_verdicts", ["letter_threads", "letters"]],
    ["0051_team_weeks", "team_week_members", ["letter_threads", "letters"]],
    ["0052_puzzles", "puzzle_answers", ["letter_threads", "letters"]]
  ])("%s put in before ones a database already has is applied there, and those are not run again", async (late, table, later) => {
    await runMigrations(pool(), { migrations: MIGRATIONS.filter((migration) => migration.id !== late) });
    expect(await recorded()).not.toContain(late);
    expect(await tables()).toEqual(expect.arrayContaining(later));

    expect(await runMigrations(pool())).toEqual([late]);
    expect(await recorded()).toEqual(MIGRATIONS.map((migration) => migration.id).sort());
    expect(await tables()).toContain(table);
  });
});
