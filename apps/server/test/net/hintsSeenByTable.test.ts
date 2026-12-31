import { SUPPORT_HUMAN_ITEM_ID, type ServerEvent } from "@domino-poker/shared";
import { describe, expect, it, vi } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway } from "../../src/net/WebSocketGateway.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import type { TurnTimerScheduler } from "../../src/timers/TurnTimerScheduler.js";
import type { WalletService } from "../../src/wallet/WalletService.js";
import { publicKeyOf } from "../cup/keys.js";

const ROOM = "room-1";

/** The timers of one server: each fires when the clock is moved past it, in order. */
class Timers {
  now = 0;
  private readonly waiting = new Map<object, { readonly fireAt: number; readonly run: () => void }>();

  create(): TurnTimerScheduler {
    const slot = {};
    return {
      schedule: (fireAt, run) => void this.waiting.set(slot, { fireAt, run }),
      cancel: () => void this.waiting.delete(slot)
    };
  }

  /** Moves the clock to the next timer and fires it. */
  fireNext(): void {
    const next = [...this.waiting].sort(([, a], [, b]) => a.fireAt - b.fireAt)[0];
    if (next === undefined) throw new Error("No timer is waiting.");
    this.waiting.delete(next[0]);
    this.now = Math.max(this.now, next[1].fireAt);
    next[1].run();
  }
}

class Player implements GatewayConnection {
  readonly sent: ServerEvent[] = [];

  constructor(readonly id: string) {}

  send(event: ServerEvent): void {
    this.sent.push(event);
  }

  close(): void {
    /* no-op */
  }

  typed<T extends ServerEvent["type"]>(type: T): Extract<ServerEvent, { type: T }>[] {
    return this.sent.filter((event): event is Extract<ServerEvent, { type: T }> => event.type === type);
  }

  snapshot() {
    const last = this.typed("STATE_SNAPSHOT").at(-1);
    if (last === undefined) throw new Error("No snapshot yet.");
    return last.snapshot;
  }

  /** The hints used at every seat, as this player was last told. */
  hintsSeen(): readonly (number | undefined)[] {
    return this.typed("ROOM_JOINED").at(-1)?.room.seats.map((seat) => seat.hintsUsed) ?? [];
  }

  ownsTurn(phase: string): boolean {
    const snapshot = this.snapshot();
    return (
      snapshot.phase === phase &&
      snapshot.turnId !== undefined &&
      snapshot.players[snapshot.currentPlayerIndex]?.playerId === snapshot.viewerPlayerId
    );
  }
}

/** Two people and two bots at one table; "host" (seat 0) owns The Sage with three hints a round, "guest" sits in seat 1. */
function buildTable({ botPaceMs = 0 } = {}) {
  const timers = new Timers();
  const clock = () => timers.now;
  const displayIds = new DisplayIdRegistry();
  const rooms = new RoomManager({
    clock,
    displayIds,
    createRoomId: () => ROOM,
    createRoomCode: () => "CODE1",
    createSeed: () => "seed-fixed",
    createTurnScheduler: () => timers.create(),
    botPaceMs,
    trickPauseMs: botPaceMs
  });
  const wallet = {
    getBalance: async () => 0,
    listOwnedItems: async (userId: string) => (userId === "host" ? [SUPPORT_HUMAN_ITEM_ID] : [])
  } as unknown as WalletService;
  const router = new CoreMessageRouter({ rooms, chat: new LobbyChat({ clock }), wallet });
  const gateway = new WebSocketGateway({
    clock,
    displayIds,
    router,
    createReconnectToken: () => "token",
    resolveAuth: async (token) => ({ userId: token, publicKey: publicKeyOf(token), username: token, avatar: "avatar-01", title: "student" })
  });
  rooms.setGameUpdateSink((roomId, events) => router.deliverServerGameUpdate(gateway, roomId, events, clock()));

  const send = (player: Player, message: Record<string, unknown>): void => gateway.message(player, JSON.stringify(message));
  const connect = async (id: string, clientId: string, reconnectToken?: string): Promise<Player> => {
    const player = new Player(id);
    gateway.open(player);
    send(player, { type: "HELLO", protocolVersion: "1", clientBuild: "t", clientId, authToken: clientId, ...(reconnectToken ? { reconnectToken } : {}) });
    await vi.waitFor(() => expect(player.typed("WELCOME")).toHaveLength(1));
    return player;
  };

  let requests = 0;
  const request = (player: Player, message: Record<string, unknown>): void => {
    timers.now += 5_000 * Number(message.type === "REQUEST_HINT"); // past the hints' rate limit
    send(player, { requestId: `r${(requests += 1)}`, roomId: ROOM, turnId: player.snapshot().turnId, ...message });
  };
  /** Whoever of the two has the turn plays it by hand; with neither, the next timer fires. */
  const playOn = (players: readonly Player[]): void => {
    const bidder = players.find((player) => player.ownsTurn("bidding"));
    if (bidder !== undefined) return request(bidder, { type: "SUBMIT_BID", bid: 1 });
    const mover = players.find((player) => player.ownsTurn("playing"));
    if (mover === undefined) return timers.fireNext();
    const { turnId, hand } = mover.snapshot();
    for (const tile of hand) {
      for (const move of [{ tile }, { tile, declaredNumber: tile.side1 }]) {
        request(mover, { type: "SUBMIT_MOVE", move, turnId });
        if (mover.snapshot().turnId !== turnId) return;
      }
    }
    throw new Error("No move was accepted.");
  };

  const start = async (): Promise<{ readonly host: Player; readonly guest: Player }> => {
    const host = await connect("c1", "host");
    send(host, { type: "CREATE_ROOM", numberOfRounds: 3 });
    const guest = await connect("c2", "guest");
    send(guest, { type: "JOIN_ROOM", roomId: ROOM, seatIndex: 1 });
    send(host, { type: "FILL_SEATS_WITH_BOTS" });
    send(host, { type: "START_GAME" });
    if (botPaceMs > 0) timers.fireNext();
    for (let step = 0; !host.ownsTurn("playing"); step += 1) {
      if (step > 200) throw new Error("The host never got a turn to play.");
      playOn([host, guest]);
    }
    return { host, guest };
  };
  const askHint = async (host: Player, requestId: string): Promise<void> => {
    const answers = () => host.typed("HINT_GRANTED").length + host.typed("HINT_DENIED").length;
    const before = answers();
    request(host, { type: "REQUEST_HINT", requestId });
    await vi.waitFor(() => expect(answers()).toBe(before + 1));
  };
  return { gateway, rooms, timers, send, connect, playOn, start, askHint };
}

