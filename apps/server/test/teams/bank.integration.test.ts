import { TEAM_CONFIG } from "@domino-poker/shared";
import { Client } from "pg";
import { afterEach, beforeEach, expect, it } from "vitest";

import { integer } from "../../src/cup/cupRows.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { isGranted, TeamStore, type Presence, type Requested } from "../../src/storage/TeamStore.js";
import { DAY_MS } from "../../src/time/utcDay.js";
import { createTestSchema, describeIfPostgres, type TestSchema } from "../cup/pgSchema.js";
import { DyingPool } from "../dyingPool.js";

/** What only a real PostgreSQL can show. What a deposit, a share and a grant are is proved on both databases in `test/storage/storageContract.ts`. */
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

  it("ten members are paid from two servers at once, by requests named in either order and by gifts to each: each press pays once, and no coin is lost", async () => {
    const members = Array.from({ length: 10 }, (_, n) => `m${n}`);
    await team("owls", members);
    const stores = servers.map((server) => new TeamStore(server, presence));
    for (const userId of members) await stores[0]!.deposit({ userId, teamId: "owls", pressId: "all", amount: PURSE }, NOW);
    const items: { requestId: string; amount: number }[] = [];
    for (const [n, userId] of members.entries()) {
      const answer = await stores[0]!.request({ userId, teamId: "owls", pressId: "wish", amount: 100 + n, reason: "The cup" }, NOW + 1);
      items.push({ requestId: (answer as Requested).requestId, amount: 90 + n });
    }
    await Promise.all(servers.flatMap((server) => Array.from({ length: 6 }, () => server.getUserById("m0"))));

    const leader = { leaderId: "m0", teamId: "owls" };
    const answers = await Promise.all(
      stores.flatMap((store) => [
        store.grant({ ...leader, items }, NOW + 2), store.grant({ ...leader, items: [...items].reverse() }, NOW + 2), store.grant({ ...leader, items: items.slice(3, 6) }, NOW + 2),
        ...[1, 2, 3].map((n) => store.give({ ...leader, pressId: `${n}`, memberId: null, amount: n }, NOW + 2)), store.give({ ...leader, pressId: "one", memberId: "m7", amount: 500 }, NOW + 2)
      ])
    );

    expect(answers.filter((answer) => !isGranted(answer))).toEqual([]);
    const paid = answers.flatMap((answer) => (isGranted(answer) ? answer.paid : []));
    // A request each, three gifts each, and one.
    expect(paid).toHaveLength(10 + 30 + 1);
    const purses = await Promise.all(members.map((id) => servers[1]!.getBalance(id)));
    expect(purses).toEqual(members.map((id, n) => 90 + n + 6 + (id === "m7" ? 500 : 0)));
    expect(await bankOf("owls")).toBe(10 * PURSE - purses.reduce((sum, coins) => sum + coins, 0));
    const books = await stores[0]!.history("m0", 99);
    for (const [n, { delta, balance }] of books.entries()) expect(balance - delta).toBe(books[n + 1]?.balance ?? 0);
    expect(books.filter(({ reason, by }) => reason === "grant" && by?.userId === "m0")).toHaveLength(41);
  });

  it("an account that is deleted while something it does, or that is done about it, waits for it: all are told that it is gone, and a gift to each goes to the others", async () => {
    const gone = {
      deposit: "gone", remove: "not_member", grant: "gone", give: "not_member", each: { paid: [{ userId: expect.any(String), balance: PURSE + 1 }] },
      request: "not_member", cancel: "gone", decline: "gone"
    } as const;
    for (const [deed, isDeleted] of (Object.keys(gone) as (keyof typeof gone)[]).flatMap((one) => [[one, false], [one, true]] as const)) {
      const teamId = `${deed} ${isDeleted}`;
      const [lead, goes] = [`lead ${teamId}`, `goes ${teamId}`];
      await team(teamId, [lead, goes]);
      const store = new TeamStore(servers[0]!, presence);
      await store.deposit({ userId: goes, teamId, pressId: "before", amount: 300 }, NOW);
      const wish = (await store.request({ userId: goes, teamId, pressId: "wish", amount: 5, reason: "The cup" }, NOW)) as Requested;
      // The leader's row is not the first that is found.
      await schema.sql.query(`UPDATE team_members SET read_seq = 1 WHERE user_id = $1`, [lead]);
      const act = {
        deposit: () => store.deposit({ userId: goes, teamId, pressId: "press", amount: 1 }, NOW + 1),
        remove: () => store.remove({ leaderId: lead, teamId, memberId: goes, reason: null }, NOW + 1),
        grant: () => store.grant({ leaderId: lead, teamId, items: [{ requestId: wish.requestId, amount: 5 }] }, NOW + 1),
        give: () => store.give({ leaderId: lead, teamId, pressId: "press", memberId: goes, amount: 1 }, NOW + 1),
        each: () => store.give({ leaderId: lead, teamId, pressId: "press", memberId: null, amount: 1 }, NOW + 1),
        // By then the wish is over, which is written down with the new one.
        request: () => store.request({ userId: goes, teamId, pressId: "next", amount: 5, reason: "The cup" }, NOW + TEAM_CONFIG.requestDays * DAY_MS),
        cancel: () => store.cancelRequest(goes, teamId, wish.requestId, NOW + 1),
        decline: () => store.decline({ leaderId: lead, teamId, requestId: wish.requestId, answer: null }, NOW + 1)
      }[deed];

      const deletion = await openDeletion(goes);
      if (isDeleted) await deletion.takeRows();
      // As long as the deletion has not ended, the deed still sees the account there.
      const answer = act();
      await expect.poll(deletion.waiting).toBe(1);
      if (!isDeleted) await deletion.takeRows();
      await deletion.end();

      expect(await answer, teamId).toEqual(gone[deed]);
      expect([await bankOf(teamId), await movements(teamId)]).toEqual(deed === "each" ? [299, [300, -1]] : [300, [300]]);
      // Sent again, the press for each still knows that it has paid.
      if (deed === "each") expect(await act()).toEqual({ paid: [] });
    }
  });

  it("a request that is taken back or declined while another server pays it stays approved", async () => {
    await team("owls", ["ann", "bob"]);
    const store = new TeamStore(servers[0]!, presence);
    for (const [n, end] of [(id: string) => store.cancelRequest("bob", "owls", id, NOW + 2), (id: string) => store.decline({ leaderId: "ann", teamId: "owls", requestId: id, answer: null }, NOW + 2)].entries()) {
      const { requestId } = (await store.request({ userId: "bob", teamId: "owls", pressId: `${n}`, amount: 5, reason: "The cup" }, NOW + 1)) as Requested;
      const payment = await openTransaction();
      await payment.run(`SELECT 1 FROM teams WHERE id = 'owls' FOR UPDATE`);
      await payment.run(`UPDATE team_requests SET state = 'approved', granted = 5, decided_at = 1 WHERE id = $1`, requestId);
      const answer = end(requestId);
      await expect.poll(payment.waiting).toBe(1);
      await payment.end();

      expect(await answer).toBe("gone");
      expect(await numbers(`SELECT granted AS n FROM team_requests WHERE id = $1 AND state = 'approved'`, requestId)).toEqual([5]);
    }
  });

  it("a request whose days are over at the moment another server pays it waits for that server, and stays approved", async () => {
    await team("owls", ["ann", "bob"]);
    const store = new TeamStore(servers[0]!, presence);
    const { requestId } = (await store.request({ userId: "bob", teamId: "owls", pressId: "press", amount: 5, reason: "The cup" }, NOW)) as Requested;
    const payment = await openTransaction();
    await payment.run(`SELECT 1 FROM teams WHERE id = 'owls' FOR UPDATE`);
    const ending = store.expireRequests("owls", NOW + TEAM_CONFIG.requestDays * DAY_MS);
    await expect.poll(payment.waiting).toBe(1);
    await payment.run(`UPDATE team_requests SET state = 'approved', granted = 5, decided_at = 1 WHERE id = $1`, requestId);
    await payment.end();
    await ending;
    expect(await numbers(`SELECT decided_at AS n FROM team_requests WHERE state = 'approved'`)).toEqual([1]);
  });

  /** What another server does, statement by statement. */
  const openTransaction = async () => {
    const client = new Client({ connectionString: schema.url });
    await client.connect();
    await client.query("BEGIN");
    const { rows } = await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
    /** How many wait for it. */
    const waiting = async () => (await numbers(`SELECT COUNT(*) AS n FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))`, `${rows[0]!.pid}`))[0];
    const run = async (sql: string, ...values: readonly string[]): Promise<void> => void (await client.query(sql, [...values]));
    const end = async (): Promise<void> => {
      await client.query("COMMIT");
      await client.end();
    };
    return { run, waiting, end };
  };
  /** The deletion of an account: it holds the purse and the account from the start. */
  const openDeletion = async (userId: string) => {
    const { run, ...deletion } = await openTransaction();
    await run(`SELECT 1 FROM coin_balances WHERE user_id = $1 FOR UPDATE`, userId);
    await run(`SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, userId);
    const takeRows = async (): Promise<void> => {
      await run(`UPDATE team_ledger SET member_id = NULL, by_id = NULL WHERE member_id = $1`, userId);
      await run(`DELETE FROM users WHERE id = $1`, userId);
    };
    return { ...deletion, takeRows };
  };

  it("a server that dies after any statement of a deposit, a removal or a grant leaves all of it or nothing, and the next one finishes it once", async () => {
    let deaths = 0;
    // What the leader and the member have, the bank, its rows, the lines of the chat and the requests.
    const done = {
      deposit: [PURSE, PURSE - 300, 300, [300], 1, []],
      remove: [PURSE, PURSE - 150, 150, [300, -150], 2, []],
      grant: [PURSE + 40, PURSE - 200, 160, [300, -100, -40], 5, ["approved 100", "approved 40"]],
      each: [PURSE + 50, PURSE - 250, 200, [300, -50, -50], 3, []]
    };
    for (const deed of Object.keys(done) as (keyof typeof done)[]) {
      for (let statements = 0, survived = false; !survived; statements += 1) {
        const [teamId, lead, goes] = [`${deed}-${statements}`, `lead-${deed}-${statements}`, `goes-${deed}-${statements}`];
        await team(teamId, [lead, goes]);
        const next = new TeamStore(servers[0]!, presence);
        if (deed !== "deposit") await next.deposit({ userId: goes, teamId, pressId: "before", amount: 300 }, NOW);
        const items: { requestId: string; amount: number }[] = [];
        for (const [userId, amount] of deed === "grant" ? ([[goes, 100], [lead, 40]] as const) : []) {
          const answer = (await next.request({ userId, teamId, pressId: "wish", amount, reason: "The cup" }, NOW + items.length)) as Requested;
          items.push({ requestId: answer.requestId, amount });
        }
        const act = {
          deposit: (store: TeamStore) => store.deposit({ userId: goes, teamId, pressId: "press", amount: 300 }, NOW + 9),
          remove: (store: TeamStore) => store.remove({ leaderId: lead, teamId, memberId: goes, reason: null }, NOW + 9),
          grant: (store: TeamStore) => store.grant({ leaderId: lead, teamId, items }, NOW + 9),
          each: (store: TeamStore) => store.give({ leaderId: lead, teamId, pressId: "press", memberId: null, amount: 50 }, NOW + 9)
        }[deed] as (store: TeamStore) => Promise<unknown>;
        const wishes = async () => (await schema.sql.query<{ said: string }>(`SELECT state || COALESCE(' ' || granted, '') AS said FROM team_requests WHERE team_id = $1 ORDER BY created_at`, [teamId])).rows.map(({ said }) => said);
        const state = async () => [await servers[0]!.getBalance(lead), await servers[0]!.getBalance(goes), await bankOf(teamId), await movements(teamId), await linesOf(teamId), await wishes()];
        const before = await state();

        const pool = new DyingPool(schema.url);
        const doomed = new TeamStore(await PostgresStorage.fromPool(pool as never), presence);
        pool.left = statements;
        await act(doomed).catch(() => undefined);
        survived = !pool.isDead;
        await pool.end();
        if (!survived) deaths += 1;

        expect(await state(), `${deed}, died after ${statements}`).toEqual(survived ? done[deed] : before);
        await act(next);
        await act(next);
        expect(await state(), `${deed}, died after ${statements}, then done again`).toEqual(done[deed]);
      }
    }
    // As many as the four have statements, or nothing was tried.
    expect(deaths).toBeGreaterThan(80);
  }, 120_000);
});
