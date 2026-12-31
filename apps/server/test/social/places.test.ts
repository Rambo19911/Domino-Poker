import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { social } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RoomManager } from "../../src/rooms/RoomManager.js";
import { placesOf, type PlaceSources } from "../../src/social/places.js";
import type { SocialLink } from "../../src/social/SocialGateway.js";
import { SocialHub, type Ties } from "../../src/social/SocialHub.js";
import { stopServer } from "../../src/update/shutdown.js";
import { ClassicWorld } from "../classic/classicWorld.js";
import { FakeClock } from "../cup/fakeClock.js";
import { publicKeyOf } from "../cup/keys.js";
import { isOver, NetWorld } from "../cup/netWorld.js";
import { expectNoAccountIds } from "../noAccountIds.js";
import { MpClient, MpWorld } from "../update/mpWorld.js";

/** Where friends sit, as a friend's page hears it: the real games, and the hub that looks at them. */

/** Nobody is told of a place later than this. */
const TICK = 2_000;
const GRACE = 60_000;

const FRIEND: Ties = { friend: true, mate: false };
const PEOPLE = ["ann", "ben", "cid", "dan"] as const;
type Name = (typeof PEOPLE)[number];
const nameOf = (u: string): string => PEOPLE.find((name) => publicKeyOf(name) === u) ?? "somebody";

function inWords(place: social.Place | null): string {
  if (place === null) return "online";
  if (!("state" in place)) return place.kind;
  if (place.state === "playing") return `${place.kind} plays`;
  const { kind, taken, seats, join } = place;
  return `${kind} ${taken} of ${seats}${join === null ? "" : `, join${join.fee === 0 ? "" : ` for ${join.fee}`}`}`;
}

/** What one page of somebody hears on the social line. */
class Page {
  readonly sent: social.ServerMessage[] = [];
  readonly link: SocialLink;
  private read = 0;

  constructor(name: Name, id: number) {
    this.link = { id: `page-${id}`, userId: name, publicKey: publicKeyOf(name), name, send: (message) => void this.sent.push(message) };
  }

  /** A message a line, since it was last asked. */
  news(): string[] {
    const heard = this.sent.slice(this.read);
    this.read = this.sent.length;
    return heard.map((message) => {
      const people = message.type === "SOCIAL_STATE" ? message.online : message.type === "SOCIAL_PRESENCE" ? message.changes : [];
      const words = people.map((one) => `${nameOf(one.u)}: ${one.online ? inWords(one.place) : "away"}`);
      return `${message.type === "SOCIAL_STATE" ? "at first, " : ""}${words.sort().join("; ")}`;
    });
  }

  /** Where the one friend is, as this page heard it last. */
  place(): social.Place | null | undefined {
    const last = this.sent.flatMap((message) => (message.type === "SOCIAL_STATE" ? message.online : message.type === "SOCIAL_PRESENCE" ? message.changes : [])).at(-1);
    return last?.online === true ? last.place : undefined;
  }
}

/** Every line of the test that runs, for what holds for all that is ever said on one. */
let lines: Line[] = [];

/** Who is online beside the games of `sources`: everybody knows everybody, until a test says otherwise. */
class Line {
  readonly pages: Page[] = [];
  readonly logged: string[] = [];
  readonly strangers = new Set<string>();
  /** Whose circle the database does not give. */
  readonly broken = new Set<string>();
  /** While it is there, a circle is asked for and not answered. */
  gate: Promise<void> | undefined;
  readonly hub: SocialHub;

  /** Without `sources` the hub is not told where to look. */
  constructor(sources: Partial<PlaceSources> | undefined, clock = new FakeClock()) {
    const none: PlaceSources = { poker: new RoomManager({ clock: clock.now }), sessions: { getSeatProfile: () => undefined, isOnline: () => false }, mayStartGame: () => true };
    this.hub = new SocialHub({
      circleOf: async (userId) => {
        const others = PEOPLE.filter((name) => name !== userId && !this.strangers.has(pairOf(name, userId)));
        await this.gate;
        if (this.broken.has(userId)) throw new Error("no answer");
        return new Map(others.map((name) => [name, FRIEND]));
      },
      placesOf: sources && (() => placesOf({ ...none, ...sources })),
      lastSeen: { now: async () => undefined },
      clock: clock.now,
      createScheduler: clock.createScheduler,
      log: (line) => void this.logged.push(line)
    });
    lines.push(this);
  }

