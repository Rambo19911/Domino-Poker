import type { RoomView, ServerEvent } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway } from "../../src/net/WebSocketGateway.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import type { MatchStartedRecord } from "../../src/storage/StoragePort.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { publicKeyOf } from "../cup/keys.js";

/** A bot's seat at a table with an entry fee: who sits has paid once, and who does not sit has paid nothing. */

const NOW = 1_000;
const FEE = 100;
const START = 5_000;

class Person implements GatewayConnection {
  readonly heard: ServerEvent[] = [];

  constructor(
    readonly id: string,
    private readonly gateway: WebSocketGateway
  ) {}

  send(event: ServerEvent): void {
    this.heard.push(event);
  }

  close(): void {
    /* nothing to close */
  }

  say(message: object): void {
    this.gateway.message(this, JSON.stringify(message));
  }

  last<T extends ServerEvent["type"]>(type: T): Extract<ServerEvent, { type: T }> | undefined {
    return this.heard.filter((event): event is Extract<ServerEvent, { type: T }> => event.type === type).at(-1);
  }
}

/** A door in the till: whoever has paid waits at it, so that a test can put something between paying and sitting down. */
class Door {
  readonly paid: string[] = [];
  private opened = Promise.resolve();

  /** Shuts it; the answer opens it. */
  shut(): () => void {
    let open = (): void => undefined;
    this.opened = new Promise((resolve) => {
      open = resolve;
    });
    return open;
  }

  async pass(userId: string): Promise<void> {
    this.paid.push(userId);
    await this.opened;
  }
}

