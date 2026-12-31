import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { LetterStore } from "../../src/storage/LetterStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { mountTeams, type TeamsModule } from "../../src/teams/mountTeams.js";
import { WornCrests } from "../../src/teams/WornCrests.js";
import { querySqlite } from "../storage/querySqlite.js";

/** What is due in the letters, done by the rounds of the server. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** The start of a UTC day. */
const MIDNIGHT = 20_900 * DAY;

describe("what is too old in the letters", () => {
  let storage: SqliteStorage;
  let letters: LetterStore;
  let module: TeamsModule;
  let round: () => Promise<void>;
  let now: number;
  let log: string[];

  beforeEach(async () => {
    [storage, now, log] = [new SqliteStorage({ filename: ":memory:" }), MIDNIGHT + 30 * MINUTE, []];
    letters = new LetterStore(storage);
    for (const id of ["ann", "bob", "cat"]) await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "h", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    module = await mountTeams({
      db: storage, pictures: storage, accounts: storage, words: { list: () => [], filter: (text) => text }, onBalance: () => undefined, onFounded: () => undefined, arePayoutsOn: () => false, isCrystalOn: () => false,
      hub: { onlineSince: () => undefined, isOnline: () => false, toUser: () => undefined, circleChanged: () => undefined }, clock: () => now, log: (line) => log.push(line),
      worn: new WornCrests({ db: storage, isOn: () => false, onChange: () => undefined, clock: () => 1 }),
      draw: async () => ({ 96: Uint8Array.of(1), 256: Uint8Array.of(2), 1024: Uint8Array.of(3) }),
      startLoop: (wake) => {
        round = wake;
        return { kick: () => undefined, stop: async () => undefined };
      }
    });
  });
  afterEach(async () => {
    await module.stop();
    storage.close();
  });

  const roundAt = async (at: number): Promise<void> => {
    now = at;
    await round();
  };
  const rowsIn = (table: string): number => (querySqlite(storage, `SELECT COUNT(*) AS n FROM ${table}`) as readonly { n: number }[])[0]!.n;
  let sent = 0;
  const write = async (at: number): Promise<string> => {
    const written = await letters.write({ from: "ann", to: "bob", as: "open", sentId: `${(sent += 1)}`, text: "Hello" }, at);
    if (typeof written === "string") throw new Error(written);
    return written.thread.id;
  };
  /** A report that was closed at this moment. */
  const closed = async (at: number): Promise<void> => {
    await letters.report({ userId: "ann", threadId: await write(at) }, { reason: "rude" }, at);
    const [report] = await letters.listReports({ isClosed: false, limit: 1, offset: 0 });
    await letters.closeReport({ reportId: report!.id, reason: "seen" }, at);
  };

  it("goes: a meeting after 24 hours, looked for once an hour", async () => {
    await letters.meet(["ann", "bob"], now - DAY);
    await letters.meet(["ann", "cat"], now - DAY + 1);
    await round();
    expect(rowsIn("table_meetings")).toBe(2);
    await roundAt(now + 29 * MINUTE);
    expect(rowsIn("table_meetings")).toBe(2);
    await roundAt(now + MINUTE);
    expect(rowsIn("table_meetings")).toBe(0);
  });

  it("goes: letters after 90 days, and reports 90 days after they were closed, each looked for once a day", async () => {
    await closed(now - 90 * DAY);
    expect([rowsIn("letters"), rowsIn("letter_reports")]).toEqual([1, 1]);
    await round();
    expect([rowsIn("letters"), rowsIn("letter_reports")]).toEqual([0, 0]);

    await closed(now - 90 * DAY);
    await roundAt(now + 23 * HOUR);
    expect([rowsIn("letters"), rowsIn("letter_reports")]).toEqual([1, 1]);
    await roundAt(MIDNIGHT + DAY);
    expect([rowsIn("letters"), rowsIn("letter_reports"), log]).toEqual([0, 0, []]);
  });

  it("that could not be taken away holds up nothing else, is tried again in the next round, and is in no log", async () => {
    await closed(now - 90 * DAY);
    querySqlite(storage, "CREATE TRIGGER broken BEFORE DELETE ON letters BEGIN SELECT RAISE(ABORT, 'secret words'); END");
    await round();
    expect([rowsIn("letters"), rowsIn("letter_reports")]).toEqual([1, 0]);
    expect(log).toEqual(["[teams] forgetting old letters failed (1 x, Error ERR_SQLITE_ERROR), and is tried again in the next round"]);
    querySqlite(storage, "DROP TRIGGER broken");
    await roundAt(now + MINUTE);
    expect([rowsIn("letters"), log.length]).toEqual([0, 1]);
  });
});
