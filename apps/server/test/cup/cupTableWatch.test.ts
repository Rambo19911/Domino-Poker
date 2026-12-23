import { cup } from "@domino-poker/shared";
import { describe, expect, it, vi } from "vitest";

import { isOver, NetWorld, type Client, type PublicMessage, type TableMessage } from "./netWorld.js";
import { DEAL_PAUSE, FOUR, MOVE_CLOCK, PACE, tilesIn, type TableOptions } from "./tableWorld.js";

/**
 * A cup table as those who watch it meet it: over a socket, through the
 * gateway. Every test here is a client's: it connects, asks to watch, and
 * reads the frames it is sent.
 */

const OTHERS = ["eve", "fay", "gus", "hal"] as const;
/** A second table for the same world: other people, another number. */
const SECOND: TableOptions = { tableNo: 8, people: OTHERS };

/** A table with every person at it connected and the first turn open. */
async function inPlay(world: NetWorld, options: TableOptions = {}) {
  const people = options.people ?? FOUR;
  const clients = await world.connectAll(people.filter((userId): userId is string => userId !== null));
  const key = world.open(options);
  world.clock.advance(DEAL_PAUSE);
  world.clock.runUntil(() => onTurn(clients) !== undefined);
  return { clients, key };
}

/** The client whose turn is open, by what the clients themselves were sent. */
function onTurn(clients: readonly Client[]): Client | undefined {
  return clients.find((client) => {
    const view = client.table()?.view;
    return view !== undefined && view.game.turnId !== undefined && view.game.currentPlayerIndex === view.you.seat;
  });
}

/** Makes the one move that is open at the table, so that the table says something. */
function moveAt(clients: readonly Client[]): void {
  const mover = onTurn(clients);
  if (mover === undefined || !mover.act()) {
    throw new Error("No turn is open for a connected seat.");
  }
}

/** Runs the clock until the table says its next thing, whoever plays its seats by then. */
function nextUpdate(world: NetWorld, clients: readonly Client[]): void {
  const v = clients[0]!.table()!.v;
  world.clock.runUntil(() => clients[0]!.table()!.v > v);
}

/** What a watcher must be sent when a seat is sent `message`: all of it but the seat's own part. */
function publicOf(message: TableMessage): PublicMessage {
  const { you: _you, ...view } = message.view;
  return { ...message, type: "CUP_TABLE_PUBLIC", view };
}

const typesOf = (client: Client, from = 0): string[] => client.cupFrames().slice(from).map((frame) => frame.type);

/** All that every client was told and all that is pending: to prove that something changed nothing. */
const sightOf = (world: NetWorld, clients: readonly Client[]): string =>
  JSON.stringify({ told: clients.map((client) => client.told()), timers: world.clock.pendingTimers(), next: world.clock.nextFireAt() });

/** `count` signed-in connections of as many accounts. */
const crowd = (world: NetWorld, count: number): Promise<Client[]> =>
  world.connectAll(Array.from({ length: count }, (_, index) => `watcher-${index + 1}`));

