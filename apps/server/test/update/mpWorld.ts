import type { ClientMessage, ServerEvent } from "@domino-poker/shared";
import { expect, vi } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import { CoreMessageRouter, type CoreMessageRouterOptions } from "../../src/net/messageRouter.js";
import { WebSocketGateway, type WebSocketGatewayOptions } from "../../src/net/WebSocketGateway.js";
import { RoomManager, type RoomManagerOptions } from "../../src/rooms/RoomManager.js";
import type { DurableSessionStore } from "../../src/sessions/DurableSessionStore.js";
import { FakeClock } from "../cup/fakeClock.js";
import { publicKeyOf } from "../cup/keys.js";

/** Multiplayer rooms behind the real gateway, as `index.ts` puts them together. A test is a client. */
export class MpClient implements GatewayConnection {
  readonly sent: ServerEvent[] = [];
  closedWith: number | undefined;

  constructor(
    readonly id: string,
    private readonly gateway: WebSocketGateway,
    readonly address?: string
  ) {}

  send(event: ServerEvent): void {
    this.sent.push(event);
  }

  close(code?: number): void {
    this.closedWith = code;
  }

  say(message: ClientMessage): void {
    this.gateway.message(this, JSON.stringify(message));
  }

  all<T extends ServerEvent["type"]>(type: T): Extract<ServerEvent, { type: T }>[] {
    return this.sent.filter((event): event is Extract<ServerEvent, { type: T }> => event.type === type);
  }

  last<T extends ServerEvent["type"]>(type: T): Extract<ServerEvent, { type: T }> | undefined {
    return this.all(type).at(-1);
  }

  /** Sends, and waits for an answer of `type`. */
  async ask<T extends ServerEvent["type"]>(message: ClientMessage, type: T): Promise<Extract<ServerEvent, { type: T }>> {
    const before = this.all(type).length;
    this.say(message);
    await vi.waitFor(() => expect(this.all(type).length).toBeGreaterThan(before), { interval: 1 });
    return this.last(type)!;
  }
}

export interface MpWorldOptions {
  readonly rooms?: Partial<RoomManagerOptions>;
  readonly router?: Partial<CoreMessageRouterOptions>;
  /** The table of sessions that the servers of one database share. Without it they are in memory, as with SQLite. */
  readonly sessions?: DurableSessionStore | undefined;
  readonly gateway?: Partial<WebSocketGatewayOptions>;
}

export class MpWorld {
  readonly timer = new FakeClock(1_000);
  readonly displayIds = new DisplayIdRegistry();
  readonly rooms: RoomManager;
  readonly router: CoreMessageRouter;
  readonly gateway: WebSocketGateway;

  constructor(options: MpWorldOptions = {}) {
    const clock = this.timer.now;
    const { displayIds } = this;
    this.rooms = new RoomManager({ clock, displayIds, createTurnScheduler: this.timer.createScheduler, abandonGraceMs: 60_000, ...options.rooms });
    this.router = new CoreMessageRouter({ rooms: this.rooms, chat: new LobbyChat({ clock }), ...options.router });
    this.gateway = new WebSocketGateway({
      clock,
      displayIds,
      router: this.router,
      ...(options.sessions ? { durableSessionStore: options.sessions } : {}),
      resolveAuth: async (token) => ({ userId: token, publicKey: publicKeyOf(token), username: token, avatar: "avatar-01", title: "student" }),
      ...options.gateway
    });
    this.rooms.setUserIdResolver((clientId) => this.gateway.getUserId(clientId));
    this.rooms.setSeatProfileResolver((clientId) => this.gateway.getSeatProfile(clientId));
    this.rooms.setMemberDepartedHandler((clientId) => void this.gateway.releaseSession(clientId));
    this.rooms.setGameUpdateSink((roomId, events) => this.router.deliverServerGameUpdate(this.gateway, roomId, events, clock()));
  }

  /** `name` is the client and, unless it is a guest, the account. `reconnectToken`: that of the page's last WELCOME, when it comes again. */
  async connect(name: string, guest = false, reconnectToken?: string): Promise<MpClient> {
    const client = new MpClient(`conn-${name}${reconnectToken ?? ""}`, this.gateway);
    this.gateway.open(client);
    await client.ask({ type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId: name, reconnectToken, ...(guest ? {} : { authToken: name }) }, "WELCOME");
    return client;
  }

  /** The page of `name` over a new connection, after `before` was lost. */
  comesBack(name: string, before: MpClient): Promise<MpClient> {
    return this.connect(name, false, before.last("WELCOME")!.reconnectToken);
  }

  /** `people` in one room, the first its host, every other seat a bot's. */
  async room(people: readonly MpClient[], entryFee = 0): Promise<string> {
    const [host, ...others] = people;
    const { room } = await host!.ask({ type: "CREATE_ROOM", entryFee }, "ROOM_CREATED");
    for (const [at, person] of others.entries()) {
      await person.ask({ type: "JOIN_ROOM", roomId: room.id, seatIndex: at + 1 }, "ROOM_JOINED");
    }
    await host!.ask({ type: "FILL_SEATS_WITH_BOTS" }, "ROOM_JOINED");
    return room.id;
  }

  async match(people: readonly MpClient[], entryFee = 0): Promise<string> {
    const roomId = await this.room(people, entryFee);
    await people[0]!.ask({ type: "START_GAME" }, "STATE_SNAPSHOT");
    return roomId;
  }
}
