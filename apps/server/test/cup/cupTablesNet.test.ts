import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { CUP_SLOW_CLIENT_BYTES } from "../../src/cup/CupTables.js";
import { isOver, NetWorld, type Client, type TableMessage } from "./netWorld.js";
import { DEAL_PAUSE, FOUR, MOVE_CLOCK, PACE, TIMED_OUT, tilesIn } from "./tableWorld.js";
import { publicKeyOf } from "./keys.js";

/**
 * A cup table as its players meet it: over a socket, through the gateway.
 * Every test here is a client's: it connects, is sent frames and sends frames.
 */

const ROOM_TYPES = ["WELCOME", "CHAT_HISTORY", "LOBBY_STATE", "ERROR", "PONG"];

/** A table of four people, all connected, with the first turn open. */
async function inPlay(world: NetWorld, people: readonly (string | null)[] = FOUR) {
  const names = people.filter((userId): userId is string => userId !== null);
  const clients = await world.connectAll(names);
  const key = world.open({ people });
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

const turnIdOf = (client: Client): string => client.table()!.view.game.turnId!;
const seatOf = (client: Client): cup.SeatNo => client.table()!.view.you.seat;
const versionsOf = (client: Client): number[] => client.tables().map((message) => message.v);

/** All that every client was told of its table and all that is pending: to prove that something changed nothing. */
const sightOf = (world: NetWorld, clients: readonly Client[]): string =>
  JSON.stringify({
    told: clients.map((client) => client.told()),
    timers: world.clock.pendingTimers(),
    next: world.clock.nextFireAt()
  });

describe("a client that does not name the cup capability", () => {
  it("is never sent a cup message, not through a whole match at its own table", async () => {
    const world = new NetWorld();
    const old = await world.connect("ann", { cup: false });
    const others = await world.connectAll(["ben", "cid", "dan"]);
    world.open();

    world.play(others, () => isOver(others[0]!));

    expect(old.types().filter((type) => !ROOM_TYPES.includes(type))).toEqual([]);
    expect(old.frames.join("")).not.toContain("CUP_");
    expect(others[0]!.tables().length).toBeGreaterThan(50);
  });

  it("is answered as for any message the server does not know when it sends a cup request, and nothing changes", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const mover = onTurn(clients)!;
    const userId = FOUR[clients.indexOf(mover)]!;
    const old = await world.connect(userId, { cup: false });
    const before = sightOf(world, clients);

    old.say({ type: "CUP_TABLE_BID", requestId: "r1", table: key, turnId: turnIdOf(mover), bid: 1 });

    expect(JSON.parse(old.frames.at(-1)!)).toMatchObject({ type: "ERROR", code: "INVALID_MESSAGE" });
    expect(sightOf(world, clients)).toBe(before);
  });
});

describe("the table opens by itself", () => {
  it("a connection that is already there is sent the table as it is opened: its seat, the countdown, no tile", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);

    const key = world.open({ startsIn: 60_000 });

    clients.forEach((client, seat) => {
      expect(client.tables()).toHaveLength(1);
      const message = client.table()!;
      expect(message).toMatchObject({ type: "CUP_TABLE", serverNow: world.clock.now(), events: [] });
      expect(message.view).toMatchObject({ ...key, moment: { kind: "countdown", startsAt: world.clock.now() + 60_000 } });
      expect(message.view.you).toEqual({ seat, hand: [] });
      expect(message.view.seats.map((at) => (at.kind === "user" ? [at.publicKey, at.presence] : "bot"))).toEqual(
        FOUR.map((userId) => [publicKeyOf(userId), "online"])
      );
      expect(tilesIn(message)).toEqual([]);
      expect("result" in message).toBe(false);
    });
  });

  it("a connection that opens later is sent the table at once, with its own hand", async () => {
    const world = new NetWorld();
    world.open();
    world.clock.advance(DEAL_PAUSE + 5_000);

    const ben = await world.connect("ben");

    expect(ben.tables()).toHaveLength(1);
    expect(ben.table()).toMatchObject({ serverNow: world.clock.now(), events: [], view: { moment: { kind: "play" }, you: { seat: 1 } } });
    expect(ben.table()!.view.you.hand).toHaveLength(7);
    expect(ben.table()!.view.game.turnId).toBeDefined();
  });

  it("a second device of the account is sent the same table, and from then on the same bytes", async () => {
    const world = new NetWorld();
    const { clients } = await inPlay(world);
    const first = clients[0]!;

    const second = await world.connect("ann");

    expect(second.tables()).toHaveLength(1);
    expect({ ...second.table()!, events: [] }).toEqual({ ...first.table()!, events: [] });
    expect(second.table()!.events).toEqual([]);

    const firstHad = first.frames.length;
    const secondHad = second.frames.length;
    world.play(clients, () => first.table()!.view.game.currentRound === 2);
    expect(first.told(firstHad).length).toBeGreaterThan(40);
    expect(second.told(secondHad)).toEqual(first.told(firstHad));
  });

  it("a connection opened again in the middle of a turn finds the same turn, what is left of its clock and its hand", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const mover = onTurn(clients)!;
    const before = mover.table()!;
    world.clock.advance(10_000);

    mover.drop();
    world.clock.advance(5_000);
    const back = await world.connect(FOUR[clients.indexOf(mover)]!);

    const after = back.table()!;
    expect(after.view.game.turnId).toBe(before.view.game.turnId);
    expect(after.view.game.deadlineAt).toBe(before.view.game.deadlineAt);
    expect(after.view.game.deadlineAt! - after.serverNow).toBe(MOVE_CLOCK - 15_000);
    expect(after.view.you).toEqual(before.view.you);
    expect(after.v).toBeGreaterThan(before.v);
    expect(back.bid(key, turnIdOf(back), 1)).toMatchObject({ ok: true });
  });

  it("an account without a seat and a guest are sent nothing of it", async () => {
    const world = new NetWorld();
    const stranger = await world.connect("eve");
    const guest = await world.connect(undefined);
    const { clients } = await inPlay(world);
    const late = await world.connect("zed");

    world.play(clients, () => isOver(clients[0]!));

    for (const client of [stranger, guest, late]) {
      expect(client.cupFrames()).toEqual([]);
    }
  });

  it("two tables at once: each account is sent its own table and no other", async () => {
    const world = new NetWorld();
    const here = await world.connectAll(FOUR);
    const there = await world.connectAll(["eve", "fay", "gus", "hal"]);
    const first = world.open({ tableNo: 1 });
    const second = world.open({ tableNo: 2, people: ["eve", "fay", "gus", "hal"] });

    world.play([...here, ...there], () => isOver(here[0]!) && isOver(there[0]!));

    for (const client of here) {
      expect(new Set(client.tables().map((message) => message.view.tableNo))).toEqual(new Set([first.tableNo]));
    }
    for (const client of there) {
      expect(new Set(client.tables().map((message) => message.view.tableNo))).toEqual(new Set([second.tableNo]));
    }
    expect(world.sink.results.map((result) => result.tableNo).sort()).toEqual([1, 2]);
  });
});

