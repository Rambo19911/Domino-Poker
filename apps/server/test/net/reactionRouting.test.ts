import type { ServerEvent } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway } from "../../src/net/WebSocketGateway.js";
import { LeaseBackedRoomOwnershipGuard } from "../../src/rooms/RoomOwnershipGuard.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import { InMemoryRoomLeaseStore } from "../../src/storage/RoomLeaseStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { publicKeyOf } from "../cup/keys.js";

/** Reactions at a Domino Poker table, over whole connections: who may send one, who is told, and that the game does not notice. */

const SLEEPY = "sticker.sleepy";

class Client implements GatewayConnection {
  events: ServerEvent[] = [];
  closed = false;

  constructor(
    readonly id: string,
    private readonly gateway: WebSocketGateway
  ) {}

  send(event: ServerEvent): void {
    this.events.push(event);
  }

  close(): void {
    this.closed = true;
  }

  say(message: Record<string, unknown>): void {
    this.gateway.message(this, JSON.stringify(message));
  }

  react(reactionId: string): void {
    this.say({ type: "SEND_REACTION", reactionId });
  }

  all<T extends ServerEvent["type"]>(type: T): Extract<ServerEvent, { type: T }>[] {
    return this.events.filter((event): event is Extract<ServerEvent, { type: T }> => event.type === type);
  }

  /** "seat reaction" of each one received, oldest first. */
  reactions(): string[] {
    return this.all("REACTION_RECEIVED").map(({ seat, reactionId }) => `${seat} ${reactionId}`);
  }

  errors(): string[] {
    return this.all("ERROR").map((event) => event.code);
  }

  /** Bids nothing if the open turn is this client's. */
  bid(): void {
    const snapshot = this.all("STATE_SNAPSHOT").at(-1)!.snapshot;
    this.say({ type: "SUBMIT_BID", requestId: `bid-${this.id}`, roomId: "room-1", turnId: snapshot.turnId ?? "none", bid: 0 });
  }
}

let now: number;
let storage: SqliteStorage;
let wallet: WalletService;
let gateway: WebSocketGateway;
let router: CoreMessageRouter;

beforeEach(() => {
  now = 1_000_000;
  storage = new SqliteStorage({ filename: ":memory:" });
  wallet = new WalletService({ coins: storage, clock: () => now });
  gateway = server();
});

afterEach(async () => {
  await storage.close();
});

function server(leases = false): WebSocketGateway {
  const clock = (): number => now;
  const displayIds = new DisplayIdRegistry();
  // Every room has the same id, so what is kept of one that ended would be found by the next.
  const rooms = new RoomManager({ clock, displayIds, createRoomId: () => "room-1", createRoomCode: () => "CODE1", createSeed: () => "seed-fixed" });
  const roomOwnership = new LeaseBackedRoomOwnershipGuard({ store: new InMemoryRoomLeaseStore(), ownerInstanceId: "me", ttlMs: 60_000, clock });
  router = new CoreMessageRouter({ rooms, chat: new LobbyChat({ clock }), wallet, ...(leases ? { roomOwnership } : {}) });
  return new WebSocketGateway({
    clock,
    displayIds,
    router,
    createReconnectToken: () => "token",
    resolveAuth: async (name) => ({ userId: name, publicKey: publicKeyOf(name), username: name, avatar: "avatar-01", title: "student" })
  });
}

async function connect(name: string, authToken?: string): Promise<Client> {
  const client = new Client(name, gateway);
  gateway.open(client);
  client.say({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: name, reconnectToken: "token", ...(authToken !== undefined ? { authToken } : {}) });
  await vi.waitFor(() => expect(client.all("WELCOME")).toHaveLength(1));
  return client;
}

async function account(name: string, ...packs: string[]): Promise<Client> {
  await storage.createUser({ id: name, username: name, usernameNorm: name, passwordHash: "x", avatar: "avatar-01", createdAt: now, updatedAt: now });
  for (const pack of packs) await buy(name, pack);
  return connect(name, name);
}

