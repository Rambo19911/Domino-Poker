import type { AddressInfo } from "node:net";

import { botLoadout, type PublicLoadout, type RoomView, type ServerEvent, type StoreItem } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";

import { AuthService } from "../../src/auth/AuthService.js";
import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { createStoreHandler } from "../../src/http/storeRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway } from "../../src/net/WebSocketGateway.js";
import { attachWebSocketGateway } from "../../src/net/wsTransport.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { StoreService } from "../../src/store/StoreService.js";
import { PURCHASE_REASON, WalletService } from "../../src/wallet/WalletService.js";

const STEEL = "frame.brushed-steel";
const GOLD = "frame.gold-casino";
const BUBBLES = "theme.bubbles";
/** On sale only here: the engravings are not in the store yet. */
const ENGRAVING: StoreItem = { id: "vault.0-0.1", kind: "vault_tier", name: "Silver 0-0", price: 100 };

/** A player's browser: one real socket and everything it was sent. */
class Client {
  readonly events: ServerEvent[] = [];
  closed = false;

  constructor(
    private readonly socket: WebSocket,
    readonly clientId: string
  ) {
    socket.on("message", (data) => this.events.push(JSON.parse(data.toString()) as ServerEvent));
    socket.on("close", () => (this.closed = true));
  }

  send(message: Record<string, unknown>): void {
    this.socket.send(JSON.stringify(message));
  }

  close(): void {
    this.socket.close();
  }

  /** Every room view received, oldest first. */
  rooms(): readonly RoomView[] {
    return this.events.flatMap((event) =>
      event.type === "ROOM_CREATED" || event.type === "ROOM_JOINED" || event.type === "ROOM_VIEW" ? [event.room] : []
    );
  }

  room(): RoomView | undefined {
    return this.rooms().at(-1);
  }

  /** What the player in the seat wears, as this client was last told. */
  look(seat: number): PublicLoadout | undefined {
    return this.room()?.seats[seat]?.loadout;
  }

  filledSeats(): number | undefined {
    return this.room()?.seatsFilled;
  }
}

