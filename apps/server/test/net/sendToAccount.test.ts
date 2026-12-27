import type { ServerEvent } from "@domino-poker/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import type { ServerEventBus } from "../../src/net/ServerEventBus.js";
import { WebSocketGateway } from "../../src/net/WebSocketGateway.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import { publicKeyOf } from "../cup/keys.js";

const NOW = 1_000_000;
const COINS: ServerEvent = { type: "WALLET_UPDATED", balance: 25_000 };

class Page implements GatewayConnection {
  readonly heard: ServerEvent[] = [];
  buffered = 0;

  constructor(
    readonly id: string,
    private readonly gateway: WebSocketGateway
  ) {}

  send(event: ServerEvent): void {
    this.heard.push(event);
  }

  close(): void {}

  bufferedAmount(): number {
    return this.buffered;
  }

  say(message: Record<string, unknown>): void {
    this.gateway.message(this, JSON.stringify(message));
  }

  coins(): number[] {
    return this.heard.flatMap((event) => (event.type === "WALLET_UPDATED" ? [event.balance] : []));
  }
}

describe("news for an account on the games' line", () => {
  let gateway: WebSocketGateway;
  let published: unknown[];
  let pages = 0;

  beforeEach(() => {
    const clock = (): number => NOW;
    const displayIds = new DisplayIdRegistry();
    const rooms = new RoomManager({ clock, displayIds });
    published = [];
    const eventBus: ServerEventBus = { publish: async (message) => void published.push(message) };
    gateway = new WebSocketGateway({
      clock,
      displayIds,
      eventBus,
      router: new CoreMessageRouter({ rooms, chat: new LobbyChat({ clock }) }),
      resolveAuth: async (name) => ({ userId: name, publicKey: publicKeyOf(name), username: name, avatar: "avatar-01", title: "mushroom" })
    });
  });

  /** A page on a device of its own; without a name it is a guest's. */
  const come = async (name?: string): Promise<Page> => {
    const page = new Page(`page-${(pages += 1)}`, gateway);
    gateway.open(page);
    page.say({ type: "HELLO", protocolVersion: "1", clientBuild: "test", clientId: `client-of-${page.id}`, ...(name === undefined ? {} : { authToken: name }) });
    await new Promise((resolve) => setImmediate(resolve));
    expect(page.heard.map(({ type }) => type)).toContain("WELCOME");
    return page;
  };

  it("comes to every page of the account, in the lobby and in a room, and to nobody else", async () => {
    const [ann, annsPhone, ben, guest] = [await come("ann"), await come("ann"), await come("ben"), await come()];
    annsPhone.say({ type: "CREATE_ROOM", requestId: "r1", name: "Table", settings: { numberOfRounds: 7, visibility: "public" } });
    await new Promise((resolve) => setImmediate(resolve));
    expect(annsPhone.heard.map(({ type }) => type)).toContain("ROOM_CREATED");

    gateway.sendToAccount("ann", COINS);
    expect([ann.coins(), annsPhone.coins(), ben.coins(), guest.coins()]).toEqual([[25_000], [25_000], [], []]);
  });

  it("writes nothing for other servers, and an account that is not here is no fault", async () => {
    const ann = await come("ann");
    published.length = 0;
    gateway.sendToAccount("ann", COINS);
    gateway.sendToAccount("nobody", COINS);
    expect([ann.coins(), published]).toEqual([[25_000], []]);
  });

  it("does not come to a page that has gone, nor pile up for one that does not read", async () => {
    const [gone, stuck, ann] = [await come("ann"), await come("ann"), await come("ann")];
    gateway.close(gone);
    stuck.buffered = 64 * 1024 * 1024;
    gateway.sendToAccount("ann", COINS);
    expect([gone.coins(), stuck.coins(), ann.coins()]).toEqual([[], [], [25_000]]);
  });
});
