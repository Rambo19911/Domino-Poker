import { moveText, solve } from "@domino-poker/core/pyramid";
import { readPyramidDeal } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PyramidService } from "../../src/pyramid/PyramidService.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import type { ListLooks } from "../../src/store/LoadoutService.js";

const DAY = "20261224";
const START = Date.UTC(2026, 11, 24, 12);
const MIDNIGHT = Date.UTC(2026, 11, 25);
const HOUR = 3_600_000;

describe("PyramidService", () => {
  let now: number;
  let storage: SqliteStorage;
  let asked: (readonly string[])[];
  let pyramid: PyramidService;

  beforeEach(async () => {
    now = START;
    asked = [];
    storage = new SqliteStorage({ filename: ":memory:" });
    // Everyone wears a title that says whose look was asked for.
    const listLooks: ListLooks = async (userIds) => {
      asked.push(userIds);
      return new Map(userIds.map((id) => [id, { title: `title.of.${id}` }]));
    };
    pyramid = new PyramidService({ store: storage, clock: () => now, listLooks });
    await add("ann");
  });

  afterEach(() => storage.close());

  const add = (id: string) =>
    storage.createUser({ id, username: `Name ${id}`, usernameNorm: id, passwordHash: "x", avatar: "custom", createdAt: 1, updatedAt: 77 });

  /** Moves that clear the day with par. */
  async function line(): Promise<string[]> {
    const { deal } = await pyramid.open();
    return solve(readPyramidDeal(deal!), 2)!.line.map(moveText);
  }
  const finish = async (userId: string, moves: readonly string[], undos = 0) => pyramid.finish(userId, { day: DAY, moves: [...moves], undos });

  it("makes a day's deal once, when it is first asked for", async () => {
    expect(await storage.findPyramidDay(DAY)).toBeUndefined();
    const { par } = await pyramid.day();
    const kept = await storage.findPyramidDay(DAY);
    expect(kept).toMatchObject({ day: DAY, par, createdAt: START });
    expect(solve(readPyramidDeal(kept!.deal), 2)?.par).toBe(par);

    now = MIDNIGHT - 1;
    const made = vi.spyOn(storage, "ensurePyramidDay");
    expect((await pyramid.open()).deal).toBe(kept!.deal);
    expect(made).not.toHaveBeenCalled();
    expect(await storage.findPyramidDay("20261225")).toBeUndefined();
    now = MIDNIGHT;
    expect((await pyramid.open()).deal).not.toBe(kept!.deal);
  });

  it("two that ask first at the same moment get one deal", async () => {
    const [one, other] = await Promise.all([pyramid.open(), pyramid.open()]);
    expect(one).toEqual(other);
  });

  it("the clock starts at the first opening and never again", async () => {
    await pyramid.open("ann");
    now += HOUR;
    expect((await pyramid.open("ann")).run).toEqual({ status: "open", startedAt: START });
    expect(await storage.findPyramidRun("ann", DAY)).toEqual({ userId: "ann", day: DAY, startedAt: START });
  });

  it("takes yesterday's result for one hour to the millisecond", async () => {
    await add("ben");
    const moves = await line();
    for (const id of ["ann", "ben"]) await pyramid.open(id);
    now = MIDNIGHT + HOUR + 1;
    expect(await finish("ann", moves)).toEqual({ ok: false, refusal: "day_over" });
    // Too late is said before the moves are looked at.
    expect(await finish("ann", ["t0"])).toEqual({ ok: false, refusal: "day_over" });
    now = MIDNIGHT + HOUR;
    expect(await finish("ben", moves)).toMatchObject({ ok: true, answer: { coins: 1_000, day: { day: DAY, endsAt: MIDNIGHT } } });
  });

  it("the first result stays, whatever is sent later and however late", async () => {
    const moves = await line();
    await pyramid.open("ann");
    now += 5_000;
    expect(await finish("ann", moves, 7)).toMatchObject({ ok: true, answer: { coins: 1_000, balance: 1_000 } });
    const kept = await storage.findPyramidRun("ann", DAY);
    expect(kept?.cleared).toEqual({ at: now, parks: (await pyramid.day()).par, undos: 7, moves: moves.join(" ") });

    now = MIDNIGHT + 5 * HOUR;
    const run = { status: "cleared", parks: kept?.cleared?.parks, undos: 7, timeMs: 5_000, place: 1 };
    expect(await finish("ann", ["t0"])).toMatchObject({ ok: true, answer: { coins: 0, balance: 1_000, day: { day: DAY, run } } });
    expect(await storage.findPyramidRun("ann", DAY)).toEqual(kept);
  });

  it("does not know a day that never was, nor one the account has not opened", async () => {
    await pyramid.open();
    expect(await finish("ann", [])).toEqual({ ok: false, refusal: "not_opened" });
    expect(await pyramid.finish("ann", { day: "20269999", moves: [], undos: 0 })).toEqual({ ok: false, refusal: "not_opened" });
  });

  it("an account that is deleted while its result is written gets none", async () => {
    const moves = await line();
    await pyramid.open("ann");
    vi.spyOn(storage, "settlePyramidRun").mockResolvedValue(undefined);
    expect(await finish("ann", moves)).toEqual({ ok: false, refusal: "not_opened" });
  });

  it("an account that is deleted while it looks at its result has no row", async () => {
    const moves = await line();
    await pyramid.open("ann");
    await finish("ann", moves);
    vi.spyOn(storage, "listPyramidTop").mockResolvedValue([]);
    vi.spyOn(storage, "getUserById").mockResolvedValue(undefined);
    expect(await pyramid.day("ann")).toMatchObject({ top: [], me: null });
  });

  it("the list has ten rows with their looks, and whoever stands below them has a row of their own", async () => {
    const moves = await line();
    const ids = Array.from({ length: 11 }, (_unused, n) => `player-${n + 1}`);
    for (const id of ids) {
      await add(id);
      now = START;
      await pyramid.open(id);
      now = START + ids.indexOf(id) + 1;
      await finish(id, moves);
    }
    asked = [];

    const last = await pyramid.day("player-11");
    expect(last.top.map(({ username, place, loadout }) => [username, place, loadout])).toEqual(
      ids.slice(0, 10).map((id, n) => [`Name ${id}`, n + 1, { title: `title.of.${id}` }])
    );
    const publicKey = (await storage.getUserById("player-11"))!.publicKey;
    expect(last.me).toEqual({ place: 11, publicKey, username: "Name player-11", avatar: `custom:${publicKey}:77`, loadout: { title: "title.of.player-11" }, parks: last.par, timeMs: 11 });
    expect(last.run).toEqual({ status: "cleared", parks: last.par, undos: 0, timeMs: 11, place: 11 });
    expect(asked).toEqual([ids]);

    const tenth = await pyramid.day("player-10");
    expect([tenth.me, tenth.run]).toEqual([null, { status: "cleared", parks: last.par, undos: 0, timeMs: 10, place: 10 }]);
    await pyramid.open("ann");
    expect(await pyramid.day("ann")).toMatchObject({ me: null, run: { status: "open" } });
    expect((await pyramid.day()).top).toEqual(last.top);
  });
});
