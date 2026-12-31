import { describe, expect, it, vi } from "vitest";

import type { LeagueStanding } from "../../src/league/LeagueTables.js";
import type { LeagueTableView } from "../../src/league/LeagueTable.js";
import { FakeClock } from "../cup/fakeClock.js";
import { dayName, on } from "./leagueWorld.js";
import { ServiceWorld, StoreInMemory, type StoreCall } from "./serviceWorld.js";
import { DAY, isPersonsTurn } from "./tableWorld.js";

vi.setConfig({ testTimeout: 60_000 });

const ANN = "account-of-ann";
const BOB = "account-of-bob";
const TODAY = dayName(0);
const TOMORROW = dayName(1);
const MIDNIGHT = on(1) - 3_600_000;
/** The words of a database that is away. They quote what nobody may read. */
const away = (): never => {
  throw Object.assign(new Error(`could not write ${DAY.seed}`), { code: "ECONNREFUSED" });
};

const worldWith = (): { readonly store: StoreInMemory; readonly world: ServiceWorld } => {
  const store = new StoreInMemory();
  return { store, world: new ServiceWorld(store) };
};
const soon = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
/** Lets the calls of this kind wait until the test says so. */
const holding = (world: ServiceWorld, held: StoreCall): (() => void) => {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  world.before = (call) => (call === held ? released : undefined);
  return () => {
    world.before = () => undefined;
    release();
  };
};
const aRound = ({ currentRound, completedTricks }: LeagueTableView): boolean => currentRound === 3 && completedTricks.length === 4;
const views = (standings: readonly LeagueStanding[]): number => standings.filter(({ status }) => status === "playing").length;

describe("while the league is switched off", () => {
  it("no game begins and nothing is written, one that has begun goes on to its end, also after a restart, and is read as over", async () => {
    const { store, world } = worldWith();
    await world.play(ANN, aRound);
    world.isOn = false;
    const { calls } = world;
    calls.length = 0;
    expect(await world.open(BOB)).toEqual({ status: "switched_off" });
    expect(calls).toEqual(["runOn"]);
    expect(store.run(BOB, TODAY)).toBeUndefined();

    await world.service.stop();
    const next = new ServiceWorld(store);
    next.isOn = false;
    expect(await next.open(ANN)).toMatchObject({ status: "playing", day: TODAY, view: { currentRound: 3 } });
    await next.play(ANN);
    const { points } = store.run(ANN, TODAY) as { readonly points?: number };
    expect(points).toEqual(expect.any(Number));
    expect(next.toldTo(ANN).at(-1)).toEqual({ status: "over", day: TODAY, points });
    expect(await next.open(ANN)).toEqual({ status: "over", day: TODAY, points });

    // The game of yesterday opens none of today.
    await next.pass(MIDNIGHT - next.clock.now() + 1);
    expect(await next.open(ANN)).toEqual({ status: "switched_off" });
    next.isOn = true;
    expect(await next.open(ANN)).toMatchObject({ status: "playing", day: TOMORROW });
  });

  it("a table that is lost is opened again", async () => {
    const { store, world } = worldWith();
    await world.play(ANN, isPersonsTurn);
    world.isOn = false;
    const run = store.runs.get(`${ANN}/${TODAY}`)!;
    // Another server has gone on with it.
    run.run = { ...run.run, rev: run.run.rev + 1 };
    await world.act(ANN, await world.view(ANN));
    await world.quiet();
    expect(world.toldTo(ANN).at(-1)).toMatchObject({ status: "playing", day: TODAY });
    expect(await world.open(ANN)).toMatchObject({ status: "playing", day: TODAY });
  });
});