describe("what players wear, at a multiplayer table", () => {
  let storage: SqliteStorage;
  let auth: AuthService;
  let wallet: WalletService;
  let server: ReturnType<typeof createHealthHttpServer>;
  let port: number;
  let clients: Client[];
  /** Runs before a read of the stored choice answers with what it has already found. */
  let beforeAnswer: () => Promise<void>;

  beforeEach(async () => {
    const clock = () => Date.now();
    clients = [];
    beforeAnswer = async () => undefined;
    storage = new SqliteStorage({ filename: ":memory:" });
    auth = new AuthService({ store: storage, clock });
    wallet = new WalletService({ coins: storage, clock });
    const loadouts = new LoadoutService({
      store: {
        getLoadout: async (userId) => {
          const found = await storage.getLoadout(userId);
          await beforeAnswer();
          return found;
        },
        putLoadout: (userId, loadout, now) => storage.putLoadout(userId, loadout, now)
      },
      wallet,
      clock,
      onChange: (userId) => void gateway.refreshLoadout(userId)
    });
    const store = new StoreService(wallet, { catalog: [ENGRAVING], onPurchase: (userId) => loadouts.forget(userId) });

    const displayIds = new DisplayIdRegistry();
    const rooms = new RoomManager({ clock, displayIds });
    const gateway: WebSocketGateway = new WebSocketGateway({
      clock,
      displayIds,
      router: new CoreMessageRouter({ rooms, chat: new LobbyChat({ clock }) }),
      resolveAuth: (token) => auth.resolvePublic(token),
      resolveLoadout: (userId) => loadouts.resolvePublicLoadout(userId)
    });
    rooms.setSeatProfileResolver((clientId) => gateway.getSeatProfile(clientId));

    server = createHealthHttpServer({
      apiHandlers: [createStoreHandler({ auth, store, loadouts, webOrigins: [], clock, dev: true })]
    });
    attachWebSocketGateway(server, gateway);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    for (const client of clients) client.close();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await storage.close();
    vi.restoreAllMocks();
  });

  /** An account that owns both frames and a theme. */
  async function account(username: string): Promise<{ id: string; token: string }> {
    const result = await auth.register({ username, password: "secret123", email: `${username}@x.co` });
    if (!result.ok) throw new Error(`cannot register ${username}`);
    const id = result.user.id;
    await wallet.adminAdjust(id, `topup-${id}`, 10_000_000);
    for (const [item, kind] of [[STEEL, "avatar_frame"], [GOLD, "avatar_frame"], [BUBBLES, "theme"]] as const) {
      await wallet.purchaseItem(id, item, 1, PURCHASE_REASON[kind]);
    }
    return { id, token: result.token };
  }

  /** Opens a socket and shakes hands; without a token it is a guest. */
  async function connect(clientId: string, authToken?: string): Promise<Client> {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const client = new Client(socket, clientId);
    clients.push(client);
    await new Promise<void>((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    client.send({ type: "HELLO", protocolVersion: "1", clientBuild: "test", clientId, ...(authToken ? { authToken } : {}) });
    await vi.waitFor(() => expect(client.events.map((event) => event.type)).toContain("WELCOME"));
    return client;
  }

  /** `host` opens a room and `guest` sits down next to them. */
  async function sitTogether(host: Client, guest: Client): Promise<void> {
    host.send({ type: "CREATE_ROOM", visibility: "public" });
    await vi.waitFor(() => expect(host.room()).toBeDefined());
    guest.send({ type: "JOIN_ROOM", roomId: host.room()?.id, seatIndex: 1 });
    await vi.waitFor(() => expect(guest.filledSeats()).toBe(2));
  }

  async function wear(token: string, loadout: Record<string, string>): Promise<void> {
    const response = await call("PUT", "/store/loadout", token, { loadout });
    expect(response.status).toBe(200);
  }

  function call(method: string, path: string, token: string, body: unknown): Promise<Response> {
    return fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(body)
    });
  }

  it("shows the others a new frame at once, and the player who changed it stays connected", async () => {
    const alice = await account("Alice");
    await wear(alice.token, { frame: STEEL });
    const a = await connect("client-a", alice.token);
    const b = await connect("client-b", (await account("Bob")).token);
    await sitTogether(a, b);
    await vi.waitFor(() => expect(b.look(0)).toEqual({ frame: STEEL }));

    await wear(alice.token, { frame: GOLD, theme: BUBBLES });

    await vi.waitFor(() => expect(b.look(0)).toEqual({ frame: GOLD }));
    expect(a.look(0)).toEqual({ frame: GOLD });
    expect(a.closed).toBe(false);
  });

  it("gives a guest no look and a bot one of its own, and keeps looks out of the list of rooms", async () => {
    const alice = await account("Alice");
    await wear(alice.token, { frame: STEEL });
    const a = await connect("client-a", alice.token);
    const guest = await connect("client-guest");
    await sitTogether(a, guest);
    a.send({ type: "FILL_SEATS_WITH_BOTS" });
    await vi.waitFor(() => expect(a.filledSeats()).toBe(4));
    await vi.waitFor(() => expect(a.look(0)).toEqual({ frame: STEEL }));

    const [, guestSeat, ...bots] = a.room()?.seats ?? [];
    expect(guestSeat?.kind).toBe("human");
    expect(guestSeat).not.toHaveProperty("loadout");
    expect(bots.map((seat) => seat.kind)).toEqual(["bot", "bot"]);
    const roomId = a.room()!.id;
    expect(bots.map((bot) => bot.loadout)).toEqual([botLoadout(roomId, 2, "middle"), botLoadout(roomId, 3, "middle")]);

    guest.send({ type: "LIST_ROOMS" });
    await vi.waitFor(() => expect(guest.events.map((event) => event.type)).toContain("ROOM_LIST"));
    const lists = guest.events.filter((event) => event.type === "ROOM_LIST" || event.type === "LOBBY_STATE");
    expect(lists.some((event) => event.rooms.length === 1)).toBe(true);
    expect(JSON.stringify(lists)).not.toContain(STEEL);
  });

  it("keeps the look of a player whose connection is gone, and still follows their changes", async () => {
    const alice = await account("Alice");
    await wear(alice.token, { frame: STEEL });
    const a = await connect("client-a", alice.token);
    const b = await connect("client-b");
    await sitTogether(a, b);
    await vi.waitFor(() => expect(b.look(0)).toEqual({ frame: STEEL }));
    a.close();
    await vi.waitFor(() => expect(b.events.at(-1)).toMatchObject({ type: "LOBBY_STATE", onlineCount: 1 }));

    const c = await connect("client-c");
    c.send({ type: "JOIN_ROOM", roomId: b.room()?.id, seatIndex: 2 });
    await vi.waitFor(() => expect(c.look(0)).toEqual({ frame: STEEL }));

    await wear(alice.token, { frame: GOLD });
    await vi.waitFor(() => expect(b.look(0)).toEqual({ frame: GOLD }));
  });

  it("does not let a look read at sign-in replace a newer one", async () => {
    const alice = await account("Alice");
    // Written past the service, which would remember it: the sign-in has to read it.
    await storage.putLoadout(alice.id, { frame: STEEL }, 1);
    let answer: () => void = () => undefined;
    beforeAnswer = () => new Promise<void>((resolve) => (answer = resolve));
    // Signing in does not wait for the look: this read has found STEEL and has not answered.
    const a = await connect("client-a", alice.token);
    const b = await connect("client-b");
    await sitTogether(a, b);
    const answerSignIn = answer;
    beforeAnswer = async () => undefined;

    await wear(alice.token, { frame: GOLD });
    await vi.waitFor(() => expect(b.look(0)).toEqual({ frame: GOLD }));
    answerSignIn();

    const c = await connect("client-c");
    c.send({ type: "JOIN_ROOM", roomId: b.room()?.id, seatIndex: 2 });
    await vi.waitFor(() => expect(b.filledSeats()).toBe(3));
    expect(b.look(0)).toEqual({ frame: GOLD });
    const seen = b.rooms().map((room) => room.seats[0]?.loadout?.frame);
    expect(seen).not.toContain(STEEL);
  });

  it("signs a player in without a look when it cannot be read", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    beforeAnswer = () => Promise.reject(new Error("database is away"));
    const a = await connect("client-a", (await account("Alice")).token);
    const b = await connect("client-b");
    await sitTogether(a, b);

    expect(b.room()?.seats[0]).toMatchObject({ displayId: "Alice" });
    expect(b.room()?.seats[0]).not.toHaveProperty("loadout");
    expect(logged).toHaveBeenCalled();
  });

  it("shows a bought engraving, and sends nothing when the others would see no change", async () => {
    const alice = await account("Alice");
    const a = await connect("client-a", alice.token);
    const b = await connect("client-b");
    await sitTogether(a, b);

    // Only the player sees a theme.
    const before = b.rooms().length;
    await wear(alice.token, { theme: BUBBLES });
    expect((await call("POST", "/store/buy", alice.token, { itemId: ENGRAVING.id })).status).toBe(200);

    await vi.waitFor(() => expect(b.look(0)).toEqual({ vault: expect.stringMatching(/^[01]{28}$/) }));
    expect(b.rooms().length).toBe(before + 1);
  });
});