describe("after every update", () => {
  it("each connection of each seated account is sent its own view once, under the next version", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    const tablet = await world.connect("ann");
    world.open();

    world.play(clients, () => isOver(clients[0]!));

    const versions = versionsOf(clients[0]!);
    expect(versions.length).toBeGreaterThan(100);
    expect(versions).toEqual(versions.map((_, index) => versions[0]! + index));
    [...clients, tablet].forEach((client) => expect(versionsOf(client)).toEqual(versions));
    clients.forEach((client, seat) => {
      expect(new Set(client.tables().map((message) => message.view.you.seat))).toEqual(new Set([seat]));
    });
    expect(tablet.told()).toEqual(clients[0]!.told());
  });

  it("any one message is all there is to know: a connection opened at that instant is sent the same", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    world.open({ startsIn: 20_000 });
    const moments = new Set<string>();
    let compared = 0;

    for (let look = 0; !isOver(clients[1]!); look += 1) {
      world.play([clients[0]!, clients[1]!, clients[2]!], () => true);
      world.clock.advance(look % 7 === 0 ? 2_900 : 700);
      const known = clients[1]!.table()!;
      const probe = await world.connect("ben");
      expect({ ...probe.table()!, events: [] }).toEqual({ ...known, events: [], serverNow: world.clock.now() });
      probe.drop();
      moments.add(known.view.moment.kind);
      compared += 1;
    }

    expect([...moments].sort()).toEqual(["countdown", "dealing", "over", "play", "round_result"]);
    expect(compared).toBeGreaterThan(100);
  });

  it("the message says what happened by seat number: the bid, then the turn it opened", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const mover = onTurn(clients)!;
    const watcher = clients[(clients.indexOf(mover) + 2) % 4]!;
    const next = ((seatOf(mover) + 1) % 4) as cup.SeatNo;

    mover.bid(key, turnIdOf(mover), 1);
    expect(watcher.table()!.events).toEqual([{ type: "bid", seat: seatOf(mover), bid: 1 }]);
    expect(mover.table()!.events).toEqual(watcher.table()!.events);
    expect(watcher.table()!.view.seats[seatOf(mover)].bid).toBe(1);

    world.clock.advance(PACE.botPaceMs);
    expect(watcher.table()!.events).toEqual([{ type: "turn", seat: next }]);
    expect(watcher.table()!.view.game.currentPlayerIndex).toBe(next);
  });

  it("a move by a clock that ran out is told as a timeout and the bid made for the seat", async () => {
    const world = new NetWorld();
    const { clients } = await inPlay(world);
    const mover = onTurn(clients)!;

    world.clock.advance(TIMED_OUT);

    expect(clients[0]!.table()!.events).toEqual([
      { type: "timeout", seat: seatOf(mover) },
      { type: "bid", seat: seatOf(mover), bid: clients[0]!.table()!.view.seats[seatOf(mover)].bid }
    ]);
  });

  it("no frame of a whole match names a player the way the game does, or the rooms' inactivity", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(["ann", "ben", "cid"]);
    world.open({ people: ["ann", "ben", "cid", null] });

    // Ben never moves: his clock runs out, the autopilot takes his seat, the game counts him inactive.
    world.play([clients[0]!, clients[2]!], () => isOver(clients[0]!));

    const kinds = new Set(clients[1]!.tables().flatMap((message) => message.events.map((event) => event.type)));
    expect([...kinds].sort()).toEqual(["bid", "move", "timeout", "trick", "turn"]);
    for (const word of ["playerId", "AUTO_PLAY", "PLAYER_", "ROUND_RESULT", "GAME_OVER", "TURN_", "viewerPlayerId", "gameId", "inactiveScore", "timeoutsInARow"]) {
      expect(clients[1]!.told().join(""), word).not.toContain(word);
    }
  });

  it("the versions of a table rebuilt after a crash go on above those before it", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    const key = world.open();
    world.play(clients, () => world.sink.checkpoints.length === 1);
    const before = clients[0]!.table()!.v;

    world.tables.dispose(key);
    world.restore(world.sink.checkpoints[0]!, { dealAttempt: 1 });

    const rebuilt = clients[0]!.table()!;
    expect(rebuilt.view.game.currentRound).toBe(2);
    expect(rebuilt.v).toBeGreaterThan(clients[0]!.closedTables()[0]!.v);
    expect(clients[0]!.closedTables()[0]!.v).toBeGreaterThan(before);
    world.play(clients, () => isOver(clients[0]!));
    const versions = clients[0]!.cupFrames().flatMap((frame) => ("v" in frame ? [frame.v] : []));
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
    expect(new Set(versions).size).toBe(versions.length);
  });
});

