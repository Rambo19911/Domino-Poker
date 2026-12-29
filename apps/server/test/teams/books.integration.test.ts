import { afterEach, beforeEach, expect, it } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { TeamStore, type Presence } from "../../src/storage/TeamStore.js";
import { DAY_MS, utcDayStart } from "../../src/time/utcDay.js";
import { createTestSchema, describeIfPostgres, type TestSchema } from "../cup/pgSchema.js";
import { DyingPool } from "../dyingPool.js";

/** What only a real PostgreSQL can show. What a day counts is proved on both databases in `test/storage/storageContract.ts`. */
describeIfPostgres("the books of the days of a team, on PostgreSQL", () => {
  /** The first moment of 15 January 2027 by UTC. */
  const FRIDAY = utcDayStart(1_800_000_000_000);
  const MONDAY = FRIDAY + 3 * DAY_MS;
  const presence: Presence = { onlineSince: () => undefined, absentSince: () => -Infinity, isCrystalOn: () => true };
  let schema: TestSchema;
  let servers: PostgresStorage[];

  beforeEach(async () => {
    schema = await createTestSchema("team_books");
    servers = [await PostgresStorage.open(schema.url), await PostgresStorage.open(schema.url)];
  });
  afterEach(async () => {
    await Promise.all(servers.map((server) => server.close()));
    await schema.drop();
  });

  /** Ann and Bob of the team played on Friday and Ann on Sunday; its crystal has the tenth level, and its books are closed up to Thursday. */
  const team = async (teamId: string): Promise<{ ann: string; bob: string }> => {
    const [ann, bob] = [`ann ${teamId}`, `bob ${teamId}`];
    await schema.sql.query(
      `INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, closed_through, created_at, invested, played_days, level)
       VALUES ($1, $1, $1, $1, $1, 'c', $2, $1, '20270114', 1, 96000000, 90, 10)`,
      [teamId, ann]
    );
    for (const id of [ann, bob]) {
      await servers[0]!.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      await schema.sql.query(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES ($1, $2, 1)`, [id, teamId]);
    }
    for (const [n, [userId, day]] of ([[ann, FRIDAY], [bob, FRIDAY], [ann, FRIDAY + 2 * DAY_MS]] as const).entries()) {
      await servers[0]!.recordGameResult({ id: `${teamId} ${n}`, userId, mode: "mp", placement: 4, roundCount: 1, bidMet: 1, bidExceeded: 0, bidMissed: 0, completedAt: day + 5 });
    }
    return { ann, bob };
  };
  /** The closed days with what they brought, the books of the bank, what the team says of them, and who is in it. */
  const books = async (teamId: string) => {
    const days = await schema.sql.query<{ day: string; active: number; income: unknown }>(`SELECT day, active, income FROM team_days WHERE team_id = $1 ORDER BY day`, [teamId]);
    const bank = await schema.sql.query<{ said: string }>(`SELECT ref || ' ' || reason || ' ' || delta || ' ' || balance AS said FROM team_ledger WHERE team_id = $1 ORDER BY balance`, [teamId]);
    const [row] = (await schema.sql.query<{ closed_through: string; played_days: number; bank: unknown }>(`SELECT closed_through, played_days, bank FROM teams WHERE id = $1`, [teamId])).rows;
    const members = await schema.sql.query(`SELECT user_id FROM team_members WHERE team_id = $1`, [teamId]);
    return [...days.rows.map(({ day, active, income }) => `${day}: ${active}, ${income}`), ...bank.rows.map(({ said }) => said), `${row!.closed_through}, ${row!.played_days} played, ${row!.bank} in the bank, ${members.rowCount} members`];
  };
  const PAID = ["20270115: 2, 169000", "20270117: 1, 149500", "20270115 income 169000 169000", "20270117 income 149500 318500"];
  const CLOSED = [...PAID, "20270117, 92 played, 318500 in the bank, 2 members"];

  it("two servers that go through all teams at once, both from the start, write each day once and pay it once", async () => {
    const teamIds = Array.from({ length: 12 }, (_, n) => `t${n}`);
    for (const teamId of teamIds) await team(teamId);
    // Connected before they all ask, or the first are done before the others have begun.
    await Promise.all(servers.flatMap((server) => Array.from({ length: 6 }, () => server.getUserById("ann"))));
    const closeAll = async (server: PostgresStorage) => {
      const store = new TeamStore(server, presence);
      for (const teamId of await store.withOpenDays(MONDAY)) await store.closeDays(teamId, MONDAY);
      return store.withOpenDays(MONDAY);
    };
    expect(await Promise.all([...servers, ...servers].map(closeAll))).toEqual([[], [], [], []]);
    for (const teamId of teamIds) expect(await books(teamId), teamId).toEqual(CLOSED);
  });

  it("a server that dies after any statement leaves the books as they were or closed and paid, never half, and the next one closes and pays them once", async () => {
    let deaths = 0;
    // Bob leaves in the first minutes of Monday: his days are in the books, or he is still there. The third has its days closed already, by a server that did not pay.
    const done = { close: CLOSED, leave: [...PAID, "20270117, 92 played, 318500 in the bank, 1 members"], pay: CLOSED };
    const untouched = ["20270114, 90 played, 0 in the bank, 2 members"];
    const before = { close: untouched, leave: untouched, pay: ["20270115: 2, null", "20270117: 1, null", "20270117, 92 played, 0 in the bank, 2 members"] };
    for (const deed of ["close", "leave", "pay"] as const) {
      for (let statements = 0, survived = false; !survived; statements += 1) {
        const teamId = `${deed}-${statements}`;
        const { bob } = await team(teamId);
        if (deed === "pay") await new TeamStore(servers[0]!, { ...presence, isCrystalOn: () => false }).closeDays(teamId, MONDAY);
        const act = async (store: TeamStore): Promise<unknown> => (deed === "leave" ? store.leave(bob, teamId, MONDAY + 1) : store.closeDays(teamId, MONDAY));
        const pool = new DyingPool(schema.url);
        const doomed = new TeamStore(await PostgresStorage.fromPool(pool as never), presence);
        pool.left = statements;
        await act(doomed).catch(() => undefined);
        survived = !pool.isDead;
        await pool.end();
        if (!survived) deaths += 1;

        const what = `${deed}, died after ${statements}`;
        expect(await books(teamId), what).toEqual(survived ? done[deed] : before[deed]);
        const next = new TeamStore(servers[0]!, presence);
        for (let again = 0; again < 2; again += 1) await act(next);
        expect(await books(teamId), `${what}, then done again`).toEqual(done[deed]);
      }
    }
    // As many as the three have statements, or nothing was tried.
    expect(deaths).toBeGreaterThan(40);
  });
});
