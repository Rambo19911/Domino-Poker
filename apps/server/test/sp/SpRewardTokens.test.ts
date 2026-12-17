import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SpRewardTokens } from "../../src/sp/SpRewardTokens.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";

let storage: SqliteStorage;
let id = 0;

beforeEach(async () => {
  id = 0;
  storage = new SqliteStorage({ filename: ":memory:" });
  for (const user of ["u1", "u2"]) {
    await storage.createUser({
      id: user,
      username: user,
      usernameNorm: user,
      email: undefined,
      emailNorm: undefined,
      passwordHash: "scrypt$fake",
      avatar: "default",
      createdAt: 1,
      updatedAt: 1
    });
  }
});

afterEach(async () => {
  await storage.close();
});

function makeTokens(nowRef: { ms: number }, overrides: { ttlMs?: number; maxPerUser?: number } = {}) {
  return new SpRewardTokens({
    store: storage,
    clock: () => nowRef.ms,
    ttlMs: overrides.ttlMs ?? 30 * 60 * 1000,
    maxPerUser: overrides.maxPerUser ?? 3,
    createId: () => `tok-${++id}`
  });
}

describe("SpRewardTokens", () => {
  it("issues a token that consume resolves to its difficulty + roundCount + issuedAt for the owner", async () => {
    const now = { ms: 1000 };
    const tokens = makeTokens(now);
    const token = await tokens.issue("u1", "hard", 7);
    expect(await tokens.consume(token, "u1")).toEqual({ difficulty: "hard", roundCount: 7, issuedAt: 1000 });
  });

  it("peek returns the snapshot WITHOUT consuming (token still usable)", async () => {
    const now = { ms: 1000 };
    const tokens = makeTokens(now);
    const token = await tokens.issue("u1", "epic", 5);
    expect(await tokens.peek(token, "u1")).toEqual({ difficulty: "epic", roundCount: 5, issuedAt: 1000 });
    // Peek nedzēš → atkārtots peek + consume joprojām strādā.
    expect(await tokens.peek(token, "u1")).toEqual({ difficulty: "epic", roundCount: 5, issuedAt: 1000 });
    expect(await tokens.consume(token, "u1")).toEqual({ difficulty: "epic", roundCount: 5, issuedAt: 1000 });
    // Pēc consume peek atgriež null.
    expect(await tokens.peek(token, "u1")).toBeNull();
  });

  it("peek rejects a different user / unknown token (ownership)", async () => {
    const now = { ms: 1000 };
    const tokens = makeTokens(now);
    const token = await tokens.issue("u1", "medium", 3);
    expect(await tokens.peek(token, "u2")).toBeNull();
    expect(await tokens.peek("nope", "u1")).toBeNull();
  });

  it("is one-time: a second consume of the same token returns null", async () => {
    const now = { ms: 1000 };
    const tokens = makeTokens(now);
    const token = await tokens.issue("u1", "epic", 7);
    expect(await tokens.consume(token, "u1")).not.toBeNull();
    expect(await tokens.consume(token, "u1")).toBeNull();
  });

  it("rejects consume by a different user (ownership)", async () => {
    const now = { ms: 1000 };
    const tokens = makeTokens(now);
    const token = await tokens.issue("u1", "medium", 7);
    expect(await tokens.consume(token, "u2")).toBeNull();
  });

  it("rejects an expired token after the TTL elapses", async () => {
    const now = { ms: 1000 };
    const tokens = makeTokens(now, { ttlMs: 10_000 });
    const token = await tokens.issue("u1", "medium", 7);
    now.ms = 1000 + 10_000; // exactly at TTL → expired
    expect(await tokens.consume(token, "u1")).toBeNull();
  });

  it("still honours a token after the server restarts", async () => {
    const now = { ms: 1000 };
    const token = await makeTokens(now).issue("u1", "epic", 7, "weekly_bosses");

    const afterRestart = makeTokens(now);

    expect(await afterRestart.peek(token, "u1")).toEqual({
      difficulty: "epic",
      roundCount: 7,
      variant: "weekly_bosses",
      issuedAt: 1000
    });
    expect(await afterRestart.consume(token, "u1")).not.toBeNull();
    expect(await afterRestart.consume(token, "u1")).toBeNull();
  });

  it("pays out a token only once when two requests race", async () => {
    const now = { ms: 1000 };
    const tokens = makeTokens(now);
    const token = await tokens.issue("u1", "hard", 5);

    const results = await Promise.all([tokens.consume(token, "u1"), tokens.consume(token, "u1")]);

    expect(results.filter((result) => result !== null)).toHaveLength(1);
  });

  it("evicts the oldest token when a user exceeds maxPerUser", async () => {
    const now = { ms: 1000 };
    const tokens = makeTokens(now, { maxPerUser: 2 });
    const t1 = await tokens.issue("u1", "medium", 7);
    now.ms += 1;
    const t2 = await tokens.issue("u1", "hard", 5);
    now.ms += 1;
    const t3 = await tokens.issue("u1", "epic", 3); // exceeds 2 → t1 evicted
    expect(await tokens.consume(t1, "u1")).toBeNull();
    expect(await tokens.consume(t2, "u1")).toEqual({ difficulty: "hard", roundCount: 5, issuedAt: 1001 });
    expect(await tokens.consume(t3, "u1")).toEqual({ difficulty: "epic", roundCount: 3, issuedAt: 1002 });
  });
});