describe("one attempt a day", () => {
  it("opened twice at once is one run and one table, also when the second answer of the database is late", async () => {
    class SlowForTheSecond extends StoreInMemory {
      reads = 0;
      answer = (): void => undefined;
      override async openRun(start: Parameters<StoreInMemory["openRun"]>[0]): ReturnType<StoreInMemory["openRun"]> {
        const run = await super.openRun(start);
        this.reads += 1;
        if (this.reads === 2) await new Promise<void>((resolve) => (this.answer = resolve));
        return run;
      }
    }
    const store = new SlowForTheSecond();
    const world = new ServiceWorld(store);
    const both = [world.service.open(ANN), world.service.open(ANN)];
    const first = await Promise.race(both);
    // The bots of the first table bid, which the second has not read.
    for (let n = 0; n < 6; n += 1) {
      world.clock.advance(1_000);
      for (let loops = 0; loops < 5; loops += 1) await soon();
    }
    store.answer();
    expect(await Promise.all(both)).toStrictEqual([first, first]);

    await world.play(ANN, isPersonsTurn);
    const kept = store.runs.get(`${ANN}/${TODAY}`)!;
    expect(store.runs.size).toBe(1);
    expect(kept.run.rev).toBe(3);
    expect(kept.saves).toHaveLength(3);
    const shown = world.toldTo(ANN).map((standing) => JSON.stringify(standing));
    expect(new Set(shown).size).toBe(shown.length);
  });

  it("a second device gets the table as it stands, and both are told the same", async () => {
    const { store, world } = worldWith();
    await world.play(ANN, aRound);
    const { length } = world.told;
    const opening = await world.open(ANN);

    expect(opening).toMatchObject({ status: "playing", day: TODAY, view: { currentRound: 3 } });
    expect(world.toldTo(ANN).at(-1)).toStrictEqual(opening);
    expect(world.told).toHaveLength(length);
    expect(store.runs.size).toBe(1);
  });

  it("the game played to its end tells its points, and opened again it is over with the same points and no table", async () => {
    const { store, world } = worldWith();
    await world.play(ANN);
    const run = store.run(ANN, TODAY)!;
    if (run.state !== "finished") throw new Error("the run is not finished");
    const over = { status: "over", day: TODAY, points: run.points };

    const [last, end] = world.toldTo(ANN).slice(-2);
    expect(last).toMatchObject({ status: "playing", view: { phase: "gameEnd" } });
    expect(end).toEqual(over);
    // Only that of midnight.
    expect(world.clock.pendingTimers()).toBe(1);
    expect(await world.open(ANN)).toEqual(over);
    expect(await new ServiceWorld(store).open(ANN)).toEqual(over);
    expect(run.points).toBeGreaterThan(0);
  });

  it("goes on after a restart where it was, and by the devices of another account is not touched", async () => {
    const { store, world } = worldWith();
    await world.play(ANN, aRound);
    const view = await world.view(ANN);
    await world.service.stop();

    const next = new ServiceWorld(store);
    await next.open(BOB);
    const { hand, currentRound, currentTrick, completedTricks, players } = view;
    expect(await next.view(ANN)).toMatchObject({ hand, currentRound, currentTrick, completedTricks, players });
    expect(next.toldTo(ANN)).toEqual([]);
    await next.play(BOB, isPersonsTurn);
    const roundsTold = (userId: string): Set<unknown> => new Set(next.toldTo(userId).map((standing) => standing.status === "playing" && standing.view.currentRound));
    expect(roundsTold(ANN)).toEqual(new Set([3]));
    expect(roundsTold(BOB)).toEqual(new Set([1]));
    expect(store.runs.size).toBe(2);
  });

  it("keeps the result of a round as long as a cup table does, and shows the next one by itself", async () => {
    const { world } = worldWith();
    await world.play(ANN, ({ phase }) => phase === "roundEnd");
    await world.pass(7_999);
    expect((await world.view(ANN)).currentRound).toBe(1);
    await world.pass(1);
    expect((await world.view(ANN)).currentRound).toBe(2);
  });

  it("tells nobody an account or a group", async () => {
    const { world } = worldWith();
    await world.play(ANN, aRound);
    const text = JSON.stringify([world.toldTo(ANN), await world.open(ANN)]);
    for (const secret of [ANN, DAY.groupId, DAY.seed, "dealers"]) expect(text).not.toContain(secret);
  });

  it("the table of an account without a device is closed, and its game waits", async () => {
    const { store, world } = worldWith();
    await world.play(ANN, aRound);
    const view = await world.view(ANN);
    world.service.leave(ANN);
    expect(world.clock.pendingTimers()).toBe(1);
    expect(await world.act(ANN, view)).toEqual({ ok: false, reason: "closed" });

    expect(await world.view(ANN)).toMatchObject({ currentRound: 3, completedTricks: view.completedTricks });
    expect(store.runs.size).toBe(1);
  });

  it("an account that is deleted has no game, and the table it had is not opened again and again", async () => {
    const { store, world } = worldWith();
    await world.open(ANN);
    store.deleted.add(ANN);
    world.before = (call) => (call === "saveRun" ? away() : undefined);
    while (!world.calls.includes("saveRun")) await world.tick();
    await world.pass(10_000);

    expect(world.clock.pendingTimers()).toBe(1);
    expect(world.calls.filter((call) => call === "join")).toHaveLength(2);
    expect(await world.open(ANN)).toEqual({ status: "gone" });
  });
});

