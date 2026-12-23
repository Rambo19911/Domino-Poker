import { describe, expect, it, vi } from "vitest";

import { SaidTexts } from "../../src/chat/SaidTexts.js";
import { isOver, NetWorld, type Client } from "./netWorld.js";
import { DEAL_PAUSE, FOUR, type TableOptions } from "./tableWorld.js";
import { publicKeyOf } from "./keys.js";

/**
 * The chat of a cup table as its seats and its watchers meet it: over a
 * socket, through the gateway. Every test here is a client's: it writes a
 * line and reads the frames it and the others are sent.
 */

const OTHERS = ["eve", "fay", "gus", "hal"] as const;
const SECOND: TableOptions = { tableNo: 8, people: OTHERS };
/** One author, one line in this long. */
const TURN = 3_000;

/** A table with every person at it connected and its first deal on show. */
async function seated(world: NetWorld, options: TableOptions = {}) {
  const people = options.people ?? FOUR;
  const clients = await world.connectAll(people.filter((userId): userId is string => userId !== null));
  const key = world.open(options);
  return { clients, key };
}

/** Signed-in connections of the accounts named, all watching the table. */
async function watching(world: NetWorld, key: Parameters<Client["watch"]>[0], userIds: readonly string[]): Promise<Client[]> {
  const watchers = await world.connectAll(userIds);
  watchers.forEach((watcher) => expect(watcher.watch(key)).toMatchObject({ ok: true }));
  return watchers;
}

const typesOf = (client: Client, from = 0): string[] => client.cupFrames().slice(from).map((frame) => frame.type);
const textsOf = (client: Client): string[] => client.lines().map((line) => line.message.text);

/** All that every client was told and all that is pending: to prove that something changed nothing. */
const sightOf = (world: NetWorld, clients: readonly Client[]): string =>
  JSON.stringify({ told: clients.map((client) => client.told()), timers: world.clock.pendingTimers(), next: world.clock.nextFireAt() });

