import { afterEach, beforeEach, expect, it } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { PostgresTeamWire } from "../../src/teams/PostgresTeamWire.js";
import type { Happened } from "../../src/teams/TeamNews.js";
import { createTestSchema, describeIfPostgres, type TestSchema } from "../cup/pgSchema.js";

describeIfPostgres("the way between servers on one PostgreSQL", () => {
  /** Of the connections on which these two listen, as the database lists them: others of the same database listen too. */
  const ITS_NAME = `team wire ${process.pid}`;
  let schema: TestSchema;
  let storages: PostgresStorage[];
  let wires: PostgresTeamWire[];
  /** What each server heard, and how many times it was told that something may be lost: also once at the start. */
  let heard: Happened[][];
  let lost: number[];
  let logged: string[];

  beforeEach(async () => {
    schema = await createTestSchema("team_wire");
    storages = [await PostgresStorage.open(schema.url), await PostgresStorage.open(schema.url)];
    [heard, lost, logged] = [[[], []], [0, 0], []];
    const url = new URL(schema.url);
    url.searchParams.set("application_name", ITS_NAME);
    wires = storages.map((db) => new PostgresTeamWire({ connectionString: url.toString(), db, log: (line) => logged.push(line) }));
    wires.forEach((wire, n) => wire.start((what) => heard[n]!.push(what), () => (lost[n]! += 1)));
    await expect.poll(() => lost, { timeout: 10_000 }).toEqual([1, 1]);
  });
  afterEach(async () => {
    await Promise.all(wires.map((wire) => wire.stop()));
    await Promise.all(storages.map((storage) => storage.close()));
    await schema.drop();
  });
  // Suites of other files use the same database, and so the same channel.
  const mine = (what: readonly Happened[]): readonly Happened[] => what.filter(({ teamId }) => teamId?.startsWith(schema.url) === true);
  const team = (name: string): string => `${schema.url} ${name}`;
  const listeners = async (): Promise<readonly { readonly pid: number }[]> => (await schema.sql.query("SELECT pid FROM pg_stat_activity WHERE application_name = $1", [ITS_NAME])).rows;

  it("tells the other server and not the one that sends, in order, and leaves nothing in the database", async () => {
    const sent: Happened[] = Array.from({ length: 20 }, (_, n) => ({ teamId: team(`${n}`), moved: ["ann"], ended: ["r1"], applicant: "cid", outside: ["dan"] }));
    sent.forEach((what) => wires[0]!.send(what));
    wires[1]!.send({ teamId: team("back") });
    await expect.poll(() => mine(heard[1]!).length, { timeout: 10_000 }).toBe(20);
    await expect.poll(() => mine(heard[0]!), { timeout: 10_000 }).toEqual([{ teamId: team("back") }]);
    expect(mine(heard[1]!)).toEqual(sent);
    expect((await schema.sql.query("SELECT 1 FROM server_event_fanout")).rows).toEqual([]);
  });

  /** Breaks the connections on which the two listen. */
  const cut = async (): Promise<void> => {
    const own = await listeners();
    expect(own).toHaveLength(2);
    for (const { pid } of own) await schema.sql.query("SELECT pg_terminate_backend($1)", [pid]);
  };

  it("the end comes also while the connection is broken, and it is not made again after it", async () => {
    await cut();
    await expect.poll(() => logged.length, { timeout: 10_000 }).toBe(2);
    await Promise.all(wires.map((wire) => wire.stop()));
    // It would have been made again after a second.
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect([lost, await listeners()]).toEqual([[1, 1], []]);
  });

  it("is there again when the connection broke, and says that something may be lost", async () => {
    await cut();
    await expect.poll(() => lost, { timeout: 10_000 }).toEqual([2, 2]);
    wires[0]!.send({ teamId: team("again") });
    await expect.poll(() => mine(heard[1]!), { timeout: 10_000 }).toEqual([{ teamId: team("again") }]);
    expect(logged).toHaveLength(2);
  });

  it("passes over what it does not understand", async () => {
    for (const payload of ["", "no json", "7", JSON.stringify({ from: "x" }), JSON.stringify({ from: "x", what: { teamId: 7 } })]) await schema.sql.query("SELECT pg_notify('domino_poker_teams', $1)", [payload]);
    await schema.sql.query("SELECT pg_notify('domino_poker_teams', $1)", [JSON.stringify({ from: "a later release", why: "level", what: { teamId: team("later"), level: 3 } })]);
    await expect.poll(() => mine(heard[1]!), { timeout: 10_000 }).toEqual([{ teamId: team("later") }]);
    expect(logged).toEqual([]);
  });

  it("the end waits for what is still being sent, and nothing is listened to after it", async () => {
    wires[0]!.send({ teamId: team("last") });
    await wires[0]!.stop();
    await expect.poll(() => mine(heard[1]!), { timeout: 10_000 }).toEqual([{ teamId: team("last") }]);
    wires[1]!.send({ teamId: team("too late") });
    await wires[1]!.stop();
    expect([mine(heard[0]!), logged]).toEqual([[], []]);
  });

  it("a database that does not take it is only a line in the log, without a word of the news", async () => {
    await storages[0]!.close();
    wires[0]!.send({ teamId: team("lost"), moved: ["account-ann"] });
    await expect.poll(() => logged.length).toBe(1);
    expect(logged[0]).toMatch(/^\[teams\] the other servers were not told that something is new \(/u);
    expect(logged[0]).not.toMatch(/ann|lost/u);
    storages[0] = await PostgresStorage.open(schema.url);
  });
});
