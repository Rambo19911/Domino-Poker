import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MultiplayerClient, type ClientSocketHandlers } from "../../../web/lib/mp/MultiplayerClient.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { MpWorld } from "./mpWorld.js";

/** The page's own client at the server's own gateway: what a host has left of their room when Start is refused. */

const NOW = 1_000;
const FEE = 200;
const START = 5_000;

let storage: SqliteStorage;
let wallet: WalletService;
let world: MpWorld;
/** Whether games start: not while an update comes. */
let may: boolean;

/** Whoever has the page open: the client is the browser's, and only the wire between it and the gateway is the test's. */
class Page {
  readonly client: MultiplayerClient;
  private token: string | undefined;
  private lines = 0;
  /** The line breaks off: neither side has said goodbye. */
  breaks: () => void = () => undefined;

  constructor(readonly name: string) {
    this.client = new MultiplayerClient({
      url: "ws://test/ws",
      clientId: name,
      clientBuild: "test",
      onView: () => undefined,
      getAuthToken: () => name,
      getReconnectToken: () => this.token,
      onReconnectToken: (token) => {
        this.token = token;
      },
      reconnectDelaysMs: [0],
      socketFactory: (_url, handlers) => this.wire(handlers)
    });
  }

  get view() {
    return this.client.getView();
  }

  /** Who sits where, as this page shows it. */
  get seats(): string {
    return this.view.room?.seats.map(({ kind, displayId }) => (kind === "human" ? displayId : kind)).join(" ") ?? "no room";
  }

  /** Waits until the page shows it. */
  shows(what: (view: Page["view"]) => unknown): Promise<void> {
    return vi.waitFor(() => expect(what(this.view)).toBeTruthy(), { interval: 1 });
  }

  private wire(handlers: ClientSocketHandlers) {
    const conn = {
      id: `${this.name}-${(this.lines += 1)}`,
      send: (event: object) => queueMicrotask(() => handlers.onMessage(JSON.stringify(event))),
      close: (code?: number) => handlers.onClose(code)
    };
    this.breaks = () => {
      world.gateway.close(conn);
      handlers.onClose(1006);
    };
    queueMicrotask(() => {
      world.gateway.open(conn);
      handlers.onOpen();
    });
    return { send: (data: string) => world.gateway.message(conn, data), close: () => world.gateway.close(conn) };
  }
}

const pages: Page[] = [];
async function open(name: string): Promise<Page> {
  await storage.createUser({ id: name, username: name, usernameNorm: name, passwordHash: "-", avatar: "avatar-01", createdAt: NOW, updatedAt: NOW });
  await wallet.grantSignupBonus(name);
  const page = new Page(name);
  pages.push(page);
  page.client.connect();
  await page.shows(({ connection }) => connection === "connected");
  return page;
}

/** The connection breaks, and the page is in its room again as a player sees it. */
async function comesBack(page: Page): Promise<void> {
  page.breaks();
  await page.shows(({ connection }) => connection === "reconnecting");
  await page.shows(({ connection }) => connection === "connected");
  // Whatever the server had to say of the room has come.
  await new Promise((resolve) => setTimeout(resolve, 5));
}

beforeEach(() => {
  storage = new SqliteStorage({ filename: ":memory:" });
  wallet = new WalletService({ coins: storage, entryHolds: storage, clock: () => NOW });
  may = true;
  world = new MpWorld({ router: { wallet, mayStartGame: () => may } });
});

afterEach(async () => {
  pages.splice(0).forEach(({ client }) => client.close());
  await world.router.settled();
  await storage.close();
});

describe("Start, refused because an update comes", () => {
  it.each([["whose line held", false], ["who came back after a break", true]])("leaves a host %s in their room, with its people and its fees, and it starts later", async (_who, hadABreak) => {
    const [ann, ben] = [await open("ann"), await open("ben")];
    ann.client.createRoom({ entryFee: FEE, fillWithBots: true });
    await ann.shows(({ room }) => room);
    const { id } = ann.view.room!;
    ben.client.joinRoom(id, undefined, 1);
    await ann.shows(() => ann.seats === "ann ben bot bot");
    if (hadABreak) await comesBack(ann);

    may = false;
    ann.client.startGame();
    await ann.shows(({ lastError, room }) => lastError ?? !room);

    expect(ann.view).toMatchObject({ room: { id, status: "WAITING", pot: 2 * FEE }, lastError: { code: "FORBIDDEN", message: "An update is coming. New games start after it." } });
    expect([ann.view.roomLost, ann.seats, ben.seats]).toEqual([undefined, "ann ben bot bot", "ann ben bot bot"]);
    expect([await wallet.getBalance("ann"), await wallet.getBalance("ben")]).toEqual([START - FEE, START - FEE]);

    may = true;
    ann.client.startGame();
    await ann.shows(({ game }) => game.snapshot);
    await ben.shows(({ game }) => game.snapshot);
  });
});