  async come(name: Name): Promise<Page> {
    const page = new Page(name, this.pages.length + 1);
    this.pages.push(page);
    this.hub.connected(page.link);
    await settled();
    return page;
  }

  /** The time in which every change is told. */
  async tick(): Promise<void> {
    await vi.advanceTimersByTimeAsync(TICK);
    await settled();
  }

  /** What `page` hears of what `done` does. */
  async after(page: Page, done: () => unknown): Promise<string[]> {
    page.news();
    await done();
    await this.tick();
    return page.news();
  }
}

const pairOf = (one: string, other: string): string => [one, other].sort().join(" ");
const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** The multiplayer rooms and, on the line, `ann` who looks and `ben` who sits down. */
async function multiplayer(mayStartGame = (): boolean => true) {
  const world = new MpWorld({ rooms: { preGameDelayMs: 10_000 } });
  const line = new Line({ poker: world.rooms, sessions: world.gateway, mayStartGame }, world.timer);
  const ann = await line.come("ann");
  await line.come("ben");
  return { world, line, ann, ben: await world.connect("ben") };
}

/** Another browser of an account that is connected already. */
async function anotherBrowser({ gateway }: MpWorld, name: Name): Promise<MpClient> {
  const id = `${name}-elsewhere`;
  const client = new MpClient(id, gateway);
  gateway.open(client);
  await client.ask({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: id, authToken: name }, "WELCOME");
  return client;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
});

afterEach(() => {
  vi.useRealTimers();
  const sent = lines.flatMap(({ pages }) => pages).flatMap((page) => page.sent);
  lines = [];
  // The page's reader drops what the protocol does not name: whatever is lost on the way should not have been said.
  for (const message of sent) expect(social.readServerMessage(message)).toEqual(message);
  expectNoAccountIds(sent.map((message) => ({ what: message.type, text: JSON.stringify(message) })), PEOPLE);
});