describe("a line written at a table", () => {
  it("by a seat reaches every connection of every seat and everyone who watches, the author too, as the same bytes, and then the author is answered", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);
    const [ann, ben] = clients as [Client, Client, Client, Client];
    const tablet = await world.connect("ben");
    const watchers = await watching(world, key, ["eve", "fay"]);
    const everyone = [...clients, tablet, ...watchers];
    const had = everyone.map((client) => client.frames.length);

    const stringify = vi.spyOn(JSON, "stringify");
    const reply = ann.chat(key, "good luck", "c1");
    const serialized = stringify.mock.calls.filter(([value]) => (value as { type?: string } | null)?.type === "CUP_TABLE_CHAT_MESSAGE");
    stringify.mockRestore();

    // The line is made into bytes once, however many are sent it.
    expect(serialized).toHaveLength(1);
    expect(reply).toEqual({ type: "CUP_TABLE_REPLY", requestId: "c1", ok: true });
    const line = ben.lines().at(-1)!;
    expect(line).toEqual({
      type: "CUP_TABLE_CHAT_MESSAGE",
      ...key,
      message: { id: line.message.id, at: world.clock.now(), text: "good luck", author: { role: "seat", publicKey: publicKeyOf("ann"), name: "ANN!", seat: 0 } }
    });
    expect(line.message.id).not.toBe("");
    // One frame each, the same bytes; the author's connection has its answer after it.
    expect(everyone.map((client, index) => client.frames.length - had[index]!)).toEqual([2, 1, 1, 1, 1, 1, 1]);
    expect(new Set(everyone.map((client, index) => client.frames[had[index]!])).size).toBe(1);
    expect(typesOf(ann).slice(-2)).toEqual(["CUP_TABLE_CHAT_MESSAGE", "CUP_TABLE_REPLY"]);
  });

  it("by a watcher is signed as a spectator, with the name its account had when the connection signed in, and no seat", async () => {
    const world = new NetWorld();
    world.usernames.set("eve", "Evie");
    const { clients, key } = await seated(world);
    const [eve, fay] = (await watching(world, key, ["eve", "fay"])) as [Client, Client];

    expect(eve.chat(key, "go Ann")).toMatchObject({ ok: true });

    for (const reader of [...clients, eve, fay]) {
      expect(reader.lines().map((line) => line.message)).toEqual([
        { id: expect.any(String) as string, at: world.clock.now(), text: "go Ann", author: { role: "spectator", publicKey: publicKeyOf("eve"), name: "Evie" } }
      ]);
    }
    expect(Object.keys(eve.lines()[0]!.message.author).sort()).toEqual(["name", "publicKey", "role"]);
  });

  it("by a seat may come from any connection of its account; each seat is signed with the name the table froze for it", async () => {
    const world = new NetWorld();
    world.usernames.set("dan", "Danny-as-he-calls-himself-now");
    const { clients, key } = await seated(world);
    const phone = await world.connect("dan");

    expect(phone.chat(key, "from my phone")).toMatchObject({ ok: true });

    expect(clients[0]!.lines().at(-1)!.message).toMatchObject({ text: "from my phone", author: { role: "seat", publicKey: publicKeyOf("dan"), name: "DAN!", seat: 3 } });
  });

  it("every line has an id of its own", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);

    clients.forEach((client, index) => expect(client.chat(key, `line ${index}`)).toMatchObject({ ok: true }));

    expect(new Set(clients[0]!.lines().map((line) => line.message.id)).size).toBe(4);
    expect(textsOf(clients[3]!)).toEqual(["line 0", "line 1", "line 2", "line 3"]);
  });

  it("says nothing of the table and changes nothing at it: no table message, the same version, the same timers", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);
    const [eve] = (await watching(world, key, ["eve"])) as [Client];
    const before = { v: clients[0]!.table()!.v, tables: clients.map((client) => client.tables().length), publics: eve.publics().length, timers: world.clock.pendingTimers(), next: world.clock.nextFireAt() };

    clients[1]!.chat(key, "hello");
    eve.chat(key, "hello to you");

    expect({ v: clients[0]!.table()!.v, tables: clients.map((client) => client.tables().length), publics: eve.publics().length, timers: world.clock.pendingTimers(), next: world.clock.nextFireAt() }).toEqual(before);
    // The next thing the table says is its next version: a line did not use one.
    world.clock.advance(DEAL_PAUSE);
    expect(clients[0]!.tables()[before.tables[0]!]!.v).toBe(before.v + 1);
    expect(eve.publics()[before.publics]!.v).toBe(before.v + 1);
  });

  it("stays at its table: with two tables, each one's seats and watchers are sent their own lines only", async () => {
    const world = new NetWorld();
    const first = await seated(world);
    const second = await seated(world, SECOND);
    const [ivy] = (await watching(world, first.key, ["ivy"])) as [Client];
    const [joe] = (await watching(world, second.key, ["joe"])) as [Client];

    first.clients[0]!.chat(first.key, "at seven");
    joe.chat(second.key, "at eight");

    for (const client of [...first.clients, ivy]) {
      expect(client.lines().map((line) => [line.tableNo, line.message.text])).toEqual([[7, "at seven"]]);
    }
    for (const client of [...second.clients, joe]) {
      expect(client.lines().map((line) => [line.tableNo, line.message.text])).toEqual([[8, "at eight"]]);
    }
  });
});

