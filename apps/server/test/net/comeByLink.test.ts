import type { ClientMessage } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { MpWorld, type MpClient } from "../update/mpWorld.js";

/** Who comes by a friend's link names the table and no seat: the server finds one, and never takes a coin for it. */

const NOW = 1_000;
/** The smallest there is. */
const FEE = 1;
const START = 5_000;

describe("coming to a table by its code alone", () => {
  let storage: SqliteStorage;
  let wallet: WalletService;
  let world: MpWorld;
  let host: MpClient;
  let code: string;

  const guest = (name: string): Promise<MpClient> => world.connect(name, true);
  async function account(name: string): Promise<MpClient> {
    await storage.createUser({ id: name, username: name, usernameNorm: name, passwordHash: "-", avatar: "avatar-01", createdAt: NOW, updatedAt: NOW });
    await wallet.grantSignupBonus(name);
    return world.connect(name);
  }
  const come = (): ClientMessage => ({ type: "JOIN_ROOM", code });
  /** What the host's room looks like now: who sits in each seat, by the name others see, a bot as "bot". */
  const seats = (): (string | undefined)[] => {
    const room = world.rooms.findRoom(world.rooms.roomOf("host")!);
    return room.seats.map((seat) => (seat.kind === "human" ? seat.playerId : seat.kind));
  };
  async function open(options: Omit<Extract<ClientMessage, { type: "CREATE_ROOM" }>, "type"> = {}): Promise<void> {
    code = (await host.ask({ type: "CREATE_ROOM", visibility: "private", ...options }, "ROOM_CREATED")).room.code;
  }

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    wallet = new WalletService({ coins: storage, entryHolds: storage, clock: () => NOW });
    world = new MpWorld({ router: { wallet } });
    host = await account("host");
  });

  afterEach(async () => {
    await world.router.settled();
    await storage.close();
  });

  it("seats a guest in the first empty seat, and everybody at the table sees it", async () => {
    await open();
    const ann = await guest("ann");
    const { room } = await ann.ask(come(), "ROOM_JOINED");
    expect(room.code).toBe(code);
    expect(seats()).toEqual(["host", "ann", "empty", "empty"]);
    expect(host.last("ROOM_JOINED")?.room.seatsFilled).toBe(2);
  });

  it("gives each of two who come at once a seat of their own: the empty one, then a bot's", async () => {
    await open({ fillWithBots: true });
    await (await guest("gone")).ask({ type: "JOIN_ROOM", code, seatIndex: 2 }, "ROOM_JOINED");
    world.rooms.leaveRoom("gone");
    expect(seats()).toEqual(["host", "bot", "empty", "bot"]);
    const [ann, ben] = [await guest("ann"), await guest("ben")];
    await Promise.all([ann.ask(come(), "ROOM_JOINED"), ben.ask(come(), "ROOM_JOINED")]);
    expect(seats()).toEqual(["host", "ben", "ann", "bot"]);
  });

  it("says that the table is full, that its game has begun, or that there is none", async () => {
    await open();
    for (const name of ["ann", "ben", "eve"]) await (await guest(name)).ask(come(), "ROOM_JOINED");
    const late = await guest("late");
    expect((await late.ask(come(), "ERROR")).code).toBe("ROOM_FULL");
    await host.ask({ type: "START_GAME" }, "STATE_SNAPSHOT");
    expect((await late.ask(come(), "ERROR")).code).toBe("GAME_ALREADY_STARTED");
    expect((await late.ask({ type: "JOIN_ROOM", code: "ABCD2345" }, "ERROR")).code).toBe("ROOM_NOT_FOUND");
  });

  it.each([["", undefined], [" with an entry fee", FEE]])("says of a table%s that is closed that it is gone, to whoever still sees it and presses a seat, and takes no coin", async (_what, entryFee) => {
    await open({ visibility: "public", entryFee });
    const [ann, roomId] = [await account("ann"), world.rooms.roomOf("host")!];
    await host.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");
    // Pages of the release before show the server's words as they are.
    expect(await ann.ask({ type: "JOIN_ROOM", roomId, seatIndex: 1 }, "ERROR")).toEqual({ type: "ERROR", code: "ROOM_NOT_FOUND", message: "This room no longer exists." });
    await world.router.settled();
    expect(await wallet.getBalance("ann")).toBe(START);
    expect(await storage.listEntryHolds()).toEqual([]);

    // Some minutes later the server has forgotten that there was one.
    world.rooms.destroyExpiredRooms(world.timer.now());
    expect(world.rooms.hasRoom(roomId)).toBe(false);
    expect(await ann.ask({ type: "JOIN_ROOM", roomId, seatIndex: 1 }, "ERROR")).toEqual({ type: "ERROR", code: "ROOM_NOT_FOUND", message: "This room no longer exists." });
  });

  it("shows a table with an entry fee, and takes neither a seat nor a coin", async () => {
    await open({ entryFee: FEE });
    const ann = await account("ann");
    for (const friend of [ann, await guest("ben")]) {
      const { room } = await friend.ask(come(), "ROOM_VIEW");
      expect(room).toMatchObject({ code, entryFee: FEE, seatsFilled: 1, pot: FEE });
    }
    await world.router.settled();
    expect(seats()).toEqual(["host", "empty", "empty", "empty"]);
    expect(await wallet.getBalance("ann")).toBe(START);
    // The press names the seat, as it always did.
    await ann.ask({ type: "JOIN_ROOM", code, seatIndex: 2 }, "WALLET_UPDATED");
    expect(seats()).toEqual(["host", "empty", "ann", "empty"]);
    expect(await wallet.getBalance("ann")).toBe(START - FEE);
  });

  it("tells who sits at a table so, whatever they ask for, and moves no coin", async () => {
    await open({ entryFee: FEE });
    const ann = await account("ann");
    await ann.ask({ type: "CREATE_ROOM" }, "ROOM_CREATED");
    const own = world.rooms.roomOf("ann");
    const wanted: ClientMessage[] = [come(), { type: "JOIN_ROOM", code: "ABCD2345" }, { type: "JOIN_ROOM", code, seatIndex: 1 }];
    for (const message of wanted) expect((await ann.ask(message, "ERROR")).code).toBe("ALREADY_IN_ROOM");
    await world.router.settled();
    expect(world.rooms.roomOf("ann")).toBe(own);
    expect(ann.all("WALLET_UPDATED")).toEqual([]);
    expect(await storage.listEntryHolds()).toHaveLength(1);
  });
});