describe("a connection that asks to watch a table", () => {
  it("is sent the table at once, as its seats see it but without a hand, under the table's version, and then the ok", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const eve = await world.connect("eve");
    expect(eve.cupFrames()).toEqual([]);

    const reply = eve.watch(key, "w1");

    expect(reply).toEqual({ type: "CUP_TABLE_REPLY", requestId: "w1", ok: true });
    expect(typesOf(eve)).toEqual(["CUP_TABLE_PUBLIC", "CUP_TABLE_REPLY"]);
    const seat = clients[0]!.table()!;
    expect(eve.watched()).toEqual({ ...publicOf(seat), events: [], serverNow: world.clock.now() });
    expect(eve.watched()!.v).toBe(seat.v);
    expect(Object.keys(eve.watched()!.view).sort()).toEqual(["cupId", "game", "moment", "seats", "stage", "tableNo"]);
    expect(eve.watched()!.view.seats.map((at) => at.handCount)).toEqual([7, 7, 7, 7]);
    expect(tilesIn(eve.watched())).toEqual([]);
  });

  it("is sent one message after every update, through a whole match: the version, the time and the hints of the seats' message, and its view without the hand", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    const eve = await world.connect("eve");
    const key = world.open({ startsIn: 10_000, rounds: 2 });
    const from = clients[0]!.tables().length - 1;
    eve.watch(key);

    // In the countdown a watcher is shown no tile and no count of tiles, as nobody is.
    expect(eve.watched()!.view.moment).toEqual({ kind: "countdown", startsAt: world.clock.now() + 10_000 });
    expect(eve.watched()!.view.seats.map((at) => at.handCount)).toEqual([0, 0, 0, 0]);

    world.play(clients.slice(0, 3), () => isOver(clients[0]!));

    const seats = clients[0]!.tables().slice(from);
    expect(eve.publics()).toEqual(seats.map(publicOf));
    expect(eve.publics().length).toBeGreaterThan(120);
    expect(eve.publics().flatMap((message) => message.events).length).toBeGreaterThan(120);
    // The result comes once, in the message that shows the match over.
    expect(eve.watched()!.result).toEqual(cup.tableResultView(world.sink.results[0]!, eve.watched()!.view.seats));
    expect(eve.publics().filter((message) => message.result !== undefined)).toHaveLength(1);
    expect(typesOf(eve).filter((type) => type !== "CUP_TABLE_PUBLIC")).toEqual(["CUP_TABLE_REPLY"]);
  });

  it("after the match is over is refused, and sent no table; one who watched it to its end watches on", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(["ann", "ben"]);
    const fay = await world.connect("fay");
    const key = world.open({ rounds: 1 });
    fay.watch(key);
    world.play(clients, () => isOver(clients[0]!));
    const eve = await world.connect("eve");

    expect(eve.watch(key, "w1")).toEqual({ type: "CUP_TABLE_REPLY", requestId: "w1", ok: false, code: "CUP_TABLE_WATCH_NOT_LIVE" });

    expect(typesOf(eve)).toEqual(["CUP_TABLE_REPLY"]);
    expect(eve.publics()).toEqual([]);
    expect(fay.watched()!.result!.ranking).toHaveLength(4);
    expect(fay.watch(key)).toMatchObject({ ok: true });
    expect(world.tables.watcherCount(key)).toBe(1);
  });

  it("changes nothing at the table: its seats are sent nothing when someone starts to watch, stops, or goes", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const [eve, fay] = (await world.connectAll(["eve", "fay"])) as [Client, Client];
    const before = sightOf(world, clients);

    eve.watch(key);
    fay.watch(key);
    eve.unwatch();
    fay.drop();

    expect(sightOf(world, clients)).toBe(before);
    expect(world.logged).toEqual([]);
  });

  it("may not play: a watcher's bid, move and \"I'm back\" are refused, and the table does not change", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const eve = await world.connect("eve");
    eve.watch(key);
    const turnId = clients[0]!.table()!.view.game.turnId!;
    const before = sightOf(world, [...clients, eve]);

    expect(eve.bid(key, turnId, 1)).toMatchObject({ ok: false, code: "CUP_TABLE_NOT_SEATED" });
    expect(eve.move(key, turnId, { side1: 0, side2: 0 })).toMatchObject({ ok: false, code: "CUP_TABLE_NOT_SEATED" });
    expect(eve.resume(key)).toMatchObject({ ok: false, code: "CUP_TABLE_NOT_SEATED" });

    expect(sightOf(world, [...clients, eve])).toBe(before);
  });
});