describe("who may write", () => {
  it.each<[string, (ctx: { world: NetWorld; key: Parameters<Client["watch"]>[0]; second: Parameters<Client["watch"]>[0] }) => Promise<Client>]>([
    ["an account that neither sits at the table nor watches it", ({ world }) => world.connect("ivy")],
    ["a seat of another table", async ({ world }) => (await world.connectAll(["eve"]))[0]!],
    ["a connection that watches another table", async ({ world, second }) => (await watching(world, second, ["ivy"]))[0]!],
    [
      "a connection that watched the table and stopped",
      async ({ world, key }) => {
        const [ivy] = (await watching(world, key, ["ivy"])) as [Client];
        ivy.unwatch();
        return ivy;
      }
    ],
    [
      "another connection of an account that watches: watching is the connection's",
      async ({ world, key }) => {
        await watching(world, key, ["ivy"]);
        return world.connect("ivy");
      }
    ]
  ])("%s may not, and nobody is sent the line", async (_what, who) => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);
    const second = world.open(SECOND);
    const [joe] = (await watching(world, key, ["joe"])) as [Client];
    const stranger = await who({ world, key, second });
    const before = sightOf(world, [...clients, joe]);

    expect(stranger.chat(key, "let me in", "c1")).toEqual({ type: "CUP_TABLE_REPLY", requestId: "c1", ok: false, code: "CUP_TABLE_CHAT_NOT_AT_TABLE" });

    expect(sightOf(world, [...clients, joe])).toBe(before);
    expect(stranger.lines()).toEqual([]);
  });

  it("nobody may write into the chat of a table that is not live", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);
    const [eve] = (await watching(world, key, ["eve"])) as [Client];

    expect(clients[0]!.chat({ ...key, tableNo: 99 }, "anyone?")).toMatchObject({ ok: false, code: "CUP_TABLE_CHAT_NOT_AT_TABLE" });
    world.tables.dispose(key);
    expect(clients[0]!.chat(key, "anyone?")).toMatchObject({ ok: false, code: "CUP_TABLE_CHAT_NOT_AT_TABLE" });
    expect(eve.chat(key, "anyone?")).toMatchObject({ ok: false, code: "CUP_TABLE_CHAT_NOT_AT_TABLE" });

    expect(clients[1]!.lines()).toEqual([]);
  });

  it("a guest is told to sign in", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);
    const guest = await world.connect(undefined);

    expect(guest.chat(key, "hi")).toMatchObject({ ok: false, code: "CUP_TABLE_SIGN_IN_REQUIRED" });

    expect(clients[0]!.lines()).toEqual([]);
  });

  it.each<[string, Record<string, unknown>]>([
    ["no text", {}],
    ["a text that is not a string", { text: ["hi"] }],
    ["a tile for a text", { text: { side1: 1, side2: 2 } }]
  ])("a line with %s is refused as a request the table cannot read", async (_what, fields) => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);

    expect(clients[0]!.ask({ type: "CUP_TABLE_CHAT_SEND", requestId: "c1", table: key, ...fields })).toMatchObject({ ok: false, code: "CUP_TABLE_BAD_REQUEST" });

    expect(clients[1]!.lines()).toEqual([]);
  });

  it("a client that does not name the cup capability is sent no line and no history, though its account sits at the table", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);
    const old = await world.connect("ann", { cup: false });

    clients[1]!.chat(key, "hello");
    old.say({ type: "CUP_TABLE_CHAT_SEND", requestId: "c1", table: key, text: "hi" });
    expect(JSON.parse(old.frames.at(-1)!)).toMatchObject({ type: "ERROR", code: "INVALID_MESSAGE" });
    const late = await world.connect("ann", { cup: false });

    expect([old, late].map((client) => client.frames.join("")).join("")).not.toContain("CUP_");
    expect(textsOf(clients[0]!)).toEqual(["hello"]);
  });
});