describe("a bot's seat at a table with an entry fee", () => {
  let storage: SqliteStorage;
  let wallet: WalletService;
  let rooms: RoomManager;
  let router: CoreMessageRouter;
  let gateway: WebSocketGateway;
  let door: Door;
  let started: MatchStartedRecord[];
  let host: Person;
  let room: RoomView;

  async function arrive(name: string): Promise<Person> {
    await storage.createUser({ id: name, username: name, usernameNorm: name, passwordHash: "-", avatar: "avatar-01", createdAt: NOW, updatedAt: NOW });
    await wallet.grantSignupBonus(name);
    const person = new Person(name, gateway);
    gateway.open(person);
    person.say({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: `at-${name}`, authToken: name });
    await vi.waitFor(() => expect(gateway.getUserId(`at-${name}`)).toBe(name));
    return person;
  }

  /** Presses the seat of the bot that sits at number 2. */
  const press = (person: Person): void => person.say({ type: "JOIN_ROOM", roomId: room.id, seatIndex: 2 });
  const coins = (...names: string[]): Promise<number[]> => Promise.all(names.map((name) => wallet.getBalance(name)));
  const kinds = (): string[] => rooms.findRoom(room.id).seats.map((seat) => seat.kind);
  const pot = (): number => rooms.findRoom(room.id).pot;
  /** Whose fee the server would give back after a crash. */
  const held = async (): Promise<string[]> => (await storage.listEntryHolds()).map((hold) => hold.userId).sort();

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    wallet = new WalletService({ coins: storage, entryHolds: storage, clock: () => NOW });
    const displayIds = new DisplayIdRegistry();
    door = new Door();
    started = [];
    rooms = new RoomManager({ clock: () => NOW, displayIds, onMatchStarted: (record) => started.push(record) });
    router = new CoreMessageRouter({
      rooms,
      chat: new LobbyChat({ clock: () => NOW }),
      wallet: {
        debitEntryFee: async (userId, entryId, fee) => {
          const debit = await wallet.debitEntryFee(userId, entryId, fee);
          await door.pass(userId);
          return debit;
        },
        refundEntryFee: (userId, entryId, fee) => wallet.refundEntryFee(userId, entryId, fee),
        holdEntryFee: (userId, entryId, fee, roomId) => wallet.holdEntryFee(userId, entryId, fee, roomId),
        listOwnedItems: (userId) => wallet.listOwnedItems(userId)
      }
    });
    gateway = new WebSocketGateway({
      clock: () => NOW,
      displayIds,
      router,
      resolveAuth: async (name) => ({ userId: name, publicKey: publicKeyOf(name), username: name, avatar: "avatar-01", title: "student" })
    });
    rooms.setUserIdResolver((clientId) => gateway.getUserId(clientId));
    rooms.setSeatProfileResolver((clientId) => gateway.getSeatProfile(clientId));
    host = await arrive("host");
    host.say({ type: "CREATE_ROOM", entryFee: FEE, fillWithBots: true });
    room = await vi.waitUntil(() => host.last("ROOM_CREATED")?.room);
  });

  afterEach(async () => {
    await router.settled();
    await storage.close();
  });

  it("costs one of two who want it at once, and the other has every coin back", async () => {
    const ann = await arrive("ann");
    const ben = await arrive("ben");
    const open = door.shut();

    press(ann);
    press(ben);
    await vi.waitFor(() => expect(door.paid).toEqual(["host", "ann", "ben"]));
    expect(await coins("ann", "ben")).toEqual([START - FEE, START - FEE]);
    open();
    await router.settled();

    expect(ben.last("ERROR")?.code).toBe("ROOM_FULL");
    expect(ben.last("WALLET_UPDATED")?.balance).toBe(START);
    expect(await coins("host", "ann", "ben")).toEqual([START - FEE, START - FEE, START]);
    expect(kinds()).toEqual(["human", "bot", "human", "bot"]);
    expect(rooms.roomOf("at-ann")).toBe(room.id);
    expect(rooms.roomOf("at-ben")).toBeUndefined();
    expect(pot()).toBe(2 * FEE);
    expect(await held()).toEqual(["ann", "host"]);
    expect(host.last("ROOM_JOINED")?.room.seats[2]?.displayId).toBe("ann");
  });

  it("gives the fee back when the person leaves, and the next one pays into the same pot", async () => {
    const ann = await arrive("ann");
    press(ann);
    await router.settled();

    ann.say({ type: "LEAVE_ROOM" });
    await router.settled();

    expect(await coins("host", "ann")).toEqual([START - FEE, START]);
    expect(kinds()).toEqual(["human", "bot", "empty", "bot"]);
    expect(pot()).toBe(FEE);
    expect(await held()).toEqual(["host"]);

    host.say({ type: "FILL_SEATS_WITH_BOTS" });
    press(await arrive("ben"));
    await router.settled();
    expect(await coins("ben")).toEqual([START - FEE]);
    expect(pot()).toBe(2 * FEE);
  });

  it("is refused to who paid while the host pressed Start, and costs nothing", async () => {
    const ann = await arrive("ann");
    const open = door.shut();
    press(ann);
    await vi.waitFor(() => expect(door.paid).toContain("ann"));

    host.say({ type: "START_GAME" });
    await vi.waitFor(() => expect(started).toHaveLength(1));
    open();
    await router.settled();

    expect(ann.last("ERROR")?.code).toBe("GAME_ALREADY_STARTED");
    expect(await coins("ann")).toEqual([START]);
    expect(rooms.roomOf("at-ann")).toBeUndefined();
    expect(kinds()).toEqual(["human", "bot", "bot", "bot"]);
    expect(started[0]).toMatchObject({ pot: FEE });
    expect(await held()).toEqual(["host"]);
  });

  it("plays for the pot with the person in it when the host starts right after", async () => {
    const ann = await arrive("ann");
    press(ann);
    await vi.waitFor(() => expect(rooms.roomOf("at-ann")).toBe(room.id));

    host.say({ type: "START_GAME" });
    await router.settled();

    expect(started[0]?.players.map(({ kind, userId }) => ({ kind, userId }))).toEqual([
      { kind: "human", userId: "host" },
      { kind: "bot", userId: undefined },
      { kind: "human", userId: "ann" },
      { kind: "bot", userId: undefined }
    ]);
    expect(started[0]?.pot).toBe(2 * FEE);
    expect(ann.last("STATE_SNAPSHOT")?.snapshot.viewerPlayerId).toBe("3");
    expect(await coins("host", "ann")).toEqual([START - FEE, START - FEE]);
  });
});