describe("everyone who watches a table", () => {
  it("is sent the same bytes, and an update is serialized for them once, however many they are", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const watchers = await crowd(world, 12);
    const publicFramesMadeBy = (act: () => void): number => {
      const stringify = vi.spyOn(JSON, "stringify");
      act();
      const made = stringify.mock.calls.filter(([value]) => (value as { type?: string } | null)?.type === "CUP_TABLE_PUBLIC");
      stringify.mockRestore();
      return made.length;
    };

    // While nobody watches, no public message is made at all.
    expect(publicFramesMadeBy(() => moveAt(clients))).toBe(0);
    watchers.forEach((watcher) => watcher.watch(key));
    const had = watchers.map((watcher) => watcher.frames.length);

    expect(publicFramesMadeBy(() => world.clock.runUntil(() => onTurn(clients) !== undefined))).toBe(1);

    expect(watchers.map((watcher, index) => watcher.frames.length - had[index]!)).toEqual(watchers.map(() => 1));
    expect(new Set(watchers.map((watcher) => watcher.frames.at(-1))).size).toBe(1);
    expect(watchers[0]!.watched()!.events).toEqual(clients[0]!.table()!.events);
  });

  it("is counted: a table says how many connections watch it, and a table that is not live has none", async () => {
    const world = new NetWorld();
    const { key } = await inPlay(world);
    const second = world.open(SECOND);
    const [eve, tablet, fay] = [await world.connect("ivy"), await world.connect("ivy"), await world.connect("joe")];
    expect(world.tables.watcherCount(key)).toBe(0);

    eve.watch(key);
    tablet.watch(key);
    fay.watch(second);

    // Two devices of one account are two connections that watch.
    expect(world.tables.watcherCount(key)).toBe(2);
    expect(world.tables.watcherCount(second)).toBe(1);
    expect(world.tables.watcherCount({ ...key, tableNo: 99 })).toBe(0);
  });
});

describe("one table at a time", () => {
  it("watching another table moves the connection there: nothing more comes from the first", async () => {
    const world = new NetWorld();
    const first = await inPlay(world);
    const second = await inPlay(world, SECOND);
    const ivy = await world.connect("ivy");
    ivy.watch(first.key);
    const had = ivy.cupFrames().length;

    expect(ivy.watch(second.key)).toMatchObject({ ok: true });
    moveAt(first.clients);
    moveAt(second.clients);
    expect(typesOf(ivy, had)).toEqual(["CUP_TABLE_PUBLIC", "CUP_TABLE_REPLY", "CUP_TABLE_PUBLIC"]);
    // The next turn opens at both tables at the same instant: one more message, of the table it watches.
    world.clock.advance(PACE.botPaceMs);

    expect(typesOf(ivy, had)).toEqual(["CUP_TABLE_PUBLIC", "CUP_TABLE_REPLY", "CUP_TABLE_PUBLIC", "CUP_TABLE_PUBLIC"]);
    expect(ivy.publics().slice(-3).map((message) => message.view.tableNo)).toEqual([8, 8, 8]);
    expect(ivy.watched()!.v).toBe(second.clients[0]!.table()!.v);
    expect(world.tables.watcherCount(first.key)).toBe(0);
    expect(world.tables.watcherCount(second.key)).toBe(1);
  });

  it("asking to watch the table it already watches is answered ok and sends nothing again", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const eve = await world.connect("eve");
    eve.watch(key);
    const had = eve.cupFrames().length;

    expect(eve.watch(key, "again")).toEqual({ type: "CUP_TABLE_REPLY", requestId: "again", ok: true });

    expect(typesOf(eve, had)).toEqual(["CUP_TABLE_REPLY"]);
    expect(world.tables.watcherCount(key)).toBe(1);
    moveAt(clients);
    expect(typesOf(eve, had)).toEqual(["CUP_TABLE_REPLY", "CUP_TABLE_PUBLIC"]);
  });

  it("a connection that says it stops watching is sent nothing more, and saying so again is ok too", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const [eve, fay] = (await world.connectAll(["eve", "fay"])) as [Client, Client];
    eve.watch(key);
    fay.watch(key);
    const had = eve.cupFrames().length;

    expect(eve.unwatch("u1")).toEqual({ type: "CUP_TABLE_REPLY", requestId: "u1", ok: true });
    moveAt(clients);
    expect(eve.unwatch("u2")).toEqual({ type: "CUP_TABLE_REPLY", requestId: "u2", ok: true });

    expect(typesOf(eve, had)).toEqual(["CUP_TABLE_REPLY", "CUP_TABLE_REPLY"]);
    expect(world.tables.watcherCount(key)).toBe(1);
    expect(fay.watched()!.v).toBe(clients[0]!.table()!.v);
    // It may watch again, and is then sent the table whole.
    expect(eve.watch(key)).toMatchObject({ ok: true });
    expect(eve.watched()).toEqual({ ...publicOf(clients[0]!.table()!), events: [] });
  });

  it("a connection that closes watches no more", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const [eve, fay] = (await world.connectAll(["eve", "fay"])) as [Client, Client];
    eve.watch(key);
    fay.watch(key);
    const had = eve.frames.length;

    eve.drop();
    moveAt(clients);

    expect(world.tables.watcherCount(key)).toBe(1);
    expect(eve.frames.length).toBe(had);
    expect(fay.watched()!.v).toBe(clients[0]!.table()!.v);
  });
});