describe("a request", () => {
  it("a bid, a move and \"I'm back\" are each answered ok once, under the request's id, after the table shows it", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const mover = onTurn(clients)!;
    const repliesBefore = clients.map((client) => client.replies().length);

    mover.say({ type: "CUP_TABLE_BID", requestId: "my-bid", table: key, turnId: turnIdOf(mover), bid: 1 });

    expect(mover.cupFrames().slice(-2)).toMatchObject([
      { type: "CUP_TABLE", events: [{ type: "bid", seat: seatOf(mover), bid: 1 }] },
      { type: "CUP_TABLE_REPLY", requestId: "my-bid", ok: true }
    ]);
    expect(mover.replies().at(-1)).toEqual({ type: "CUP_TABLE_REPLY", requestId: "my-bid", ok: true });
    clients.forEach((client, index) => {
      expect(client.replies().length - repliesBefore[index]!).toBe(client === mover ? 1 : 0);
    });

    expect(mover.resume(key, "back")).toEqual({ type: "CUP_TABLE_REPLY", requestId: "back", ok: true });

    world.play(clients, () => clients[0]!.table()!.view.game.phase === "playing" && onTurn(clients) !== undefined);
    const player = onTurn(clients)!;
    const hand = player.table()!.view.you.hand;
    expect(player.act()).toBe(true);
    expect(player.replies().at(-1)).toMatchObject({ ok: true });
    expect(player.table()!.view.you.hand).toHaveLength(hand.length - 1);
  });

  it("sent again is answered the same and changes nothing, whatever it says the second time", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const mover = onTurn(clients)!;
    const first = mover.bid(key, turnIdOf(mover), 2, "once");
    world.clock.advance(PACE.botPaceMs);
    const before = sightOf(world, clients);

    const copy = mover.bid(key, "0.1", 2, "once");
    const other = mover.bid(key, turnIdOf(mover), 5, "once");
    const resumed = mover.resume(key, "once");

    expect(first).toEqual({ type: "CUP_TABLE_REPLY", requestId: "once", ok: true });
    expect([copy, other, resumed]).toEqual([first, first, first]);
    expect(sightOf(world, clients)).toBe(before);
    expect(clients[0]!.table()!.view.seats[seatOf(mover)].bid).toBe(2);
  });

  it("refused once stays refused when sent again, even when the table would take it by then", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const first = onTurn(clients)!;
    const second = clients[(clients.indexOf(first) + 1) % 4]!;

    // The second bidder asks for the turn that is not open yet.
    const early = second.bid(key, "0.2", 3, "early");
    first.bid(key, turnIdOf(first), 1);
    world.clock.advance(PACE.botPaceMs);
    expect(onTurn(clients)).toBe(second);
    expect(turnIdOf(second)).toBe("0.2");
    const before = sightOf(world, clients);

    const again = second.bid(key, "0.2", 3, "early");

    expect(early).toEqual({ type: "CUP_TABLE_REPLY", requestId: "early", ok: false, code: "CUP_TABLE_TURN_PASSED" });
    expect(again).toEqual(early);
    expect(sightOf(world, clients)).toBe(before);
    expect(second.bid(key, "0.2", 3, "in-time")).toMatchObject({ ok: true });
  });

  it("remembers the last 64 answers to each account, so requests without end cannot grow a table without end", async () => {
    // The gateway's own budget stops a burst long before this; over a turn of 30 seconds it lets hundreds through.
    const world = new NetWorld({ messageBudget: { burst: 1000, refillPerSecond: 20, closeAfterRejected: 100 } });
    const { clients, key } = await inPlay(world);
    const first = onTurn(clients)!;
    const second = clients[(clients.indexOf(first) + 1) % 4]!;
    const third = clients[(clients.indexOf(first) + 2) % 4]!;

    // Asked before its turn is open, and then 63 more requests: 64 answers.
    expect(second.bid(key, "0.2", 3, "early")).toMatchObject({ ok: false });
    for (let sent = 0; sent < 63; sent += 1) {
      second.bid(key, "0.9", 1, `more-${sent}`);
    }
    // Another account's requests are not counted with them.
    for (let sent = 0; sent < 10; sent += 1) {
      third.bid(key, "0.9", 1, `other-${sent}`);
    }
    first.bid(key, turnIdOf(first), 1);
    world.clock.advance(PACE.botPaceMs);
    expect(turnIdOf(second)).toBe("0.2");

    // The oldest of the 64 is still known, and asking it again does not make it newer.
    expect(second.bid(key, "0.2", 3, "early")).toMatchObject({ ok: false, code: "CUP_TABLE_TURN_PASSED" });
    // The 65th pushes it out: asked again it is a new request, and the turn is open by now.
    second.bid(key, "0.9", 1, "the-65th");
    expect(second.bid(key, "0.2", 3, "early")).toMatchObject({ ok: true });
  });

  it.each<[string, (ctx: { world: NetWorld; clients: Client[]; key: cup.TableKey; mover: Client; idle: Client }) => Promise<unknown> | unknown, object]>([
    [
      "for a table that is not being played",
      ({ key, mover }) => mover.bid({ ...key, stage: 3 }, turnIdOf(mover), 1, "r1"),
      { requestId: "r1", ok: false, code: "CUP_TABLE_NOT_SEATED" }
    ],
    [
      "from an account that has no seat",
      async ({ world, key, mover }) => (await world.connect("eve")).bid(key, turnIdOf(mover), 1, "r1"),
      { requestId: "r1", ok: false, code: "CUP_TABLE_NOT_SEATED" }
    ],
    [
      "from a guest",
      async ({ world, key, mover }) => (await world.connect(undefined)).bid(key, turnIdOf(mover), 1, "r1"),
      { requestId: "r1", ok: false, code: "CUP_TABLE_SIGN_IN_REQUIRED" }
    ],
    [
      "from a guest, whatever it holds",
      async ({ world }) => (await world.connect(undefined)).ask({ type: "CUP_TABLE_BID", requestId: "r1", bid: "x" }),
      { requestId: "r1", ok: false, code: "CUP_TABLE_SIGN_IN_REQUIRED" }
    ],
    [
      "with a bid no game has",
      ({ key, mover }) => mover.bid(key, turnIdOf(mover), 8, "r1"),
      { requestId: "r1", ok: false, code: "CUP_TABLE_BAD_REQUEST" }
    ],
    [
      "without a table",
      ({ mover }) => mover.ask({ type: "CUP_TABLE_BID", requestId: "r1", turnId: turnIdOf(mover), bid: 1 }),
      { requestId: "r1", ok: false, code: "CUP_TABLE_BAD_REQUEST" }
    ],
    [
      "of a kind the table does not know",
      ({ key, mover }) => mover.ask({ type: "CUP_TABLE_PEEK", requestId: "r1", table: key, seat: 2 }),
      { requestId: "r1", ok: false, code: "CUP_TABLE_BAD_REQUEST" }
    ],
    [
      "whose id is not a string",
      ({ key, mover }) => mover.ask({ type: "CUP_TABLE_BID", requestId: ["r1"], table: key, turnId: turnIdOf(mover), bid: 1 }),
      { ok: false, code: "CUP_TABLE_BAD_REQUEST" }
    ],
    [
      "that cannot be read but has the longest id there is",
      ({ mover }) => mover.ask({ type: "CUP_TABLE_RESUME", requestId: "r".repeat(128), table: "mine" }),
      { requestId: "r".repeat(128), ok: false, code: "CUP_TABLE_BAD_REQUEST" }
    ],
    [
      "whose id is too long to repeat",
      ({ key, mover }) => mover.ask({ type: "CUP_TABLE_RESUME", requestId: "r".repeat(129), table: key, bid: "x" }),
      { ok: false, code: "CUP_TABLE_BAD_REQUEST" }
    ],
    [
      "from the seat whose turn it is not",
      ({ key, mover, idle }) => idle.bid(key, turnIdOf(mover), 1, "r1"),
      { requestId: "r1", ok: false, code: "CUP_TABLE_NOT_YOUR_TURN" }
    ],
    [
      "for a turn that is over",
      ({ key, mover }) => mover.bid(key, "0.0", 1, "r1"),
      { requestId: "r1", ok: false, code: "CUP_TABLE_TURN_PASSED" }
    ],
    [
      "to play a tile in the bidding",
      ({ key, mover }) => mover.move(key, turnIdOf(mover), mover.table()!.view.you.hand[0]!, undefined, "r1"),
      { requestId: "r1", ok: false, code: "CUP_TABLE_MOVE_REJECTED" }
    ]
  ])("%s is refused with a code, and nothing changes", async (_what, send, refusal) => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const mover = onTurn(clients)!;
    const idle = clients[(clients.indexOf(mover) + 2) % 4]!;
    const before = sightOf(world, clients);

    const answer = await send({ world, clients, key, mover, idle });

    expect(answer).toEqual({ type: "CUP_TABLE_REPLY", ...refusal });
    expect("requestId" in (answer as object)).toBe("requestId" in refusal);
    expect(sightOf(world, clients)).toBe(before);
    // The turn is still the mover's to take.
    expect(mover.bid(key, turnIdOf(mover), 1)).toMatchObject({ ok: true });
  });

  it("for another live table, where the account has no seat, is refused, and neither table changes", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const others = await world.connectAll(["eve", "fay", "gus", "hal"]);
    const other = world.open({ tableNo: 8, people: ["eve", "fay", "gus", "hal"] });
    world.clock.advance(DEAL_PAUSE);
    world.clock.runUntil(() => onTurn(others) !== undefined);
    const mover = onTurn(clients)!;
    const theirs = onTurn(others)!;
    const before = sightOf(world, [...clients, ...others]);

    // Each asks for the other's table with a turn that is open there, and one of them as "I'm back".
    expect(mover.bid(other, turnIdOf(theirs), 1, "r1")).toEqual({ type: "CUP_TABLE_REPLY", requestId: "r1", ok: false, code: "CUP_TABLE_NOT_SEATED" });
    expect(theirs.bid(key, turnIdOf(mover), 1)).toMatchObject({ ok: false, code: "CUP_TABLE_NOT_SEATED" });
    expect(theirs.resume(key)).toMatchObject({ ok: false, code: "CUP_TABLE_NOT_SEATED" });

    expect(sightOf(world, [...clients, ...others])).toBe(before);
  });

  it("is refused after the turn's clock ran out, in the instant before the server moves for the seat", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const mover = onTurn(clients)!;
    world.clock.advance(MOVE_CLOCK + 0.5);
    const before = sightOf(world, clients);

    expect(mover.bid(key, turnIdOf(mover), 1)).toMatchObject({ ok: false, code: "CUP_TABLE_TURN_PASSED" });
    expect(sightOf(world, clients)).toBe(before);
  });

  it("is refused while the table counts down, shows a deal or shows a round's result: no turn is open", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    const key = world.open({ startsIn: 30_000 });

    expect(clients[0]!.bid(key, "0.1", 1)).toMatchObject({ ok: false, code: "CUP_TABLE_NOT_YOUR_TURN" });
    world.clock.advance(30_000);
    expect(clients[0]!.table()!.view.moment.kind).toBe("dealing");
    expect(clients[0]!.bid(key, "0.1", 1)).toMatchObject({ ok: false, code: "CUP_TABLE_NOT_YOUR_TURN" });

    world.play(clients, () => clients[0]!.table()!.view.moment.kind === "round_result");
    expect(clients[0]!.bid(key, "0.1", 1)).toMatchObject({ ok: false, code: "CUP_TABLE_NOT_YOUR_TURN" });
    expect(clients[0]!.move(key, "0.1", { side1: 0, side2: 0 })).toMatchObject({ ok: false, code: "CUP_TABLE_NOT_YOUR_TURN" });
  });

  it("a tile the seat does not hold is refused, and the tile is not played", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    world.play(clients, () => clients[0]!.table()!.view.game.phase === "playing" && onTurn(clients) !== undefined);
    const mover = onTurn(clients)!;
    const held = new Set(tilesIn(mover.table()!.view.you.hand));
    const foreign = Array.from({ length: 49 }, (_, n) => ({ side1: Math.floor(n / 7), side2: n % 7 })).find(
      (tile) => tile.side1 <= tile.side2 && !held.has(`${tile.side1}-${tile.side2}`) && !held.has(`${tile.side2}-${tile.side1}`)
    )!;
    const before = sightOf(world, clients);

    const answer = mover.move(key, turnIdOf(mover), foreign);

    expect(answer).toMatchObject({ ok: false, code: "CUP_TABLE_MOVE_REJECTED" });
    expect(sightOf(world, clients)).toBe(before);
  });

  it("\"I'm back\" takes the seat back from the autopilot, and the table is told", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const away = onTurn(clients)!;
    const others = clients.filter((client) => client !== away);
    const controlSeen = (): string => {
      const at = others[0]!.table()!.view.seats[seatOf(away)];
      return at.kind === "user" ? at.control : "bot";
    };
    world.play(others, () => controlSeen() === "autopilot");
    const told = others[0]!.tables().length;

    expect(away.resume(key)).toMatchObject({ ok: true });

    expect(controlSeen()).toBe("player");
    expect(others[0]!.tables().length).toBe(told + 1);
    expect(others[0]!.table()!.events).toEqual([]);
  });

  it("for the table an account sat at before never reaches the one it sits at now", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    world.tables.dispose(key);
    const next = world.open({ stage: 1, tableNo: 3 });
    world.clock.advance(DEAL_PAUSE);
    world.clock.runUntil(() => onTurn(clients) !== undefined);
    const mover = onTurn(clients)!;
    const before = sightOf(world, clients);

    expect(mover.bid(key, turnIdOf(mover), 1)).toMatchObject({ ok: false, code: "CUP_TABLE_NOT_SEATED" });
    expect(sightOf(world, clients)).toBe(before);
    expect(mover.bid(next, turnIdOf(mover), 1)).toMatchObject({ ok: true });
  });
});

