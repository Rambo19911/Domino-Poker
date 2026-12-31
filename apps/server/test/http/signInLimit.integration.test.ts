import type { AddressInfo } from "node:net";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService, type BanInfo } from "../../src/auth/AuthService.js";
import { createAuthHandler, type LoginAttemptInfo } from "../../src/http/authRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";

/**
 * Five wrong passwords in 15 minutes for a name from one address, also when they are sent at the same
 * moment: over HTTP, on SQLite always and on PostgreSQL when `TEST_POSTGRES_DATABASE_URL` is set.
 */

type Storage = SqliteStorage | PostgresStorage;
interface Backend {
  readonly storage: Storage;
  teardown(): Promise<void>;
}

async function sqliteBackend(): Promise<Backend> {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, teardown: async () => storage.close() };
}

async function postgresBackend(): Promise<Backend> {
  const schema = await createTestSchema("sign_in_limit");
  const storage = await PostgresStorage.open(schema.url);
  return {
    storage,
    teardown: async () => {
      await storage.close();
      await schema.drop();
    }
  };
}

const backends: Array<[string, () => Promise<Backend>]> = [["SQLite", sqliteBackend]];
if (postgresUrl) backends.push(["PostgreSQL", postgresBackend]);

const RIGHT = "secret123";
const HOME = "198.51.100.4";
const MINUTE_MS = 60_000;

describe.each(backends)("wrong passwords sent at the same moment (%s)", (_label, makeBackend) => {
  let backend: Backend;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;
  let now: number;
  let ban: BanInfo | undefined;
  /** What the server wrote down: one for every password that was really checked. */
  let checked: LoginAttemptInfo[];

  beforeEach(async () => {
    backend = await makeBackend();
    now = Date.now();
    ban = undefined;
    checked = [];
    const auth = new AuthService({ store: backend.storage, clock: () => now, banChecker: async () => ban });
    await auth.register({ username: "Alice", password: RIGHT, email: "alice@x.co" });
    server = createHealthHttpServer({
      apiHandlers: [
        createAuthHandler({
          auth,
          webOrigins: [],
          clock: () => now,
          dev: true,
          trustProxy: true,
          onLoginAttempt: (attempt) => checked.push(attempt)
        })
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await backend.teardown();
  });

  async function signIn(password: string, { ip = HOME, username = "Alice" } = {}): Promise<number> {
    const response = await fetch(`${base}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ username, password })
    });
    await response.arrayBuffer();
    return response.status;
  }

  /** The answers to all of them at once, counted: which guess comes first is not ours to say. */
  async function atOnce(passwords: readonly string[], who?: { ip?: string; username?: string }): Promise<Record<number, number>> {
    const answers: Record<number, number> = {};
    for (const status of await Promise.all(passwords.map((password) => signIn(password, who)))) {
      answers[status] = (answers[status] ?? 0) + 1;
    }
    return answers;
  }

  const wrong = (count: number): string[] => Array.from({ length: count }, (_, index) => `wrong-${index}`);

  it("no more than five are checked, in every 15 minutes", async () => {
    expect(await atOnce(wrong(20))).toEqual({ 401: 5, 429: 15 });
    expect(checked).toHaveLength(5);
    expect(await signIn(RIGHT, { ip: "203.0.113.9" })).toBe(200);

    now += 15 * MINUTE_MS;
    expect(await atOnce(wrong(20))).toEqual({ 401: 5, 429: 15 });
  });

  it("a name that nobody has is answered the same", async () => {
    expect(await atOnce(wrong(20), { username: "Nobody" })).toEqual({ 401: 5, 429: 15 });
  });

  it("a name in other letters is the same name", async () => {
    const names = ["Alice", "ALICE", " alice "];
    const statuses = await Promise.all(wrong(18).map((password, index) => signIn(password, { username: names[index % 3] ?? "" })));
    expect(statuses.filter((status) => status === 401)).toHaveLength(5);
  });

  it("the right password sent twice at once gets in both times, also after four wrong ones", async () => {
    expect(await atOnce(wrong(4))).toEqual({ 401: 4 });
    expect(await atOnce([RIGHT, RIGHT])).toEqual({ 200: 2 });
    // And the wrong ones are forgotten.
    expect(await atOnce(wrong(6))).toEqual({ 401: 5, 429: 1 });
  });

  it("the right password is never counted, however often it is sent at once", async () => {
    expect(await atOnce(Array<string>(12).fill(RIGHT))).toEqual({ 200: 12 });
  });

  it("a check that fails for another reason is not counted, and holds up nobody", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const away = vi.spyOn(backend.storage, "getUserByUsernameNorm").mockRejectedValue(new Error("the database is away"));
    expect(await atOnce(wrong(6))).toEqual({ 500: 6 });
    away.mockRestore();
    expect(await atOnce(wrong(6))).toEqual({ 401: 5, 429: 1 });
  });

  it("the right password of a banned account forgets the wrong ones", async () => {
    expect(await atOnce(wrong(4))).toEqual({ 401: 4 });
    ban = { reason: "test", durationLabel: "1d" };
    expect(await atOnce([RIGHT, RIGHT])).toEqual({ 403: 2 });
    expect(await atOnce(wrong(6))).toEqual({ 401: 5, 429: 1 });
  });

  it("another address does not wait for a check that hangs", async () => {
    const find = backend.storage.getUserByUsernameNorm.bind(backend.storage);
    let asked = (): void => undefined;
    let answer = (): void => undefined;
    const isAsked = new Promise<void>((resolve) => (asked = resolve));
    const mayAnswer = new Promise<void>((resolve) => (answer = resolve));
    vi.spyOn(backend.storage, "getUserByUsernameNorm").mockImplementationOnce(async (name) => {
      asked();
      await mayAnswer;
      return find(name);
    });
    const hanging = signIn(RIGHT);
    await isAsked;
    expect(await signIn(RIGHT, { ip: "203.0.113.9" })).toBe(200);
    answer();
    expect(await hanging).toBe(200);
  });
});
