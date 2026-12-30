import type { AddressInfo } from "node:net";

import { isStorableText } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { createAuthHandler } from "../../src/http/authRoutes.js";
import { createSpRewardHandler } from "../../src/http/spRewardRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { SpRewardTokens } from "../../src/sp/SpRewardTokens.js";
import { PlayerStatsService } from "../../src/stats/PlayerStatsService.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";

/** Texts from outside with a sign that PostgreSQL can not hold: each is answered as any other wrong text, on both databases. */

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, drop: () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("unstorable");
  const storage = await PostgresStorage.open(schema.url);
  const drop = async () => {
    await storage.close();
    await schema.drop();
  };
  return { storage, drop };
};

/** U+0000 by itself, and half of a surrogate pair, either one. */
const ODD_SIGNS = ["\0", "\ud83d", "\ude00"];

describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("texts that $name can not keep", ({ open, available }) => {
  describe.runIf(available)("are answered as any other wrong text", () => {
    let storage: SqliteStorage | PostgresStorage;
    let drop: () => Promise<void> | void;
    let server: ReturnType<typeof createHealthHttpServer>;
    let base: string;
    /** What became of writing each sign-in down. */
    let written: Promise<void>[];

    beforeEach(async () => {
      ({ storage, drop } = await open());
      const clock = () => Date.now();
      const nothingSent = async () => undefined;
      const emailSender = { sendPasswordReset: nothingSent, sendContactMessage: nothingSent, sendAdminLoginCode: nothingSent, sendBanNotice: nothingSent };
      const auth = new AuthService({ store: storage, clock, emailSender });
      const wallet = new WalletService({ coins: storage, clock });
      const tokens = new SpRewardTokens({ store: storage, clock, ttlMs: 60_000, maxPerUser: 3, createId: () => "game-1" });
      written = [];
      server = createHealthHttpServer({
        apiHandlers: [
          createSpRewardHandler({ auth, wallet, tokens, stats: new PlayerStatsService({ store: storage }), webOrigins: [], clock, dev: true }),
          createAuthHandler({
            auth,
            wallet,
            webOrigins: [],
            clock,
            dev: true,
            trustProxy: false,
            onLoginAttempt: (attempt) => written.push(storage.appendLoginAttempt({ ...attempt, id: `attempt-${written.length}`, createdAt: clock() }))
          })
        ]
      });
      await new Promise<void>((resolve) => server.listen(0, resolve));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterEach(async () => {
      await new Promise((resolve) => server.close(resolve));
      await drop();
    });

    async function post(path: string, body: unknown, token?: string): Promise<{ status: number; body: unknown }> {
      const response = await fetch(`${base}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body)
      });
      return { status: response.status, body: await response.json() };
    }

    async function account(): Promise<string> {
      const { body } = await post("/auth/register", { username: "Anna", password: "secret123", email: "anna@example.test" });
      return (body as { token: string }).token;
    }

    it("a name at the sign-in is nobody's, and the attempt is written down", async () => {
      await account();
      for (const sign of ODD_SIGNS) {
        expect(await post("/auth/login", { username: `An${sign}na`, password: "secret123" })).toEqual({ status: 401, body: { error: "invalid_credentials" } });
      }
      expect((await post("/auth/login", { username: "Anna", password: "secret123" })).status).toBe(200);
      expect(written).toHaveLength(5);
      await Promise.all(written);
    });

    it("an e-mail is no e-mail, at the sign-up and for a forgotten password", async () => {
      await account();
      for (const sign of ODD_SIGNS) {
        const email = `an${sign}na@example.test`;
        const refused = { status: 400, body: { error: "invalid_input" } };
        expect(await post("/auth/register", { username: "Newcomer", password: "secret123", email })).toEqual(refused);
        expect(await post("/auth/forgot-password", { email })).toEqual(refused);
      }
      const sent = { status: 200, body: { ok: true } };
      expect(await post("/auth/forgot-password", { email: "anna@example.test" })).toEqual(sent);
      expect(await post("/auth/forgot-password", { email: "nobody@example.test" })).toEqual(sent);
    });

    it("an avatar's address has no picture, in any size", async () => {
      for (const size of ["", "?s=48", "?s=96"]) {
        expect((await fetch(`${base}/auth/avatar/a%00b${size}`)).status).toBe(404);
      }
    });

    it("a game's token is no token, and the player's own still pays", async () => {
      const token = await account();
      const counters = { bidMet: 7, bidExceeded: 0, bidMissed: 0 };
      await post("/sp/start", { difficulty: "medium", rounds: 7 }, token);
      for (const sign of ODD_SIGNS) {
        const refused = { status: 409, body: { error: "invalid_token" } };
        expect(await post("/sp/reward", { gameToken: `game-1${sign}`, placement: 1 }, token)).toEqual(refused);
        expect(await post("/sp/complete", { gameToken: `game-1${sign}`, placement: 1, ...counters }, token)).toEqual(refused);
      }
      expect(await post("/sp/complete", { gameToken: "game-1", placement: 1, ...counters }, token)).toMatchObject({ status: 200, body: { recorded: true } });
    });

    it("a line of the lobby's chat is kept as everybody has seen it", async () => {
      const kept: Promise<void>[] = [];
      let id = 0;
      const chat = new LobbyChat({ clock: () => id, createMessageId: () => `m${++id}`, onMessage: (message) => kept.push(storage.appendChatMessage(message)) });
      for (const text of ["plain 🁣", "nul\0line", "cut \ud83d", "\ude00 cut"]) {
        expect(chat.submit("p1", "Anna", text)).toMatchObject({ ok: true });
      }
      await Promise.all(kept);
      expect(chat.history().map(({ text }) => text)).toEqual(["plain 🁣", "nulline", "cut \ufffd", "\ufffd cut"]);
      expect(await storage.loadRecentChatMessages(10)).toEqual(chat.history());
      expect(chat.history().every(({ text }) => isStorableText(text))).toBe(true);
    });
  });
});