describe("a request whose id is the empty string", () => {
  it("is refused without an id: an answer repeats only an id that is one", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const mover = onTurn(clients)!;

    const answer = mover.ask({ type: "CUP_TABLE_RESUME", requestId: "", table: key });

    expect(answer).toEqual({ type: "CUP_TABLE_REPLY", ok: false, code: "CUP_TABLE_BAD_REQUEST" });
  });
});

describe("presence follows the account", () => {
  const presenceSeen = (by: Client, seat: number): string => {
    const at = by.table()!.view.seats[seat]!;
    return at.kind === "user" ? at.presence : "bot";
  };

  it("online with its first signed-in cup connection, offline when the last one closes, whatever the device", async () => {
    const world = new NetWorld();
    world.open({ startsIn: 60_000 });
    const ben = await world.connect("ben");
    expect([0, 1, 2, 3].map((seat) => presenceSeen(ben, seat))).toEqual(["offline", "online", "offline", "offline"]);
    const told = (): number => ben.tables().length;

    let had = told();
    const phone = await world.connect("ann");
    expect(told()).toBe(had + 1);
    expect(presenceSeen(ben, 0)).toBe("online");
    expect(presenceSeen(phone, 0)).toBe("online");
    expect(ben.table()!.events).toEqual([]);

    had = told();
    const tablet = await world.connect("ann");
    phone.drop();
    expect(told()).toBe(had);
    expect(presenceSeen(ben, 0)).toBe("online");
    expect(presenceSeen(tablet, 0)).toBe("online");

    tablet.drop();
    expect(told()).toBe(had + 1);
    expect(presenceSeen(ben, 0)).toBe("offline");

    // Gone and back again: the account is online once more, and a table opened while it was away shows it away.
    const back = await world.connect("ann");
    expect(told()).toBe(had + 2);
    expect(presenceSeen(ben, 0)).toBe("online");
    back.drop();
    world.tables.stop();
    world.open({ startsIn: 60_000 });
    expect(presenceSeen(ben, 0)).toBe("offline");
  });

  it("a connection without the capability, a guest and a client that only took another's place change nothing", async () => {
    const world = new NetWorld();
    world.open({ startsIn: 60_000 });
    const ben = await world.connect("ben");
    const had = ben.tables().length;

    const old = await world.connect("ann", { cup: false });
    await world.connect(undefined);
    old.drop();
    expect(ben.tables().length).toBe(had);
    expect(presenceSeen(ben, 0)).toBe("offline");

    const phone = await world.connect("ann");
    const again = await world.connect("ann", { inPlaceOf: phone });
    expect(phone.closedWith?.code).toBe(4003);
    expect(ben.tables().length).toBe(had + 1);
    expect(presenceSeen(ben, 0)).toBe("online");
    expect(again.tables()).toHaveLength(1);
  });

  it("is shown as it is when the table opens, to those who are there and to those who come", async () => {
    const world = new NetWorld();
    const [ann, cid] = await world.connectAll(["ann", "cid"]);

    world.open({ startsIn: 60_000 });

    for (const client of [ann!, cid!]) {
      expect(client.tables()).toHaveLength(1);
      expect([0, 1, 2, 3].map((seat) => presenceSeen(client, seat))).toEqual(["online", "offline", "online", "offline"]);
    }
    expect(world.logged).toEqual([]);
  });

  it("a seat nobody is connected to is still played to the end", async () => {
    const world = new NetWorld();
    world.open();

    world.clock.runUntil(() => world.sink.results.length === 1);

    expect(world.sink.results[0]!.ranking).toHaveLength(4);
  });
});

