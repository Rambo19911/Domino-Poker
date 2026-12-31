import type { RoomView } from "@domino-poker/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MpClient, MpWorld, type MpWorldOptions } from "../update/mpWorld.js";

const MINUTE_MS = 60_000;
/** What a match gives somebody whose connection is lost (`ABANDON_GRACE_MS`), and a room in which others wait for them. */
const GRACE_MS = MINUTE_MS;
/** What a room gives whose people may have gone to call their friends. */
const INVITE_MS = 10 * MINUTE_MS;

const START = 5_000;

/** Who sits where: the host with a star, an empty seat as `-`. */
const seated = ({ seats }: RoomView): string => seats.map(({ kind, displayId, isHost }) => (kind === "human" ? `${displayId}${isHost ? "*" : ""}` : kind === "bot" ? "bot" : "-")).join(" ");

/** A wallet that notes what is paid and given back, and answers a moment later, as a database does. */
function slowWallet() {
  const moved: string[] = [];
  const balance = async (): Promise<number> => START;
  return {
    moved,
    wallet: {
      listOwnedItems: async () => [],
      debitEntryFee: async (userId: string) => (moved.push(`${userId} pays`), { ok: true as const, balance: await balance() }),
      refundEntryFee: async (userId: string) => (moved.push(`${userId} has it back`), balance())
    }
  };
}

let world: MpWorld;
let ann: MpClient;
let ben: MpClient;
/** Somebody in the lobby, who sees the public list. */
let watcher: MpClient;

async function open(options: MpWorldOptions = {}): Promise<void> {
  world = new MpWorld(options);
  [ann, ben, watcher] = [await world.connect("ann"), await world.connect("ben"), await world.connect("watcher")];
}

/** A room of ann's, with ben in its second seat. */
async function annAndBen(visibility: RoomView["visibility"] = "public"): Promise<RoomView> {
  const { room } = await ann.ask({ type: "CREATE_ROOM", visibility }, "ROOM_CREATED");
  return (await ben.ask({ type: "JOIN_ROOM", code: room.code, seatIndex: 1 }, "ROOM_JOINED")).room;
}

/** What the page of this player shows of the room it sits in. */
const seenBy = (player: MpClient): string => seated(player.last("ROOM_JOINED")!.room);
/** How many seats are taken in each room of the public list. */
const listed = (): readonly number[] => watcher.last("LOBBY_STATE")!.rooms.map(({ seatsFilled }) => seatsFilled);
/** The connection breaks off without a goodbye. */
const breaksOff = (player: MpClient): void => world.gateway.close(player);