describe("midnight, 00:00 UTC", () => {
  it("in the middle of a round ends the game with no points: the page is told, and the table is closed", async () => {
    const { store, world } = worldWith();
    await world.play(ANN, aRound);
    const view = await world.view(ANN);
    await world.pass(MIDNIGHT - world.now() - 1);
    expect(world.toldTo(ANN).at(-1)!.status).toBe("playing");
    const { length } = world.told;
    await world.pass(1);

    expect(world.told.slice(length)).toEqual([{ userId: ANN, standing: { status: "over", day: TODAY } }]);
    expect(store.run(ANN, TODAY)).toMatchObject({ state: "expired" });
    const { saves } = store.runs.get(`${ANN}/${TODAY}`)!;
    const { length: saved } = saves;
    expect(await world.act(ANN, view)).toEqual({ ok: false, reason: "closed" });
    await world.pass(60_000);
    expect(saves).toHaveLength(saved);
    expect(world.clock.pendingTimers()).toBe(1);

    expect(await world.open(ANN)).toMatchObject({ status: "playing", day: TOMORROW, view: { currentRound: 1 } });
    expect(store.run(ANN, TOMORROW)).toMatchObject({ state: "playing", lightning: false, eye: false, actions: [], startedAt: world.now() });
  });

  it("ends the game of the new day a day later as well", async () => {
    const { store, world } = worldWith();
    await world.open(BOB);
    await world.pass(MIDNIGHT - world.now());
    await world.open(ANN);
    await world.pass(86_400_000);
    expect(world.told.filter(({ standing }) => standing.status === "over")).toEqual([
      { userId: BOB, standing: { status: "over", day: TODAY } },
      { userId: ANN, standing: { status: "over", day: TOMORROW } }
    ]);
    expect(store.run(ANN, TOMORROW)!.state).toBe("expired");
  });

  it("in the moment in which the last move is saved: the page is told the points it brought", async () => {
    const { store, world } = worldWith();
    await world.open(BOB);
    await world.play(ANN, () => store.run(ANN, TODAY)!.rev === 223);
    world.service.leave(BOB);
    // The last move is on its way to the database when the day ends, and arrives there before the runs are ended.
    const go = holding(world, "saveRun");
    const { length } = world.told;
    world.calls.length = 0;
    while (!world.calls.includes("saveRun")) {
      const opening = await world.service.open(ANN);
      if (opening.status !== "playing") throw new Error("the game is over");
      if (isPersonsTurn(opening.view)) void world.act(ANN, opening.view);
      else world.clock.advance(world.clock.nextFireAt()! - world.clock.now());
      await soon();
    }
    world.before = (call) => (call === "expireRuns" ? new Promise((resolve) => setImmediate(resolve)) : undefined);
    world.clock.advance(MIDNIGHT - world.now());
    go();
    await world.quiet();

    const run = store.run(ANN, TODAY)!;
    if (run.state !== "finished") throw new Error("the last move was not saved");
    const news = world.toldTo(ANN).at(-1);
    expect(news).toEqual({ status: "over", day: TODAY, points: run.points });
    expect(world.told.slice(length).filter(({ standing }) => standing.status === "over")).toHaveLength(1);
  });

  it("ends what runs on a server on which nobody opens a game, at its start and at each midnight", async () => {
    const { store, world } = worldWith();
    const day = (n: number): Promise<unknown> => store.openRun({ userId: ANN, day: dayName(n), groupId: DAY.groupId, lightning: false, eye: false, startedAt: on(n) });
    await day(-1);
    await day(0);
    world.service.start();
    await world.quiet();
    expect([store.run(ANN, dayName(-1))!.state, store.run(ANN, TODAY)!.state]).toEqual(["expired", "playing"]);
    await world.pass(MIDNIGHT - world.now());
    expect(store.run(ANN, TODAY)!.state).toBe("expired");
    await day(1);
    await world.pass(86_400_000);
    expect(store.run(ANN, TOMORROW)!.state).toBe("expired");
    expect(world.clock.pendingTimers()).toBe(1);
  });

  it("says that a day has begun once the games before it are ended, at its start and at each midnight, and not before", async () => {
    const store = new StoreInMemory();
    const ended: (string | undefined)[] = [];
    const world = new ServiceWorld(store, new FakeClock(on(0)), undefined, undefined, () => ended.push(store.run(ANN, TODAY)?.state));
    world.service.start();
    await world.quiet();
    await world.play(ANN, isPersonsTurn);
    expect(ended).toEqual([undefined]);
    let isAway = true;
    world.before = (call) => (call === "expireRuns" && isAway ? away() : undefined);
    await world.pass(MIDNIGHT - world.now());
    expect(ended).toHaveLength(1);
    isAway = false;
    await world.pass(60_000);
    expect(ended).toEqual([undefined, "expired"]);
  });

  it("counts by the clock, also when its timer is late", async () => {
    const { store, world } = worldWith();
    await world.play(ANN, isPersonsTurn);
    const view = await world.view(ANN);
    await world.pass(MIDNIGHT - world.now() - 1);
    const { rev } = store.run(ANN, TODAY)!;
    world.lateMs = 1;

    expect(await world.act(ANN, view)).toEqual({ ok: false, reason: "closed" });
    await world.quiet();
    expect(store.run(ANN, TODAY)!.rev).toBe(rev);
    expect([...store.runs.keys()]).toEqual([`${ANN}/${TODAY}`]);

    expect(await world.open(ANN)).toMatchObject({ status: "playing", day: TOMORROW });
    expect(world.toldTo(ANN).at(-1)).toEqual({ status: "over", day: TODAY });
    expect(store.run(ANN, TODAY)!.state).toBe("expired");
  });

  it("while a game is being opened: it is that of the new day", async () => {
    const { store, world } = worldWith();
    const go = holding(world, "openRun");
    const opening = world.service.open(ANN);
    await soon();
    world.clock.advance(MIDNIGHT - world.now());
    go();

    expect(await opening).toMatchObject({ status: "playing", day: TOMORROW });
    await world.play(ANN, isPersonsTurn);
    expect(views(world.toldTo(ANN).filter(({ day }) => day === TODAY))).toBe(0);
    expect(store.run(ANN, TOMORROW)!.rev).toBeGreaterThan(0);
  });

  it("begins no game for somebody whose table was just being opened again", async () => {
    const { store, world } = worldWith();
    await world.play(ANN, isPersonsTurn);
    const view = await world.view(ANN);
    await world.pass(MIDNIGHT - world.now() - 100);
    world.before = away;
    await world.act(ANN, view);
    world.before = () => undefined;
    await world.pass(1_000);

    expect([...store.runs.keys()]).toEqual([`${ANN}/${TODAY}`]);
    expect(world.toldTo(ANN).at(-1)).toEqual({ status: "over", day: TODAY });
    expect(world.clock.pendingTimers()).toBe(1);
  });

  it("with the database away closes the tables at once, and tells what the games brought when it is back", async () => {
    const { store, world } = worldWith();
    await world.open(ANN);
    await world.open(BOB);
    await world.pass(5_000);
    world.before = away;
    await world.pass(MIDNIGHT - world.now());
    expect(world.clock.pendingTimers()).toBe(1);
    expect(await world.service.command(ANN, { requestId: "r", turnId: "t", type: "bid", bid: 1 })).toEqual({ ok: false, reason: "closed" });
    await world.pass(60_000);
    const { length } = world.told;
    expect(world.calls.filter((call) => call === "expireRuns").length).toBeLessThan(20);
    expect(world.logs).toEqual(["[league] the games of the day before are not ended yet (Error ECONNREFUSED)"]);

    // It goes away once more after the first of the two.
    let asked = 0;
    world.before = (call) => (call === "groupOf" && (asked += 1) === 2 ? away() : undefined);
    await world.pass(30_000);
    expect(world.told.slice(length)).toEqual([ANN, BOB].map((userId) => ({ userId, standing: { status: "over", day: TODAY } })));
    expect(store.run(BOB, TODAY)!.state).toBe("expired");

    // The next time is a new row of failures, and the game of the new day goes on meanwhile.
    world.before = (call) => (call === "expireRuns" ? away() : undefined);
    await world.pass(MIDNIGHT + 86_400_000 - world.now());
    const asks = world.calls.length;
    expect(await world.open(ANN)).toMatchObject({ status: "playing" });
    await world.pass(249);
    expect(world.calls.slice(asks)).not.toContain("expireRuns");
    await world.pass(1);
    expect(world.calls.slice(asks)).toContain("expireRuns");
    await expect(world.service.command(ANN, { requestId: "r", turnId: "t", type: "bid", bid: 1 })).resolves.toMatchObject({ reason: "refused" });
    expect(world.logs).toHaveLength(2);
  });

  it("comes in time, also while the ends of the day before are still tried", async () => {
    const store = new StoreInMemory();
    const world = new ServiceWorld(store, new FakeClock(MIDNIGHT - 10_000));
    world.before = (call) => (call === "expireRuns" ? away() : undefined);
    await world.open(ANN);
    await world.pass(9_999);
    expect(await world.open(ANN)).toMatchObject({ day: TODAY });
    const ask = (): Promise<unknown> => world.service.command(ANN, { requestId: "r", turnId: "of another turn", type: "bid", bid: 1 });
    expect(await ask()).toMatchObject({ reason: "refused" });
    await world.pass(1);
    expect(await ask()).toEqual({ ok: false, reason: "closed" });
  });

  it("tells each game once, also when an earlier try fails in the middle of it", async () => {
    const { world } = worldWith();
    let fail = (): void => undefined;
    let read = (): void => undefined;
    const failing = new Promise<void>((resolve) => (fail = resolve)).then(away);
    const reading = new Promise<void>((resolve) => (read = resolve));
    let tries = 0;
    world.before = (call) => {
      if (call === "expireRuns" && (tries += 1) === 1) return failing;
      return call === "groupOf" ? reading : undefined;
    };
    await world.service.open(ANN);
    world.clock.advance(MIDNIGHT - world.now());
    await soon();
    fail();
    await soon();
    world.clock.advance(1_000);
    await soon();
    read();
    await world.quiet();
    expect(world.toldTo(ANN).filter(({ status }) => status === "over")).toHaveLength(1);
  });

  it("tells nothing for an account that is deleted, and goes on to the next", async () => {
    const { store, world } = worldWith();
    await world.open(ANN);
    await world.open(BOB);
    await world.pass(5_000);
    store.deleted.add(ANN);
    await world.pass(MIDNIGHT - world.now());
    expect(world.told.filter(({ standing }) => standing.status === "over")).toEqual([{ userId: BOB, standing: { status: "over", day: TODAY } }]);
  });

  it("ends what an earlier process left, with the first opening", async () => {
    const { store, world } = worldWith();
    await world.open(ANN);
    await world.service.stop();
    const next = new ServiceWorld(store);
    await next.pass(86_400_000);
    await next.open(BOB);
    expect(store.run(ANN, TODAY)!.state).toBe("expired");
  });
});