describe("a connection that cannot keep up", () => {
  it("is closed with the resync code at the next table message, and the others are told in order", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const mover = onTurn(clients)!;
    const slow = clients[(clients.indexOf(mover) + 1) % 4]!;
    const others = clients.filter((client) => client !== slow);
    const had = slow.frames.length;
    const before = versionsOf(others[0]!).at(-1)!;

    slow.buffered = CUP_SLOW_CLIENT_BYTES;
    mover.bid(key, turnIdOf(mover), 1);
    expect(slow.closedWith).toBeUndefined();
    expect(slow.frames.length).toBe(had + 1);

    slow.buffered = CUP_SLOW_CLIENT_BYTES + 1;
    world.clock.advance(PACE.botPaceMs);

    expect(slow.closedWith).toEqual({ code: 4007, reason: "resync" });
    expect(slow.frames.length).toBe(had + 1);
    for (const client of others) {
      // The bid, the turn that opened, then the seat shown offline: three messages, in that order.
      expect(versionsOf(client).slice(-3)).toEqual([before + 1, before + 2, before + 3]);
      const [, opened, left] = client.tables().slice(-3) as [TableMessage, TableMessage, TableMessage];
      expect(opened.events).toEqual([{ type: "turn", seat: seatOf(slow) }]);
      expect(opened.view.seats[seatOf(slow)]).toMatchObject({ presence: "online" });
      expect(left.view.seats[seatOf(slow)]).toMatchObject({ presence: "offline" });
    }
  });

  it("connects again and is sent the table whole", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const mover = onTurn(clients)!;
    const slow = clients[(clients.indexOf(mover) + 2) % 4]!;
    slow.buffered = CUP_SLOW_CLIENT_BYTES * 2;
    mover.bid(key, turnIdOf(mover), 1);
    expect(slow.closedWith?.code).toBe(4007);

    const back = await world.connect(FOUR[clients.indexOf(slow)]!);

    expect(back.tables()).toHaveLength(1);
    expect(back.table()!.view.seats[seatOf(mover)].bid).toBe(1);
    expect({ ...back.table()!.view, you: undefined }).toEqual({ ...mover.table()!.view, you: undefined });
  });
});