describe("a public room that waits, and somebody in it whose connection is gone while somebody else is there", () => {
  beforeEach(() => open());

  it("their seat is free after a minute; the host and the list hear of it, and a friend gets it", async () => {
    const { code } = await annAndBen();
    breaksOff(ben);
    world.timer.advance(GRACE_MS - 1);
    expect([listed(), seenBy(ann)]).toEqual([[2], "ann* ben - -"]);

    world.timer.advance(1);
    expect([listed(), seenBy(ann)]).toEqual([[1], "ann* - - -"]);
    const cid = await world.connect("cid");
    await cid.ask({ type: "JOIN_ROOM", code }, "ROOM_JOINED");
    expect(seenBy(ann)).toBe("ann* cid - -");
  });

  it("the host's seat too: the next person is the host, and can begin", async () => {
    await annAndBen();
    breaksOff(ann);
    world.timer.advance(GRACE_MS);
    expect([listed(), seenBy(ben)]).toEqual([[1], "- ben* - -"]);

    ben.say({ type: "FILL_SEATS_WITH_BOTS" });
    await ben.ask({ type: "START_GAME" }, "STATE_SNAPSHOT");
  });

  it("among bots their seat is empty, and the game waits until somebody or another bot has it", async () => {
    await annAndBen();
    await ann.ask({ type: "FILL_SEATS_WITH_BOTS" }, "ROOM_JOINED");
    breaksOff(ben);
    world.timer.advance(GRACE_MS);
    expect(seenBy(ann)).toBe("ann* - bot bot");
    expect(await ann.ask({ type: "START_GAME" }, "ERROR")).toMatchObject({ code: "FORBIDDEN" });
  });

  it("back within the minute they sit where they sat, and nobody was told anything", async () => {
    const room = await annAndBen();
    const heard = ann.all("ROOM_JOINED").length;
    breaksOff(ben);
    world.timer.advance(GRACE_MS - 1);
    const back = await world.comesBack("ben", ben);
    // The page still shows the room, and asks for what it missed.
    await back.ask({ type: "REQUEST_SNAPSHOT", roomId: room.id, lastSeq: 0 }, "ROOM_JOINED");
    world.timer.advance(10 * GRACE_MS);

    expect(seenBy(back)).toBe("ann* ben - -");
    expect(back.all("ERROR")).toEqual([]);
    expect(ann.all("ROOM_JOINED")).toHaveLength(heard);
    expect(listed()).toEqual([2]);
  });

  it("a line that breaks off again gets the whole minute again", async () => {
    await annAndBen();
    breaksOff(ben);
    world.timer.advance(GRACE_MS - 1);
    breaksOff(await world.comesBack("ben", ben));
    world.timer.advance(GRACE_MS - 1);
    expect(seenBy(ann)).toBe("ann* ben - -");
    world.timer.advance(1);
    expect(seenBy(ann)).toBe("ann* - - -");
  });

  it("back later they are in the lobby, a page that still shows the room hears that they are not in it, and they can sit down again", async () => {
    const { id } = await annAndBen();
    breaksOff(ben);
    world.timer.advance(GRACE_MS + 30_000);
    const back = await world.comesBack("ben", ben);
    expect(back.all("ROOM_JOINED")).toEqual([]);
    expect(await back.ask({ type: "REQUEST_SNAPSHOT", roomId: id, lastSeq: 0 }, "ERROR")).toMatchObject({ code: "FORBIDDEN" });
    await back.ask({ type: "JOIN_ROOM", roomId: id }, "ROOM_JOINED");
    expect(seenBy(ann)).toBe("ann* ben - -");
  });

  it("somebody who sits down meanwhile gives them no second minute", async () => {
    await annAndBen();
    breaksOff(ben);
    world.timer.advance(GRACE_MS - 1);
    const cid = await world.connect("cid");
    await cid.ask({ type: "JOIN_ROOM", roomId: ann.last("ROOM_JOINED")!.room.id }, "ROOM_JOINED");
    world.timer.advance(1);
    expect(seenBy(cid)).toBe("ann* - cid -");
  });

  it("when the last one who was there leaves, nobody waits any more: the seat is kept as in an empty room", async () => {
    const { code } = await annAndBen();
    breaksOff(ann);
    world.timer.advance(GRACE_MS - 1);
    await ben.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");
    world.timer.advance(INVITE_MS - GRACE_MS);
    expect((await ben.ask({ type: "VIEW_ROOM", code }, "ROOM_VIEW")).room.seatsFilled).toBe(1);
    world.timer.advance(1);
    expect(await ben.ask({ type: "VIEW_ROOM", code }, "ERROR")).toMatchObject({ code: "ROOM_NOT_FOUND" });
  });
});

describe("a public room that waits, and nobody is there", () => {
  beforeEach(() => open());

  it("is not in the list meanwhile, its code leads to it, and whoever comes back after five minutes sits in it and it is listed again", async () => {
    const { room } = await ann.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    expect(listed()).toEqual([1]);
    breaksOff(ann);
    expect(listed()).toEqual([]);
    expect((await watcher.ask({ type: "LIST_ROOMS" }, "ROOM_LIST")).rooms).toEqual([]);
    world.timer.advance(5 * MINUTE_MS);
    expect((await watcher.ask({ type: "VIEW_ROOM", code: room.code }, "ROOM_VIEW")).room.seatsFilled).toBe(1);

    const back = await world.comesBack("ann", ann);
    expect(await back.ask({ type: "REQUEST_SNAPSHOT", roomId: room.id, lastSeq: 0 }, "ROOM_JOINED")).toMatchObject({ room: { id: room.id } });
    expect([seenBy(back), listed(), back.all("ERROR")]).toEqual(["ann* - - -", [1], []]);
    world.timer.advance(2 * INVITE_MS);
    expect(listed()).toEqual([1]);
  });

  it("a friend who comes by the link has a minute to wait for the host: whoever is back in it is the host as before", async () => {
    const { code } = await annAndBen();
    // That ben sat here before counts for nothing: it is a new visit.
    await ben.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");
    breaksOff(ann);
    world.timer.advance(3 * MINUTE_MS);
    await ben.ask({ type: "JOIN_ROOM", code }, "ROOM_JOINED");
    expect([seenBy(ben), listed()]).toEqual(["ann* ben - -", [2]]);
    world.timer.advance(GRACE_MS - 1);
    expect(seenBy(await world.comesBack("ann", ann))).toBe("ann* ben - -");
    world.timer.advance(2 * INVITE_MS);
    expect(seenBy(ben)).toBe("ann* ben - -");
  });

  it("and if nobody is, the friend is the host after that minute, however late they came", async () => {
    const { room } = await ann.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    breaksOff(ann);
    world.timer.advance(INVITE_MS - 1);
    await ben.ask({ type: "JOIN_ROOM", roomId: room.id }, "ROOM_JOINED");
    world.timer.advance(GRACE_MS - 1);
    expect(seenBy(ben)).toBe("ann* ben - -");
    world.timer.advance(1);
    expect([seenBy(ben), listed()]).toEqual(["- ben* - -", [1]]);
  });

  it("is gone after ten minutes, one with bots only as well", async () => {
    const { room } = await ann.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    const bens = await ben.ask({ type: "CREATE_ROOM", fillWithBots: true }, "ROOM_CREATED");
    expect(listed()).toEqual([1, 4]);
    breaksOff(ann);
    breaksOff(ben);
    world.timer.advance(INVITE_MS - 1);
    for (const { code } of [room, bens.room]) await watcher.ask({ type: "VIEW_ROOM", code }, "ROOM_VIEW");
    world.timer.advance(1);
    for (const { code } of [room, bens.room]) expect(await watcher.ask({ type: "JOIN_ROOM", code }, "ERROR")).toMatchObject({ code: "ROOM_NOT_FOUND" });
  });
});