function untilRound(round: number, player: Player, step: () => void): void {
  for (let steps = 0; player.snapshot().currentRound < round; steps += 1) {
    if (steps > 2_000) throw new Error(`Round ${round} never came.`);
    step();
  }
}

describe("the hints a player used this round, as the whole table sees them", () => {
  it("tells everyone at the table how many, at the seat that used them, and nothing about the tile", async () => {
    const table = buildTable();
    const { host, guest } = await table.start();
    expect(guest.hintsSeen()).toEqual([undefined, undefined, undefined, undefined]);

    await table.askHint(host, "h1");
    expect(guest.hintsSeen()).toEqual([1, undefined, undefined, undefined]);
    await table.askHint(host, "h2");
    expect(guest.hintsSeen()).toEqual([2, undefined, undefined, undefined]);
    expect(host.hintsSeen()).toEqual(guest.hintsSeen());
    expect(guest.typed("HINT_GRANTED")).toEqual([]);
  });

  it("sends nothing to the table for a hint asked again or refused", async () => {
    const table = buildTable();
    const { host, guest } = await table.start();
    await table.askHint(host, "same");
    const views = guest.typed("ROOM_JOINED").length;

    await table.askHint(host, "same");
    expect(guest.typed("ROOM_JOINED")).toHaveLength(views);

    await table.askHint(host, "h2");
    await table.askHint(host, "h3");
    await table.askHint(host, "one-too-many");
    expect(host.typed("HINT_DENIED")).toHaveLength(1);
    expect(guest.typed("ROOM_JOINED")).toHaveLength(views + 2);
    expect(guest.hintsSeen()[0]).toBe(3);
  });

  it("is right for a player who comes back in the middle of the round", async () => {
    const table = buildTable();
    const { host, guest } = await table.start();
    table.gateway.close(guest);
    await table.askHint(host, "h1");

    const back = await table.connect("c3", "guest", "token");
    expect(back.hintsSeen()).toEqual([1, undefined, undefined, undefined]);
  });

  it("counts one that was asked again on the next line, under its name, once", async () => {
    const table = buildTable();
    const { host } = await table.start();
    await table.askHint(host, "h1");
    table.gateway.close(host);

    const back = await table.connect("c3", "host", "token");
    await vi.waitFor(() => expect(back.ownsTurn("playing")).toBe(true));
    await table.askHint(back, "h1");
    expect(back.typed("HINT_GRANTED")).toMatchObject([{ requestId: "h1", hintsRemaining: 2 }]);
    expect(back.hintsSeen()).toEqual([1, undefined, undefined, undefined]);
  });

  it("is not in the lobby's list of rooms", async () => {
    const table = buildTable();
    const { host } = await table.start();
    await table.askHint(host, "h1");
    expect(JSON.stringify(table.rooms.listRooms())).not.toContain("hintsUsed");
  });

  it.each([
    ["the players make their moves", 0, true],
    ["the clock runs out for them", 0, false],
    ["the bots play one by one", 800, false]
  ])("is gone for everyone when the next round starts, when %s", async (_how, botPaceMs, byHand) => {
    const table = buildTable({ botPaceMs });
    const { host, guest } = await table.start();
    const step = byHand ? () => table.playOn([host, guest]) : () => table.timers.fireNext();
    await table.askHint(host, "h1");
    const views = guest.typed("ROOM_JOINED").length;

    untilRound(2, guest, step);
    expect(guest.hintsSeen()).toEqual([undefined, undefined, undefined, undefined]);
    expect(host.hintsSeen()).toEqual(guest.hintsSeen());
    expect(guest.typed("ROOM_JOINED")).toHaveLength(views + 1);

    // Nobody used one in the second round, so the third has nothing to take back.
    untilRound(3, guest, step);
    expect(guest.typed("ROOM_JOINED")).toHaveLength(views + 1);
  });
});
