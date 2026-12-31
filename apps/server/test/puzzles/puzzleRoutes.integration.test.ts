import type { AddressInfo } from "node:net";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { PuzzleService } from "../../src/puzzles/PuzzleService.js";
import { createPuzzleHandler } from "../../src/puzzles/puzzleRoutes.js";
import { PuzzleStore } from "../../src/storage/PuzzleStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { expectNoAccountIds } from "../noAccountIds.js";
import { BEST, somePuzzle } from "./somePuzzle.js";

const NOON = Date.UTC(2027, 0, 30, 12);
const MIDNIGHT = Date.UTC(2027, 0, 31);
const DAY = "20270130";
const ORIGIN = "http://localhost:3000";
/** What only an answer may tell. */
const SOLUTION = ["options", "best", "reasons", "points", "ahead", "choice", "engine"];

describe("the puzzles of the day over HTTP", () => {
  let now: number;
  let isOn: boolean;
  let storage: SqliteStorage;
  let puzzles: PuzzleStore;
  let auth: AuthService;
  let server: ReturnType<typeof createHealthHttpServer>;
  /** The paths the handler left to the ones after it. */
  let passedOn: (string | undefined)[];
  let ann: { readonly id: string; readonly token: string };

  beforeEach(async () => {
    [now, isOn, passedOn] = [NOON, true, []];
    const clock = () => now;
    storage = new SqliteStorage({ filename: ":memory:" });
    puzzles = new PuzzleStore(storage);
    auth = new AuthService({ store: storage, clock });
    server = createHealthHttpServer({
      apiHandlers: [
        createPuzzleHandler({ auth, service: new PuzzleService({ store: puzzles, clock, onTitle: () => undefined }), isOn: () => isOn, webOrigins: [ORIGIN], clock, dev: false }),
        async (request) => (passedOn.push(request.url), false)
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    ann = await register("Ann");
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise((resolve) => server.close(resolve));
    await storage.close();
  });

  async function register(username: string) {
    const made = await auth.register({ username, password: "secret123", email: `${username.toLowerCase()}@x.co` });
    if (!made.ok) throw new Error(made.error);
    return { id: made.user.id, token: made.token };
  }
  const fill = (count = 6) => puzzles.add(Array.from({ length: count }, (_, n) => ({ puzzle: somePuzzle(n + 1), practice: false })), 1, 1);

  async function ask(method: string, path = "", { token = ann.token as string | null, body = undefined as unknown } = {}) {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/daily/puzzles${path}`, {
      method,
      headers: { origin: ORIGIN, ...(token === null ? {} : { authorization: `Bearer ${token}` }) },
      ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) })
    });
    const text = await response.text();
    return { status: response.status, text, body: (text === "" ? null : JSON.parse(text)) as unknown };
  }
  const look = async () => {
    const { status, body, text } = await ask("GET");
    expect(status).toBe(200);
    return { day: body as { readonly puzzles: readonly { readonly answer: unknown }[] }, text };
  };
  const answer = (nth: number, choice = BEST, day = DAY) => ask("POST", "/answer", { body: { day, nth, choice } });
  const refused = (status: number, error: string) => expect.objectContaining({ status, body: { error } });
  const asked = (n: number) => ({ id: somePuzzle(n).id, decision: somePuzzle(n).decision, answer: null });
  /** `right`: how many of those who have answered it found the best move. */
  const told = (n: number, choice: number, found = { answered: 1, right: choice === BEST ? 1 : 0 }) => {
    const { options, best, reasons } = somePuzzle(n);
    return { ...asked(n), answer: { choice, options, best, reasons, found } };
  };
  const NOTHING = { answered: 0, right: 0, bestRun: 0 };

  it("a puzzle that is not answered tells nothing of its solution, and one that is tells all of its own", async () => {
    await fill();
    const before = await look();
    expect(before.day).toEqual({ day: DAY, serverNow: NOON, endsAt: MIDNIGHT, puzzles: [asked(1), asked(2), asked(3)], totals: NOTHING });
    for (const key of SOLUTION) expect(before.text, key).not.toContain(`"${key}"`);

    const first = await answer(2, 0);
    expect(first).toMatchObject({ status: 200, body: { day: { puzzles: [asked(1), told(2, 0), asked(3)] }, coins: 0, balance: 0 } });
    const after = await look();
    for (const [n, puzzle] of after.day.puzzles.entries()) {
      for (const key of SOLUTION.slice(0, 6)) expect(JSON.stringify(puzzle).includes(`"${key}"`), `${key} in ${n + 1}`).toBe(n === 1);
    }
    expectNoAccountIds([before, first, after].map(({ text }) => ({ what: "an answer to Ann", text })), [ann.id]);
  });

  it("the third answer pays 1,000 coins, right or wrong, and sent again it pays none", async () => {
    await fill();
    await look();
    await answer(1, 0);
    await answer(3, 0);
    const day = { day: DAY, serverNow: NOON, endsAt: MIDNIGHT, puzzles: [told(1, 0), told(2, 2), told(3, 0)], totals: { answered: 3, right: 0, bestRun: 0 } };
    expect(await answer(2, 2)).toMatchObject({ status: 200, body: { day, coins: 1_000, balance: 1_000 } });
    now = MIDNIGHT + 1;
    // The answer was lost, and is asked for again after midnight.
    expect(await answer(2, 1)).toMatchObject({ status: 200, body: { day: { ...day, serverNow: now }, coins: 0, balance: 1_000 } });
    expect((await look()).day.puzzles).toEqual([asked(4), asked(5), asked(6)]);
  });

  it("counts what the account has got right, and says of each puzzle it has answered how many found the best move", async () => {
    await fill();
    const bob = await register("Bob");
    const byBob = (nth: number, choice: number) => ask("POST", "/answer", { token: bob.token, body: { day: DAY, nth, choice } });
    await look();
    await byBob(1, BEST);
    await byBob(2, BEST);
    await answer(1, BEST);
    await answer(2, 0);
    // Of the third, which Ann has not answered, nothing is told.
    const day = { puzzles: [told(1, BEST, { answered: 2, right: 2 }), told(2, 0, { answered: 2, right: 1 }), asked(3)], totals: { answered: 2, right: 1, bestRun: 0 } };
    expect((await look()).day).toMatchObject(day);
    expect(await byBob(3, BEST)).toMatchObject({ body: { day: { totals: { answered: 3, right: 3, bestRun: 1 } } } });
    expect((await look()).day).toMatchObject(day);
  });

  it("without puzzles the day is empty, and nothing can be answered", async () => {
    expect((await look()).day.puzzles).toEqual([]);
    expect(await answer(1)).toEqual(refused(409, "no_puzzle"));
  });

  it("refuses what is no answer to one of today's three", async () => {
    await fill();
    await look();
    expect([await answer(1, 3), await answer(1, 0, "20270129")]).toEqual([refused(409, "no_move"), refused(409, "day_over")]);
    const good = { day: DAY, nth: 1, choice: 0 };
    for (const body of [{ ...good, nth: 0 }, { ...good, nth: 4 }, { ...good, choice: -1 }, { ...good, choice: 0.5 }, { ...good, day: "2027-01-30" }, { ...good, right: true }, "{", undefined]) {
      expect(await ask("POST", "/answer", { body }), JSON.stringify(body)).toEqual(refused(400, "invalid_input"));
    }
    expect((await look()).day.puzzles).toEqual([asked(1), asked(2), asked(3)]);
  });

  it("is for accounts alone, and for nobody while it is switched off", async () => {
    await fill();
    for (const token of [null, "wrong"]) {
      expect(await ask("GET", "", { token })).toEqual(refused(401, "unauthorized"));
      expect(await ask("POST", "/answer", { token, body: { day: DAY, nth: 1, choice: 0 } })).toEqual(refused(401, "unauthorized"));
    }
    isOn = false;
    expect([await ask("GET"), await answer(1)]).toEqual([refused(503, "switched_off"), refused(503, "switched_off")]);
    isOn = true;
    expect((await look()).day.puzzles).toHaveLength(3);
  });

  it("takes only its own paths and methods, and leaves the daily tasks theirs", async () => {
    expect([await ask("POST"), await ask("GET", "/answer"), await ask("GET", "/tomorrow")]).toEqual(Array(3).fill(refused(404, "not_found")));
    expect((await ask("OPTIONS")).status).toBe(204);
    await ask("GET", "que");
    expect(passedOn).toEqual(["/daily/puzzlesque"]);
  });

  it("an account asks 1,200 times an hour, and no more", async () => {
    await fill();
    for (let n = 0; n < 1_200; n += 1) if (!(await ask("GET")).text.startsWith("{\"day\"")) throw new Error(`refused after ${n}`);
    expect(await ask("GET")).toEqual(refused(429, "rate_limited"));
    const bob = await register("Bob");
    expect((await ask("GET", "", { token: bob.token })).status).toBe(200);
    now += 60 * 60_000;
    expect((await ask("GET")).status).toBe(200);
  });

  it("an error of the database is no more than its kind, to the page and in the log", async () => {
    await fill();
    vi.spyOn(puzzles, "day").mockRejectedValue(new Error(`broken: ${JSON.stringify(somePuzzle(1))}`));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await ask("GET")).toEqual(refused(500, "internal_error"));
    expect(log.mock.calls.flat().join()).toMatch(/^\[puzzles\] route failed: [\w ]+$/u);
  });
});
