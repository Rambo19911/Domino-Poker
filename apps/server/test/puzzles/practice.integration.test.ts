import type { AddressInfo } from "node:net";

import type { Puzzle } from "@domino-poker/analyst/puzzleShape";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { PuzzleService } from "../../src/puzzles/PuzzleService.js";
import { createPuzzleHandler } from "../../src/puzzles/puzzleRoutes.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { PuzzleStore } from "../../src/storage/PuzzleStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { expectNoAccountIds } from "../noAccountIds.js";
import { BEST, somePuzzle } from "./somePuzzle.js";

/** Practice as a page has it: over HTTP, from the store of either database. */

const NOON = Date.UTC(2027, 0, 30, 12);
const DAY_MS = 86_400_000;
const DAY = "20270130";
/** What only an answer may tell. */
const SOLUTION = ["options", "best", "reasons", "points", "ahead", "choice"];
const asked = (n: number) => ({ id: somePuzzle(n).id, decision: somePuzzle(n).decision, answer: null });
const told = (n: number, choice: number) => {
  const { options, best, reasons } = somePuzzle(n);
  return { ...asked(n), answer: { choice, options, best, reasons } };
};
const range = (from: number, count: number): number[] => Array.from({ length: count }, (_, n) => from + n);

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, drop: () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("practice");
  const storage = await PostgresStorage.open(schema.url);
  const drop = async () => {
    await storage.close();
    await schema.drop();
  };
  return { storage, drop };
};

/** SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("practice on $name", ({ open, available }) => {
  describe.runIf(available)("over HTTP", () => {
    let now: number;
    let isOn: boolean;
    let puzzles: PuzzleStore;
    let drop: () => Promise<void>;
    let server: ReturnType<typeof createHealthHttpServer>;
    let ann: { readonly id: string; readonly token: string };

    beforeEach(async () => {
      [now, isOn] = [NOON, true];
      const clock = () => now;
      const opened = await open();
      drop = opened.drop;
      puzzles = new PuzzleStore(opened.storage);
      const auth = new AuthService({ store: opened.storage, clock });
      server = createHealthHttpServer({
        apiHandlers: [createPuzzleHandler({ auth, service: new PuzzleService({ store: puzzles, clock, onTitle: () => undefined }), isOn: () => isOn, webOrigins: [], clock, dev: false })]
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const made = await auth.register({ username: "Ann", password: "secret123", email: "ann@x.co" });
      if (!made.ok) throw new Error(made.error);
      ann = { id: made.user.id, token: made.token };
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      await new Promise((resolve) => server.close(resolve));
      await drop();
    });

    const add = (ids: readonly number[], practice: boolean) => puzzles.add(ids.map((n) => ({ puzzle: somePuzzle(n), practice })), 1, 1);
    async function ask(path: string, body?: unknown, token: string | null = ann.token) {
      const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/daily/puzzles${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: token === null ? {} : { authorization: `Bearer ${token}` },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      });
      const text = await response.text();
      return { status: response.status, text, body: JSON.parse(text) as unknown };
    }
    const next = (after?: string) => ask(`/practice${after === undefined ? "" : `?after=${after}`}`);
    const answer = (n: number, choice = BEST) => ask("/practice", { id: somePuzzle(n).id, choice });
    const refused = (status: number, error: string) => expect.objectContaining({ status, body: { error } });
    /** So many in a row, each asked for after the one before, by their numbers. */
    async function inARow(count: number): Promise<number[]> {
      const ids: string[] = [];
      while (ids.length < count) {
        const { status, body } = await next(ids.at(-1));
        expect(status).toBe(200);
        ids.push((body as Puzzle).id);
      }
      return ids.map((id) => Number.parseInt(id, 16));
    }

    it("a hundred in a row come without a double, on the first day too, and then it begins anew", async () => {
      await add(range(1, 9), false);
      await add(range(100, 110), true);
      const row = await inARow(111);
      expect(new Set(row.slice(0, 100)).size).toBe(100);
      expect(row).toEqual([...range(100, 110), 100]);
    });

    it("a puzzle that was not shown yet, and one of today, is neither given nor answered", async () => {
      await add(range(1, 9), false);
      await add([20], true);
      expect(await inARow(3)).toEqual([20, 20, 20]);
      for (const n of range(1, 9)) expect(await answer(n), String(n)).toEqual(refused(409, "no_puzzle"));
      // The next day those of the first are open, and no others.
      now += DAY_MS;
      expect(await inARow(5)).toEqual([1, 2, 3, 20, 1]);
      expect(await answer(3)).toMatchObject({ status: 200, body: told(3, BEST) });
      for (const n of range(4, 6)) expect(await answer(n), String(n)).toEqual(refused(409, "no_puzzle"));
    });

    it("tells the solution to who has chosen, each time anew, and to nobody before", async () => {
      await add([20, 21], true);
      const question = await next();
      expect(question).toMatchObject({ status: 200, body: asked(20) });
      for (const key of SOLUTION) expect(question.text, key).not.toContain(`"${key}"`);
      const wrong = await answer(20, 0);
      expect(wrong.body).toEqual(told(20, 0));
      expect((await answer(20, 2)).body).toEqual(told(20, 2));
      expect((await next(somePuzzle(20).id)).body).toEqual(asked(21));
      expect((await next()).body, "nothing is kept of it").toEqual(asked(20));
      expectNoAccountIds([question, wrong].map(({ text }) => ({ what: "an answer to Ann", text })), [ann.id]);
    });

    it("counts nowhere and pays nothing", async () => {
      await add(range(1, 6), false);
      await add([20], true);
      const ofTheDay = (nth: number) => ask("/answer", { day: DAY, nth, choice: BEST });
      for (let n = 0; n < 3; n += 1) expect((await answer(20)).status).toBe(200);
      expect((await ask("")).body).toMatchObject({ totals: { answered: 0, right: 0, bestRun: 0 } });
      for (const nth of [1, 2]) expect((await ofTheDay(nth)).body).toMatchObject({ coins: 0, balance: 0 });
      await answer(20);
      expect((await ofTheDay(3)).body).toMatchObject({ coins: 1_000, balance: 1_000, day: { totals: { answered: 3, right: 3, bestRun: 1 } } });
    });

    it("refuses what is no question and no answer", async () => {
      expect(await next(), "an empty stock").toEqual(refused(409, "no_puzzle"));
      await add([20], true);
      expect(await answer(20, 3)).toEqual(refused(409, "no_move"));
      const good = { id: somePuzzle(20).id, choice: 0 };
      for (const body of [{ ...good, id: "20" }, { ...good, id: `${good.id}0` }, { ...good, choice: -1 }, { ...good, choice: 0.5 }, { ...good, right: true }, { choice: 0 }, "x"]) {
        expect(await ask("/practice", body), JSON.stringify(body)).toEqual(refused(400, "invalid_input"));
      }
      for (const after of ["", "20", "'; --"]) expect(await next(after), after).toEqual(refused(400, "invalid_input"));
      expect((await next("f".repeat(16))).body, "one that is gone").toEqual(asked(20));
    });

    it("is for accounts alone, goes with the switch, and shares the limit of the day's puzzles", async () => {
      await add([20], true);
      for (const body of [undefined, { id: somePuzzle(20).id, choice: 0 }]) expect(await ask("/practice", body, null)).toEqual(refused(401, "unauthorized"));
      isOn = false;
      expect([await next(), await answer(20)]).toEqual([refused(503, "switched_off"), refused(503, "switched_off")]);
      isOn = true;
      vi.spyOn(puzzles, "nextToPractise").mockResolvedValue(somePuzzle(20));
      for (let n = 0; n < 1_200; n += 1) if ((await next()).status !== 200) throw new Error(`refused after ${n}`);
      expect([await next(), await answer(20), await ask("")]).toEqual(Array(3).fill(refused(429, "rate_limited")));
    });
  });
});