describe("who may watch", () => {
  it("a guest may not: it is told to sign in and is sent nothing of the table", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const guest = await world.connect(undefined);

    expect(guest.watch(key, "w1")).toEqual({ type: "CUP_TABLE_REPLY", requestId: "w1", ok: false, code: "CUP_TABLE_SIGN_IN_REQUIRED" });
    moveAt(clients);

    expect(typesOf(guest)).toEqual(["CUP_TABLE_REPLY"]);
    expect(world.tables.watcherCount(key)).toBe(0);
  });

  it("an account whose own match is not over may not, whichever table it names; once it is over, it may", async () => {
    const world = new NetWorld();
    const first = await inPlay(world, { rounds: 1 });
    const second = await inPlay(world, SECOND);
    const ann = first.clients[0]!;
    const tablet = await world.connect("ann");

    expect(ann.watch(second.key)).toMatchObject({ ok: false, code: "CUP_TABLE_WATCH_STILL_PLAYING" });
    expect(tablet.watch(second.key)).toMatchObject({ ok: false, code: "CUP_TABLE_WATCH_STILL_PLAYING" });
    expect(world.tables.watcherCount(second.key)).toBe(0);
    expect(ann.publics()).toEqual([]);

    world.play(first.clients, () => isOver(ann));

    expect(ann.watch(second.key)).toMatchObject({ ok: true });
    expect(ann.watched()).toEqual({ ...publicOf(second.clients[0]!.table()!), events: [], serverNow: world.clock.now() });
    nextUpdate(world, second.clients);
    expect(ann.watched()).toEqual(publicOf(second.clients[0]!.table()!));
    // Its own table is still its own: what that table says it is sent as its seat.
    expect(ann.table()!.view).toMatchObject({ ...first.key, moment: { kind: "over" }, you: { seat: 0 } });
  });

  it("an account that is seated and still counts down to its match may not", async () => {
    const world = new NetWorld();
    const second = await inPlay(world, SECOND);
    const ann = await world.connect("ann");
    world.open({ startsIn: 60_000 });

    expect(ann.watch(second.key)).toMatchObject({ ok: false, code: "CUP_TABLE_WATCH_STILL_PLAYING" });
  });

  it("nobody watches a table they have a seat at, while it is played or after: they are sent it as their seat", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world, { rounds: 1 });
    const ann = clients[0]!;

    expect(ann.watch(key)).toMatchObject({ ok: false, code: "CUP_TABLE_WATCH_OWN_TABLE" });
    world.play(clients, () => isOver(ann));
    expect(ann.watch(key)).toMatchObject({ ok: false, code: "CUP_TABLE_WATCH_OWN_TABLE" });

    expect(ann.publics()).toEqual([]);
    expect(world.tables.watcherCount(key)).toBe(0);
  });

  it("a table that is not live cannot be watched: one never opened, one disposed of, one of another cup or stage", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const second = world.open(SECOND);
    const eve = await world.connect("ivy");
    const notLive = { ok: false, code: "CUP_TABLE_WATCH_NOT_LIVE" };

    expect(eve.watch({ ...key, tableNo: 99 })).toMatchObject(notLive);
    expect(eve.watch({ ...key, stage: 1 })).toMatchObject(notLive);
    expect(eve.watch({ ...key, cupId: "cup-2026-W50" })).toMatchObject(notLive);
    world.tables.dispose(second);
    expect(eve.watch(second)).toMatchObject(notLive);
    // And a seat that is still playing is told the same of a table that is not there.
    expect(clients[0]!.watch(second)).toMatchObject(notLive);

    expect(typesOf(eve)).toEqual(["CUP_TABLE_REPLY", "CUP_TABLE_REPLY", "CUP_TABLE_REPLY", "CUP_TABLE_REPLY"]);
  });

  it("a request that is refused leaves the connection watching what it watched", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const eve = await world.connect("ivy");
    eve.watch(key);

    expect(eve.watch({ ...key, tableNo: 99 })).toMatchObject({ ok: false, code: "CUP_TABLE_WATCH_NOT_LIVE" });
    moveAt(clients);

    expect(world.tables.watcherCount(key)).toBe(1);
    expect(eve.watched()!.v).toBe(clients[0]!.table()!.v);
  });

  it.each<[string, Record<string, unknown>]>([
    ["names no table", { type: "CUP_TABLE_WATCH", requestId: "w1" }],
    ["names a table that cannot be", { type: "CUP_TABLE_WATCH", requestId: "w1", table: { cupId: "cup-2026-W51", stage: 0, tableNo: 0 } }],
    ["asks to stop under a request id that is not one", { type: "CUP_TABLE_UNWATCH", requestId: 7 }]
  ])("a request that %s is refused as one the table cannot read", async (_what, request) => {
    const world = new NetWorld();
    const { key } = await inPlay(world);
    const eve = await world.connect("ivy");
    eve.watch(key);

    expect(eve.ask(request)).toMatchObject({ ok: false, code: "CUP_TABLE_BAD_REQUEST" });

    expect(world.tables.watcherCount(key)).toBe(1);
  });

  it("a client that does not name the cup capability cannot ask, and is sent nothing of a table", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const old = await world.connect("ivy", { cup: false });

    old.say({ type: "CUP_TABLE_WATCH", requestId: "w1", table: key });
    moveAt(clients);

    expect(JSON.parse(old.frames.at(-1)!)).toMatchObject({ type: "ERROR", code: "INVALID_MESSAGE" });
    expect(old.frames.join("")).not.toContain("CUP_");
    expect(world.tables.watcherCount(key)).toBe(0);
  });
});

