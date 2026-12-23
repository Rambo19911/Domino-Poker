import type { RoomView, SeatGift, ServerEvent } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway } from "../../src/net/WebSocketGateway.js";
import { GiftTill } from "../../src/reactions/GiftTill.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { MatchPayoutService } from "../../src/wallet/MatchPayoutService.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { publicKeyOf } from "../cup/keys.js";

/** Gifts at a Domino Poker table, over whole connections and real wallets: who pays, who is told, and that neither the game nor its pot notices. */

const START = 5_000;
const FEE = 500;
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

class Client implements GatewayConnection {
  events: ServerEvent[] = [];

  constructor(
    readonly id: string,
    private readonly gateway: WebSocketGateway
  ) {}

  send(event: ServerEvent): void {
    this.events.push(structuredClone(event));
  }

  close(): void {}

  say(message: Record<string, unknown>): void {
    this.gateway.message(this, JSON.stringify(message));
  }

  give(n: number, toSeat: number, giftId = "gift.espresso"): void {
    this.say({ type: "SEND_GIFT", toSeat, giftId, uuid: uuid(n) });
  }

  all<T extends ServerEvent["type"]>(type: T): Extract<ServerEvent, { type: T }>[] {
    return this.events.filter((event): event is Extract<ServerEvent, { type: T }> => event.type === type);
  }

  gifts(): string[] {
    return this.all("GIFT_RECEIVED").map(({ fromSeat, toSeat, giftId }) => `${fromSeat}>${toSeat} ${giftId}`);
  }

  errors(): string[] {
    return this.all("ERROR").map((event) => event.code);
  }

  room(): RoomView {
    return this.events.flatMap((event) => (event.type === "ROOM_CREATED" || event.type === "ROOM_JOINED" ? [event.room] : [])).at(-1)!;
  }

  /** What each seat shows of its gifts, as this client last saw the room. */
  shown(): (SeatGift | undefined)[] {
    return this.room().seats.map((seat) => seat.gift);
  }

  over(): boolean {
    return this.all("GAME_EVENT").some(({ event }) => event.type === "GAME_OVER");
  }

  /** Makes the open turn if it is this client's: bids nothing, or plays the first tile the server takes. */
  act(): void {
    const { snapshot } = this.all("STATE_SNAPSHOT").at(-1)!;
    const { turnId } = snapshot;
    if (this.over() || turnId === undefined || snapshot.players[snapshot.currentPlayerIndex]?.playerId !== snapshot.viewerPlayerId) return;
    const request = () => ({ requestId: `${this.id}-${this.events.length}`, roomId: "room-1", turnId });
    if (snapshot.phase === "bidding") return this.say({ type: "SUBMIT_BID", ...request(), bid: 0 });
    for (const tile of snapshot.hand) {
      for (const declared of [undefined, tile.side1, tile.side2]) {
        const errors = this.errors().length;
        this.say({ type: "SUBMIT_MOVE", ...request(), move: { tile, ...(declared !== undefined ? { declaredNumber: declared } : {}) } });
        if (this.errors().length === errors) return;
        this.events = this.events.filter((event) => event.type !== "ERROR" || event.code !== "MOVE_REJECTED");
      }
    }
  }
}

let now: number;
let storage: SqliteStorage;
let wallet: WalletService;
let gateway: WebSocketGateway;
let rooms: RoomManager;
let router: CoreMessageRouter;
let payouts: MatchPayoutService;

function serve(): void {
  now = 1_000_000;
  const clock = (): number => now;
  storage = new SqliteStorage({ filename: ":memory:" });
  wallet = new WalletService({ coins: storage, entryHolds: storage, clock });
  payouts = new MatchPayoutService({ wallet });
  const displayIds = new DisplayIdRegistry();
  rooms = new RoomManager({
    clock,
    displayIds,
    createRoomId: () => "room-1",
    createSeed: () => "seed-fixed",
    onMatchStarted: (record) => payouts.matchStarted(record),
    onMatchFinished: (matchId, standings) => void payouts.gameOver(matchId, standings)
  });
  let entries = 0;
  router = new CoreMessageRouter({ rooms, chat: new LobbyChat({ clock }), wallet, gifts: new GiftTill(wallet), createEntryId: () => `entry-${(entries += 1)}` });
  gateway = new WebSocketGateway({
    clock,
    displayIds,
    router,
    createReconnectToken: () => "token",
    // A test plays its game in one instant of the clock.
    messageBudget: { burst: 10_000, refillPerSecond: 1, closeAfterRejected: 10 },
    resolveAuth: async (name) => ({ userId: name, publicKey: publicKeyOf(name), username: name, avatar: "avatar-01", title: "student" })
  });
  rooms.setUserIdResolver((clientId) => gateway.getUserId(clientId));
}

beforeEach(serve);
afterEach(() => storage.close());