describe("the limit of a connection that cannot keep up, in bytes", () => {
  it("with 524 288 bytes unsent a connection is still sent the next table message; with 524 289 it is closed", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const mover = onTurn(clients)!;
    const [atTheLimit, overIt] = clients.filter((client) => client !== mover) as [Client, Client, Client];
    const had = [atTheLimit.told().length, overIt.told().length];

    atTheLimit.buffered = 524_288;
    overIt.buffered = 524_289;
    mover.bid(key, turnIdOf(mover), 1);

    // The one at the limit is sent the bid, and then the other's seat shown offline.
    expect(atTheLimit.closedWith).toBeUndefined();
    expect(atTheLimit.told().length).toBe(had[0]! + 2);
    expect(overIt.closedWith).toEqual({ code: 4007, reason: "resync" });
    expect(overIt.told().length).toBe(had[1]!);
  });
});

describe("a table that is over, and one that is gone", () => {
  it("the last message carries the result for everyone, and the conductor is handed the full one once", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(["ann", "ben", "cid"]);
    const key = world.open({ people: ["ann", "ben", "cid", null] });

    world.play(clients, () => isOver(clients[0]!));

    expect(world.sink.results).toHaveLength(1);
    const full = world.sink.results[0]!;
    expect(full).toMatchObject(key);
    for (const client of clients) {
      const last = client.table()!;
      expect(last.result).toEqual(cup.tableResultView(full, last.view.seats));
      expect(last.view.moment).toEqual({ kind: "over" });
      expect(client.tables().filter((message) => message.result !== undefined)).toHaveLength(1);
      expect(client.tables().filter((message) => message.view.moment.kind === "over")).toHaveLength(1);
    }
    expect(clients[0]!.table()!.result!.ranking.map((seat) => (seat.kind === "user" ? seat.place : "bot")).sort()).toEqual([1, 2, 3, "bot"]);
    expect(clients[0]!.frames.join("")).not.toContain("tieKey");
    expect(world.clock.pendingTimers()).toBe(0);
  });

  it("a connection that opens after the end is still sent the table and its result", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(["ann", "ben"]);
    world.open();
    world.play(clients, () => isOver(clients[0]!));

    const late = await world.connect("dan");

    expect(late.table()).toMatchObject({ events: [], view: { moment: { kind: "over" }, you: { seat: 3, hand: [] } } });
    expect(late.table()!.result).toEqual(clients[0]!.table()!.result);
    expect(late.bid({ cupId: late.table()!.view.cupId, stage: 0, tableNo: 7 }, "0.1", 1)).toMatchObject({ ok: false });
  });

  it("disposed of, it is closed for its connections and leaves nothing behind", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const last = clients[0]!.table()!.v;
    expect(world.tables.size).toBe(1);
    expect(world.clock.pendingTimers()).toBeGreaterThan(0);

    world.tables.dispose(key);

    for (const client of clients) {
      expect(client.cupFrames().at(-1)).toEqual({ type: "CUP_TABLE_CLOSED", ...key, v: last + 1 });
    }
    expect(world.tables.size).toBe(0);
    expect(world.clock.pendingTimers()).toBe(0);

    const had = clients.map((client) => client.cupFrames().length);
    world.tables.dispose(key);
    world.tables.checkpointSaved(key, 1);
    world.clock.advance(10 * MOVE_CLOCK);
    clients[1]!.drop();
    const late = await world.connect("ann");
    expect(clients[0]!.bid(key, "0.1", 1)).toMatchObject({ ok: false, code: "CUP_TABLE_NOT_SEATED" });
    expect(clients.map((client) => client.cupFrames().length - (client === clients[0] ? 1 : 0))).toEqual(had);
    expect(late.cupFrames()).toEqual([]);
    expect(world.sink.results).toEqual([]);
  });

  it("the accounts of a table that is gone can be seated again, and one that is not gone cannot", async () => {
    const world = new NetWorld();
    const { clients, key } = await inPlay(world);
    const before = sightOf(world, clients);

    expect(() => world.open({ stage: 1, tableNo: 2, people: ["eve", "fay", "ann", "gus"] })).toThrow(/ann/);
    expect(() => world.open()).toThrow("Cup table cup-2026-W51/0/7 is already open.");
    expect(() => world.open({ people: ["eve", "fay", "gus", "hal"] })).toThrow("Cup table cup-2026-W51/0/7 is already open.");
    expect(world.tables.size).toBe(1);
    expect(sightOf(world, clients)).toBe(before);

    world.tables.dispose(key);
    const next = world.open({ stage: 1, tableNo: 2, people: ["eve", "fay", "ann", "gus"] });

    expect(clients[0]!.table()!.view).toMatchObject({ ...next, you: { seat: 2 } });
    expect(clients[1]!.cupFrames().at(-1)!.type).toBe("CUP_TABLE_CLOSED");
  });

  it("a table that cannot be opened leaves nothing behind", async () => {
    const world = new NetWorld();
    const [ann] = await world.connectAll(["ann"]);

    expect(() => world.open({ people: ["ann", "ann", "cid", "dan"] })).toThrow();
    expect(() => world.open({ rounds: 0 })).toThrow();

    expect(world.tables.size).toBe(0);
    expect(world.clock.pendingTimers()).toBe(0);
    expect(ann!.cupFrames()).toEqual([]);
    world.open();
    expect(ann!.tables()).toHaveLength(1);
  });

  it("stopping the registry closes every table", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(["ann", "eve"]);
    world.open({ tableNo: 1 });
    world.open({ tableNo: 2, people: ["eve", "fay", "gus", "hal"] });

    world.tables.stop();

    expect(world.tables.size).toBe(0);
    expect(world.clock.pendingTimers()).toBe(0);
    expect(clients.map((client) => client.cupFrames().at(-1))).toMatchObject([
      { type: "CUP_TABLE_CLOSED", tableNo: 1 },
      { type: "CUP_TABLE_CLOSED", tableNo: 2 }
    ]);
  });
});