describe("a table that is lost", () => {
  it("is opened again after a wait that grows, all devices are told, and the game goes on", async () => {
    const { store, world } = worldWith();
    await world.play(ANN, isPersonsTurn);
    const view = await world.view(ANN);
    const from = world.now();
    const asked: number[] = [];
    world.before = (call) => {
      if (call === "join") asked.push(world.now() - from);
      return away();
    };
    expect(await world.act(ANN, view)).toEqual({ ok: false, reason: "closed" });
    await world.pass(20_000);
    expect(asked).toEqual([250, 750, 1_750, 3_750, 8_750, 13_750, 18_750]);
    expect(world.logs).toEqual(["[league] a table is closed and will be opened again (Error ECONNREFUSED)"]);
    await expect(world.service.open(ANN)).rejects.toThrow();

    world.before = () => undefined;
    const { length } = world.told;
    await world.pass(5_000);
    expect(world.told[length]).toMatchObject({ userId: ANN, standing: { status: "playing", day: TODAY, view: { phase: view.phase } } });
    await world.play(ANN, aRound);
    expect(store.runs.size).toBe(1);

    // What is saved ends the row of failures: the next wait is short again.
    await world.play(ANN, isPersonsTurn);
    const later = await world.view(ANN);
    asked.length = 0;
    world.before = (call) => {
      if (call === "join") asked.push(world.now());
      else if (call === "saveRun") away();
    };
    const again = world.now();
    await world.act(ANN, later);
    await world.pass(250);
    expect(asked).toEqual([again + 250]);
    expect(world.logs).toHaveLength(2);
  });

  it("whose saves go on failing waits longer each time, though the run can be read", async () => {
    const { world } = worldWith();
    await world.open(ANN);
    world.before = (call) => (call === "saveRun" ? away() : undefined);
    await world.pass(120_000);
    // Each time: the wait, the step that opens the turn, and the bot's own pause.
    expect(world.calls.filter((call) => call === "saveRun").length).toBeLessThan(30);
    expect(world.logs).toHaveLength(1);
  });

  it("is there at once for who opens it meanwhile, once, and the other devices are told", async () => {
    const { store, world } = worldWith();
    await world.play(ANN, isPersonsTurn);
    const view = await world.view(ANN);
    world.before = away;
    await world.act(ANN, view);
    world.before = () => undefined;
    const { length } = world.told;

    const opening = await world.open(ANN);
    expect(opening).toMatchObject({ status: "playing", day: TODAY });
    expect(world.told.slice(length)).toEqual([{ userId: ANN, standing: opening }]);
    const joins = world.calls.filter((call) => call === "join").length;
    await world.pass(30_000);
    expect(world.calls.filter((call) => call === "join")).toHaveLength(joins);
    expect(store.runs.size).toBe(1);
  });

  it("because another server has gone on with the run is read at once", async () => {
    const { store, world } = worldWith();
    await world.play(ANN, isPersonsTurn);
    const view = await world.view(ANN);
    const other = new ServiceWorld(store);
    await other.play(ANN);
    const run = store.run(ANN, TODAY)!;

    expect(await world.act(ANN, view)).toEqual({ ok: false, reason: "closed" });
    await world.quiet();
    expect(world.toldTo(ANN).at(-1)).toEqual({ status: "over", day: TODAY, points: run.state === "finished" && run.points });
    expect(world.logs).toEqual([]);
    expect(world.clock.pendingTimers()).toBe(1);
    const { length } = world.told;
    await world.pass(MIDNIGHT - world.now());
    expect(world.told).toHaveLength(length);
  });

  it("is not opened again for an account without a device", async () => {
    const { world } = worldWith();
    await world.play(ANN, isPersonsTurn);
    const view = await world.view(ANN);
    world.before = away;
    await world.act(ANN, view);
    world.service.leave(ANN);
    world.before = () => undefined;
    const { length } = world.calls;
    await world.pass(30_000);
    expect(world.calls).toHaveLength(length);
  });

  it("is not tried again when the device has gone in the middle of it", async () => {
    const { world } = worldWith();
    await world.play(ANN, isPersonsTurn);
    const view = await world.view(ANN);
    world.before = away;
    await world.act(ANN, view);
    let fail = (): void => undefined;
    const failing = new Promise<void>((resolve) => (fail = resolve)).then(away);
    world.before = () => failing;
    world.clock.advance(250);
    world.service.leave(ANN);
    fail();
    await world.quiet();
    expect(world.clock.pendingTimers()).toBe(1);
  });
});

