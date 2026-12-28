import { TEAM_CONFIG } from "@domino-poker/shared";
import { Client } from "pg";
import { afterEach, beforeEach, expect, it } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { TeamChatStore, type Said } from "../../src/storage/TeamChatStore.js";
import { DAY_MS } from "../../src/time/utcDay.js";
import { createTestSchema, describeIfPostgres, type TestSchema } from "../cup/pgSchema.js";

/** What only a real PostgreSQL can show. What the chat keeps, and who reads what, is proved on both databases in `test/storage/storageContract.ts`. */
describeIfPostgres("the chat of a team, on PostgreSQL", () => {
  const NOW = 1_800_000_000_000;
  let schema: TestSchema;
  let servers: PostgresStorage[];
  let chats: TeamChatStore[];

  beforeEach(async () => {
    schema = await createTestSchema("team_chat");
    servers = [await PostgresStorage.open(schema.url), await PostgresStorage.open(schema.url)];
    chats = servers.map((server) => new TeamChatStore(server));
    for (const id of ["ann", "bob", "cat"]) await servers[0]!.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    await schema.sql.query(`INSERT INTO teams (id, name, name_key, tag, tag_key, crest, leader_id, invite_code, closed_through, created_at) VALUES ('owls', 'owls', 'owls', 'owl', 'owl', 'c', 'ann', 'code', '20270114', 1)`);
    await schema.sql.query(`INSERT INTO team_members (user_id, team_id, joined_at) VALUES ('ann', 'owls', 1), ('bob', 'owls', 1), ('cat', 'owls', 1)`);
  });
  afterEach(async () => {
    await Promise.all(servers.map((server) => server.close()));
    await schema.drop();
  });

  it("two servers write at once: one order for everybody, and nothing comes in before a line that somebody has read", async () => {
    await Promise.all(servers.flatMap((server) => Array.from({ length: 6 }, () => server.getUserById("ann"))));
    let isWriting = true;
    const seen: number[][] = [];
    const watch = async (chat: TeamChatStore): Promise<void> => {
      while (isWriting) seen.push((await chat.read("cat", NOW))!.lines.map(({ seq }) => seq));
    };
    const watching = chats.map(watch);
    // The clocks of the two differ, and each press is sent to both.
    const messages = Array.from({ length: 60 }, (_, n) => ({ userId: n % 2 === 0 ? "ann" : "bob", teamId: "owls", sentId: `${n}`, text: `word ${n}` }));
    const answers = (await Promise.all(messages.flatMap((message) => chats.map((chat, n) => chat.say(message, NOW - 40 * n))))) as readonly Said[];
    isWriting = false;
    await Promise.all(watching);

    expect(answers.filter(({ isNew }) => isNew)).toHaveLength(60);
    const [here, there] = await Promise.all(chats.map((chat, n) => chat.read(["ann", "bob"][n]!, NOW)));
    expect(here!.lines).toEqual(there!.lines);
    expect(here!.lines.map(({ seq }) => seq)).toEqual(Array.from({ length: 60 }, (_, n) => n + 1));
    for (const { line } of answers) expect(here!.lines).toContainEqual(line);
    expect(seen.length).toBeGreaterThan(2);
    for (const seqs of seen) expect(seqs).toEqual(seqs.map((_, n) => n + 1));
  });

  /** Bob's account is being deleted, as far as `begin` has come, when `deed` is begun and has to wait for it. Answers what became of the deed. */
  const whileBobIsDeleted = async (begin: readonly string[], deed: () => Promise<unknown>): Promise<unknown> => {
    const deletion = new Client({ connectionString: schema.url });
    await deletion.connect();
    try {
      for (const step of ["BEGIN", "SELECT 1 FROM users WHERE id = 'bob' FOR UPDATE", ...begin]) await deletion.query(step);
      const answer = deed().catch((error: { code?: string }) => error.code);
      const [me] = (await deletion.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows;
      const waiting = "SELECT 1 FROM pg_stat_activity WHERE $1 = ANY (pg_blocking_pids(pid))";
      await expect.poll(async () => (await schema.sql.query(waiting, [me!.pid])).rowCount).toBe(1);
      for (const step of ["UPDATE team_messages SET author_id = NULL WHERE author_id = 'bob'", "DELETE FROM users WHERE id = 'bob'", "COMMIT"]) await deletion.query(step);
      return await answer;
    } finally {
      await deletion.end();
    }
  };

  it("lines that are taken away wait for the deletion of who wrote them before the first is gone: neither waits for the other in a circle", async () => {
    const old = NOW - TEAM_CONFIG.chatDays * DAY_MS;
    await schema.sql.query(`INSERT INTO team_messages (team_id, seq, kind, author_id, text, created_at) SELECT 'owls', n, 'text', 'bob', 'Hello', $1 FROM generate_series(1, 6) n`, [old]);
    await schema.sql.query(`UPDATE teams SET last_seq = 6`);
    // The deletion takes the name off the last line first.
    const answer = await whileBobIsDeleted(["UPDATE team_messages SET author_id = NULL WHERE seq = 6"], () => chats[0]!.forgetOldLines("owls", NOW));
    expect([answer, (await schema.sql.query("SELECT seq FROM team_messages")).rows]).toEqual([undefined, []]);
  });

  it("who writes as their account is deleted is no member any more, and nothing of it stays", async () => {
    expect(await whileBobIsDeleted([], () => chats[0]!.say({ userId: "bob", teamId: "owls", sentId: "one", text: "Good bye" }, NOW))).toBe("not_member");
    expect(await chats[0]!.say({ userId: "ann", teamId: "owls", sentId: "one", text: "Hello" }, NOW)).toMatchObject({ line: { seq: 1 } });
  });
});