async function buy(name: string, pack: string): Promise<void> {
  await wallet.adminAdjust(name, `grant-${pack}`, 1);
  expect((await wallet.purchaseItem(name, pack, 1, "store_purchase")).ok).toBe(true);
}

/** Everyone in seats 0, 1, …, bots in the rest. */
async function sitDown(host: Client, ...others: Client[]): Promise<void> {
  host.say({ type: "CREATE_ROOM" });
  await vi.waitFor(() => expect(host.all("ROOM_CREATED")).toHaveLength(1));
  for (const [index, other] of others.entries()) {
    other.say({ type: "JOIN_ROOM", roomId: "room-1", seatIndex: index + 1 });
    await vi.waitFor(() => expect(other.all("ROOM_JOINED")).toHaveLength(1));
  }
  host.say({ type: "FILL_SEATS_WITH_BOTS" });
}

async function play(host: Client, ...others: Client[]): Promise<void> {
  await sitDown(host, ...others);
  host.say({ type: "START_GAME" });
  await vi.waitFor(() => expect(host.all("STATE_SNAPSHOT")).not.toHaveLength(0));
}

describe("reactions at a Domino Poker table", () => {
  it("two players see each other's, and their own, each with the seat it came from and nothing more", async () => {
    const [ann, ben, lobby] = [await connect("ann"), await connect("ben"), await connect("lobby")];
    await play(ann, ben);

    ann.react("🙂");
    ben.react("😎");

    for (const client of [ann, ben]) {
      expect(client.all("REACTION_RECEIVED")).toEqual([
        { type: "REACTION_RECEIVED", seat: 0, reactionId: "🙂" },
        { type: "REACTION_RECEIVED", seat: 1, reactionId: "😎" }
      ]);
    }
    expect(lobby.reactions()).toEqual([]);
  });

  it("a sticker goes out for who bought its pack; who did not is told so, and nobody else hears of it", async () => {
    const [ann, ben, guest] = [await account("ann", "stickers.moods"), await account("ben"), await connect("guest")];
    await play(ann, ben, guest);

    ann.react(SLEEPY);
    ben.react(SLEEPY);
    guest.react(SLEEPY);

    await vi.waitFor(() => expect([ben.errors(), guest.errors()]).toEqual([["reaction_not_owned"], ["reaction_not_owned"]]));
    await vi.waitFor(() => expect(ann.reactions()).toEqual([`0 ${SLEEPY}`]));
    expect([ben.reactions(), guest.reactions(), ann.errors()]).toEqual([[`0 ${SLEEPY}`], [`0 ${SLEEPY}`], []]);
  });

  it("a pack bought during the game works in it", async () => {
    const ann = await account("ann");
    await play(ann);
    ann.react(SLEEPY);
    await vi.waitFor(() => expect(ann.errors()).toEqual(["reaction_not_owned"]));
    await buy("ann", "stickers.moods");
    now += 5_000;
    ann.react(SLEEPY);
    await vi.waitFor(() => expect(ann.reactions()).toEqual([`0 ${SLEEPY}`]));
  });

  it("one every five seconds from each player", async () => {
    const [ann, ben] = [await connect("ann"), await connect("ben")];
    await play(ann, ben);
    ann.react("🙂");
    now += 4_999;
    ann.react("😎");
    ben.react("🤔");
    now += 1;
    ann.react("😏");
    expect(ann.errors()).toEqual(["reaction_rate_limited"]);
    expect(ben.reactions()).toEqual(["0 🙂", "1 🤔", "0 😏"]);
  });

  it("the turn stays the account's when it connects again, and what was sent meanwhile is not told later", async () => {
    const [ann, ben] = [await account("ann"), await connect("ben")];
    await play(ann, ben);
    ann.react("🙂");
    gateway.close(ann);
    ben.react("😎");
    const back = await connect("ann", "ann");
    expect(back.all("STATE_SNAPSHOT")).not.toHaveLength(0);
    expect(back.reactions()).toEqual([]);
    back.react("🤔");
    expect(back.errors()).toEqual(["reaction_rate_limited"]);
  });

  it("only from a seat, and only while the game is on", async () => {
    const [ann, ben, lobby] = [await connect("ann"), await connect("ben"), await connect("lobby")];
    await sitDown(ann, ben);
    ann.react("🙂");
    ann.say({ type: "START_GAME" });
    lobby.say({ type: "VIEW_ROOM", roomId: "room-1" });
    lobby.react("🙂");
    ben.say({ type: "LEAVE_ROOM" });
    ben.react("🙂");

    for (const client of [ann, ben, lobby]) {
      expect([client.errors(), client.reactions()]).toEqual([["FORBIDDEN"], []]);
      expect(client.closed).toBe(false);
    }
  });

  it("nothing of it outlives the room", async () => {
    const ann = await connect("ann");
    await play(ann);
    ann.react("🙂");
    ann.say({ type: "LEAVE_ROOM" });
    gateway.sweepExpiredRooms();
    ann.events = [];
    await play(ann);
    ann.react("😎");
    expect(ann.reactions()).toEqual(["0 😎"]);

    // What is left behind shows nowhere but in the server's memory.
    expect(router["reactions"].size).toBe(1);
    ann.say({ type: "LEAVE_ROOM" });
    expect(router["reactions"].size).toBe(0);
  });
});