describe("how many may watch", () => {
  it("a table takes 200 watchers: the next is refused until one of them goes", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const watchers = await crowd(world, 201);
    const last = watchers[200]!;

    expect(watchers.slice(0, 200).map((watcher) => watcher.watch(key).ok)).toEqual(Array.from({ length: 200 }, () => true));
    expect(last.watch(key)).toMatchObject({ ok: false, code: "CUP_TABLE_WATCH_FULL" });
    expect(world.tables.watcherCount(key)).toBe(200);
    // One who already watches a full table and asks again is still there.
    expect(watchers[0]!.watch(key)).toMatchObject({ ok: true });
    moveAt(clients);
    expect(last.publics()).toEqual([]);
    expect(watchers[199]!.watched()!.v).toBe(clients[0]!.table()!.v);

    watchers[7]!.unwatch();

    expect(last.watch(key)).toMatchObject({ ok: true });
    expect(world.tables.watcherCount(key)).toBe(200);
  });

  it("a table opened without the limit, as the final is, takes more: twice the 200 and one, and each of them is sent the table", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    const key = world.open({ stage: 3, tableNo: 1 }, { watchers: "unlimited" });
    const watchers = await crowd(world, 401);

    expect(watchers.map((watcher) => watcher.watch(key).ok)).toEqual(watchers.map(() => true));

    expect(world.tables.watcherCount(key)).toBe(401);
    world.clock.advance(DEAL_PAUSE);
    expect(watchers.map((watcher) => watcher.watched()!.v)).toEqual(watchers.map(() => clients[0]!.table()!.v));
  });

  it("a table rebuilt from a checkpoint has the limit it is rebuilt with: 200, or none", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    const first = world.open();
    const second = world.open(SECOND);
    world.play(clients, () => [7, 8].every((tableNo) => world.sink.checkpoints.some((saved) => saved.tableNo === tableNo)));
    const [ours, theirs] = [world.sink.checkpoints.find((saved) => saved.tableNo === 7)!, world.sink.checkpoints.find((saved) => saved.tableNo === 8)!];
    world.tables.dispose(first);
    world.tables.dispose(second);
    world.restore(ours, { dealAttempt: 1 });
    world.restore(theirs, { ...SECOND, dealAttempt: 1 }, { watchers: "unlimited" });
    const watchers = await crowd(world, 201);

    expect(watchers.map((watcher) => watcher.watch(first).ok).filter((ok) => ok)).toHaveLength(200);
    expect(watchers[200]!.watch(first)).toMatchObject({ ok: false, code: "CUP_TABLE_WATCH_FULL" });
    expect(watchers.map((watcher) => watcher.watch(second).ok)).toEqual(watchers.map(() => true));
    expect(watchers[0]!.watched()!.view).toMatchObject({ ...second, game: { currentRound: 2 } });
  });

  it("a table opened as usual in so many words has the limit too", async () => {
    const world = new NetWorld();
    const key = world.open({}, { watchers: "limited" });
    const watchers = await crowd(world, 201);

    expect(watchers.map((watcher) => watcher.watch(key).ok).filter((ok) => ok)).toHaveLength(200);
  });
});