describe("the text of a line", () => {
  it("is cut of the blanks around it; a line of nothing or of more than 200 characters is refused with a code, and nobody is sent it", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);
    const [ann, ben, cid, dan] = clients as [Client, Client, Client, Client];
    const badText = { ok: false, code: "CUP_TABLE_CHAT_BAD_TEXT" };

    expect(ann.chat(key, "")).toMatchObject(badText);
    expect(ann.chat(key, "  \n\t ")).toMatchObject(badText);
    expect(ann.chat(key, "x".repeat(201))).toMatchObject(badText);
    expect(ben.lines()).toEqual([]);

    // A refused text is not the author's line for these three seconds: the next one is taken.
    expect(ann.chat(key, "  hello there \n")).toMatchObject({ ok: true });
    expect(cid.chat(key, "y".repeat(200))).toMatchObject({ ok: true });
    expect(dan.chat(key, ` ${"z".repeat(200)} `)).toMatchObject({ ok: true });

    expect(textsOf(ben)).toEqual(["hello there", "y".repeat(200), "z".repeat(200)]);
    expect(JSON.stringify(ann.replies())).not.toMatch(/must not be empty|exceeds|too quickly/);
  });

  it("has its blocked words masked by the filter the tables were given, for everyone and in the history", async () => {
    const seen: string[] = [];
    const said = new SaidTexts();
    const world = new NetWorld({
      said,
      chatFilter: (text) => {
        seen.push(text);
        return text.replace(/darn/g, "****");
      }
    });
    const { clients, key } = await seated(world);
    const [eve] = (await watching(world, key, ["eve"])) as [Client];

    expect(eve.chat(key, " darn it ")).toMatchObject({ ok: true });
    const late = await world.connect("ann");

    expect(seen).toEqual(["darn it"]);
    // Whoever reads the line may have it translated: as they see it, and not as it was written.
    expect([said.has("**** it"), said.has("darn it")]).toEqual([true, false]);
    expect([clients[0]!, eve].map(textsOf)).toEqual([["**** it"], ["**** it"]]);
    expect(late.histories().at(-1)!.messages.map((message) => message.text)).toEqual(["**** it"]);
    expect([...clients, eve, late].map((client) => client.frames.join("")).join("")).not.toContain("darn");
  });

  it("is never written to the log, taken or refused", async () => {
    const lines: string[] = [];
    const world = new NetWorld();
    const { clients, key } = await seated(world);
    const stranger = await world.connect("ivy");
    const logged = console.error;
    console.error = (...args: unknown[]) => lines.push(args.join(" "));
    try {
      clients[0]!.chat(key, "SECRET-LINE");
      clients[0]!.chat(key, "SECRET-LINE again, too soon");
      stranger.chat(key, "SECRET-LINE from outside");
      clients[1]!.chat(key, "SECRET-LINE".repeat(40));
    } finally {
      console.error = logged;
    }

    expect([...lines, ...world.logged].join("\n")).not.toContain("SECRET-LINE");
    expect(world.logged).toEqual([]);
  });
});