describe("a friend at a table of Domino Poker", () => {
  it("a public room that waits has a way in, a private one and a match have none, and nothing opens the private one", async () => {
    const { world, line, ann, ben } = await multiplayer();
    const { room } = await ben.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    await line.tick();
    expect(ann.sent.at(-1)).toEqual({
      type: "SOCIAL_PRESENCE",
      changes: [{ u: publicKeyOf("ben"), friend: true, online: true, place: { kind: "poker", state: "waiting", taken: 1, seats: 4, join: { roomId: room.id, fee: 0 } } }]
    });
    await ben.ask({ type: "FILL_SEATS_WITH_BOTS" }, "ROOM_JOINED");
    await ben.ask({ type: "START_GAME" }, "STATE_SNAPSHOT");
    await line.tick();
    expect(ann.place()).toEqual({ kind: "poker", state: "playing" });
    await ben.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");

    const { room: hidden } = await ben.ask({ type: "CREATE_ROOM", visibility: "private" }, "ROOM_CREATED");
    const told = ann.sent.length;
    await line.tick();
    expect(ann.place()).toEqual({ kind: "private" });
    // A match in it is no news: nobody is told that one began.
    await ben.ask({ type: "FILL_SEATS_WITH_BOTS" }, "ROOM_JOINED");
    await ben.ask({ type: "START_GAME" }, "STATE_SNAPSHOT");
    await line.tick();
    expect(ann.sent).toHaveLength(told + 1);
    // Somebody who comes now reads it all at once.
    await line.come("cid");
    const everything = JSON.stringify([line.pages.flatMap(({ sent }) => sent), line.logged]);
    for (const secret of [hidden.code, hidden.id, room.code]) expect(everything).not.toContain(secret);
    expect(world.rooms.findRoom(hidden.id).status).toBe("IN_GAME");
  });

  it("bots are not people: with three of them the friend is one of four, and the way in leads to a bot's seat", async () => {
    const { world, line, ann, ben } = await multiplayer();
    await ben.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    await ben.ask({ type: "FILL_SEATS_WITH_BOTS" }, "ROOM_JOINED");
    expect(await line.after(ann, () => undefined)).toEqual(["ben: poker 1 of 4, join"]);
    const place = ann.place();
    const roomId = place != null && "join" in place ? place.join!.roomId : "";
    expect(await line.after(ann, async () => (await world.connect("cid")).ask({ type: "JOIN_ROOM", roomId }, "ROOM_JOINED"))).toEqual(["ben: poker 2 of 4, join"]);
    // A guest takes a seat like anybody, and is nobody's friend.
    expect(await line.after(ann, async () => (await world.connect("guest-1", true)).ask({ type: "JOIN_ROOM", roomId }, "ROOM_JOINED"))).toEqual(["ben: poker 3 of 4, join"]);
    expect(await line.after(ann, async () => (await world.connect("guest-2", true)).ask({ type: "JOIN_ROOM", roomId }, "ROOM_JOINED"))).toEqual(["ben: poker 4 of 4"]);
  });

  it("says what the table costs", async () => {
    const { world, line, ann } = await multiplayer();
    expect(await line.after(ann, () => world.rooms.createRoom("ben", { entryFee: 250, hostEntry: { entryId: "entry", payerUserId: "ben" } }))).toEqual(["ben: poker 1 of 4, join for 250"]);
  });

  it("whoever has left the page of a room that waits is not at it, and is again when they come back", async () => {
    const { world, line, ann, ben } = await multiplayer();
    await ben.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    await line.tick();
    expect(await line.after(ann, () => world.gateway.close(ben))).toEqual(["ben: online"]);
    const { reconnectToken } = ben.last("WELCOME")!;
    const back = new MpClient("ben-again", world.gateway);
    world.gateway.open(back);
    const hello = { type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: "ben", reconnectToken, authToken: "ben" } as const;
    expect(await line.after(ann, () => back.ask(hello, "WELCOME"))).toEqual(["ben: poker 1 of 4, join"]);
  });

  it("a match keeps who has lost the connection for as long as their seat is kept", async () => {
    const { world, line, ann, ben } = await multiplayer();
    const cid = await world.connect("cid");
    await world.match([ben, cid]);
    await line.tick();
    expect(ann.news().at(-1)).toBe("ben: poker plays");
    expect(await line.after(ann, () => world.gateway.close(ben))).toEqual([]);
    expect(await line.after(ann, () => world.timer.advance(GRACE - 1))).toEqual([]);
    expect(await line.after(ann, () => world.timer.advance(1))).toEqual(["ben: online"]);
    expect(world.rooms.roomOf("cid")).toBeDefined();
  });

  it("a table that is over is no place: whoever closed it, and whoever sat there", async () => {
    const { world, line, ann, ben } = await multiplayer();
    await line.come("cid");
    const cid = await world.connect("cid");
    const { room } = await ben.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    await cid.ask({ type: "JOIN_ROOM", roomId: room.id }, "ROOM_JOINED");
    await line.tick();
    expect(await line.after(ann, () => ben.ask({ type: "DELETE_ROOM" }, "ROOM_LEFT"))).toEqual(["ben: online; cid: online"]);
    const roomId = await world.match([ben, cid]);
    await line.tick();
    expect(await line.after(ann, () => world.rooms.destroyFinishedRoom(roomId))).toEqual(["ben: online; cid: online"]);
  });

  it("while an update comes nobody is called to a table: no game starts at it any more", async () => {
    let may = true;
    const { line, ann, ben } = await multiplayer(() => may);
    await ben.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    await line.tick();
    expect(await line.after(ann, () => (may = false))).toEqual(["ben: poker 1 of 4"]);
    expect(await line.after(ann, () => (may = true))).toEqual(["ben: poker 1 of 4, join"]);
  });

  it("a server that stops says nothing of the tables it takes away: the pages come back to the next one", async () => {
    const { world, line, ann, ben } = await multiplayer();
    await world.match([ben]);
    await line.tick();
    const nothing = async (): Promise<void> => undefined;
    const stop = (): Promise<void> =>
      stopServer({
        stopTaking: () => undefined,
        updates: { stop: nothing },
        rooms: world.rooms,
        settled: nothing,
        wallet: undefined,
        releaseLease: undefined,
        tell: () => undefined,
        classic: undefined,
        cup: undefined,
        social: line.hub,
        closeSockets: nothing,
        closeHttp: nothing,
        closeStores: nothing,
        log: () => undefined
      });
    expect(await line.after(ann, stop)).toEqual([]);
    expect(ben.sent.length).toBeGreaterThan(0);
  });
});