describe("the game does not notice a reaction", () => {
  it("everyone gets it where it was sent among the moves, with room leases too", async () => {
    gateway = server(true);
    const [ann, ben] = [await connect("ann"), await connect("ben")];
    await play(ann, ben);
    const first = [ann, ben].find((client) => {
      const { snapshot } = client.all("STATE_SNAPSHOT").at(-1)!;
      return snapshot.players[snapshot.currentPlayerIndex]!.playerId === snapshot.viewerPlayerId;
    })!;
    const second = first === ann ? ben : ann;
    for (const client of [ann, ben]) client.events = client.events.filter((event) => event.type === "STATE_SNAPSHOT").slice(-1);

    first.react("🙂");
    first.bid();
    second.react("😎");

    for (const client of [ann, ben]) {
      await vi.waitFor(() => expect(client.reactions()).toHaveLength(2));
      const seen = client.events.slice(1).map((event) => (event.type === "REACTION_RECEIVED" ? event.reactionId : event.type));
      expect([seen[0], seen.at(-1)]).toEqual(["🙂", "😎"]);
      expect(seen.slice(1, -1)).toContain("GAME_EVENT");
    }
  });

  it("a move is not held up by the read of what an account owns", async () => {
    const ann = await account("ann", "stickers.moods");
    await play(ann);
    let answer = (): void => undefined;
    const read = new Promise<void>((resolve) => (answer = resolve));
    const listOwned = wallet.listOwnedItems.bind(wallet);
    vi.spyOn(wallet, "listOwnedItems").mockImplementation(async (userId) => {
      await read;
      return listOwned(userId);
    });

    ann.react(SLEEPY);
    const before = ann.all("GAME_EVENT").length;
    ann.bid();
    expect(ann.all("GAME_EVENT").length).toBeGreaterThan(before);
    expect(ann.reactions()).toEqual([]);
    answer();
    await vi.waitFor(() => expect(ann.reactions()).toEqual([`0 ${SLEEPY}`]));
  });

  it("a game with reactions in it is the same game, event for event", async () => {
    const played = async (reacting: boolean): Promise<ServerEvent[]> => {
      gateway = server();
      const ann = await connect("ann");
      await play(ann);
      if (reacting) ann.react("🙂");
      ann.bid();
      if (reacting) ann.react("😎");
      ann.say({ type: "REQUEST_SNAPSHOT", roomId: "room-1", lastSeq: 0 });
      return ann.events.filter((event) => event.type === "GAME_EVENT" || event.type === "STATE_SNAPSHOT" || event.type === "ROOM_JOINED");
    };
    const quiet = await played(false);
    expect(quiet.length).toBeGreaterThan(5);
    expect(await played(true)).toEqual(quiet);
  });
});