describe("how often", () => {
  it("an author has one line in three seconds, a seat as much as a watcher: a second one sooner is refused, at three seconds it is taken", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world, { startsIn: 60_000 });
    const [eve] = (await watching(world, key, ["eve"])) as [Client];
    const tooSoon = { ok: false, code: "CUP_TABLE_CHAT_RATE_LIMITED" };

    for (const author of [clients[0]!, eve]) {
      expect(author.chat(key, "one")).toMatchObject({ ok: true });
      expect(author.chat(key, "two")).toMatchObject(tooSoon);
    }
    world.clock.advance(TURN - 1);
    expect(clients[0]!.chat(key, "two")).toMatchObject(tooSoon);
    world.clock.advance(1);
    expect(eve.chat(key, "two")).toMatchObject({ ok: true });

    expect(textsOf(clients[1]!)).toEqual(["one", "one", "two"]);
    // A try that was refused is not a line: three seconds after her first, the seat may write too.
    world.clock.advance(1);
    expect(clients[0]!.chat(key, "two")).toMatchObject({ ok: true });
  });

  it("the turn is the account's: its other connections share it, at the table and among the watchers", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);
    const tablet = await world.connect("ann");
    const [ivy, ivyToo] = (await watching(world, key, ["ivy", "ivy"])) as [Client, Client];

    expect(clients[0]!.chat(key, "one")).toMatchObject({ ok: true });
    expect(tablet.chat(key, "two")).toMatchObject({ ok: false, code: "CUP_TABLE_CHAT_RATE_LIMITED" });
    expect(ivy.chat(key, "one")).toMatchObject({ ok: true });
    expect(ivyToo.chat(key, "two")).toMatchObject({ ok: false, code: "CUP_TABLE_CHAT_RATE_LIMITED" });

    // Leaving and coming back does not give a watcher a new turn.
    ivy.unwatch();
    ivy.watch(key);
    expect(ivy.chat(key, "three")).toMatchObject({ ok: false, code: "CUP_TABLE_CHAT_RATE_LIMITED" });
    expect(textsOf(clients[1]!)).toEqual(["one", "one"]);
  });

  it("the turn is the account's and not the name's: a watcher who is called what a seat is called has a turn of their own", async () => {
    const world = new NetWorld();
    world.usernames.set("eve", "ANN!");
    const { clients, key } = await seated(world);
    const [eve] = (await watching(world, key, ["eve"])) as [Client];

    expect(clients[0]!.chat(key, "me")).toMatchObject({ ok: true });
    expect(eve.chat(key, "me too")).toMatchObject({ ok: true });

    expect(clients[1]!.lines().map((line) => line.message.author)).toEqual([
      { role: "seat", publicKey: publicKeyOf("ann"), name: "ANN!", seat: 0 },
      { role: "spectator", publicKey: publicKeyOf("eve"), name: "ANN!" }
    ]);
  });

  it("and the turn is the table's: a former player has one at their own table and one at the table they watch", async () => {
    const world = new NetWorld();
    const first = await seated(world, { rounds: 1 });
    const second = await seated(world, SECOND);
    const ann = first.clients[0]!;
    world.play(first.clients, () => isOver(ann));
    ann.watch(second.key);

    expect(ann.chat(first.key, "gg")).toMatchObject({ ok: true });
    expect(ann.chat(second.key, "hello")).toMatchObject({ ok: true });

    expect(first.clients[1]!.lines().at(-1)!.message.author).toEqual({ role: "seat", publicKey: publicKeyOf("ann"), name: "ANN!", seat: 0 });
    expect(second.clients[1]!.lines().at(-1)!.message.author).toEqual({ role: "spectator", publicKey: publicKeyOf("ann"), name: "ann" });
    // She is sent each line once, under its own table.
    expect(ann.lines().map((line) => [line.tableNo, line.message.text])).toEqual([[7, "gg"], [8, "hello"]]);
  });

  it("a whole table takes five lines in any one second: the sixth is refused as busy, costs its author nothing, and is taken a second after the first", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world, { startsIn: 60_000 });
    const watchers = await watching(world, key, ["w1", "w2", "w3", "w4"]);
    const [a, b, c, d, e, f, g, h] = [...clients, ...watchers] as [Client, Client, Client, Client, Client, Client, Client, Client];
    const busy = { ok: false, code: "CUP_TABLE_CHAT_BUSY" };

    expect([a, b, c].map((author, index) => author.chat(key, `line ${index + 1}`).ok)).toEqual([true, true, true]);
    world.clock.advance(400);
    expect([d, e].map((author, index) => author.chat(key, `line ${index + 4}`).ok)).toEqual([true, true]);
    expect(f.chat(key, "line 6")).toMatchObject(busy);
    world.clock.advance(599);
    expect(f.chat(key, "line 6")).toMatchObject(busy);
    expect(g.chat(key, "")).toMatchObject(busy);
    expect(textsOf(h)).toEqual(["line 1", "line 2", "line 3", "line 4", "line 5"]);

    // A second after the first three: there is room for three, and no more until the fourth is a second old.
    world.clock.advance(1);
    expect([f, g, h].map((author) => author.chat(key, "now").ok)).toEqual([true, true, true]);
    expect(a.chat(key, "one more")).toMatchObject(busy);
    world.clock.advance(TURN);
    expect(a.chat(key, "and me")).toMatchObject({ ok: true });
    expect(textsOf(h)).toHaveLength(9);
  });
});