describe("the conductor's side", () => {
  it("is handed each checkpoint, and the next round waits for its word", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    const key = world.open();
    world.sink.hold = true;

    world.play(clients, () => world.sink.checkpoints.length === 1);
    world.clock.advance(10 * MOVE_CLOCK);

    expect(world.sink.checkpoints[0]).toMatchObject({ ...key, rounds: [{ round: 1 }] });
    expect(clients[0]!.table()!.view.moment).toEqual({ kind: "round_result", round: 1 });

    world.tables.checkpointSaved({ ...key, tableNo: 99 }, 1);
    world.tables.checkpointSaved(key, 2);
    expect(clients[0]!.table()!.view.moment).toEqual({ kind: "round_result", round: 1 });

    world.tables.checkpointSaved(key, 1);
    expect(clients[0]!.table()!.view.moment.kind).toBe("dealing");
    expect(clients[0]!.table()!.view.game.currentRound).toBe(2);
  });

  it("a conductor that fails does not stop the table, and the log says the table and the kind of failure only", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    world.open({ rounds: 1 });
    world.sink.throwOn = ["result"];

    world.play(clients, () => isOver(clients[0]!));

    expect(clients[0]!.table()!.result).toBeDefined();
    expect(world.logged).toEqual(["[cup] table cup-2026-W51/0/7: result failed (Error)"]);
  });

  it("a checkpoint the conductor failed on is not saved: the table waits, and the log holds no word of the failure's text", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    const key = world.open();
    world.sink.throwOn = ["checkpoint"];

    world.play(clients, () => world.sink.checkpoints.length === 1);
    world.clock.advance(10 * MOVE_CLOCK);

    expect(clients[0]!.table()!.view.moment).toEqual({ kind: "round_result", round: 1 });
    expect(world.logged).toEqual(["[cup] table cup-2026-W51/0/7: checkpoint failed (Error 57014)"]);
    world.tables.checkpointSaved(key, 1);
    expect(clients[0]!.table()!.view.game.currentRound).toBe(2);
  });
});