describe("a watcher that cannot keep up", () => {
  it("with 524 288 bytes unsent is still sent the next message; with 524 289 it is closed, and watches no more", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const [atTheLimit, overIt, fine] = (await world.connectAll(["eve", "fay", "gus"])) as [Client, Client, Client];
    [atTheLimit, overIt, fine].forEach((watcher) => watcher.watch(key));
    const had = [atTheLimit, overIt, fine].map((watcher) => watcher.publics().length);
    const before = clients[0]!.tables().length;

    atTheLimit.buffered = 524_288;
    overIt.buffered = 524_289;
    moveAt(clients);

    expect(overIt.closedWith).toEqual({ code: 4007, reason: "resync" });
    expect(atTheLimit.closedWith).toBeUndefined();
    expect([atTheLimit, overIt, fine].map((watcher) => watcher.publics().length)).toEqual([had[0]! + 1, had[1]!, had[2]! + 1]);
    expect(world.tables.watcherCount(key)).toBe(2);
    // A watcher has no seat: the table says nothing of its going.
    expect(clients[0]!.tables().length).toBe(before + 1);
  });

  it("is closed as it asks to watch, if it is behind already, and is not counted", async () => {
    const world = new NetWorld();
    const { key } = await inPlay(world);
    const eve = await world.connect("eve");
    eve.buffered = 524_289;

    eve.say({ type: "CUP_TABLE_WATCH", requestId: "w1", table: key });

    expect(eve.closedWith).toEqual({ code: 4007, reason: "resync" });
    expect(eve.cupFrames()).toEqual([]);
    expect(world.tables.watcherCount(key)).toBe(0);
  });
});