describe("a private room that waits", () => {
  beforeEach(() => open());

  it.each(["ann", "ben"])("keeps the seat of %s for ten minutes, though somebody else is there: the host is ann, the guest ben", async (name) => {
    await annAndBen("private");
    const [gone, stays] = name === "ann" ? [ann, ben] : [ben, ann];
    const heard = stays.all("ROOM_JOINED").length;
    breaksOff(gone);
    world.timer.advance(5 * MINUTE_MS);
    expect(seenBy(await world.comesBack(name, gone))).toBe("ann* ben - -");
    world.timer.advance(2 * INVITE_MS);
    expect(stays.all("ROOM_JOINED")).toHaveLength(heard);
  });

  it("and no longer: then the next person is the host, and a room with nobody is gone", async () => {
    const { code } = await annAndBen("private");
    breaksOff(ann);
    world.timer.advance(INVITE_MS - 1);
    expect(seenBy(ben)).toBe("ann* ben - -");
    world.timer.advance(1);
    expect(seenBy(ben)).toBe("- ben* - -");
    breaksOff(ben);
    // With its lock it leads no stranger anywhere, so it stays in the list.
    expect(listed()).toEqual([1]);
    world.timer.advance(INVITE_MS);
    expect(await watcher.ask({ type: "VIEW_ROOM", code }, "ERROR")).toMatchObject({ code: "ROOM_NOT_FOUND" });
  });

  it("a game that begins without them gives them the minute of a match, from its beginning, then a bot takes over", async () => {
    await annAndBen("private");
    await ann.ask({ type: "FILL_SEATS_WITH_BOTS" }, "ROOM_JOINED");
    breaksOff(ben);
    world.timer.advance(5 * MINUTE_MS);
    await ann.ask({ type: "START_GAME" }, "STATE_SNAPSHOT");
    world.timer.advance(GRACE_MS - 1);
    expect(seenBy(ann)).toBe("ann* ben bot bot");
    world.timer.advance(1);
    expect(seenBy(ann)).toBe("ann* bot bot bot");
  });
});

describe("a match", () => {
  let roomId: string;
  const now = (): string => seated(world.rooms.getRoomView(roomId));

  beforeEach(() => open());

  it("gives each their minute: a seat whose minute ends while nobody is there is a bot's as soon as somebody is back", async () => {
    const cid = await world.connect("cid");
    roomId = await world.match([ann, ben, cid]);
    breaksOff(ben);
    world.timer.advance(MINUTE_MS - 1_000);
    breaksOff(ann);
    breaksOff(cid);
    expect(listed()).toEqual([4]);
    world.timer.advance(1_000);
    expect(now()).toBe("ann* ben cid bot");
    const back = await world.comesBack("cid", cid);
    world.timer.advance(1);
    expect([now(), seenBy(back)]).toEqual(["ann* bot cid bot", "ann* bot cid bot"]);
    // ann went later, and has her whole minute.
    world.timer.advance(MINUTE_MS - 1_000 - 2);
    expect(now()).toBe("ann* bot cid bot");
    world.timer.advance(1);
    expect(now()).toBe("bot bot cid* bot");
  });

  it("whoever is back sits where they sat: the first one, however late, and the next one within their minute", async () => {
    roomId = await world.match([ann, ben]);
    breaksOff(ben);
    world.timer.advance(MINUTE_MS - 10_000);
    breaksOff(ann);
    world.timer.advance(20_000);
    await world.comesBack("ben", ben);
    world.timer.advance(MINUTE_MS - 20_000 - 1);
    await world.comesBack("ann", ann);
    world.timer.advance(MINUTE_MS);
    expect(now()).toBe("ann* ben bot bot");
  });
});