describe("whether an account plays at a cup table (J19: Classic asks before it seats anyone)", () => {
  it("is yes from the moment its table opens, already in the countdown, until the table is gone, and no for anyone else", () => {
    const world = new NetWorld();
    expect(world.tables.isPlaying("ann")).toBe(false);

    const key = world.open({ people: ["ann", "ben", null, null], startsIn: 60_000 });

    expect(world.tables.isPlaying("ann")).toBe(true);
    expect(world.tables.isPlaying("ben")).toBe(true);
    expect(world.tables.isPlaying("cid")).toBe(false);
    world.tables.dispose(key);
    expect(world.tables.isPlaying("ann")).toBe(false);
  });

  it("is no once the match is over, though the table stays live until its stage is over, and yes again at the next stage's", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    const done = world.open();
    world.open({ people: ["eve", "fay", null, null], tableNo: 2, startsIn: 60 * 60_000 });

    // Only Ann plays: the autopilot has the seats of the others, and they still play in the cup.
    world.play([clients[0]!], () => world.sink.checkpoints.length > 0);
    expect(FOUR.map((userId) => world.tables.isPlaying(userId))).toEqual([true, true, true, true]);
    world.play(clients, () => isOver(clients[0]!));

    expect(world.tables.publicViews(done.cupId)).toHaveLength(2);
    expect(FOUR.map((userId) => world.tables.isPlaying(userId))).toEqual([false, false, false, false]);
    expect(world.tables.isPlaying("eve")).toBe(true);

    world.tables.dispose(done);
    world.open({ people: ["ann", "gus", "hal", "ian"], stage: 1, startsIn: 60_000 });
    expect(world.tables.isPlaying("ann")).toBe(true);
  });

  it("is yes at a table rebuilt after a restart, for whoever the autopilot plays too", async () => {
    const world = new NetWorld();
    const [ann] = await world.connectAll(FOUR);
    const key = world.open();
    world.play([ann!], () => world.sink.checkpoints.length > 0);
    world.tables.dispose(key);

    world.restore(world.sink.checkpoints[0]!, { dealAttempt: 1 });

    expect(FOUR.map((userId) => world.tables.isPlaying(userId))).toEqual([true, true, true, true]);
  });
});