describe("a table that is disposed of", () => {
  it("tells those who watch it that it is closed, in the bytes its seats are sent, and they watch nothing", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const second = await inPlay(world, SECOND);
    const [eve, fay] = (await world.connectAll(["ivy", "joe"])) as [Client, Client];
    eve.watch(key);
    fay.watch(second.key);
    const last = clients[0]!.table()!.v;
    const had = fay.cupFrames().length;

    world.tables.dispose(key);

    expect(eve.cupFrames().at(-1)).toEqual({ type: "CUP_TABLE_CLOSED", ...key, v: last + 1 });
    expect(eve.frames.at(-1)).toBe(clients[0]!.frames.at(-1));
    expect(world.tables.watcherCount(key)).toBe(0);
    expect(fay.cupFrames().length).toBe(had);
    expect(world.tables.watcherCount(second.key)).toBe(1);

    // The same table opened again is not watched by those who watched it before.
    world.open();
    world.clock.advance(DEAL_PAUSE);
    expect(world.tables.watcherCount(key)).toBe(0);
    expect(eve.cupFrames().at(-1)!.type).toBe("CUP_TABLE_CLOSED");
    // And the connection is free to watch: the other table, or this one again.
    expect(eve.watch(second.key)).toMatchObject({ ok: true });
    expect(eve.watch(key)).toMatchObject({ ok: true });
    expect(world.tables.watcherCount(second.key)).toBe(1);
  });

  it("a slow watcher that is closed by the closing itself leaves nothing behind", async () => {
    const world = new NetWorld();
    const { key } = await inPlay(world);
    const [eve, fay] = (await world.connectAll(["ivy", "joe"])) as [Client, Client];
    eve.watch(key);
    fay.watch(key);
    eve.buffered = 524_289;

    world.tables.dispose(key);

    expect(eve.closedWith?.code).toBe(4007);
    expect(fay.cupFrames().at(-1)!.type).toBe("CUP_TABLE_CLOSED");
    expect(world.tables.watcherCount(key)).toBe(0);
    expect(world.logged).toEqual([]);
  });

  it("stopping the registry closes every table for those who watch as for those who sit", async () => {
    const world = new NetWorld();
    const first = world.open();
    const second = world.open(SECOND);
    const [eve, fay] = (await world.connectAll(["ivy", "joe"])) as [Client, Client];
    eve.watch(first);
    fay.watch(second);

    world.tables.stop();

    expect([eve, fay].map((watcher) => watcher.cupFrames().at(-1))).toMatchObject([
      { type: "CUP_TABLE_CLOSED", tableNo: 7 },
      { type: "CUP_TABLE_CLOSED", tableNo: 8 }
    ]);
    expect(world.tables.watcherCount(first) + world.tables.watcherCount(second)).toBe(0);
  });
});