describe("a friend who is in several places", () => {
  it("the lobby open beside the table changes nothing", async () => {
    const { world, line, ann, ben } = await multiplayer();
    await ben.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    await line.tick();
    expect(await line.after(ann, async () => [await line.come("ben"), await anotherBrowser(world, "ben")])).toEqual([]);
  });

  it("the match counts before the room that waits, and of two rooms the one with a way in; whichever came first", async () => {
    const { world, line, ann, ben } = await multiplayer();
    const other = await anotherBrowser(world, "ben");
    await ben.ask({ type: "CREATE_ROOM", visibility: "private" }, "ROOM_CREATED");
    expect(await line.after(ann, () => undefined)).toEqual(["ben: private"]);
    expect(await line.after(ann, () => other.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED"))).toEqual(["ben: poker 1 of 4, join"]);
    await ben.ask({ type: "FILL_SEATS_WITH_BOTS" }, "ROOM_JOINED");
    expect(await line.after(ann, () => ben.ask({ type: "START_GAME" }, "STATE_SNAPSHOT"))).toEqual(["ben: private"]);
    expect(await line.after(ann, () => ben.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT"))).toEqual(["ben: poker 1 of 4, join"]);
    // The room that waits longer stays the one, or the place would jump to and fro.
    expect(await line.after(ann, () => ben.ask({ type: "CREATE_ROOM", numberOfRounds: 9 }, "ROOM_CREATED"))).toEqual([]);
  });

  it("a room that is full gives way to one with a seat", async () => {
    const { world, line, ann, ben } = await multiplayer();
    const { room } = await ben.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    for (const guest of ["g1", "g2", "g3"]) await (await world.connect(guest, true)).ask({ type: "JOIN_ROOM", roomId: room.id }, "ROOM_JOINED");
    expect(await line.after(ann, () => undefined)).toEqual(["ben: poker 4 of 4"]);
    const other = await anotherBrowser(world, "ben");
    expect(await line.after(ann, () => other.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED"))).toEqual(["ben: poker 1 of 4, join"]);
  });

  it("the cup counts before any other table", async () => {
    const world = new MpWorld();
    const cup = new NetWorld();
    const line = new Line({ poker: world.rooms, sessions: world.gateway, cup: cup.tables }, world.timer);
    const ann = await line.come("ann");
    await line.come("ben");
    await world.match([await world.connect("ben")]);
    expect(await line.after(ann, () => undefined)).toEqual(["ben: poker plays"]);
    expect(await line.after(ann, () => cup.open({ people: ["ben", null, null, null] }))).toEqual(["ben: cup"]);
  });
});

describe("a friend at a table of Classic Domino or All Fives", () => {
  async function classic(options: ConstructorParameters<typeof ClassicWorld>[0] = {}) {
    const world = new ClassicWorld({ fives: true, ...options });
    const line = new Line({ classic: world.rooms, mayStartGame: options.mayStartGame ?? (() => true) }, world.clock);
    const ann = await line.come("ann");
    await line.come("ben");
    const ben = await world.connect("ben");
    return { world, line, ann, ben };
  }
  const say = async (world: ClassicWorld, done: () => unknown): Promise<void> => {
    await done();
    await world.settle();
  };

  it("there is a way in while a seat is free; a bot keeps its seat there, and is no person either", async () => {
    const { world, line, ann, ben } = await classic();
    const roomId = await world.roomOf(ben, 100);
    await line.tick();
    expect(ann.place()).toEqual({ kind: "classic", state: "waiting", taken: 1, seats: 4, join: { roomId, fee: 100 } });
    const addBot = (seat: number) => () => say(world, () => ben.say({ type: "CLASSIC_ADD_BOT", roomId, seat }));
    expect(await line.after(ann, addBot(1))).toEqual([]);
    expect(await line.after(ann, addBot(2))).toEqual([]);
    // The last seat is somebody's from the moment their fee is asked for.
    const cid = await world.connect("cid");
    world.memory.holdDebits = true;
    cid.sit(roomId, 3);
    expect(await line.after(ann, () => undefined)).toEqual(["ben: classic 2 of 4"]);
    expect(await line.after(ann, () => say(world, () => world.memory.release()))).toEqual(["ben: classic plays"]);
    expect(cid.room()!.room.state).toBe("COUNTDOWN");
  });

  it("from the countdown to the end of the last match it is one game, and its last result is no place", async () => {
    const { world, line, ann, ben } = await classic();
    await line.come("cid");
    const cid = await world.connect("cid");
    const roomId = await world.roomOf(ben, 0);
    cid.sit(roomId, 1);
    for (const seat of [2, 3]) ben.say({ type: "CLASSIC_ADD_BOT", roomId, seat });
    await world.settle();
    await line.tick();
    expect(ann.news().at(-1)).toBe("ben: classic plays; cid: classic plays");
    const states: string[] = [];
    const next = async (done: () => unknown): Promise<string[]> => {
      const news = await line.after(ann, () => say(world, done));
      states.push(cid.room()!.room.state);
      return news;
    };
    const end = (): void => world.rooms.matchEnded(roomId, world.matches.started.at(-1)!.matchId, [0, 1, 2, 3]);
    expect(await next(() => world.advance(CLASSIC_CONFIG.countdownMs))).toEqual([]);
    expect(await next(end)).toEqual([]);
    expect(await next(() => ben.say({ type: "CLASSIC_PLAY_AGAIN", roomId }))).toEqual([]);
    expect(await next(() => world.advance(CLASSIC_CONFIG.rematchCountdownMs))).toEqual([]);
    // The owner leaves the match: nothing comes after it.
    expect(await next(() => ben.leave(roomId))).toEqual(["ben: online"]);
    expect(await next(end)).toEqual(["cid: online"]);
    expect(states).toEqual(["PLAYING", "RESULT", "REMATCH", "PLAYING", "PLAYING", "RESULT"]);
  });

  it("the owner who has lost the connection is not at a room that waits; at a match everybody stays", async () => {
    const { world, line, ann, ben } = await classic();
    await line.come("cid");
    const cid = await world.connect("cid");
    const roomId = await world.roomOf(ben, 0);
    cid.sit(roomId, 1);
    await world.settle();
    await line.tick();
    expect(await line.after(ann, () => say(world, () => ben.drop()))).toEqual(["ben: online"]);
    const back = await world.connect("ben", { inPlaceOf: ben });
    expect(await line.after(ann, () => world.settle())).toEqual(["ben: classic 2 of 4, join"]);
    for (const seat of [2, 3]) back.say({ type: "CLASSIC_ADD_BOT", roomId, seat });
    await world.settle();
    await line.after(ann, () => world.advance(CLASSIC_CONFIG.countdownMs));
    expect(await line.after(ann, () => say(world, () => [back.drop(), cid.drop()]))).toEqual([]);
    expect(await line.after(ann, () => say(world, () => world.rooms.close(roomId, "admin")))).toEqual(["ben: online; cid: online"]);
  });

  it("All Fives has its own name, a guest is nobody's friend, and there is no way in while an update comes", async () => {
    let may = true;
    const { world, line, ann } = await classic({ mayStartGame: () => may });
    const ben = await world.connect("ben", { fives: true });
    const roomId = await world.roomOf(ben, 0, 50, "fives");
    const guest = await world.connect(undefined, { fives: true });
    guest.sit(roomId, 1);
    expect(await line.after(ann, () => world.settle())).toEqual(["ben: fives 2 of 4, join"]);
    expect(await line.after(ann, () => (may = false))).toEqual(["ben: fives 2 of 4"]);
  });
});

describe("a friend at a table of the cup", () => {
  it("is in the cup from the draw to the end of the match, there or not, and not while the others still play", async () => {
    const world = new NetWorld();
    const line = new Line({ cup: world.tables }, world.clock);
    const ann = await line.come("ann");
    await line.come("ben");
    expect(await line.after(ann, () => world.open({ people: ["ben", null, null, null], startsIn: 60_000 }))).toEqual(["ben: cup"]);
    const ben = await world.connect("ben");
    expect(await line.after(ann, () => world.clock.advance(60_000))).toEqual([]);
    expect(await line.after(ann, () => world.play([ben], () => isOver(ben)))).toEqual(["ben: online"]);
    expect(world.tables.size).toBe(1);
  });
});

describe("a friend at the weekly league", () => {
  /** `ann` looks; whoever is in `playing` has a game of the league open. */
  async function atLeague(others: Partial<PlaceSources> = {}) {
    const playing = new Set<Name>();
    const line = new Line({ ...others, league: { playing: () => [...playing].map(publicKeyOf) } });
    const ann = await line.come("ann");
    await line.come("ben");
    return { line, ann, playing };
  }

  it("is told while the game is open, without a way in", async () => {
    const { line, ann, playing } = await atLeague();
    expect(await line.after(ann, () => playing.add("ben"))).toEqual(["ben: league"]);
    expect(ann.place()).toEqual({ kind: "league" });
    expect(await line.after(ann, () => playing.delete("ben"))).toEqual(["ben: online"]);
  });

  it("counts before a room that waits, and after a match with others", async () => {
    const world = new MpWorld();
    const { line, ann, playing } = await atLeague({ poker: world.rooms, sessions: world.gateway });
    const ben = await world.connect("ben");
    await ben.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    expect(await line.after(ann, () => undefined)).toEqual(["ben: poker 1 of 4, join"]);
    expect(await line.after(ann, () => playing.add("ben"))).toEqual(["ben: league"]);
    await ben.ask({ type: "FILL_SEATS_WITH_BOTS" }, "ROOM_JOINED");
    expect(await line.after(ann, () => ben.ask({ type: "START_GAME" }, "STATE_SNAPSHOT"))).toEqual(["ben: poker plays"]);
  });
});

describe("what goes over the line", () => {
  it("one message for all who have moved, to every page of a reader, and none when nobody has", async () => {
    const { world, line, ann, ben } = await multiplayer();
    await line.come("cid");
    const second = await line.come("ann");
    const cid = await world.connect("cid");
    second.news();
    expect(await line.after(ann, () => world.match([ben, cid]))).toEqual(["ben: poker plays; cid: poker plays"]);
    expect(second.news()).toEqual(["ben: poker plays; cid: poker plays"]);
    expect(await line.after(ann, () => line.tick())).toEqual([]);
  });

  it("nobody hears where they sit themselves, and a stranger hears nothing", async () => {
    const { line, ben } = await multiplayer();
    line.strangers.add(pairOf("ben", "cid"));
    const cid = await line.come("cid");
    const [, bens] = line.pages;
    bens!.news();
    expect(await line.after(cid, () => ben.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED"))).toEqual([]);
    expect(bens!.news()).toEqual([]);
  });

  it("whoever comes later reads in the first message where their friends sit", async () => {
    const { line, ben } = await multiplayer();
    await ben.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    await line.tick();
    expect((await line.come("cid")).news()).toEqual(["at first, ann: online; ben: poker 1 of 4, join"]);
  });

  it("who has sat at a table since before they came online is told of within one look", async () => {
    const world = new MpWorld();
    const line = new Line({ poker: world.rooms, sessions: world.gateway }, world.timer);
    await world.match([await world.connect("ben")]);
    const ann = await line.come("ann");
    expect(await line.after(ann, () => line.come("ben"))).toEqual(["ben: online", "ben: poker plays"]);
  });

  it("a look that fails says nothing of the room it failed on, and the next one tells what is so by then", async () => {
    const { world, line, ann, ben } = await multiplayer();
    const { room } = await ben.ask({ type: "CREATE_ROOM", visibility: "private" }, "ROOM_CREATED");
    const complained = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(world.rooms, "findRoom").mockImplementationOnce(() => {
      throw new Error(`Room ${room.id} (${room.code}) is broken`);
    });
    expect(await line.after(ann, () => undefined)).toEqual([]);
    expect(complained.mock.calls).toEqual([["[social] wake failed: Error"]]);
    const said = JSON.stringify([complained.mock.calls, line.logged]);
    complained.mockRestore();
    expect([said.includes(room.id), said.includes(room.code)]).toEqual([false, false]);
    expect(await line.after(ann, () => undefined)).toEqual(["ben: private"]);
  });

  it("somebody whose own friends the database does not give is told of all the same", async () => {
    const world = new MpWorld();
    const line = new Line({ poker: world.rooms, sessions: world.gateway }, world.timer);
    line.broken.add("ben");
    await line.come("ben");
    const ann = await line.come("ann");
    expect(ann.news()).toEqual(["at first, ben: online"]);
    expect(await line.after(ann, async () => world.match([await world.connect("ben")]))).toEqual(["ben: poker plays"]);
  });

  it("a hub that is not told where to look goes on without a word", async () => {
    const complained = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const line = new Line(undefined);
    const ann = await line.come("ann");
    const news = await line.after(ann, () => line.come("ben"));
    const calls = complained.mock.calls.length;
    complained.mockRestore();
    expect([news, calls]).toEqual([["ben: online"], 0]);
  });

  it("while nobody is online the games are not asked", async () => {
    const poker = new RoomManager({ clock: () => 0 });
    const asked = vi.spyOn(poker, "listRooms");
    const line = new Line({ poker });
    await line.tick();
    expect(asked).not.toHaveBeenCalled();
    await line.come("ann");
    await line.tick();
    expect(asked).toHaveBeenCalledOnce();
  });
});

describe("two friends of whom one has just blocked the other", () => {
  /** `ben` sits at a table; from the block on the database takes its time to say that the two are strangers. */
  async function blocked(named: Name) {
    const { line, ann, ben } = await multiplayer();
    const page = await line.come("cid");
    await line.after(ann, () => ben.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED"));
    let open = (): void => undefined;
    line.gate = new Promise((resolve) => (open = resolve));
    line.strangers.add(pairOf("ann", "ben"));
    line.hub.circleChanged(named);
    heardAll(line);
    const answer = async (): Promise<void> => {
      line.gate = undefined;
      open();
      await settled();
    };
    return { line, ann, ben, cid: page, answer };
  }
  const heardAll = (line: Line): void => line.pages.forEach((page) => void page.news());

  it.each(["ann", "ben"] as const)("neither hears where the other sits from then on, though the database has not said so yet (%s is named)", async (named) => {
    const { line, ann, ben, cid, answer } = await blocked(named);
    await ben.ask({ type: "FILL_SEATS_WITH_BOTS" }, "ROOM_JOINED");
    await ben.ask({ type: "START_GAME" }, "STATE_SNAPSHOT");
    await line.tick();
    const second = await line.come("ann");
    expect(ann.news()).toEqual([]);
    expect(second.sent.flatMap((message) => (message.type === "SOCIAL_STATE" ? message.online : [])).map((one) => one.online && one.place)).toEqual([null, null]);
    await answer();
    await line.tick();
    expect([ann.news(), second.news().slice(1)]).toEqual([["ben: away"], ["ben: away"]]);
    // For somebody else nothing has changed but the time it took.
    expect(cid.news()).toContain("ben: poker plays");
  });

  it.each(["ann", "ben"] as const)("and if they are friends after all, they hear it as soon as that is known (%s is named)", async (named) => {
    const { line, ann, ben, answer } = await blocked(named);
    line.strangers.clear();
    await ben.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");
    const { room } = await ben.ask({ type: "CREATE_ROOM", visibility: "private" }, "ROOM_CREATED");
    await line.tick();
    line.hub.circleChanged(named);
    const second = await line.come("ann");
    heardAll(line);
    await answer();
    await line.tick();
    expect([ann.news(), second.news()]).toEqual([["ben: private"], ["ben: private"]]);
    expect(room.isPrivate).toBe(true);
  });
});