describe("a copy of a line", () => {
  it("sent again under the same request id is answered the same and is not written twice, for a seat and for a watcher", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);
    const [eve] = (await watching(world, key, ["eve"])) as [Client];

    for (const author of [clients[0]!, eve]) {
      const first = author.chat(key, "once", "same-id");
      world.clock.advance(TURN);
      const again = author.chat(key, "once", "same-id");
      const whateverItSays = author.chat(key, "twice", "same-id");

      expect(first).toEqual({ type: "CUP_TABLE_REPLY", requestId: "same-id", ok: true });
      expect([again, whateverItSays]).toEqual([first, first]);
    }
    expect(textsOf(clients[1]!)).toEqual(["once", "once"]);
  });

  it("refused once stays refused under that id, even when the chat would take it by then; under a new id it is taken", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);
    const [eve] = (await watching(world, key, ["eve"])) as [Client];
    eve.chat(key, "one");

    const early = eve.chat(key, "two", "early");
    world.clock.advance(TURN);
    const copy = eve.chat(key, "two", "early");

    expect(early).toEqual({ type: "CUP_TABLE_REPLY", requestId: "early", ok: false, code: "CUP_TABLE_CHAT_RATE_LIMITED" });
    expect(copy).toEqual(early);
    expect(textsOf(clients[0]!)).toEqual(["one"]);
    expect(eve.chat(key, "two", "later")).toMatchObject({ ok: true });
  });

  it("a watcher is remembered its last 64 answers, like a seat", async () => {
    const world = new NetWorld({ messageBudget: { burst: 1000, refillPerSecond: 1000, closeAfterRejected: 1000 } });
    const { clients, key } = await seated(world);
    const [eve] = (await watching(world, key, ["eve"])) as [Client];
    eve.chat(key, "the first", "c-0");
    for (let n = 1; n <= 64; n += 1) {
      eve.chat(key, "", `c-${n}`);
    }
    world.clock.advance(TURN);

    // The answers to c-1 … c-64 are kept; c-0 is forgotten, so its copy is a new line.
    expect(eve.chat(key, "would be taken now", "c-1")).toMatchObject({ ok: false, code: "CUP_TABLE_CHAT_BAD_TEXT" });
    expect(eve.chat(key, "the first", "c-0")).toMatchObject({ ok: true });
    expect(textsOf(clients[0]!)).toEqual(["the first", "the first"]);
  });
});

describe("the lines so far", () => {
  it("are sent to a connection as it joins, after the table: a seat's connection that opens, and a connection that starts to watch", async () => {
    const world = new NetWorld();
    world.usernames.set("eve", "Evie");
    const { clients, key } = await seated(world);
    const [eve] = (await watching(world, key, ["eve"])) as [Client];
    clients[0]!.chat(key, "first");
    eve.chat(key, "second");
    world.clock.advance(500);
    clients[2]!.chat(key, "third");
    const sent = clients[1]!.lines().map((line) => line.message);
    eve.drop();

    const tablet = await world.connect("ben");
    const fay = await world.connect("fay");
    fay.watch(key, "w1");

    // Oldest first, each as it was sent when it was written: the author who has gone is still named.
    const history = { type: "CUP_TABLE_CHAT_HISTORY", ...key, messages: sent };
    expect(sent.map((message) => message.text)).toEqual(["first", "second", "third"]);
    expect(sent[1]!.author).toEqual({ role: "spectator", publicKey: publicKeyOf("eve"), name: "Evie" });
    expect(typesOf(tablet)).toEqual(["CUP_TABLE", "CUP_TABLE_CHAT_HISTORY"]);
    expect(tablet.histories()).toEqual([history]);
    expect(typesOf(fay)).toEqual(["CUP_TABLE_PUBLIC", "CUP_TABLE_CHAT_HISTORY", "CUP_TABLE_REPLY"]);
    expect(fay.histories()).toEqual([history]);
    // Those who were there are not sent it again.
    expect(clients[1]!.histories()).toEqual([]);
  });

  it("are not sent when there are none: a chat nobody wrote in costs a joiner nothing", async () => {
    const world = new NetWorld();
    const { key } = await seated(world);

    const tablet = await world.connect("ben");
    const [eve] = (await watching(world, key, ["eve"])) as [Client];

    expect(typesOf(tablet)).toEqual(["CUP_TABLE"]);
    expect(typesOf(eve)).toEqual(["CUP_TABLE_PUBLIC", "CUP_TABLE_REPLY"]);
  });

  it("are the last 30: an older line is gone from what a joiner is sent", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world, { startsIn: 600_000 });
    for (let n = 1; n <= 31; n += 1) {
      expect(clients[n % 4]!.chat(key, `line ${n}`)).toMatchObject({ ok: true });
      world.clock.advance(1_000);
    }

    const [eve] = (await watching(world, key, ["eve"])) as [Client];

    const history = eve.histories()[0]!.messages;
    expect(history.map((message) => message.text)).toEqual(Array.from({ length: 30 }, (_, index) => `line ${index + 2}`));
    expect(history).toEqual(clients[0]!.lines().slice(1).map((line) => line.message));
    expect(history.map((message) => message.author.publicKey).slice(0, 4)).toEqual(["cid", "dan", "ann", "ben"].map(publicKeyOf));
  });
});