describe("an account that watches and is given a seat", () => {
  it("stops watching, on every connection it has, and each is told so before it is sent its table", async () => {
    const world = new NetWorld();
    const first = await inPlay(world);
    const second = await inPlay(world, SECOND);
    const [ivy, tablet, phone, joe] = [await world.connect("ivy"), await world.connect("ivy"), await world.connect("ivy"), await world.connect("joe")];
    ivy.watch(first.key);
    tablet.watch(second.key);
    joe.watch(first.key);
    const had = [ivy, tablet, phone, joe].map((client) => client.cupFrames().length);

    const third = world.open({ tableNo: 9, people: ["ivy", null, null, null], startsIn: 60_000 });

    expect(typesOf(ivy, had[0])).toEqual(["CUP_TABLE_WATCH_ENDED", "CUP_TABLE"]);
    expect(typesOf(tablet, had[1])).toEqual(["CUP_TABLE_WATCH_ENDED", "CUP_TABLE"]);
    // A connection that watched nothing is only sent the table.
    expect(typesOf(phone, had[2])).toEqual(["CUP_TABLE"]);
    expect(ivy.watchesEnded()).toEqual([{ type: "CUP_TABLE_WATCH_ENDED", ...first.key, reason: "seated" }]);
    expect(tablet.watchesEnded()).toEqual([{ type: "CUP_TABLE_WATCH_ENDED", ...second.key, reason: "seated" }]);
    expect(ivy.table()!.view).toMatchObject({ ...third, you: { seat: 0 } });

    // Nothing more of the tables they watched; whoever else watches goes on watching.
    moveAt(first.clients);
    moveAt(second.clients);
    expect(typesOf(ivy, had[0])).toEqual(["CUP_TABLE_WATCH_ENDED", "CUP_TABLE"]);
    expect(typesOf(tablet, had[1])).toEqual(["CUP_TABLE_WATCH_ENDED", "CUP_TABLE"]);
    expect(typesOf(joe, had[3])).toEqual(["CUP_TABLE_PUBLIC"]);
    expect(world.tables.watcherCount(first.key)).toBe(1);
    expect(world.tables.watcherCount(second.key)).toBe(0);
    expect(ivy.watch(first.key)).toMatchObject({ ok: false, code: "CUP_TABLE_WATCH_STILL_PLAYING" });
  });

  it("whichever seat it is given: every account of the new table that watched stops watching and is told", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const four = await world.connectAll(OTHERS);
    four.forEach((client) => client.watch(key));
    const had = four.map((client) => client.cupFrames().length);

    world.open(SECOND);
    moveAt(clients);

    four.forEach((client, index) => expect(typesOf(client, had[index]), client.userId).toEqual(["CUP_TABLE_WATCH_ENDED", "CUP_TABLE"]));
    expect(four.map((client) => client.table()!.view.you.seat)).toEqual([0, 1, 2, 3]);
    expect(world.tables.watcherCount(key)).toBe(0);
  });

  it("a connection that watches nothing by then is told nothing of watching: it said it stopped, or the table it watched was disposed of", async () => {
    const world = new NetWorld();
    const first = await inPlay(world);
    const second = await inPlay(world, SECOND);
    const [ivy, joe] = (await world.connectAll(["ivy", "joe"])) as [Client, Client];
    ivy.watch(first.key);
    ivy.unwatch();
    joe.watch(second.key);
    world.tables.dispose(second.key);
    const had = [ivy, joe].map((client) => client.cupFrames().length);

    world.open({ tableNo: 9, people: ["ivy", "joe", null, null] });

    expect(typesOf(ivy, had[0])).toEqual(["CUP_TABLE"]);
    expect(typesOf(joe, had[1])).toEqual(["CUP_TABLE"]);
    expect([ivy, joe].flatMap((client) => client.watchesEnded())).toEqual([]);
  });

  it("a table that cannot be opened ends nobody's watching", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const ivy = await world.connect("ivy");
    ivy.watch(key);
    const had = ivy.cupFrames().length;

    expect(() => world.open({ tableNo: 9, people: ["ivy", null, null, null], rounds: 0 })).toThrow(/rounds/);
    expect(() => world.open({ tableNo: 9, people: ["ivy", "ann", null, null] })).toThrow(/ann still sits/);
    moveAt(clients);

    expect(typesOf(ivy, had)).toEqual(["CUP_TABLE_PUBLIC"]);
    expect(world.tables.watcherCount(key)).toBe(1);
  });

  it("a former player watches on when its own finished table is disposed of, until it is seated again", async () => {
    const world = new NetWorld();
    const first = await inPlay(world, { rounds: 1 });
    const second = await inPlay(world, SECOND);
    const ann = first.clients[0]!;
    world.play(first.clients, () => isOver(ann));
    ann.watch(second.key);
    const had = ann.cupFrames().length;

    world.tables.dispose(first.key);
    nextUpdate(world, second.clients);

    expect(typesOf(ann, had)).toEqual(["CUP_TABLE_CLOSED", "CUP_TABLE_PUBLIC"]);
    expect(ann.closedTables().at(-1)).toMatchObject(first.key);
    expect(world.tables.watcherCount(second.key)).toBe(1);

    const next = world.open({ stage: 1, tableNo: 3, startsIn: MOVE_CLOCK });

    expect(typesOf(ann, had).slice(2)).toEqual(["CUP_TABLE_WATCH_ENDED", "CUP_TABLE"]);
    expect(ann.table()!.view).toMatchObject(next);
    expect(world.tables.watcherCount(second.key)).toBe(0);
  });
});
