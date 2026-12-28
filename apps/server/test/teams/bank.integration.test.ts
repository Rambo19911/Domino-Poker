import { Client } from "pg";
import { afterEach, beforeEach, expect, it } from "vitest";

import { integer } from "../../src/cup/cupRows.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { TeamStore, type Presence } from "../../src/storage/TeamStore.js";
import { createTestSchema, describeIfPostgres, type TestSchema } from "../cup/pgSchema.js";
import { DyingPool } from "../dyingPool.js";

/** What only a real PostgreSQL can show. What a deposit and a share are is proved on both databases in `test/storage/storageContract.ts`. */
describeIfPostgres("the bank of a team, on PostgreSQL", () => {
  const NOW = 1_800_000_000_000;
  const PURSE = 1_000;
  const presence: Presence = { onlineSince: () => undefined, absentSince: () => -Infinity };
  let schema: TestSchema;
  let servers: PostgresStorage[];

  beforeEach(async () => {
    schema = await createTestSchema("team_bank");
    servers = [await PostgresStorage.open(schema.url), await PostgresStorage.open(schema.url)];
  });
  afterEach(async () => {
    await Promise.all(servers.map((server) => server.close()));
    await schema.drop();
  });

  /** A team that is led by the first of them. Each has `PURSE` coins. */
  const team = async (teamId: string, members: readonly string[]) => {
    for (const id of members) {
      await servers[0]!.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      await servers[0]!.applyLedger({ id, userId: id, delta: PURSE, reason: "admin_adjust", ref: id, now: 1 });
    }
    await schema.sql.query(
      `INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, closed_through, created_at) VALUES ($1, $1, $1, $1, $1, 'c', $2, $1, '20270114', 1)`,
      [teamId, members[0]]
    );
    for (const id of members) await schema.sql.query(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES ($1, $2, 1)`, [id, teamId]);
  };
  const numbers = async (sql: string, ...values: readonly string[]) => (await schema.sql.query<{ n: unknown }>(sql, [...values])).rows.map(({ n }) => integer.parse(n));
  const bankOf = async (teamId: string) => (await numbers(`SELECT bank AS n FROM teams WHERE id = $1`, teamId))[0]!;
  /** The rows of its books, the oldest first. */
  const movements = (teamId: string) => numbers(`SELECT delta AS n FROM team_ledger WHERE team_id = $1 ORDER BY created_at`, teamId);
  const linesOf = async (teamId: string) => (await numbers(`SELECT COUNT(*) AS n FROM team_messages WHERE team_id = $1`, teamId))[0];

  it("twelve deposits at once from two servers add up, with each press sent to both", async () => {
    const members = ["ann", "bob", "cat"];
    await team("owls", members);
    const stores = servers.map((server) => new TeamStore(server, presence));
    // Connected before they all ask, or the first are done before the others have begun.
    await Promise.all(servers.flatMap((server) => Array.from({ length: 6 }, () => server.getUserById("ann"))));

    const presses = Array.from({ length: 12 }, (_, n) => ({ userId: members[n % 3]!, teamId: "owls", pressId: `${n}`, amount: 2 ** n % 200 + 1 }));
    // The clocks of the two differ.
    const answers = await Promise.all(presses.flatMap((press) => stores.map((store, n) => store.deposit(press, NOW + 40 * n))));

    expect(answers.filter((answer) => typeof answer === "object" && answer.isNew)).toHaveLength(12);
    expect(answers.filter((answer) => typeof answer === "string")).toEqual([]);
    const total = presses.reduce((sum, { amount }) => sum + amount, 0);
    expect(await bankOf("owls")).toBe(total);
    expect([...(await movements("owls"))].sort()).toEqual(presses.map(({ amount }) => amount).sort());
    for (const [n, id] of members.entries()) {
      const given = presses.filter((_, press) => press % 3 === n).reduce((sum, { amount }) => sum + amount, 0);
      expect(await servers[1]!.getBalance(id), id).toBe(PURSE - given);
    }
    const books = await stores[0]!.history("ann", 99);
    for (const [n, { delta, balance }] of books.entries()) expect(balance - delta).toBe(books[n + 1]?.balance ?? 0);
    expect(new Set(books.map(({ at }) => at)).size).toBe(12);
  });

  it("an account that is deleted while a deposit of it, or its removal, waits for its purse: both are told that it is gone", async () => {
    for (const [deed, isDeleted] of [["deposit", false], ["deposit", true], ["remove", false], ["remove", true]] as const) {
      const teamId = `${deed} ${isDeleted}`;
      const [lead, goes] = [`lead ${teamId}`, `goes ${teamId}`];
      await team(teamId, [lead, goes]);
      const store = new TeamStore(servers[0]!, presence);
      await store.deposit({ userId: goes, teamId, pressId: "before", amount: 300 }, NOW);

      const deletion = await openDeletion(goes);
      if (isDeleted) await deletion.takeRows();
      // As long as the deletion has not ended, the deed still sees the account there.
      const answer = deed === "deposit" ? store.deposit({ userId: goes, teamId, pressId: "press", amount: 1 }, NOW + 1) : store.remove({ leaderId: lead, teamId, memberId: goes, reason: null }, NOW + 1);
      await expect.poll(deletion.waiting).toBe(1);
      if (!isDeleted) await deletion.takeRows();
      await deletion.end();

      expect(await answer, teamId).toBe(deed === "deposit" ? "gone" : "not_member");
      expect([await bankOf(teamId), await movements(teamId)]).toEqual([300, [300]]);
    }
  });

  /** The deletion of an account, step by step: it holds the purse and the account from the start. */
  const openDeletion = async (userId: string) => {
    const client = new Client({ connectionString: schema.url });
    await client.connect();
    await client.query("BEGIN");
    await client.query(`SELECT 1 FROM coin_balances WHERE user_id = $1 FOR UPDATE`, [userId]);
    await client.query(`SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, [userId]);
    const { rows } = await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
    /** How many wait for it. */
    const waiting = async () => (await numbers(`SELECT COUNT(*) AS n FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, `${rows[0]!.pid}`))[0];
    const takeRows = async (): Promise<void> => {
      await client.query(`UPDATE team_ledger SET member_id = NULL, by_id = NULL WHERE member_id = $1`, [userId]);
      await client.query(`DELETE FROM users WHERE id = $1`, [userId]);
    };
    const end = async (): Promise<void> => {
      await client.query("COMMIT");
      await client.end();
    };
    return { waiting, takeRows, end };
  };

  it("a server that dies after any statement of a deposit or a removal leaves all of it or nothing, and the next one finishes it once", async () => {
    let deaths = 0;
    for (const deed of ["deposit", "remove"] as const) {
      for (let statements = 0, survived = false; !survived; statements += 1) {
        const [teamId, lead, goes] = [`${deed}-${statements}`, `lead-${deed}-${statements}`, `goes-${deed}-${statements}`];
        await team(teamId, [lead, goes]);
        const next = new TeamStore(servers[0]!, presence);
        if (deed === "remove") await next.deposit({ userId: goes, teamId, pressId: "before", amount: 300 }, NOW);
        const act = (store: TeamStore): Promise<unknown> =>
          deed === "deposit" ? store.deposit({ userId: goes, teamId, pressId: "press", amount: 300 }, NOW + 1) : store.remove({ leaderId: lead, teamId, memberId: goes, reason: null }, NOW + 1);
        const state = async () => [await servers[0]!.getBalance(goes), await bankOf(teamId), await movements(teamId), await linesOf(teamId)];
        const before = await state();
        const done = deed === "deposit" ? [PURSE - 300, 300, [300], 1] : [PURSE - 150, 150, [300, -150], 2];

        const pool = new DyingPool(schema.url);
        const doomed = new TeamStore(await PostgresStorage.fromPool(pool as never), presence);
        pool.left = statements;
        await act(doomed).catch(() => undefined);
        survived = !pool.isDead;
        await pool.end();
        if (!survived) deaths += 1;

        expect(await state(), `${deed}, died after ${statements}`).toEqual(survived ? done : before);
        await act(next);
        await act(next);
        expect(await state(), `${deed}, died after ${statements}, then done again`).toEqual(done);
      }
    }
    // As many as the two have statements, or nothing was tried.
    expect(deaths).toBeGreaterThan(20);
  }, 120_000);
});