async function connect(name: string, authToken?: string): Promise<Client> {
  const client = new Client(name, gateway);
  gateway.open(client);
  client.say({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: name, reconnectToken: "token", ...(authToken !== undefined ? { authToken } : {}) });
  await vi.waitFor(() => expect(client.all("WELCOME")).toHaveLength(1));
  return client;
}

async function account(name: string): Promise<Client> {
  await storage.createUser({ id: name, username: name, usernameNorm: name, passwordHash: "x", avatar: "avatar-01", createdAt: now, updatedAt: now });
  await wallet.getBalance(name);
  return connect(name, name);
}

/** Everyone in seats 0, 1, …, bots in the rest. */
async function sitDown(people: readonly Client[], options: { readonly entryFee?: number; readonly numberOfRounds?: number } = {}): Promise<void> {
  const [host, ...others] = people;
  host!.say({ type: "CREATE_ROOM", ...options });
  await vi.waitFor(() => expect(host!.all("ROOM_CREATED")).toHaveLength(1));
  for (const [index, other] of others.entries()) {
    other.say({ type: "JOIN_ROOM", roomId: "room-1", seatIndex: index + 1 });
    await vi.waitFor(() => expect(other.all("ROOM_JOINED")).not.toHaveLength(0));
  }
  host!.say({ type: "FILL_SEATS_WITH_BOTS" });
}

async function play(people: readonly Client[], options: Parameters<typeof sitDown>[1] = {}): Promise<void> {
  await sitDown(people, options);
  people[0]!.say({ type: "START_GAME" });
  await vi.waitFor(() => expect(people[0]!.all("STATE_SNAPSHOT")).not.toHaveLength(0));
}

/** Plays until `done`, by the snapshots alone. */
function playOn(people: readonly Client[], done: () => boolean): void {
  for (let turn = 0; turn < 500 && !done(); turn += 1) {
    for (const client of people) client.act();
  }
  expect(done()).toBe(true);
}

const balances = async (...names: string[]): Promise<number[]> => Promise.all(names.map((name) => wallet.getBalance(name)));
const roundsOver = (client: Client): number => client.all("GAME_EVENT").filter(({ event }) => event.type === "ROUND_RESULT").length;