describe("a connection that says HELLO again, with another version", () => {
  const HELLO = { type: "HELLO", clientBuild: "t", clientId: "ben" } as const;
  const online = (): number => watcher.last("LOBBY_STATE")!.onlineCount;

  beforeEach(() => open());

  it("is told so and closed, and its player is gone like anybody whose connection is lost: not online, and their seat a bot's after the minute", async () => {
    const roomId = await world.match([ann, ben]);
    const now = (): string => seated(world.rooms.getRoomView(roomId));
    expect(online()).toBe(3);

    ben.say({ ...HELLO, protocolVersion: "2" });
    expect([ben.sent.at(-1), ben.closedWith]).toMatchObject([{ type: "ERROR", code: "PROTOCOL_VERSION_MISMATCH" }, 4001]);
    expect([online(), world.gateway.onlineCount()]).toEqual([2, 2]);

    world.timer.advance(GRACE_MS - 1);
    expect(now()).toBe("ann* ben bot bot");
    world.timer.advance(1);
    expect(now()).toBe("ann* bot bot bot");
  });

  it("does not take the player off who is back over a new one before the old socket has closed", async () => {
    const roomId = await world.match([ann, ben]);
    ben.say({ ...HELLO, protocolVersion: "2" });
    await world.comesBack("ben", ben);
    world.gateway.close(ben);

    world.timer.advance(2 * GRACE_MS);
    expect([online(), seated(world.rooms.getRoomView(roomId))]).toEqual([3, "ann* ben bot bot"]);
  });

  it("while its first is still being answered: nobody comes online", async () => {
    const page = new MpClient("conn-cid", world.gateway);
    world.gateway.open(page);
    page.say({ ...HELLO, clientId: "cid", authToken: "cid", protocolVersion: "1" });
    page.say({ ...HELLO, clientId: "cid", protocolVersion: "2" });
    await new Promise((resolve) => setImmediate(resolve));
    expect([page.all("WELCOME"), page.closedWith, world.gateway.onlineCount()]).toEqual([[], 4001, 3]);
  });
});

describe("a match that begins as the connection goes: its start was still asking the database", () => {
  /** The database answers what the start of the match has asked. */
  let answer: () => void;
  let roomId: string;
  const now = (): string => seated(world.rooms.getRoomView(roomId));

  /** `people` sit in ann's room, she presses Start, and `gone` lose their lines before the match has begun. */
  async function goAsItStarts(people: readonly MpClient[], gone: readonly MpClient[]): Promise<void> {
    roomId = await world.room(people);
    ann.say({ type: "START_GAME" });
    gone.forEach(breaksOff);
    expect(world.rooms.getRoomView(roomId).status).toBe("WAITING");
    answer();
    await vi.waitFor(() => expect(world.rooms.getRoomView(roomId).status).toBe("IN_GAME"));
  }

  describe.each([
    { pace: "at once", preGameDelayMs: 0 },
    { pace: "after its countdown", preGameDelayMs: 10_000 }
  ])("and opens its first turn $pace", ({ preGameDelayMs }) => {
    beforeEach(() => open({ rooms: { preGameDelayMs }, router: { lightningOwners: () => new Promise((resolve) => (answer = () => resolve(new Set()))) } }));

    it.each([
      { who: "ann, who plays with bots", people: () => [ann] },
      { who: "ann and ben", people: () => [ann, ben] }
    ])("nobody is there any more: it ends after the minute, as when they go a moment later: $who", async ({ people }) => {
      await goAsItStarts(people(), people());
      world.timer.advance(GRACE_MS - 1);
      expect(listed()).toEqual([4]);
      world.timer.advance(1);
      expect(listed()).toEqual([]);
      // Whoever comes later is in the lobby, and can open a room.
      await (await world.comesBack("ann", ann)).ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    });

    it("whoever is back within the minute finds the match and their seat, and it goes on", async () => {
      await goAsItStarts([ann, ben], [ann, ben]);
      world.timer.advance(GRACE_MS - 1);
      const back = await world.comesBack("ann", ann);
      expect(back.last("STATE_SNAPSHOT")).toMatchObject({ roomId });
      world.timer.advance(1);
      expect(now()).toBe("ann* bot bot bot");
      world.timer.advance(GRACE_MS);
      expect(now()).toBe("ann* bot bot bot");
    });

    it("only the host is gone: ben plays on, and a bot has her seat after the minute", async () => {
      await goAsItStarts([ann, ben], [ann]);
      world.timer.advance(GRACE_MS - 1);
      expect(now()).toBe("ann* ben bot bot");
      world.timer.advance(1);
      expect(now()).toBe("bot ben* bot bot");
      world.timer.advance(GRACE_MS);
      expect(now()).toBe("bot ben* bot bot");
    });
  });
});