describe("a table's chat lives as long as the table", () => {
  it("is open after the match is over, for its seats and for those who watched it, until the table is disposed of", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world, { rounds: 1 });
    const [eve] = (await watching(world, key, ["eve"])) as [Client];
    clients[0]!.chat(key, "glhf");
    world.play(clients, () => isOver(clients[0]!));

    expect(clients[1]!.chat(key, "gg")).toMatchObject({ ok: true });
    expect(eve.chat(key, "well played")).toMatchObject({ ok: true });
    // Nobody new comes to watch a table that is over, so nobody new is sent its chat.
    const late = await world.connect("fay");
    expect(late.watch(key)).toMatchObject({ ok: false, code: "CUP_TABLE_WATCH_NOT_LIVE" });
    expect(late.histories()).toEqual([]);
    expect(late.chat(key, "hi")).toMatchObject({ ok: false, code: "CUP_TABLE_CHAT_NOT_AT_TABLE" });

    world.tables.dispose(key);
    expect(clients[2]!.chat(key, "anyone?")).toMatchObject({ ok: false, code: "CUP_TABLE_CHAT_NOT_AT_TABLE" });
    expect(textsOf(clients[3]!)).toEqual(["glhf", "gg", "well played"]);
  });

  it("is gone with it: the same table opened again, or rebuilt from a checkpoint, starts with no line", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);
    clients[0]!.chat(key, "before");
    world.play(clients, () => world.sink.checkpoints.length === 1);
    world.tables.dispose(key);

    world.restore(world.sink.checkpoints[0]!, { dealAttempt: 1 });
    const tablet = await world.connect("ann");
    const [eve] = (await watching(world, key, ["eve"])) as [Client];

    expect(tablet.histories()).toEqual([]);
    expect(eve.histories()).toEqual([]);
    expect(clients[0]!.chat(key, "after")).toMatchObject({ ok: true });
    expect(textsOf(eve)).toEqual(["after"]);
    expect(textsOf(tablet)).toEqual(["after"]);
  });
});

describe("a connection that cannot keep up with the chat", () => {
  it("with 524 289 bytes unsent is closed at the next line, a watcher or a seat's; the others are sent the line", async () => {
    const world = new NetWorld();
    const { clients, key } = await seated(world);
    const [eve, fay] = (await watching(world, key, ["eve", "fay"])) as [Client, Client];
    eve.buffered = 524_289;
    clients[3]!.buffered = 524_289;
    fay.buffered = 524_288;

    expect(clients[0]!.chat(key, "hello")).toMatchObject({ ok: true });

    expect([eve, clients[3]!].map((client) => client.closedWith)).toEqual([{ code: 4007, reason: "resync" }, { code: 4007, reason: "resync" }]);
    expect([eve, clients[3]!].map(textsOf)).toEqual([[], []]);
    expect([fay, clients[1]!].map(textsOf)).toEqual([["hello"], ["hello"]]);
    expect(world.tables.watcherCount(key)).toBe(1);
    // The seat that was closed is shown offline to the table, after the line.
    expect(clients[1]!.table()!.view.seats[3]).toMatchObject({ presence: "offline" });
    expect(typesOf(clients[1]!).slice(-2)).toEqual(["CUP_TABLE_CHAT_MESSAGE", "CUP_TABLE"]);
  });
});
