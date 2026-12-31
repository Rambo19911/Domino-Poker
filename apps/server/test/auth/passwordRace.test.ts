import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import type { EmailSender } from "../../src/auth/EmailSender.js";
import { openStorage } from "../../src/storage/index.js";
import type { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import type { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { createTestSchema, describeIfPostgres, postgresUrl, type TestSchema } from "../cup/pgSchema.js";

/** A sign-in and a new password at the same moment: no session made with the old password is there after it. */

const OLD = "known-to-somebody-else-1";
const NEW = "known-to-nobody-else-2";
const EMAIL = "olive@example.test";

type Storage = SqliteStorage | PostgresStorage;

/** An account, and the ways to a new password. */
async function accountOn(storage: Storage) {
  const links: string[] = [];
  const mail = { sendPasswordReset: async (_to: string, url: string) => void links.push(url) } as Partial<EmailSender> as EmailSender;
  const auth = new AuthService({ store: storage, clock: () => 1_000_000, emailSender: mail });
  const registered = await auth.register({ username: "Olive", password: OLD, email: EMAIL });
  if (!registered.ok) throw new Error(registered.error);
  const { id } = registered.user;
  await auth.logout(registered.token);
  return {
    auth,
    id,
    signIn: (password: string) => auth.login({ username: "Olive", password }),
    ownerSets: async (password: string) => {
      await auth.requestPasswordReset(EMAIL, "en");
      expect(await auth.resetPassword(links.at(-1)!.split("#reset=")[1]!, password)).toBe(true);
    },
    adminForces: async () => expect(await auth.adminForcePasswordReset(id, "en")).toBe("sent")
  };
}
type Account = Awaited<ReturnType<typeof accountOn>>;

describe.each([
  { name: "SQLite", available: true, open: async () => ({ url: ":memory:", drop: async (): Promise<void> => undefined }) },
  { name: "PostgreSQL", available: postgresUrl !== undefined && postgresUrl !== "", open: () => createTestSchema("password_race") }
])("a new password while a sign-in is being checked, on $name", ({ available, open }) => {
  describe.runIf(available)("between the check and the session", () => {
    let storage: Storage;
    let drop: () => Promise<void>;
    let olive: Account;

    beforeEach(async () => {
      const database = await open();
      drop = database.drop;
      storage = (await openStorage(database.url)) as Storage;
      olive = await accountOn(storage);
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      await storage.close();
      await drop();
    });

    /** Signs in; `deed` is done once the password has been found right, just before the session is written. */
    const signInWhile = (password: string, deed: () => Promise<unknown>) => {
      const write = storage.createAuthToken.bind(storage);
      vi.spyOn(storage, "createAuthToken").mockImplementationOnce(async (...session) => {
        await deed();
        return write(...session);
      });
      return olive.signIn(password);
    };

    it.each([
      { who: "its owner sets", deed: () => olive.ownerSets(NEW) },
      { who: "the admin forces", deed: () => olive.adminForces() }
    ])("$who a new one: the old one lets nobody in", async ({ deed }) => {
      expect(await signInWhile(OLD, deed)).toEqual({ ok: false, error: "invalid_credentials", userId: olive.id });
    });

    it("the new one lets in at once", async () => {
      await signInWhile(OLD, () => olive.ownerSets(NEW));
      const signedIn = await olive.signIn(NEW);
      expect(signedIn.ok && (await olive.auth.resolveToken(signedIn.token))?.id).toBe(olive.id);
    });

    it("the owner sets the same words again: they are the password still", async () => {
      const signedIn = await signInWhile(OLD, () => olive.ownerSets(OLD));
      expect(signedIn.ok && (await olive.auth.resolveToken(signedIn.token))?.id).toBe(olive.id);
    });

    it("the account is deleted: refused like a name nobody has", async () => {
      expect(await signInWhile(OLD, () => storage.hardDeleteUser(olive.id))).toEqual({ ok: false, error: "invalid_credentials" });
    });
  });
});

describeIfPostgres("a new password and a session written in the same moment, on PostgreSQL", () => {
  /** Of the connections of the storage under test, as the database lists them. */
  const ITS_NAME = `password race ${process.pid}`;
  let schema: TestSchema;
  let storage: PostgresStorage;
  let olive: Account;

  beforeEach(async () => {
    schema = await createTestSchema("password_race");
    const url = new URL(schema.url);
    url.searchParams.set("application_name", ITS_NAME);
    storage = (await openStorage(url.toString())) as PostgresStorage;
    olive = await accountOn(storage);
  });

  afterEach(async () => {
    await storage.close();
    await schema.drop();
  });

  const session = (tokenHash: string) => ({ tokenHash, userId: olive.id, createdAt: 1, lastUsedAt: 1, expiresAt: 9_000_000 });
  const checkedPassword = async () => (await storage.getUserById(olive.id))!.passwordHash;
  const sessions = async () => (await schema.sql.query("SELECT token_hash FROM auth_tokens")).rows;

  /** Somebody else has written this and has not finished; after `deeds` it is taken back. */
  const whileHeld = async (sql: string, values: readonly unknown[], deeds: () => Promise<unknown>): Promise<void> => {
    await schema.sql.query("BEGIN");
    try {
      await schema.sql.query(sql, [...values]);
      await deeds();
    } finally {
      await schema.sql.query("ROLLBACK");
    }
  };

  /** So many statements of the storage wait for another one. */
  const waiting = (count: number) =>
    vi.waitFor(async () => {
      // Within a transaction the list would stay as it was first read.
      await schema.sql.query("SELECT pg_stat_clear_snapshot()");
      const { rows } = await schema.sql.query("SELECT pid FROM pg_stat_activity WHERE application_name = $1 AND cardinality(pg_blocking_pids(pid)) > 0", [ITS_NAME]);
      expect(rows).toHaveLength(count);
    }, 20_000);

  const NEW_PASSWORDS = [
    { who: "its owner", deed: () => olive.ownerSets(NEW) },
    { who: "the admin", deed: () => olive.adminForces() }
  ];

  it.each(NEW_PASSWORDS)("the new one of $who is written but not finished: the session waits for it, and is not made", async ({ deed }) => {
    const password = await checkedPassword();
    await storage.createAuthToken(session("older"), password);
    // The new password takes this session away last, and has to wait here.
    let changed: Promise<unknown> | undefined;
    let written: Promise<boolean> | undefined;
    await whileHeld("SELECT 1 FROM auth_tokens WHERE token_hash = 'older' FOR UPDATE", [], async () => {
      changed = deed();
      await waiting(1);
      written = storage.createAuthToken(session("late"), password);
      await Promise.race([written, waiting(2)]);
    });

    expect(await written).toBe(false);
    await changed;
    expect(await sessions()).toEqual([]);
  });

  it.each(NEW_PASSWORDS)("the session is written but not finished: the new one of $who waits for it, and takes it away", async ({ deed }) => {
    const password = await checkedPassword();
    // Somebody writes the same row and takes it back: until then the session has to wait.
    let changed: Promise<unknown> | undefined;
    let written: Promise<boolean> | undefined;
    await whileHeld("INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at) VALUES ('early', $1, 1, 1, 1)", [olive.id], async () => {
      written = storage.createAuthToken(session("early"), password);
      await waiting(1);
      changed = deed();
      await Promise.race([changed, waiting(2)]);
    });

    expect(await written).toBe(true);
    await changed;
    expect(await sessions()).toEqual([]);
  });
});
