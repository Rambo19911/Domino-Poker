import { moveText, solve } from "@domino-poker/core/pyramid";
import { FREE_REACTIONS, readPyramidDeal, type PublicKey, type RoomView, type ServerEvent } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import { LeaderboardService } from "../../src/leaderboard/LeaderboardService.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway } from "../../src/net/WebSocketGateway.js";
import { PyramidService } from "../../src/pyramid/PyramidService.js";
import { GiftTill } from "../../src/reactions/GiftTill.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { expectNoAccountIds, framesTo } from "../noAccountIds.js";

/**
 * Domino Poker's rooms, table, chat and leaderboard, and the Daily Pyramid, with real accounts: nobody is
 * sent an account's id, and whoever has an account is told by their public key.
 */

const NOW = 1_000_000;

class Client implements GatewayConnection {
  readonly frames: string[] = [];

  constructor(
    readonly id: string,
    private readonly gateway: WebSocketGateway
  ) {}

  send(event: ServerEvent): void {
    this.frames.push(JSON.stringify(event));
  }

  close(): void {}

  say(message: Record<string, unknown>): void {
    this.gateway.message(this, JSON.stringify(message));
  }

  events(): ServerEvent[] {
    return this.frames.map((frame) => JSON.parse(frame) as ServerEvent);
  }

  room(): RoomView | undefined {
    return this.events()
      .flatMap((event) => (event.type === "ROOM_CREATED" || event.type === "ROOM_JOINED" || event.type === "ROOM_VIEW" ? [event.room] : []))
      .at(-1);
  }

  /** Makes the open turn if it is this client's: bids nothing, or plays the first tile the server takes. */
  act(roomId: string): void {
    const last = this.events().filter((event) => event.type === "STATE_SNAPSHOT").at(-1);
    if (last?.type !== "STATE_SNAPSHOT") return;
    const { snapshot } = last;
    const { turnId } = snapshot;
    if (turnId === undefined || snapshot.players[snapshot.currentPlayerIndex]?.playerId !== snapshot.viewerPlayerId) return;
    const request = (): { requestId: string; roomId: string; turnId: string } => ({ requestId: `${this.id}-${this.frames.length}-${Math.random()}`, roomId, turnId });
    if (snapshot.phase === "bidding") return this.say({ type: "SUBMIT_BID", ...request(), bid: 0 });
    for (const tile of snapshot.hand) {
      for (const declared of [undefined, tile.side1, tile.side2]) {
        const from = this.frames.length;
        this.say({ type: "SUBMIT_MOVE", ...request(), move: { tile, ...(declared !== undefined ? { declaredNumber: declared } : {}) } });
        if (!this.events().slice(from).some((event) => event.type === "ERROR")) return;
      }
    }
  }
}