describe("what helps in a game", () => {
  const APPRENTICE = "bot.sage.apprentice";
  const TACTICIAN = "bot.sage.tactician";
  const toPlay = (view: LeagueTableView): boolean => isPersonsTurn(view) && view.phase === "playing";
  const askSage = (world: ServiceWorld, { turnId }: LeagueTableView): ReturnType<ServiceWorld["act"]> => world.service.command(ANN, { type: "hint", requestId: "h", turnId: turnId! });

  it("is what the account has as its game begins, and stays with it to the end", async () => {
    const { store, world } = worldWith();
    world.bought.set(ANN, ["slam.lightning"]);
    world.withEye.add(BOB);
    await world.open(ANN);
    await world.open(BOB);
    expect([store.run(ANN, TODAY), store.run(BOB, TODAY)]).toMatchObject([
      { lightning: true, eye: false },
      { lightning: false, eye: true }
    ]);

    world.withEye.clear();
    world.withEye.add(ANN);
    for (const account of [ANN, BOB]) world.service.leave(account);
    expect((await world.view(ANN)).ownEye).toBeUndefined();
    expect((await world.view(BOB)).ownEye).toBe("waiting");
  });

  it("the Sage gives as many hints a round as its level, also when that was bought in the middle of the round", async () => {
    const { store, world } = worldWith();
    await world.play(ANN, toPlay);
    expect(await askSage(world, await world.view(ANN))).toMatchObject({ ok: false, reason: "refused" });

    world.bought.set(ANN, [APPRENTICE]);
    expect(await askSage(world, await world.view(ANN))).toEqual({ ok: true });
    expect(await world.view(ANN)).toMatchObject({ hintsUsed: 1, isHinted: true });
    await world.act(ANN, await world.view(ANN));
    await world.play(ANN, toPlay);
    expect(await askSage(world, await world.view(ANN))).toMatchObject({ ok: false, reason: "refused" });

    world.bought.set(ANN, [APPRENTICE, TACTICIAN]);
    expect(await askSage(world, await world.view(ANN))).toEqual({ ok: true });
    expect(store.run(ANN, TODAY)!.hints).toEqual(["r1t1", "r1t2"]);
  });

  it("without a table there is no hint, and nothing is written", async () => {
    const { store, world } = worldWith();
    world.bought.set(ANN, [APPRENTICE]);
    expect(await world.service.command(ANN, { type: "hint", requestId: "h", turnId: "turn-1" })).toEqual({ ok: false, reason: "closed" });
    expect(store.runs.size).toBe(0);
  });
});

