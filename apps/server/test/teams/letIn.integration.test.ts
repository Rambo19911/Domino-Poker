import { Pool } from "pg";
import { expect, it } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { TeamStore, type Presence } from "../../src/storage/TeamStore.js";
import { createTestSchema, describeIfPostgres } from "../cup/pgSchema.js";

const NOW = 1_800_000_000_000;
const presence: Presence = { onlineSince: () => undefined, absentSince: () => -Infinity };

/** The database for one who does `meanwhile` before statement `nth` of its transaction: to its end, or until that waits for this one. */
async function interrupted(url: string, nth: number, meanwhile: () => Promise<unknown>) {
  const pool = new Pool({ connectionString: url, max: 1 });
  let count = -Infinity;
  const connect = async () => {
    const client = await pool.connect();
    const query = async (text: string, values?: unknown[]): Promise<unknown> => {
      if (count++ === nth) await Promise.race([meanwhile(), new Promise((done) => setTimeout(done, 200))]);
      return client.query(text, values);
    };
    return { query, release: () => client.release() };
  };
  const storage = await PostgresStorage.fromPool({ query: pool.query.bind(pool), connect, end: () => pool.end() } as never);
  return { storage, begin: () => void (count = 0), wasReached: () => count > nth };
}

/** What only a real PostgreSQL can show: between two questions of a transaction another one can end. */
describeIfPostgres("two teams that let the same player in", () => {
  it("the one that comes second hears that they are in a team, wherever the two cross", async () => {
    const schema = await createTestSchema("let_in");
    const storage = await PostgresStorage.open(schema.url);
    const foxes = new TeamStore(storage, presence);
    for (const id of ["ann", "bob"]) {
      await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      await schema.sql.query(
        `INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, closed_through, created_at) VALUES ($1, $1, $1, $1, $1, 'c', $1, $1, '20270114', 1)`,
        [id]
      );
      await schema.sql.query(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES ($1, $1, 1)`, [id]);
    }
    let nth = 0;
    for (let isInside = true; isInside; nth += 1) {
      const applicantId = `new-${nth}`;
      await storage.createUser({ id: applicantId, username: applicantId, usernameNorm: applicantId, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      for (const teamId of ["ann", "bob"]) await foxes.apply(applicantId, teamId, NOW);
      let other: ReturnType<TeamStore["letIn"]> | undefined;
      const crossed = await interrupted(schema.url, nth, () => (other = foxes.letIn({ leaderId: "bob", teamId: "bob", applicantId }, NOW)));
      crossed.begin();
      const one = await new TeamStore(crossed.storage, presence).letIn({ leaderId: "ann", teamId: "ann", applicantId }, NOW);
      isInside = crossed.wasReached();
      if (isInside) expect(new Set([one, await other]), `before statement ${nth}`).toEqual(new Set([{ isNew: true }, "in_team"]));
      await crossed.storage.close();
      for (const teamId of ["ann", "bob"]) await foxes.leave(applicantId, teamId, NOW + 1);
    }
    expect(nth).toBeGreaterThan(10);
    await storage.close();
    await schema.drop();
  });
});