describe("no account id in Domino Poker", () => {
  let storage: SqliteStorage;
  let auth: AuthService;
  let gateway: WebSocketGateway;
  let leaderboard: LeaderboardService;

  beforeEach(() => {
    const clock = (): number => NOW;
    storage = new SqliteStorage({ filename: ":memory:" });
    auth = new AuthService({ store: storage, clock });
    leaderboard = new LeaderboardService({ store: storage, clock, size: 2, minGames: 1, refreshMs: 0 });
    const displayIds = new DisplayIdRegistry();
    const rooms = new RoomManager({ clock, displayIds, createSeed: () => "seed" });
    gateway = new WebSocketGateway({ clock, displayIds, router: new CoreMessageRouter({ rooms, chat: new LobbyChat({ clock }), gifts: new GiftTill(new WalletService({ coins: storage, clock })) }), resolveAuth: (token) => auth.resolvePublic(token) });
    rooms.setSeatProfileResolver((clientId) => gateway.getSeatProfile(clientId));
    rooms.setUserIdResolver((clientId) => gateway.getUserId(clientId));
  });

  afterEach(async () => {
    await storage.close();
  });

  /** An account with an uploaded picture: the address of one is made of what the account is known by. */
  async function account(username: string, wins: number): Promise<{ readonly id: string; readonly key: PublicKey; readonly token: string }> {
    const made = await auth.register({ username, password: "secret123", email: `${username}@x.co` });
    if (!made.ok) throw new Error(`cannot register ${username}`);
    const { id, publicKey } = made.user;
    await storage.setUserAvatar({ userId: id, contentType: "image/webp", bytes: new Uint8Array([1]), updatedAt: 5 });
    await storage.adminSetUserStats(id, { gamesPlayed: 10, wins, losses: 10 - wins }, NOW);
    return { id, key: publicKey, token: made.token };
  }

  async function connect(name: string, authToken?: string): Promise<Client> {
    const client = new Client(name, gateway);
    gateway.open(client);
    client.say({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: `device-${name}`, ...(authToken !== undefined ? { authToken } : {}) });
    for (let turns = 0; turns < 200 && !client.events().some((event) => event.type === "WELCOME"); turns += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    return client;
  }

  it("a room and a whole game: nobody at it or in the lobby is sent an id, each account's seat has its key, a guest's and a bot's have none", async () => {
    const [ann, ben, eve] = [await account("Ann", 9), await account("Ben", 5), await account("Eve", 1)];
    const host = await connect("ann", ann.token);
    const friend = await connect("ben", ben.token);
    const guest = await connect("guest");
    const lobby = [await connect("eve", eve.token), await connect("stranger")];
    host.say({ type: "CREATE_ROOM", visibility: "public", numberOfRounds: 1 });
    const roomId = host.room()!.id;
    friend.say({ type: "JOIN_ROOM", roomId, seatIndex: 1 });
    guest.say({ type: "JOIN_ROOM", roomId, seatIndex: 2 });
    for (const looker of lobby) looker.say({ type: "VIEW_ROOM", roomId });
    host.say({ type: "SEND_CHAT", requestId: "c1", text: "good luck" });
    lobby[0]!.say({ type: "SEND_CHAT", requestId: "c2", text: "have fun" });
    host.say({ type: "FILL_SEATS_WITH_BOTS" });

    const keys = [ann.key, ben.key, undefined, undefined];
    for (const client of [host, friend, guest]) {
      expect(client.room()!.seats.map((seat) => seat.publicKey)).toEqual(keys);
    }
    expect(lobby.map((looker) => looker.room()!.seats[0]!.publicKey)).toEqual([ann.key, ann.key]);

    host.say({ type: "START_GAME" });
    for (const [index, client] of [host, friend, guest].entries()) client.say({ type: "SEND_REACTION", reactionId: FREE_REACTIONS[index] });
    host.say({ type: "SEND_REACTION", reactionId: "sticker.sleepy" });
    expect(guest.events().filter((event) => event.type === "REACTION_RECEIVED")).toHaveLength(3);
    expect(host.events().at(-1)).toMatchObject({ type: "ERROR", code: "reaction_rate_limited" });
    await storage.applyLedger({ id: "for-gifts", userId: ann.id, delta: 5_000, reason: "admin_adjust", ref: "for-gifts", now: NOW });
    const uuid = "6f1c1f0e-3f0a-4c55-9d3b-2b1f5c7f8a90";
    host.say({ type: "SEND_GIFT", toSeat: 1, giftId: "gift.rose", uuid });
    friend.say({ type: "SEND_GIFT", toSeat: 0, giftId: "gift.rose", uuid });
    await vi.waitFor(() => expect(friend.events().at(-1)).toMatchObject({ type: "ERROR", code: "insufficient_coins" }));
    expect(guest.room()!.seats[1]).toMatchObject({ publicKey: ben.key, gift: { giftId: "gift.rose", count: 1 } });
    const over = (): boolean => host.events().some((event) => event.type === "STATE_SNAPSHOT" && event.snapshot.phase === "gameEnd");
    for (let turn = 0; turn < 200 && !over(); turn += 1) {
      for (const client of [host, friend, guest]) client.act(roomId);
    }

    expect(over()).toBe(true);
    expectNoAccountIds(
      [host, friend, guest, ...lobby].flatMap((client) => framesTo(client.id, client.frames)),
      [ann.id, ben.id, eve.id]
    );
  });

  it("the room list says whose room it is and the chat who wrote each line, by key; one without an account has none", async () => {
    const ann = await account("Ann", 9);
    const host = await connect("ann", ann.token);
    const guest = await connect("guest");
    guest.say({ type: "SEND_CHAT", requestId: "c1", text: "hello" });
    host.say({ type: "SEND_CHAT", requestId: "c2", text: "good luck" });
    guest.say({ type: "CREATE_ROOM", visibility: "public", numberOfRounds: 1 });
    host.say({ type: "CREATE_ROOM", visibility: "public", numberOfRounds: 1 });
    const late = await connect("late");
    const lines = [
      ["hello", undefined],
      ["good luck", ann.key]
    ];

    const [history] = late.events().flatMap((event) => (event.type === "CHAT_HISTORY" ? [event.messages] : []));
    expect(history!.map((line) => [line.text, line.publicKey])).toEqual(lines);
    expect(guest.events().flatMap((event) => (event.type === "CHAT_MESSAGE" ? [[event.text, event.publicKey]] : []))).toEqual(lines);
    const rooms = late.events().flatMap((event) => (event.type === "LOBBY_STATE" ? [event.rooms] : [])).at(-1)!;
    expect(rooms.map((room) => room.hostPublicKey)).toEqual([undefined, ann.key]);
    expectNoAccountIds([host, guest, late].flatMap((client) => framesTo(client.id, client.frames)), [ann.id]);
  });

  it("the leaderboard: each row has the account's key, one below the rows shown too, and nobody is sent an id", async () => {
    const [ann, ben, eve] = [await account("Ann", 9), await account("Ben", 5), await account("Eve", 1)];

    const forNobody = await leaderboard.getResponse(null, 100);
    const forEve = await leaderboard.getResponse(eve.id, 100);

    expect(forNobody.entries.map((entry) => entry.publicKey)).toEqual([ann.key, ben.key]);
    expect(forEve.me).toMatchObject({ status: "ranked", entry: { rank: 3, publicKey: eve.key } });
    expectNoAccountIds(
      [forNobody, forEve].map((body) => ({ what: "/auth/leaderboard", text: JSON.stringify(body) })),
      [ann.id, ben.id, eve.id]
    );
  });

  it("the Daily Pyramid: no answer names an account's id, the day's seed or the moves of a result", async () => {
    const [ann, ben, eve] = [await account("Ann", 9), await account("Ben", 5), await account("Eve", 1)];
    const pyramid = new PyramidService({ store: storage, clock: () => NOW });
    const sent: unknown[] = [await pyramid.day(ann.id), await pyramid.open()];
    let moves: string[] = [];
    for (const { id } of [ann, ben, eve]) {
      const opened = await pyramid.open(id);
      moves = solve(readPyramidDeal(opened.deal!), 2)!.line.map(moveText);
      sent.push(opened, await pyramid.day(id));
      if (id !== eve.id) sent.push(await pyramid.finish(id, { day: opened.day, moves, undos: 0 }), await pyramid.day(id));
    }
    const last = await pyramid.day();
    sent.push(last, await pyramid.day(eve.id));

    expect(last.top.map((row) => row.publicKey).sort()).toEqual([ann.key, ben.key].sort());
    const { seed } = (await storage.findPyramidDay(last.day))!;
    expectNoAccountIds(
      sent.map((body, index) => ({ what: `pyramid answer ${index}`, text: JSON.stringify(body) })),
      [ann.id, ben.id, eve.id, seed, moves.join(" "), JSON.stringify(moves)]
    );
  });
});