describe("the league stops", () => {
  it("once the save under way has ended, tells nothing more, and opens nothing more", async () => {
    const { store, world } = worldWith();
    await world.play(ANN, isPersonsTurn);
    const view = await world.view(ANN);
    const go = holding(world, "saveRun");
    const answer = world.act(ANN, view);
    await soon();
    const { length } = world.told;
    let hasStopped = false;
    const stopping = world.service.stop().then(() => (hasStopped = true));
    await soon();
    expect(hasStopped).toBe(false);
    const { rev } = store.run(ANN, TODAY)!;
    go();
    await stopping;

    expect(store.run(ANN, TODAY)!.rev).toBe(rev + 1);
    expect(await answer).toEqual({ ok: false, reason: "closed" });
    expect(world.told).toHaveLength(length);
    expect(world.clock.pendingTimers()).toBe(0);
    const { length: calls } = world.calls;
    await expect(world.service.open(ANN)).rejects.toThrow("The league has stopped.");
    expect(world.calls).toHaveLength(calls);
  });

  it("while a game is being opened, and leaves no table", async () => {
    const { world } = worldWith();
    const go = holding(world, "openRun");
    const opening = expect(world.service.open(ANN)).rejects.toThrow("The league has stopped.");
    await soon();
    const hasStopped = vi.fn();
    const stopping = world.service.stop().then(hasStopped);
    await soon();
    expect(hasStopped).not.toHaveBeenCalled();
    go();
    await Promise.all([opening, stopping]);
    expect(world.clock.pendingTimers()).toBe(0);
  });

  it.each<[string, (world: ServiceWorld) => void]>([
    ["and tells nobody of the day before any more", () => undefined],
    ["and does not try again what fails then", (world) => (world.before = away)]
  ])("at midnight, %s", async (_name, then) => {
    const { world } = worldWith();
    await world.play(ANN, isPersonsTurn);
    const { length } = world.told;
    const go = holding(world, "expireRuns");
    world.clock.advance(MIDNIGHT - world.now());
    const hasStopped = vi.fn();
    const stopping = world.service.stop().then(hasStopped);
    await soon();
    expect(hasStopped).not.toHaveBeenCalled();
    go();
    then(world);
    await stopping;
    expect(world.told).toHaveLength(length);
    expect(world.clock.pendingTimers()).toBe(0);
  });
});
