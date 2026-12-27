import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { holdWallets, moveCoins, statementSql, type Script, type Step } from "../../src/storage/script.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";

/** What needs no second database. What a script leaves behind on each of them: `storageContract.ts`, "scripts". */
describe("statementSql", () => {
  const sql = "SELECT 1 FROM users WHERE id = @1 AND avatar <> @12 AND id <> 'a@b'";

  it("puts the database's own sign before each parameter and leaves every other @", () => {
    expect(statementSql({ sql, values: [] }, "$")).toBe("SELECT 1 FROM users WHERE id = $1 AND avatar <> $12 AND id <> 'a@b'");
    expect(statementSql({ sql, values: [] }, "?")).toBe("SELECT 1 FROM users WHERE id = ?1 AND avatar <> ?12 AND id <> 'a@b'");
  });

  it("holds the rows on PostgreSQL only", () => {
    const held = { sql: "SELECT 1", values: [], lock: "FOR KEY SHARE" } as const;
    expect(statementSql(held, "$")).toBe("SELECT 1 FOR KEY SHARE");
    expect(statementSql(held, "?")).toBe("SELECT 1");
  });
});

describe("runScript", () => {
  let storage: SqliteStorage;

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    for (const id of ["a", "b", "c"]) await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "default", createdAt: 1, updatedAt: 1 });
  });
  afterEach(() => storage.close());

  const balances = () => Promise.all(["a", "b", "c"].map((id) => storage.getBalance(id)));

  function* pay(userIds: readonly string[], held: readonly string[]): Script<boolean> {
    yield* holdWallets(held, 1);
    for (const [n, userId] of userIds.entries()) yield* moveCoins({ userId, delta: 5, reason: "admin_adjust", ref: `${n}`, now: 1 });
    return true;
  }

  it("refuses a wallet that comes before one already held: on PostgreSQL two such scripts can wait for each other", async () => {
    await expect(storage.runScript(pay(["a", "c", "b"], []), () => true)).rejects.toThrow("order");
    expect(await balances()).toEqual([0, 0, 0]);
  });

  it("pays in any order, and one account twice, when all wallets were held first", async () => {
    await storage.runScript(pay(["c", "a", "b", "a"], ["b", "c", "a"]), () => true);
    expect(await balances()).toEqual([10, 5, 5]);
  });

  it("takes no script that waits for something else", async () => {
    async function* waits(): AsyncGenerator<Step, boolean, unknown> {
      yield { sql: "DELETE FROM users", values: [] };
      return true;
    }
    // @ts-expect-error: an `await` in a transaction on SQLite would let another request's statements into it.
    await expect(storage.runScript(waits(), () => true)).rejects.toThrow();
    expect(await storage.getUserById("a")).toBeDefined();
  });
});