describe("gifts at a Domino Poker table", () => {
  it("everyone at the table is told, then sees it beside the seat; only the sender's coins are fewer, and only the sender hears of them", async () => {
    const [ann, ben, lobby] = [await account("ann"), await account("ben"), await connect("lobby")];
    await play([ann, ben]);

    ann.give(1, 1, "gift.rose");
    await vi.waitFor(() => expect(ben.gifts()).toHaveLength(1));

    for (const client of [ann, ben]) {
      expect(client.all("GIFT_RECEIVED")).toEqual([{ type: "GIFT_RECEIVED", fromSeat: 0, toSeat: 1, giftId: "gift.rose" }]);
      expect(client.shown()).toEqual([undefined, { giftId: "gift.rose", count: 1 }, undefined, undefined]);
    }
    expect(ann.all("WALLET_UPDATED")).toEqual([{ type: "WALLET_UPDATED", balance: START - 1_500 }]);
    expect([ben.all("WALLET_UPDATED"), lobby.gifts()]).toEqual([[], []]);
    expect(await balances("ann", "ben")).toEqual([START - 1_500, START]);
  });

  it("the same request again is one gift: paid once, told to the table once; the sender is told that it succeeded", async () => {
    const [ann, ben] = [await account("ann"), await account("ben")];
    await play([ann, ben]);
    ann.give(1, 1);
    ann.give(1, 1);
    await vi.waitFor(() => expect(ann.gifts()).toHaveLength(2));
    now += 60_000;
    ann.give(1, 1);
    await vi.waitFor(() => expect(ann.gifts()).toHaveLength(3));

    expect(ben.gifts()).toEqual(["0>1 gift.espresso"]);
    expect(ben.shown()[1]).toEqual({ giftId: "gift.espresso", count: 1 });
    expect(ann.errors()).toEqual([]);
    expect(await balances("ann", "ben")).toEqual([START - 500, START]);
  });

  it("its uuid with another gift, too few coins, a second one within ten seconds: each has its own answer, and none costs anything", async () => {
    const [ann, ben] = [await account("ann"), await account("ben")];
    await play([ann, ben]);
    ann.give(1, 1, "gift.crown");
    await vi.waitFor(() => expect(ann.errors()).toEqual(["insufficient_coins"]));
    ann.give(1, 1);
    await vi.waitFor(() => expect(ann.gifts()).toHaveLength(1));
    ann.give(2, 1);
    await vi.waitFor(() => expect(ann.errors()).toHaveLength(2));
    ann.give(1, 1, "gift.clover");
    await vi.waitFor(() => expect(ann.errors()).toEqual(["insufficient_coins", "gift_rate_limited", "gift_mismatch"]));
    now += 10_000;
    ann.give(2, 1);
    await vi.waitFor(() => expect(ben.gifts()).toHaveLength(2));

    expect(ben.shown()[1]).toEqual({ giftId: "gift.espresso", count: 2 });
    expect(await balances("ann", "ben")).toEqual([START - 1_000, START]);
  });

  it("only an account that plays may give, to another seat, while the game is on; a bot may be given one", async () => {
    const [ann, guest, lobby] = [await account("ann"), await connect("guest"), await account("eve")];
    await sitDown([ann, guest]);
    ann.give(1, 1);
    ann.say({ type: "START_GAME" });
    ann.give(1, 0);
    guest.give(1, 0);
    lobby.give(1, 0);
    expect([ann.errors(), guest.errors(), lobby.errors()]).toEqual([["FORBIDDEN", "FORBIDDEN"], ["FORBIDDEN"], ["FORBIDDEN"]]);
    ann.give(1, 3);
    await vi.waitFor(() => expect(guest.gifts()).toEqual(["0>3 gift.espresso"]));
    expect(guest.room().seats[3]).toMatchObject({ kind: "bot", gift: { giftId: "gift.espresso", count: 1 } });
    expect(await balances("ann", "eve")).toEqual([START - 500, START]);
  });

  it("whoever comes back during the round sees it, and it is gone with the round", async () => {
    const [ann, ben] = [await account("ann"), await account("ben")];
    await play([ann, ben], { numberOfRounds: 2 });
    ann.give(1, 1);
    await vi.waitFor(() => expect(ben.shown()[1]).toBeDefined());
    gateway.close(ben);
    const back = await connect("ben", "ben");
    expect(back.gifts()).toEqual([]);
    expect(back.shown()[1]).toEqual({ giftId: "gift.espresso", count: 1 });

    playOn([ann, back], () => roundsOver(ann) === 1);
    for (const client of [ann, back]) expect(client.shown()).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("nothing of it outlives the room", async () => {
    const ann = await account("ann");
    await play([ann]);
    ann.give(1, 1);
    await vi.waitFor(() => expect(ann.gifts()).toHaveLength(1));
    ann.say({ type: "LEAVE_ROOM" });
    expect(router["gifts"].size).toBe(0);
  });
});

describe("the game does not notice a gift", () => {
  it("a paid game with gifts in it is the same game: its events, its pot and its prizes", async () => {
    const played = async (giving: boolean) => {
      await storage.close();
      serve();
      const people = [await account("ann"), await account("ben")] as const;
      const [ann, ben] = people;
      await play(people, { entryFee: FEE, numberOfRounds: 2 });
      if (giving) {
        ann.give(1, 1);
        ben.give(2, 0, "gift.clover");
        await vi.waitFor(() => expect(ben.gifts()).toHaveLength(2));
      }
      const { pot, entryFee } = ben.room();
      playOn(people, () => ann.over());
      await payouts.settled();
      return {
        told: people.map((client) => client.events.filter((event) => event.type === "GAME_EVENT" || event.type === "STATE_SNAPSHOT")),
        pot,
        entryFee,
        balances: await balances("ann", "ben"),
        prizes: await Promise.all(["ann", "ben"].map((name) => storage.sumLedgerSince(name, "mp_payout", 0)))
      };
    };
    const quiet = await played(false);
    const loud = await played(true);
    const [ann, ben] = quiet.balances;

    expect(quiet.pot).toBe(2 * FEE);
    expect(ann! + ben!).toBe(2 * START);
    expect(loud).toEqual({ ...quiet, balances: [ann! - 500, ben! - 750] });
  });

  it("a move is not held up by a payment; one that ends after the room does tells the sender alone", async () => {
    const ann = await account("ann");
    await play([ann]);
    let pay = (): void => undefined;
    const open = new Promise<void>((resolve) => (pay = resolve));
    const spend = wallet.spend.bind(wallet);
    vi.spyOn(wallet, "spend").mockImplementation(async (userId, what) => (await open, spend(userId, what)));

    ann.give(1, 1);
    const before = ann.all("GAME_EVENT").length;
    ann.act();
    expect(ann.all("GAME_EVENT").length).toBeGreaterThan(before);
    ann.say({ type: "LEAVE_ROOM" });
    pay();
    await vi.waitFor(() => expect(ann.all("WALLET_UPDATED")).toEqual([{ type: "WALLET_UPDATED", balance: START - 500 }]));
    expect([ann.gifts(), ann.errors()]).toEqual([["0>1 gift.espresso"], []]);
  });

  it("a wallet that cannot be asked is an error to the sender only, and the same request may be sent again at once", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const [ann, ben] = [await account("ann"), await account("ben")];
    await play([ann, ben]);
    vi.spyOn(wallet, "spend").mockRejectedValueOnce(new Error("no database"));
    ann.give(1, 1);
    await vi.waitFor(() => expect(ann.errors()).toEqual(["INTERNAL_ERROR"]));
    ann.give(1, 1);
    await vi.waitFor(() => expect(ben.gifts()).toEqual(["0>1 gift.espresso"]));
    expect(await balances("ann")).toEqual([START - 500]);
    said.mockRestore();
  });
});