describe("an account that is signed out everywhere while it sits in a room that waits", () => {
  it.each([
    { why: "banned", comesBack: ["ben has it back"] },
    { why: "deleted", comesBack: [] },
    { why: "passwordReset", comesBack: ["ben has it back"] }
  ] as const)("$why: its seat is free at once, also when its page is away, and the fee goes where the account's coins are", async ({ why, comesBack }) => {
    for (const isAway of [false, true]) {
      const { wallet, moved } = slowWallet();
      await open({ router: { wallet } });
      const { room } = await ann.ask({ type: "CREATE_ROOM", entryFee: 100, visibility: "private" }, "ROOM_CREATED");
      await ben.ask({ type: "JOIN_ROOM", code: room.code, seatIndex: 1 }, "WALLET_UPDATED");
      if (isAway) breaksOff(ben);
      world.gateway.disconnectUser("ben", why);
      await world.router.settled();
      expect([seenBy(ann), ann.last("ROOM_JOINED")!.room.pot]).toEqual(["ann* - - -", 100]);
      expect(moved).toEqual(["ann pays", "ben pays", ...comesBack]);
    }
  });

  it("in a match nothing is new: the seat stays theirs", async () => {
    await open();
    const roomId = await world.match([ann, ben]);
    world.gateway.disconnectUser("ben", "banned");
    expect(seated(world.rooms.getRoomView(roomId))).toBe("ann* ben bot bot");
  });

  it("in a match whoever has a new password has lost the line like anybody else: a minute to come back, then a bot plays on", async () => {
    await open();
    const roomId = await world.match([ann, ben]);
    const table = (): string => seated(world.rooms.getRoomView(roomId));
    world.gateway.disconnectUser("ben", "passwordReset");
    world.timer.advance(GRACE_MS - 1);
    expect(table()).toBe("ann* ben bot bot");
    const back = await world.comesBack("ben", ben);
    expect(back.last("STATE_SNAPSHOT")).toBeDefined();

    world.gateway.disconnectUser("ben", "passwordReset");
    world.timer.advance(GRACE_MS);
    expect(table()).toBe("ann* bot bot bot");
  });
});

describe("a seat that is taken as the connection goes", () => {
  it("is free after a minute as well: the room's lease was still being asked for, and is given back with the room", async () => {
    let lease = Promise.resolve();
    const givenBack: string[] = [];
    await open({ router: { roomOwnership: { ensureOwner: () => lease, release: (roomId) => void givenBack.push(roomId) } } });
    const { room } = await ann.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    let granted = (): void => undefined;
    lease = new Promise((resolve) => (granted = resolve));
    ben.say({ type: "JOIN_ROOM", roomId: room.id });
    breaksOff(ben);
    granted();
    await vi.waitFor(() => expect(seenBy(ann)).toBe("ann* ben - -"));

    world.timer.advance(GRACE_MS);
    expect([seenBy(ann), givenBack]).toEqual(["ann* - - -", []]);
    breaksOff(ann);
    world.timer.advance(INVITE_MS);
    expect(givenBack).toEqual([room.id]);
  });

  it("and so is one that was still being paid for, a host's after ten minutes; the fee is back, once", async () => {
    const { wallet, moved } = slowWallet();
    await open({ router: { wallet } });
    const { room } = await ann.ask({ type: "CREATE_ROOM", entryFee: 100 }, "ROOM_CREATED");
    const cid = await world.connect("cid");
    ben.say({ type: "JOIN_ROOM", roomId: room.id, seatIndex: 1 });
    cid.say({ type: "CREATE_ROOM", entryFee: 100 });
    breaksOff(ben);
    breaksOff(cid);
    await world.router.settled();
    expect(listed()).toEqual([2]);

    world.timer.advance(GRACE_MS);
    await world.router.settled();
    expect(listed()).toEqual([1]);
    expect([...moved].sort()).toEqual(["ann pays", "ben has it back", "ben pays", "cid pays"]);
    world.timer.advance(INVITE_MS - GRACE_MS);
    await world.router.settled();
    expect(moved.filter((line) => line.startsWith("cid"))).toEqual(["cid pays", "cid has it back"]);
  });
});
