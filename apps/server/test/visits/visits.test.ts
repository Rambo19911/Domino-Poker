import type { AddressInfo } from "node:net";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AdminAnalyticsService } from "../../src/admin/AdminAnalyticsService.js";
import { createVisitHandler } from "../../src/http/visitRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { querySqlite } from "../storage/querySqlite.js";

/**
 * From a browser's report to the numbers the admin reads: the route, the table and the
 * service together. SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 26, 12);
const ORIGIN = "http://localhost:3000";
const PHONE = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36";
const COMPUTER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36";
const COUNTRIES: Readonly<Record<string, string>> = { "1.1.1.1": "LV", "2.2.2.2": "DE" };

const ROWS = "SELECT * FROM visit_counts";

type Storage = SqliteStorage | PostgresStorage;
interface Opened {
  readonly storage: Storage;
  readonly rows: () => Promise<readonly Record<string, unknown>[]>;
  readonly teardown: () => Promise<void>;
}

const openSqlite = async (): Promise<Opened> => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, rows: async () => querySqlite(storage, ROWS) as Record<string, unknown>[], teardown: () => storage.close() };
};

const openPostgres = async (): Promise<Opened> => {
  const schema = await createTestSchema("visits");
  const storage = await PostgresStorage.open(schema.url);
  return {
    storage,
    rows: async () => (await schema.sql.query<Record<string, unknown>>(ROWS)).rows,
    teardown: async () => {
      await storage.close();
      await schema.drop();
    }
  };
};

describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("visits on $name", ({ open, available }) => {
  describe.runIf(available)("reported by browsers", () => {
    let opened: Opened;
    let server: ReturnType<typeof createHealthHttpServer>;
    let url: string;
    let now: number;
    let service: AdminAnalyticsService;

    beforeEach(async () => {
      now = NOW;
      opened = await open();
      const countries = { resolve: (ip: string | undefined) => COUNTRIES[ip ?? ""] ?? "Unknown" };
      service = new AdminAnalyticsService(opened.storage, () => now, countries);
      server = createHealthHttpServer({
        apiHandlers: [createVisitHandler({ store: opened.storage, countries, webOrigins: [ORIGIN], clock: () => now, dev: false, trustProxy: true })]
      });
      await new Promise<void>((resolve) => server.listen(0, resolve));
      url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/stats/visit`;
    });

    afterEach(async () => {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
      await opened.teardown();
    });

    const from = { source: "google", landing: "classicRules" };
    async function tell(body: unknown, { ip = "1.1.1.1", agent = PHONE, language = "lv-LV,lv;q=0.9" } = {}): Promise<number> {
      const answer = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": ip, "user-agent": agent, "accept-language": language },
        body: JSON.stringify(body)
      });
      return answer.status;
    }

    it("adds up a visit from its first page to the end of its games", async () => {
      expect(await tell({ step: "visit", ...from })).toBe(204);
      await tell({ step: "open", ...from });
      await tell({ step: "start", ...from, game: "classic", first: true });
      await tell({ step: "finish", ...from, game: "classic", first: true });
      await tell({ step: "start", ...from, game: "poker", first: false });
      await tell({ step: "visit", source: "direct", landing: "game" }, { ip: "2.2.2.2", agent: COMPUTER, language: "de" });

      const seen = await service.visits(7);
      expect(seen.total).toEqual({ visits: 2, opened: 1, started: 1, finished: 1 });
      expect(seen.by.country).toEqual([
        { key: "DE", visits: 1, opened: 0, started: 0, finished: 0 },
        { key: "LV", visits: 1, opened: 1, started: 1, finished: 1 }
      ]);
      expect(seen.by.source.map(({ key, visits }) => [key, visits])).toEqual([["direct", 1], ["google", 1]]);
      expect(seen.by.landing.map(({ key }) => key)).toEqual(["classicRules", "game"]);
      expect(seen.by.platform.map(({ key }) => key)).toEqual(["desktop", "mobile"]);
      expect(seen.by.language.map(({ key }) => key)).toEqual(["de", "lv"]);
      expect(seen.games).toEqual([
        { key: "classic", started: 1, finished: 1 },
        { key: "poker", started: 1, finished: 0 }
      ]);
    });

    it("counts who came by a friend's link apart from the others, and takes no code", async () => {
      expect(await tell({ step: "visit", source: "friend", landing: "game" })).toBe(204);
      expect(await tell({ step: "visit", source: "friend", landing: "game", code: "QRSTUV" })).toBe(400);
      await tell({ step: "visit", source: "direct", landing: "game" });
      expect((await service.visits(7)).by.source.map(({ key, visits }) => [key, visits])).toEqual([["direct", 1], ["friend", 1]]);
    });

    it("shows every day of the window, the newest first, and nothing from before it", async () => {
      now = NOW - 7 * DAY_MS;
      await tell({ step: "visit", ...from });
      now = NOW - 6 * DAY_MS;
      await tell({ step: "visit", ...from });
      await tell({ step: "start", ...from, game: "poker", first: true });
      now = NOW;
      await tell({ step: "visit", ...from });
      await tell({ step: "visit", ...from });

      const week = await service.visits(7);
      expect(week.by.day.map(({ key, visits }) => [key, visits])).toEqual([
        ["2026-12-26", 2],
        ["2026-12-25", 0],
        ["2026-12-24", 0],
        ["2026-12-23", 0],
        ["2026-12-22", 0],
        ["2026-12-21", 0],
        ["2026-12-20", 1]
      ]);
      expect(week.total.visits).toBe(3);
      expect(week.games).toEqual([{ key: "poker", started: 1, finished: 0 }]);
      expect((await service.visits(30)).total.visits).toBe(4);
    });

    it("leaves one country out of every number, when asked", async () => {
      await tell({ step: "visit", ...from });
      await tell({ step: "start", ...from, game: "poker", first: true });
      await tell({ step: "visit", ...from }, { ip: "2.2.2.2" });

      const seen = await service.visits(7, "LV");
      expect(seen.total).toEqual({ visits: 1, opened: 0, started: 0, finished: 0 });
      expect(seen.by.country.map(({ key }) => key)).toEqual(["DE"]);
      expect(seen.games).toEqual([]);
    });

    it("keeps numbers only: no address, no browser, no row of one person", async () => {
      await tell({ step: "visit", ...from });
      await tell({ step: "visit", ...from });

      const rows = await opened.rows();
      expect(rows).toHaveLength(1);
      expect(Object.keys(rows[0]!).sort()).toEqual(["country", "day", "first", "game", "landing", "language", "platform", "source", "step", "total"]);
      expect(Number(rows[0]!.total)).toBe(2);
      expect(JSON.stringify(rows)).not.toMatch(/1\.1\.1\.1|Mozilla|Android/u);
    });

    it("counts no robot", async () => {
      for (const agent of ["Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "Mozilla/5.0 HeadlessChrome/140.0.0.0", "curl/8.9.1"]) {
        expect(await tell({ step: "visit", ...from }, { agent })).toBe(204);
      }
      expect(await opened.rows()).toEqual([]);
      // A phone's make, not a robot's name.
      await tell({ step: "visit", ...from }, { agent: PHONE.replace("Pixel 8", "CUBOT X70") });
      expect(await opened.rows()).toHaveLength(1);
    });

    it("takes Norwegian as its browsers name it, and a language the game does not have as another", async () => {
      await tell({ step: "visit", ...from }, { language: "nb-NO,nb;q=0.9,en;q=0.8" });
      await tell({ step: "visit", ...from }, { language: "id-ID,id;q=0.9" });
      expect((await service.visits(7)).by.language.map(({ key }) => key)).toEqual(["no", "other"]);
    });

    it("refuses what it does not know, and keeps none of it", async () => {
      const wrong: readonly unknown[] = [
        {},
        { step: "visit" },
        { step: "visit", source: "spam.example", landing: "game" },
        { step: "visit", ...from, landing: "/en/../secret" },
        { step: "visit", ...from, email: "a@b.c" },
        { step: "start", ...from, first: true },
        { step: "start", ...from, game: "chess", first: true }
      ];
      for (const body of wrong) expect(await tell(body)).toBe(400);
      expect((await fetch(url)).status).toBe(405);
      await expect(tell({ step: "visit", ...from, more: "x".repeat(600) }), "the server cuts the connection").rejects.toThrow();
      expect(await opened.rows()).toEqual([]);
    });

    it("lets a browser ask first whether the game's own page may report, as it does between two ports", async () => {
      const answer = await fetch(url, { method: "OPTIONS", headers: { origin: ORIGIN, "access-control-request-method": "POST" } });
      expect(answer.status).toBe(204);
      expect(answer.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    });

    it("stops counting an address that reports too much, and only that one", async () => {
      const answers = [];
      for (let i = 0; i < 121; i += 1) answers.push(await tell({ step: "visit", ...from }));
      expect(answers.filter((status) => status === 204)).toHaveLength(120);
      expect(answers.at(-1)).toBe(429);
      expect(await tell({ step: "visit", ...from }, { ip: "2.2.2.2" })).toBe(204);
    });
  });
});
