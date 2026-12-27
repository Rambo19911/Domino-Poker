import type { ServerEvent } from "@domino-poker/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import type { GatewayHub } from "../../src/net/GatewayHub.js";
import { CoreMessageRouter, type PostHandshakeMessage, type RouteContext } from "../../src/net/messageRouter.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import type { MatchStartedRecord } from "../../src/storage/StoragePort.js";
import { flush } from "../lightning/wholeGames.js";

/** Who owns Lightning is read as a game starts. Reading takes time, and meanwhile people sit down and leave. */

const ROOM = "room-1";
const NOW = 1_000;
const HUB: GatewayHub = { broadcast: () => undefined, sendToPlayer: () => undefined, onlineCount: () => 1, isOnline: () => true };

/** Rooms in which everybody owns Lightning, and where the test answers each question about it. */
class Rooms {
  readonly asked: (readonly string[])[] = [];
  readonly started: MatchStartedRecord[] = [];
  /** What the next one who needs the room's lease waits for. */
  lease: Promise<void> = Promise.resolve();
  readonly rooms = new RoomManager({ clock: () => NOW, createRoomId: () => ROOM, onMatchStarted: (match) => this.started.push(match) });
  private readonly told = new Map<string, ServerEvent[]>();
  private readonly answers: (() => void)[] = [];
  private readonly router = new CoreMessageRouter({
    rooms: this.rooms,
    chat: new LobbyChat({ clock: () => NOW }),
    roomOwnership: { ensureOwner: () => this.lease, release: () => undefined },
    lightningOwners: (names) => {
      this.asked.push(names);
      return new Promise((resolve) => this.answers.push(() => resolve(new Set(names))));
    }
  });

  constructor() {
    this.rooms.setUserIdResolver((name) => name);
  }

  async say(name: string, message: PostHandshakeMessage): Promise<void> {
    const identity = { connectionId: name, sessionId: name, playerId: name, userId: name, displayId: name, reconnectToken: name };
    const context: RouteContext = { identity, hub: HUB, serverNow: NOW, conn: { id: name, send: (event) => this.toldTo(name).push(event), close: () => undefined } };
    void this.router.route(context, message);
    await flush();
  }

  sit = (name: string, seatIndex: number): Promise<void> => this.say(name, { type: "JOIN_ROOM", roomId: ROOM, seatIndex });

  /** Answers the question that waits. */
  async answer(): Promise<void> {
    this.answers.shift()!();
    await flush();
  }

  refusals = (name: string): string[] => this.toldTo(name).flatMap((event) => (event.type === "ERROR" ? [event.code] : []));

  private toldTo(name: string): ServerEvent[] {
    const events = this.told.get(name) ?? [];
    this.told.set(name, events);
    return events;
  }
}

describe("the start of a game asks who owns Lightning", () => {
  let table: Rooms;

  beforeEach(async () => {
    table = new Rooms();
    await table.say("host", { type: "CREATE_ROOM", fillWithBots: true });
  });

  it("once about everybody, when nobody comes or goes", async () => {
    await table.sit("ann", 2);
    await table.say("host", { type: "START_GAME" });
    expect(table.asked).toEqual([["host", "ann"]]);
    expect(table.started).toEqual([]);

    await table.answer();

    expect(table.asked).toHaveLength(1);
    expect(table.started.map((match) => match.lightningSeats)).toEqual([[0, 2]]);
  });

  it("again about whoever took a bot's seat meanwhile, until everybody at the table has been asked about", async () => {
    await table.say("host", { type: "START_GAME" });
    await table.sit("ann", 2);
    await table.answer();
    expect(table.asked).toEqual([["host"], ["ann"]]);
    await table.sit("ben", 1);
    await table.answer();
    expect(table.asked).toEqual([["host"], ["ann"], ["ben"]]);
    expect(table.started).toEqual([]);

    await table.answer();

    expect(table.started.map((match) => match.lightningSeats)).toEqual([[0, 1, 2]]);
  });

  it("also about who sat down while the server made sure of the room", async () => {
    await table.say("host", { type: "START_GAME" });
    let sure = (): void => undefined;
    table.lease = new Promise((resolve) => {
      sure = resolve;
    });
    await table.answer();
    table.lease = Promise.resolve();
    await table.sit("ann", 2);
    sure();
    await flush();
    expect(table.asked).toEqual([["host"], ["ann"]]);

    await table.answer();

    expect(table.started.map((match) => match.lightningSeats)).toEqual([[0, 2]]);
  });

  it("and who left meanwhile leaves nothing behind: neither a question nor their Lightning", async () => {
    await table.sit("ann", 2);
    await table.say("host", { type: "START_GAME" });
    await table.say("ann", { type: "LEAVE_ROOM" });
    await table.say("host", { type: "FILL_SEATS_WITH_BOTS" });
    await table.answer();

    expect(table.asked).toEqual([["host", "ann"]]);
    expect(table.started.map((match) => match.lightningSeats)).toEqual([[0]]);
  });

  it("a seat that somebody left empty meanwhile keeps the game from starting until the host fills it", async () => {
    await table.sit("ann", 2);
    await table.say("host", { type: "START_GAME" });
    await table.say("ann", { type: "LEAVE_ROOM" });
    await table.answer();
    expect(table.refusals("host")).toEqual(["FORBIDDEN"]);
    expect(table.rooms.findRoom(ROOM).status).toBe("WAITING");

    await table.say("host", { type: "FILL_SEATS_WITH_BOTS" });
    await table.say("host", { type: "START_GAME" });
    await table.answer();
    expect(table.started).toHaveLength(1);
  });

  it("a host who left meanwhile starts nothing", async () => {
    await table.sit("ann", 2);
    await table.say("host", { type: "START_GAME" });
    await table.say("host", { type: "LEAVE_ROOM" });
    await table.answer();

    expect(table.refusals("host")).toEqual(["FORBIDDEN"]);
    expect(table.started).toEqual([]);
  });

  it("nor does one who is back in a bot's seat, for the table has another host now", async () => {
    await table.sit("ann", 2);
    await table.say("host", { type: "START_GAME" });
    await table.say("host", { type: "LEAVE_ROOM" });
    await table.say("ann", { type: "FILL_SEATS_WITH_BOTS" });
    await table.sit("host", 1);
    await table.answer();

    expect(table.refusals("host")).toEqual(["NOT_HOST"]);
    expect(table.started).toEqual([]);
  });
});
