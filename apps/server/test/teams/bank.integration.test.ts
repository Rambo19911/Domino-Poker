import { CRYSTAL_LEVELS, CRYSTAL_PRICE, TEAM_CONFIG } from "@domino-poker/shared";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { integer } from "../../src/cup/cupRows.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { isGranted, TeamStore, type Presence, type Requested } from "../../src/storage/TeamStore.js";
import { DAY_MS } from "../../src/time/utcDay.js";
import { createTestSchema, describeIfPostgres, type TestSchema } from "../cup/pgSchema.js";
import { DyingPool } from "../dyingPool.js";

/** What only a real PostgreSQL can show. What a deposit, a share, a grant and the end of a team are is proved on both databases in `test/storage/storageContract.ts`. */
describeIfPostgres("the bank of a team, on PostgreSQL", () => {
  const NOW = 1_800_000_000_000;
  const PURSE = 1_000;
  /** When a team closes that is disbanded at `NOW`. */
  const CLOSES = NOW + TEAM_CONFIG.disbandDays * DAY_MS;
  const presence: Presence = { onlineSince: () => undefined, absentSince: () => -Infinity, isCrystalOn: () => true };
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
  /** What is in its crystal, its level and the days it has played, and what went in here, the oldest first. */
  const crystalOf = async (teamId: string) => [
    ...(await numbers(`SELECT n FROM teams, unnest(ARRAY[invested, level, played_days]) AS n WHERE id = $1`, teamId)),
    ...(await numbers(`SELECT amount AS n FROM crystal_investments WHERE team_id = $1 ORDER BY created_at`, teamId))
  ];
  /** Its crystal has coins for the second level, and one played day short of it; `userId` plays on that day, so the level comes when the day is closed, and the first pays 4,600 for it. */
  const almostGrown = async (teamId: string, userId: string, invested: number) => {
    await schema.sql.query(`UPDATE teams SET invested = $2, played_days = 2, level = 1 WHERE id = $1`, [teamId, invested]);
    await servers[0]!.recordGameResult({ id: teamId, userId, mode: "mp", placement: 4, roundCount: 1, bidMet: 1, bidExceeded: 0, bidMissed: 0, completedAt: NOW });
  };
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

  it("twelve investments at once from two servers fill a crystal to the coin, with each press sent to both", async () => {
    const members = ["ann", "bob", "cat"];
    await team("owls", members);
    await schema.sql.query(`UPDATE teams SET invested = $1, played_days = 90, level = 29`, [CRYSTAL_PRICE - 500]);
    const stores = servers.map((server) => new TeamStore(server, presence));
    await Promise.all(servers.flatMap((server) => Array.from({ length: 6 }, () => server.getUserById("ann"))));

    const presses = Array.from({ length: 12 }, (_, n) => ({ userId: members[n % 3]!, teamId: "owls", pressId: `${n}`, amount: 60 + n }));
    const answers = await Promise.all(presses.flatMap((press) => stores.map((store, n) => store.invest(press, NOW + 40 * n))));

    const taken = answers.flatMap((answer) => (typeof answer === "object" && answer.isNew ? [answer.amount] : []));
    // Who came too late is told so by both servers.
    expect([taken.reduce((sum, amount) => sum + amount, 0), new Set(answers.filter((answer) => typeof answer === "string"))]).toEqual([500, new Set(["finished"])]);
    expect(await crystalOf("owls")).toEqual([CRYSTAL_PRICE, 30, 90, ...taken.map(() => expect.any(Number))]);
    expect((await Promise.all(members.map((id) => servers[1]!.getBalance(id)))).reduce((sum, coins) => sum + coins, 0)).toBe(3 * PURSE - 500);
    expect([await linesOf("owls"), (await kindsOf("owls")).at(-1)]).toEqual([taken.length + 1, "level"]);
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

  it("two servers that close the same teams at once, each going through all of them, share every bank once", async () => {
    const teamIds = Array.from({ length: 8 }, (_, n) => `t${n}`);
    const membersOf = (teamId: string) => Array.from({ length: 10 }, (_, n) => `${teamId}-${n}`);
    const stores = servers.map((server) => new TeamStore(server, presence));
    for (const teamId of teamIds) {
      await team(teamId, membersOf(teamId));
      // 137 for ten: 13 each, and 7 are left.
      await stores[0]!.deposit({ userId: `${teamId}-3`, teamId, pressId: "press", amount: 137 }, NOW);
      await stores[0]!.disband(`${teamId}-0`, teamId, NOW);
    }
    await Promise.all(servers.flatMap((server) => Array.from({ length: 6 }, () => server.getUserById("ann"))));

    // The clocks of the two differ.
    const closeAll = async (store: TeamStore, now: number) => {
      const paid = [];
      for (const teamId of await store.dueToClose(now)) paid.push(...(await store.closeDisbanded(teamId, now)));
      return paid;
    };
    const paid = await Promise.all([...stores, ...stores].map((store, n) => closeAll(store, CLOSES + 40 * n)));

    expect(paid.flat().map(({ userId }) => userId).sort()).toEqual(teamIds.flatMap(membersOf).sort());
    for (const teamId of teamIds) {
      expect(await Promise.all(membersOf(teamId).map((id) => servers[1]!.getBalance(id)))).toEqual(membersOf(teamId).map((_, n) => PURSE + 13 - (n === 3 ? 137 : 0)));
      expect([await bankOf(teamId), await movements(teamId)]).toEqual([0, [137, ...Array(10).fill(-13), -7]]);
    }
    expect(await stores[0]!.dueToClose(CLOSES + DAY_MS)).toEqual([]);
  });

  it("an account that is deleted while something it does, or that is done about it, waits for it: all are told that it is gone, and a gift to each goes to the others", async () => {
    const gone = {
      deposit: "gone", invest: "gone", remove: "not_member", grant: "gone", give: "not_member", each: { paid: [{ userId: expect.any(String), balance: PURSE + 1 }] },
      request: "not_member", cancel: "gone", decline: "gone", keep: "not_member", saved: { isNew: true },
      // The other has the whole bank.
      close: [{ userId: expect.any(String), balance: PURSE + 300 }]
    } as const;
    const banks: { readonly [deed: string]: readonly [number, readonly number[]] } = { each: [299, [300, -1]], close: [0, [300, -300]] };
    for (const [deed, isDeleted] of (Object.keys(gone) as (keyof typeof gone)[]).flatMap((one) => [[one, false], [one, true]] as const)) {
      const teamId = `${deed} ${isDeleted}`;
      const [lead, goes] = [`lead ${teamId}`, `goes ${teamId}`];
      await team(teamId, [lead, goes]);
      const store = new TeamStore(servers[0]!, presence);
      await store.deposit({ userId: goes, teamId, pressId: "before", amount: 300 }, NOW);
      const wish = (await store.request({ userId: goes, teamId, pressId: "wish", amount: 5, reason: "The cup" }, NOW)) as Requested;
      // One disbands the team, and the other saves it.
      const disbander = deed === "saved" ? goes : lead;
      if (disbander === goes) await store.handOver({ leaderId: lead, teamId, memberId: goes }, NOW);
      if (["keep", "saved", "close"].includes(deed)) await store.disband(disbander, teamId, NOW);
      // The leader's row is not the first that is found.
      await schema.sql.query(`UPDATE team_members SET read_seq = 1 WHERE user_id = $1`, [lead]);
      const act = {
        deposit: () => store.deposit({ userId: goes, teamId, pressId: "press", amount: 1 }, NOW + 1),
        invest: () => store.invest({ userId: goes, teamId, pressId: "press", amount: 1 }, NOW + 1),
        remove: () => store.remove({ leaderId: lead, teamId, memberId: goes, reason: null }, NOW + 1),
        grant: () => store.grant({ leaderId: lead, teamId, items: [{ requestId: wish.requestId, amount: 5 }] }, NOW + 1),
        give: () => store.give({ leaderId: lead, teamId, pressId: "press", memberId: goes, amount: 1 }, NOW + 1),
        each: () => store.give({ leaderId: lead, teamId, pressId: "press", memberId: null, amount: 1 }, NOW + 1),
        // By then the wish is over, which is written down with the new one.
        request: () => store.request({ userId: goes, teamId, pressId: "next", amount: 5, reason: "The cup" }, NOW + TEAM_CONFIG.requestDays * DAY_MS),
        cancel: () => store.cancelRequest(goes, teamId, wish.requestId, NOW + 1),
        decline: () => store.decline({ leaderId: lead, teamId, requestId: wish.requestId, answer: null }, NOW + 1),
        keep: () => store.keep(goes, teamId, NOW + 1),
        saved: () => store.keep(lead, teamId, NOW + 1),
        close: () => store.closeDisbanded(teamId, CLOSES)
      }[deed];

      const deletion = await openDeletion(goes);
      if (isDeleted) await deletion.takeRows();
      // As long as the deletion has not ended, the deed still sees the account there.
      const answer = act();
      await expect.poll(deletion.waiting).toBe(1);
      if (!isDeleted) await deletion.takeRows();
      await deletion.end();

      expect(await answer, teamId).toEqual(gone[deed]);
      expect([await bankOf(teamId), await movements(teamId)]).toEqual(banks[deed] ?? [300, [300]]);
      expect((await schema.sql.query(`SELECT leader_id FROM teams WHERE id = $1`, [teamId])).rows).toEqual([{ leader_id: lead }]);
      // Sent again, the press for each still knows that it has paid.
      if (deed === "each") expect(await act()).toEqual({ paid: [] });
    }
  });

  it("whoever moves coins takes the purses before any account, also when a level comes with the day and its line pushes out an old one of who is deleted: a deletion that has only the purse yet goes on", async () => {
    const answers = { close: [{ userId: "ann-close", balance: PURSE + 4_600 }], remove: "not_member", invest: "gone" };
    for (const deed of Object.keys(answers) as (keyof typeof answers)[]) {
      const [ann, bob] = [`ann-${deed}`, `bob-${deed}`];
      await team(deed, [ann, bob]);
      const store = new TeamStore(servers[0]!, presence);
      await store.deposit({ userId: ann, teamId: deed, pressId: "press", amount: 300 }, NOW);
      if (deed === "close") await store.disband(ann, deed, NOW);
      await almostGrown(deed, ann, 3_000_000);
      // The chat is full, and every line of it is Bob's.
      await schema.sql.query(`DELETE FROM team_messages WHERE team_id = $1`, [deed]);
      await schema.sql.query(`INSERT INTO team_messages (team_id, seq, kind, author_id, text, created_at) SELECT $1, n, 'text', $2, 'hi', 1 FROM generate_series(1, $3::int) AS n`, [deed, bob, TEAM_CONFIG.chatKept]);
      await schema.sql.query(`UPDATE teams SET last_seq = $2 WHERE id = $1`, [deed, TEAM_CONFIG.chatKept]);

      const deletion = await openTransaction();
      await deletion.run(`SELECT 1 FROM coin_balances WHERE user_id = $1 FOR UPDATE`, bob);
      const answer = {
        close: () => store.closeDisbanded(deed, CLOSES),
        remove: () => store.remove({ leaderId: ann, teamId: deed, memberId: bob, reason: null }, NOW + DAY_MS),
        invest: () => store.invest({ userId: bob, teamId: deed, pressId: "press", amount: 5 }, NOW + DAY_MS)
      }[deed]();
      await expect.poll(deletion.waiting).toBe(1);
      await deletion.run(`DELETE FROM users WHERE id = $1`, bob);
      await deletion.end();
      expect(await answer, deed).toEqual(answers[deed]);
      // Refused, nothing was done, and the level still waits for whoever comes next.
      await store.closeDays(deed, CLOSES);
      expect(await crystalOf(deed), deed).toEqual([3_000_000, 2, 3]);
      expect((await kindsOf(deed)).filter((kind) => kind === "level"), deed).toEqual(["level"]);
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
  /** The deletion of an account as a release makes it that knows no teams: it holds the purse and the account from the start, and never the team. */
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

  /** The deletion as it is made now. `changed`: every team it was told of. */
  const deleteBy = (server: PostgresStorage, userId: string, changed: string[] = [], now = NOW) => server.hardDeleteUser(userId, { ...presence, now, changed: (teamId) => void changed.push(teamId) });
  const kindsOf = async (teamId: string) => (await schema.sql.query<{ kind: string }>(`SELECT kind FROM team_messages WHERE team_id = $1 ORDER BY seq`, [teamId])).rows.map(({ kind }) => kind);
  const leaderOf = async (teamId: string) => (await schema.sql.query<{ leader_id: string }>(`SELECT leader_id FROM teams WHERE id = $1 AND closed_at IS NULL`, [teamId])).rows[0]?.leader_id;

  it("a deletion waits for the team before it holds the purse: whoever holds the team can still pay the account", async () => {
    await team("owls", ["ann", "bob"]);
    const payment = await openTransaction();
    await payment.run(`SELECT 1 FROM teams WHERE id = 'owls' FOR UPDATE`);
    const deletion = deleteBy(servers[0]!, "ann");
    await expect.poll(payment.waiting).toBe(1);
    await payment.run(`UPDATE coin_balances SET balance = balance + 1 WHERE user_id = 'ann'`);
    await payment.end();
    expect([await deletion, await leaderOf("owls"), await kindsOf("owls")]).toEqual(["deleted", "bob", ["left", "leader"]]);
  });

  it("an account that comes into another team, or into one or out of one, while its deletion waits is taken out of the one it is in then", async () => {
    for (const [n, [before, after]] of ([["owls", "foxes"], [undefined, "foxes"], ["owls", undefined]] as const).entries()) {
      const [goes, changed] = [`goes ${n}`, [] as string[]];
      const nameOf = (teamId: string | undefined) => (teamId === undefined ? undefined : `${teamId} ${n}`);
      for (const teamId of ["owls", "foxes"]) await team(`${teamId} ${n}`, [`lead ${teamId} ${n}`]);
      await team(`home of ${n}`, [goes]);
      await schema.sql.query(`DELETE FROM team_members WHERE user_id = $1`, [goes]);
      const enter = `INSERT INTO team_members (user_id, team_id, joined_at) SELECT $1, id, 1 FROM teams WHERE id = $2`;
      await schema.sql.query(enter, [goes, nameOf(before) ?? "none"]);

      const move = await openTransaction();
      // Whoever moves holds a team, and then the purse.
      await move.run(`SELECT 1 FROM teams WHERE id = $1 FOR UPDATE`, nameOf(before) ?? "none");
      await move.run(`SELECT 1 FROM coin_balances WHERE user_id = $1 FOR UPDATE`, goes);
      const deletion = deleteBy(servers[1]!, goes, changed);
      await expect.poll(move.waiting).toBe(1);
      await move.run(`DELETE FROM team_members WHERE user_id = $1`, goes);
      await move.run(enter, goes, nameOf(after) ?? "none");
      await move.end();

      expect(await deletion).toBe("deleted");
      expect(changed).toEqual(after === undefined ? [] : [nameOf(after)]);
      expect([await kindsOf(`owls ${n}`), await kindsOf(`foxes ${n}`)]).toEqual([[], after === undefined ? [] : ["left"]]);
      expect(await numbers(`SELECT COUNT(*) AS n FROM team_members WHERE user_id = $1`, goes)).toEqual([0]);
    }
  });

  it("a server that dies after any statement of a deletion leaves the account and its team as they were, and the next one deletes it once", async () => {
    let deaths = 0;
    // Who leads, the lines of the chat, the bank and its rows. The last one closes the team.
    const done = { leader: ["stays", ["deposit", "left", "leader"], 300, [300]], last: [undefined, ["deposit", "left"], 0, [300, -300]] };
    for (const whose of Object.keys(done) as (keyof typeof done)[]) {
      for (let statements = 0, survived = false; !survived; statements += 1) {
        const [teamId, goes, stays] = [`${whose}-${statements}`, `goes-${whose}-${statements}`, `stays-${whose}-${statements}`];
        await team(teamId, whose === "leader" ? [goes, stays] : [goes]);
        await new TeamStore(servers[0]!, presence).deposit({ userId: goes, teamId, pressId: "before", amount: 300 }, NOW);
        const state = async () => [(await leaderOf(teamId))?.split("-")[0], await kindsOf(teamId), await bankOf(teamId), await movements(teamId)];

        const pool = new DyingPool(schema.url);
        const doomed = await PostgresStorage.fromPool(pool as never);
        pool.left = statements;
        const changed: string[] = [];
        await deleteBy(doomed, goes, changed).catch(() => undefined);
        survived = !pool.isDead;
        await pool.end();
        if (!survived) deaths += 1;

        expect(await state(), `${whose}, died after ${statements}`).toEqual(survived ? done[whose] : ["goes", ["deposit"], 300, [300]]);
        expect([changed, (await servers[1]!.getUserById(goes)) === undefined]).toEqual(survived ? [[teamId], true] : [[], false]);
        expect([await deleteBy(servers[1]!, goes), await deleteBy(servers[1]!, goes)]).toEqual([survived ? "not_found" : "deleted", "not_found"]);
        expect(await state(), `${whose}, died after ${statements}, then done again`).toEqual(done[whose]);
      }
    }
    expect(deaths).toBeGreaterThan(50);
  }, 120_000);

  it("a server that dies after any statement of a deposit, an investment, a removal, a grant or the end of a team leaves all of it or nothing, and the next one finishes it once", async () => {
    let deaths = 0;
    const untouched = [0, 0, 0];
    // What the leader and the member have, the bank, its rows, the lines of the chat, the requests and the crystal.
    const done = {
      deposit: [PURSE, PURSE - 300, 300, [300], 1, [], untouched],
      // The books of the day before are closed with it, and its level needs both the day and the coins.
      invest: [PURSE, PURSE - 300, 4_600, [4_600], 2, [], [3_000_200, 2, 3, 300]],
      remove: [PURSE, PURSE - 150, 150, [300, -150], 2, [], untouched],
      grant: [PURSE + 40, PURSE - 200, 160, [300, -100, -40], 5, ["approved 100", "approved 40"], untouched],
      each: [PURSE + 50, PURSE - 250, 200, [300, -50, -50], 2, [], untouched],
      // One coin more than two can share.
      close: [PURSE + 150, PURSE - 301 + 150, 0, [300, 1, -150, -150, -1], 3, [], untouched],
      keep: [PURSE, PURSE - 300, 300, [300], 5, [], untouched]
    };
    for (const deed of Object.keys(done) as (keyof typeof done)[]) {
      for (let statements = 0, survived = false; !survived; statements += 1) {
        const [teamId, lead, goes] = [`${deed}-${statements}`, `lead-${deed}-${statements}`, `goes-${deed}-${statements}`];
        await team(teamId, [lead, goes]);
        const next = new TeamStore(servers[0]!, presence);
        if (deed === "invest") await almostGrown(teamId, goes, 2_999_900);
        else if (deed !== "deposit") await next.deposit({ userId: goes, teamId, pressId: "before", amount: 300 }, NOW);
        if (deed === "close") await next.deposit({ userId: goes, teamId, pressId: "odd", amount: 1 }, NOW);
        if (deed === "close" || deed === "keep") await next.disband(lead, teamId, NOW);
        const items: { requestId: string; amount: number }[] = [];
        for (const [userId, amount] of deed === "grant" ? ([[goes, 100], [lead, 40]] as const) : []) {
          const answer = (await next.request({ userId, teamId, pressId: "wish", amount, reason: "The cup" }, NOW + items.length)) as Requested;
          items.push({ requestId: answer.requestId, amount });
        }
        const act = {
          deposit: (store: TeamStore) => store.deposit({ userId: goes, teamId, pressId: "press", amount: 300 }, NOW + 9),
          invest: (store: TeamStore) => store.invest({ userId: goes, teamId, pressId: "press", amount: 300 }, NOW + DAY_MS),
          remove: (store: TeamStore) => store.remove({ leaderId: lead, teamId, memberId: goes, reason: null }, NOW + 9),
          grant: (store: TeamStore) => store.grant({ leaderId: lead, teamId, items }, NOW + 9),
          each: (store: TeamStore) => store.give({ leaderId: lead, teamId, pressId: "press", memberId: null, amount: 50 }, NOW + 9),
          close: (store: TeamStore) => store.closeDisbanded(teamId, CLOSES),
          keep: (store: TeamStore) => store.keep(goes, teamId, NOW + 9)
        }[deed] as (store: TeamStore) => Promise<unknown>;
        const wishes = async () => (await schema.sql.query<{ said: string }>(`SELECT state || COALESCE(' ' || granted, '') AS said FROM team_requests WHERE team_id = $1 ORDER BY created_at`, [teamId])).rows.map(({ said }) => said);
        const state = async () => [await servers[0]!.getBalance(lead), await servers[0]!.getBalance(goes), await bankOf(teamId), await movements(teamId), await linesOf(teamId), await wishes(), await crystalOf(teamId)];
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
    // As many as the seven have statements, or nothing was tried.
    expect(deaths).toBeGreaterThan(150);
  }, 120_000);

  describe("what the crystal gives back at level 10", () => {
    const [NEXT_DAY, TENTH] = [NOW + DAY_MS, 960_000];
    /** The members of a team have given so much each, and it lacks one played day for level 10: the first plays on that day. Or it lacks `coins` of its price. */
    const almostTen = async (teamId: string, given: Readonly<Record<string, number>>, coins = 0) => {
      await team(teamId, Object.keys(given));
      const invested = CRYSTAL_LEVELS.slice(0, 10).reduce((sum, { price }) => sum + price, 0) - coins;
      await schema.sql.query(`UPDATE teams SET invested = $2, played_days = $3, level = 9, back_level = 5 WHERE id = $1`, [teamId, invested, coins === 0 ? 89 : 90]);
      for (const [id, amount] of Object.entries(given)) await schema.sql.query(`INSERT INTO crystal_investments (id, team_id, user_id, amount, created_at) VALUES ($1, $2, $1, $3, 2)`, [id, teamId, amount]);
      await servers[0]!.recordGameResult({ id: teamId, userId: Object.keys(given)[0]!, mode: "mp", placement: 4, roundCount: 1, bidMet: 1, bidExceeded: 0, bidMissed: 0, completedAt: NOW });
    };
    /** Who has what: the boxes, the trophies, and up to where all of it is written down in the team and its members. */
    const givenBack = async (teamId: string) =>
      (
        await schema.sql.query<{ said: string }>(
          `SELECT 'box ' || user_id || ' ' || coins || ' ' || (params->>'team') || ' ' || (params->>'level') AS said FROM parcels WHERE ref LIKE $1 || ':%'
            UNION ALL SELECT 'trophy ' || user_id || ' ' || level FROM crystal_keepers WHERE team_id = $1
            UNION ALL SELECT 'member ' || user_id || ' ' || back_until FROM team_members WHERE team_id = $1
            UNION ALL SELECT 'team ' || level || ' ' || back_level FROM teams WHERE id = $1 ORDER BY said`,
          [teamId]
        )
      ).rows.map(({ said }) => said);

    it("a server that dies after any statement of what brings it leaves all of it or nothing, and the next one gives it once", async () => {
      let deaths = 0;
      const [box, trophy, member] = [["box goes 960000", "box lead 5"], ["trophy goes 10"], ["member goes 9600000", "member lead 50"]];
      const done = {
        loop: [...box, ...member, ...trophy], leave: [...box, member[1]!, ...trophy], remove: [...box, member[1]!, ...trophy], keep: [...box, member[0]!, ...trophy], close: [...box, ...trophy],
        // With an account goes all that waits for it.
        deletion: [box[0]!, member[0]!, ...trophy],
        invest: ["box goes 960030", box[1]!, "member goes 9600300", member[1]!, ...trophy]
      };
      for (const deed of Object.keys(done) as (keyof typeof done)[]) {
        for (let statements = 0, survived = false; !survived; statements += 1) {
          const [teamId, lead, goes] = [`${deed}-${statements}`, `lead-${deed}-${statements}`, `goes-${deed}-${statements}`];
          await almostTen(teamId, { [goes]: 10 * TENTH, [lead]: 57 }, deed === "invest" ? 300 : 0);
          await schema.sql.query(`UPDATE teams SET leader_id = $2 WHERE id = $1`, [teamId, lead]);
          const next = new TeamStore(servers[0]!, presence);
          if (deed === "keep" || deed === "close") await next.disband(lead, teamId, NOW);
          const act = {
            loop: (store: TeamStore) => store.closeDays(teamId, NEXT_DAY),
            leave: (store: TeamStore) => store.leave(goes, teamId, NEXT_DAY),
            remove: (store: TeamStore) => store.remove({ leaderId: lead, teamId, memberId: goes, reason: null }, NEXT_DAY),
            keep: (store: TeamStore) => store.keep(goes, teamId, NEXT_DAY),
            close: (store: TeamStore) => store.closeDisbanded(teamId, CLOSES),
            deletion: (_: TeamStore, storage: PostgresStorage) => deleteBy(storage, lead, [], NEXT_DAY),
            invest: (store: TeamStore) => store.invest({ userId: goes, teamId, pressId: "press", amount: 300 }, NOW + 9)
          }[deed] as (store: TeamStore, storage: PostgresStorage) => Promise<unknown>;
          // The names without the round they belong to.
          const state = async () => (await givenBack(teamId)).map((line) => line.replaceAll(`-${deed}-${statements}`, "").replace(` ${teamId} 10`, ""));
          const before = await state();
          expect(before).toEqual(["member goes 0", "member lead 0", "team 9 5"]);

          const pool = new DyingPool(schema.url);
          const doomed = await PostgresStorage.fromPool(pool as never);
          pool.left = statements;
          await act(new TeamStore(doomed, presence), doomed).catch(() => undefined);
          survived = !pool.isDead;
          await pool.end();
          if (!survived) deaths += 1;

          const after = [...done[deed], "team 10 10"].sort();
          expect(await state(), `${deed}, died after ${statements}`).toEqual(survived ? after : before);
          for (const _again of [1, 2]) await act(next, servers[0]!);
          expect(await state(), `${deed}, died after ${statements}, then done again`).toEqual(after);
        }
      }
      expect(deaths).toBeGreaterThan(100);
    }, 240_000);

    it("two servers on which the day is closed, coins are given, one leaves, one is removed and one is deleted at once: each who was there has one box, of what they had given until then", async () => {
      for (let round = 0; round < 12; round += 1) {
        const [teamId, ids] = [`owls-${round}`, ["a-lead", "b-gives", "c-leaves", "d-removed", "e-deleted", "f-stays"].map((name) => `${name}-${round}`)];
        const [lead, gives, leaves, removed, deleted] = ids as [string, string, string, string, string];
        await almostTen(teamId, Object.fromEntries(ids.map((id, n) => [id, 10 * TENTH + 10 * n])));
        const [one, other] = servers.map((server) => new TeamStore(server, presence)) as [TeamStore, TeamStore];
        await Promise.all(servers.flatMap((server) => Array.from({ length: 5 }, () => server.getUserById(lead))));
        const deeds = [
          () => one.closeDays(teamId, NEXT_DAY), () => other.closeDays(teamId, NEXT_DAY), () => one.invest({ userId: gives, teamId, pressId: "press", amount: 500 }, NEXT_DAY), () => other.leave(leaves, teamId, NEXT_DAY),
          () => one.remove({ leaderId: lead, teamId, memberId: removed, reason: null }, NEXT_DAY), () => deleteBy(servers[1]!, deleted, [], NEXT_DAY), () => other.closeDays(teamId, NEXT_DAY)
        ];
        // Another of them comes first each time.
        const answers = await Promise.all([...deeds.slice(round % deeds.length), ...deeds.slice(0, round % deeds.length)].map((deed) => deed()));
        expect(answers.filter((answer) => typeof answer === "string" && answer !== "deleted")).toEqual([]);

        const said = await givenBack(teamId);
        const left = ids.flatMap((id, n) => (id === deleted ? [] : [[id, n] as const]));
        expect(said.filter((line) => line.startsWith("box "))).toEqual(left.map(([id, n]) => `box ${id} ${TENTH + n} ${teamId} 10`));
        expect(said.filter((line) => line.startsWith("trophy "))).toEqual(left.map(([id]) => `trophy ${id} 10`));
      }
    });

    it("an account that is deleted by a release that knows no teams, while its box is laid: all others have theirs, and nothing is of it", async () => {
      for (const isDeleted of [true, false]) {
        const [teamId, stays, goes] = [`owls-${isDeleted}`, `stays-${isDeleted}`, `goes-${isDeleted}`];
        await almostTen(teamId, { [stays]: 100, [goes]: 10 * TENTH });
        const deletion = await openDeletion(goes);
        if (isDeleted) await deletion.takeRows();
        const answer = new TeamStore(servers[0]!, presence).closeDays(teamId, NEXT_DAY);
        await expect.poll(deletion.waiting).toBe(1);
        if (!isDeleted) await deletion.takeRows();
        await deletion.end();
        expect(await answer).toMatchObject({ isNew: true });
        expect(await givenBack(teamId)).toEqual([`box ${stays} 10 ${teamId} 10`, `member ${stays} 100`, "team 10 10"]);
      }
    });
  });
});
