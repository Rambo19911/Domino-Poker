import type { AddressInfo } from "node:net";

import type { ServerEvent, social } from "@domino-poker/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";

import { createHealthHttpServer } from "../../src/httpServer.js";
import { attachSockets, drainWebSockets } from "../../src/net/wsTransport.js";
import { SocialGateway, type SocialConnection, type SocialGatewayOptions, type SocialLink, type SocialListener } from "../../src/social/SocialGateway.js";
import { publicKeyOf } from "../cup/keys.js";
import { expectNoAccountIds } from "../noAccountIds.js";

type Sent = ServerEvent | social.ServerMessage;

class FakeConnection implements SocialConnection {
  readonly sent: Sent[] = [];
  closedWith: number | undefined;
  buffered = 0;

  constructor(readonly id: string) {}

  send(message: Sent): void {
    this.sent.push(message);
  }

  close(code?: number): void {
    this.closedWith = code;
  }

  bufferedAmount(): number {
    return this.buffered;
  }

  types(): string[] {
    return this.sent.map(({ type }) => type);
  }
}

/** Writes down who came and went, and greets with one message of its own. */
class Hub implements SocialListener {
  readonly heard: string[] = [];
  readonly links: SocialLink[] = [];

  connected(link: SocialLink): void {
    this.heard.push(`${link.name} came`);
    this.links.push(link);
    link.send({ type: "SOCIAL_PARCEL" });
  }

  disconnected(link: SocialLink): void {
    this.heard.push(`${link.name} went`);
  }
}

const ANN = "account-ann";
const BOB = "account-bob";
const NAMES: Record<string, string> = { [ANN]: "Ann", [BOB]: "Bob" };

/** The token of an account is `token of <id>`. */
const resolveAuth: SocialGatewayOptions["resolveAuth"] = async (token) => {
  const userId = token.replace("token of ", "");
  const username = NAMES[userId];
  return username === undefined ? undefined : { userId, publicKey: publicKeyOf(userId), username, avatar: "avatar-03", title: "mushroom" };
};

const hello = (more: Record<string, unknown> = {}): string =>
  JSON.stringify({ type: "HELLO", protocolVersion: "1", clientBuild: "test", clientId: "page-1", ...more });
const ping = JSON.stringify({ type: "PING", clientTime: 5 });

/** What waits for an answer of the database has it after this. */
const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

function line(options: Partial<SocialGatewayOptions> = {}) {
  const clock = { now: 1_000 };
  const hub = new Hub();
  const gateway = new SocialGateway({ clock: () => clock.now, resolveAuth, hub, ...options });
  let opened = 0;
  const open = (): FakeConnection => {
    const conn = new FakeConnection(`conn-${(opened += 1)}`);
    gateway.open(conn);
    return conn;
  };
  const signIn = async (userId: string): Promise<FakeConnection> => {
    const conn = open();
    gateway.message(conn, hello({ authToken: `token of ${userId}` }));
    await settled();
    return conn;
  };
  return { clock, hub, gateway, open, signIn };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("who gets on the line", () => {
  it.each([
    ["nobody without a token", {}],
    ["nobody with a token that is no account's", { authToken: "token of nobody" }]
  ])("%s: closed with 4004", async (_, more) => {
    const { hub, gateway, open } = line();
    const conn = open();
    gateway.message(conn, hello(more));
    await settled();
    expect(conn.closedWith).toBe(4004);
    expect(conn.sent).toEqual([]);
    expect(hub.heard).toEqual([]);
  });

  it("nobody on a server without accounts", async () => {
    const { signIn } = line({ resolveAuth: undefined });
    expect((await signIn(ANN)).closedWith).toBe(4004);
  });

  it("no banned account", async () => {
    const { hub, signIn } = line({ isUserBanned: async (userId) => userId === ANN });
    const [ann, bob] = [await signIn(ANN), await signIn(BOB)];
    expect([ann.closedWith, bob.closedWith]).toEqual([4004, undefined]);
    expect(ann.sent).toEqual([]);
    expect(hub.heard).toEqual(["Bob came"]);
  });

  it("an account is welcomed, and then hears the news", async () => {
    const { hub, gateway, signIn } = line();
    const conn = await signIn(ANN);
    expect(conn.sent).toEqual([
      {
        type: "WELCOME",
        sessionId: "conn-1",
        playerId: "conn-1",
        displayId: "Ann",
        reconnectToken: "none",
        serverNow: 1_000,
        username: "Ann",
        avatar: "avatar-03",
        isRegistered: true
      },
      { type: "SOCIAL_PARCEL" }
    ]);
    expect(hub.links).toMatchObject([{ id: "conn-1", userId: ANN, publicKey: publicKeyOf(ANN), name: "Ann" }]);
    expect(conn.closedWith).toBeUndefined();
    gateway.message(conn, ping);
    expectNoAccountIds(conn.sent.map((message) => ({ what: message.type, text: JSON.stringify(message) })), [ANN]);
  });

  it("each device of an account has a line of its own", async () => {
    const { hub, gateway, open, signIn } = line();
    const [phone, computer] = [await signIn(ANN), await signIn(ANN)];
    open();
    expect(gateway.connections()).toBe(2);
    gateway.close(phone);
    expect(computer.closedWith).toBeUndefined();
    expect(gateway.connections()).toBe(1);
    expect(hub.heard).toEqual(["Ann came", "Ann came", "Ann went"]);
  });

  it("a page of another protocol is told so", async () => {
    const { gateway, open } = line();
    const conn = open();
    gateway.message(conn, hello({ protocolVersion: "2", authToken: `token of ${ANN}` }));
    await settled();
    expect(conn.sent).toMatchObject([{ type: "ERROR", code: "PROTOCOL_VERSION_MISMATCH" }]);
    expect(conn.closedWith).toBe(4001);
  });

  it("a database that does not answer sends the page away to come again, not for good", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { hub, signIn } = line({ isUserBanned: () => Promise.reject(new Error("no database")) });
    expect((await signIn(ANN)).closedWith).toBe(4007);
    expect(hub.heard).toEqual([]);
    expect(logged).toHaveBeenCalledOnce();
  });
});

describe("when everybody comes back at once", () => {
  /** A database that answers only when it is told to. */
  function slowDatabase() {
    const asked: string[] = [];
    const answers: (() => void)[] = [];
    const resolveSlowly: SocialGatewayOptions["resolveAuth"] = async (token) => {
      asked.push(token);
      await new Promise<void>((resolve) => answers.push(resolve));
      return resolveAuth?.(token);
    };
    const answerOne = async (): Promise<void> => {
      answers.shift()?.();
      await settled();
    };
    return { asked, resolveSlowly, answerOne };
  }

  it("four are asked about at a time, in the order they came, until all are in", async () => {
    const { asked, resolveSlowly, answerOne } = slowDatabase();
    const { gateway, signIn } = line({ resolveAuth: resolveSlowly });
    const pages = Array.from({ length: 11 }, (_, n) => (n % 2 === 0 ? ANN : BOB));
    const lines = [];
    for (const userId of pages) lines.push(await signIn(userId));
    expect(asked).toHaveLength(4);
    await answerOne();
    expect(gateway.connections()).toBe(1);
    expect(asked).toHaveLength(5);
    for (let n = 1; n < 11; n += 1) await answerOne();
    expect(asked).toEqual(pages.map((userId) => `token of ${userId}`));
    expect(lines.map((conn) => conn.types())).toEqual(pages.map(() => ["WELCOME", "SOCIAL_PARCEL"]));
    void signIn(ANN);
    expect(asked).toHaveLength(12);
  });

  it("nobody is asked about who has gone again before their turn", async () => {
    const { asked, resolveSlowly, answerOne } = slowDatabase();
    const { gateway, signIn } = line({ resolveAuth: resolveSlowly });
    for (let n = 0; n < 4; n += 1) await signIn(ANN);
    gateway.close(await signIn(BOB));
    await signIn(ANN);
    for (let n = 0; n < 5; n += 1) await answerOne();
    expect(asked).toEqual(Array.from({ length: 5 }, () => `token of ${ANN}`));
    expect(gateway.connections()).toBe(5);
  });

  it("nobody is asked about once the server stops", async () => {
    const { asked, resolveSlowly, answerOne } = slowDatabase();
    const { hub, gateway, signIn } = line({ resolveAuth: resolveSlowly });
    const lines = [];
    for (let n = 0; n < 6; n += 1) lines.push(await signIn(ANN));
    gateway.closeAll();
    for (let n = 0; n < 6; n += 1) await answerOne();
    expect(asked).toHaveLength(4);
    expect(lines.map(({ closedWith }) => closedWith)).toEqual(lines.map(() => 1012));
    expect(hub.heard).toEqual([]);
  });

  it("one the database fails for keeps nobody else at the door", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { signIn } = line({ isUserBanned: async (userId) => (userId === BOB ? Promise.reject(new Error("no database")) : false) });
    const lines = await Promise.all([BOB, BOB, BOB, BOB, BOB, ANN].map(signIn));
    await settled();
    expect(lines.map(({ closedWith }) => closedWith)).toEqual([4007, 4007, 4007, 4007, 4007, undefined]);
    expect(lines.at(-1)!.types()).toEqual(["WELCOME", "SOCIAL_PARCEL"]);
  });
});

describe("what a page may say", () => {
  it("PING, and it is answered", async () => {
    const { clock, gateway, signIn } = line();
    const conn = await signIn(ANN);
    clock.now = 2_000;
    gateway.message(conn, ping);
    expect(conn.sent.at(-1)).toEqual({ type: "PONG", clientTime: 5, serverNow: 2_000 });
  });

  it.each([
    ["words of the games", JSON.stringify({ type: "CREATE_ROOM" })],
    ["words of the line itself", JSON.stringify({ type: "SOCIAL_PARCEL" })],
    ["a second HELLO", hello({ authToken: `token of ${BOB}` })],
    ["what is not JSON", "{"]
  ])("not %s", async (_, raw) => {
    const { hub, gateway, signIn } = line();
    const conn = await signIn(ANN);
    gateway.message(conn, raw);
    await settled();
    expect(conn.sent.slice(2)).toMatchObject([{ type: "ERROR", code: "INVALID_MESSAGE" }]);
    expect(conn.closedWith).toBeUndefined();
    expect(hub.heard).toEqual(["Ann came"]);
  });

  it("nothing before HELLO is answered, and not two of them at once", async () => {
    const { hub, gateway, open } = line();
    const conn = open();
    gateway.message(conn, ping);
    expect(conn.sent).toMatchObject([{ type: "ERROR", code: "INVALID_MESSAGE" }]);
    gateway.message(conn, hello({ authToken: `token of ${ANN}` }));
    gateway.message(conn, hello({ authToken: `token of ${ANN}` }));
    await settled();
    expect(conn.types()).toEqual(["ERROR", "ERROR", "WELCOME", "SOCIAL_PARCEL"]);
    expect(hub.heard).toEqual(["Ann came"]);
  });

  it("ten messages at once and then one a second; more closes the line", async () => {
    const { hub, clock, gateway, signIn } = line();
    const [calm, loud] = [await signIn(ANN), await signIn(BOB)];
    for (let second = 0; second < 200; second += 1) {
      clock.now += 1_000;
      gateway.message(calm, ping);
    }
    expect(calm.closedWith).toBeUndefined();

    for (let count = 0; count < 10; count += 1) gateway.message(loud, ping);
    clock.now += 1_000;
    gateway.message(loud, ping);
    expect(loud.closedWith).toBeUndefined();
    const answered = loud.sent.length;
    gateway.message(loud, ping);
    expect(loud.closedWith).toBe(4006);
    expect(hub.heard).toEqual(["Ann came", "Bob came", "Bob went"]);
    gateway.message(loud, ping);
    expect(loud.sent).toHaveLength(answered);
  });
});

describe("a line that falls silent", () => {
  it("is closed after 100 s, and PING keeps it", async () => {
    const { hub, clock, gateway, signIn } = line();
    const [talking, silent] = [await signIn(ANN), await signIn(BOB)];
    clock.now += 60_000;
    gateway.message(talking, ping);
    clock.now += 39_999;
    gateway.sweep();
    expect([talking.closedWith, silent.closedWith]).toEqual([undefined, undefined]);

    clock.now += 1;
    gateway.sweep();
    expect([talking.closedWith, silent.closedWith]).toEqual([undefined, 4002]);
    expect(hub.heard).toEqual(["Ann came", "Bob came", "Bob went"]);

    clock.now += 60_000;
    gateway.sweep();
    expect(talking.closedWith).toBe(4002);
  });

  it("also when it never said HELLO", () => {
    const { hub, clock, gateway, open } = line();
    const conn = open();
    clock.now += 100_000;
    gateway.sweep();
    expect(conn.closedWith).toBe(4002);
    expect(hub.heard).toEqual([]);
  });
});

describe("a line that ends", () => {
  it("is told of once, though it can close twice, and hears nothing after", async () => {
    const { hub, gateway, signIn } = line();
    const conn = await signIn(ANN);
    gateway.close(conn);
    gateway.close(conn);
    expect(hub.heard).toEqual(["Ann came", "Ann went"]);
    hub.links[0]!.send({ type: "SOCIAL_PARCEL" });
    expect(conn.types()).toEqual(["WELCOME", "SOCIAL_PARCEL"]);
  });

  it("before the welcome was never there", async () => {
    const { hub, gateway, open } = line();
    const conn = open();
    gateway.message(conn, hello({ authToken: `token of ${ANN}` }));
    gateway.close(conn);
    await settled();
    expect(conn.sent).toEqual([]);
    expect(conn.closedWith).toBeUndefined();
    expect(hub.heard).toEqual([]);
    expect(gateway.connections()).toBe(0);
  });

  it("a page that does not keep up is sent away to read everything anew", async () => {
    const { hub, signIn } = line();
    const conn = await signIn(ANN);
    conn.buffered = 256 * 1024;
    hub.links[0]!.send({ type: "SOCIAL_PARCEL" });
    expect(conn.sent).toHaveLength(3);
    conn.buffered += 1;
    hub.links[0]!.send({ type: "SOCIAL_PARCEL" });
    expect(conn.sent).toHaveLength(3);
    expect(conn.closedWith).toBe(4007);
    expect(hub.heard).toEqual(["Ann came", "Ann went"]);
  });
});

describe("an account that is banned or renamed", () => {
  it.each([
    ["banned", "disconnectUser", 4004],
    ["renamed", "refreshUserSessions", 4005]
  ] as const)("%s: every device of it, and nobody else", async (_, end, code) => {
    const { hub, gateway, signIn } = line();
    const lines = [await signIn(ANN), await signIn(BOB), await signIn(ANN)];
    gateway[end](ANN);
    expect(lines.map(({ closedWith }) => closedWith)).toEqual([code, undefined, code]);
    expect(hub.heard.slice(3)).toEqual(["Ann went", "Ann went"]);
  });

  it("also while its page is still at the door", async () => {
    let answer = (_isBanned: boolean): void => undefined;
    const { hub, gateway, open } = line({ isUserBanned: () => new Promise((resolve) => (answer = resolve)) });
    const conn = open();
    gateway.message(conn, hello({ authToken: `token of ${ANN}` }));
    await settled();
    gateway.disconnectUser(ANN);
    answer(false);
    await settled();
    expect(conn.closedWith).toBe(4004);
    expect(conn.sent).toEqual([]);
    expect(hub.heard).toEqual([]);
  });
});

describe("an account's sessions end while its token is being looked up", () => {
  /** A page of Ann's whose token was found good; the answer is on its way until `goOn`. */
  async function pageAtTheDoor() {
    const good = new Set([ANN]);
    let goOn = (): void => undefined;
    const held = new Promise<void>((resolve) => (goOn = resolve));
    const { hub, gateway, signIn } = line({
      resolveAuth: async (token) => {
        const found = good.has(ANN) ? await resolveAuth!(token) : undefined;
        await held;
        return found;
      }
    });
    return { hub, gateway, good, page: await signIn(ANN), goOn: async () => (goOn(), settled()) };
  }

  it("the page stays out", async () => {
    const { hub, gateway, good, page, goOn } = await pageAtTheDoor();
    good.clear();
    gateway.disconnectUser(ANN);
    await goOn();
    expect([page.closedWith, page.sent, hub.heard]).toEqual([4004, [], []]);
  });

  it.each([
    ["a session made after that is let in, however late the news comes", ANN],
    ["nobody else's page hears of it", BOB]
  ])("%s", async (_, ended) => {
    const { hub, gateway, page, goOn } = await pageAtTheDoor();
    gateway.disconnectUser(ended);
    await goOn();
    expect([page.closedWith, hub.heard]).toEqual([undefined, ["Ann came"]]);
  });
});

describe("the line as a whole", () => {
  it("switched off, it closes with 4008 and lets nobody on until it is on again", async () => {
    let isOn = true;
    const { hub, gateway, open, signIn } = line({ isSwitchedOn: () => isOn });
    const [there, atTheDoor] = [await signIn(ANN), open()];
    isOn = false;
    gateway.switchOff();
    expect([there.closedWith, atTheDoor.closedWith]).toEqual([4008, 4008]);
    expect(hub.heard).toEqual(["Ann came", "Ann went"]);
    expect((await signIn(BOB)).closedWith).toBe(4008);
    isOn = true;
    expect((await signIn(BOB)).types()).toEqual(["WELCOME", "SOCIAL_PARCEL"]);
  });

  it("as the server stops, everybody is told to come back soon, and nobody hears of anybody's leaving", async () => {
    const { hub, gateway, open, signIn } = line();
    const [there, atTheDoor] = [await signIn(ANN), open()];
    gateway.message(atTheDoor, hello({ authToken: `token of ${BOB}` }));
    gateway.closeAll();
    const late = open();
    await settled();
    expect([there.closedWith, atTheDoor.closedWith, late.closedWith]).toEqual([1012, 1012, 1012]);
    gateway.close(there);
    expect(hub.heard).toEqual(["Ann came"]);
    expect([...atTheDoor.sent, ...late.sent]).toEqual([]);
    expect(gateway.connections()).toBe(0);
  });

  it("works without anybody behind it", async () => {
    const { gateway, signIn } = line({ hub: undefined });
    const conn = await signIn(ANN);
    expect(conn.closedWith).toBeUndefined();
    gateway.close(conn);
    expect(conn.types()).toEqual(["WELCOME"]);
  });
});

it("over real sockets: a guest is refused, an account hears the news until the server stops", async () => {
  const hub = new Hub();
  const gateway = new SocialGateway({ clock: Date.now, resolveAuth, hub });
  const server = createHealthHttpServer();
  const sockets = attachSockets(server, new Map([["/ws/social", { endpoint: gateway, maxConnectionsPerIp: 60 }]]));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const visit = (more: Record<string, unknown>) => {
    const client = new WebSocket(`ws://127.0.0.1:${port}/ws/social`);
    const heard: string[] = [];
    client.on("open", () => client.send(hello(more)));
    client.on("message", (data) => heard.push(String(data)));
    client.on("close", (code) => heard.push(String(code)));
    return heard;
  };
  try {
    const guest = visit({});
    await vi.waitFor(() => expect(guest).toEqual(["4004"]));

    const ann = visit({ authToken: `token of ${ANN}` });
    await vi.waitFor(() => expect(hub.links).toHaveLength(1));
    hub.links[0]!.send({ type: "SOCIAL_TEAM_READ", seq: 3 });
    await vi.waitFor(() => expect(ann).toHaveLength(3));
    expect(JSON.parse(ann[2]!)).toEqual({ type: "SOCIAL_TEAM_READ", seq: 3 });

    gateway.closeAll();
    await drainWebSockets(sockets, 1_000);
    await vi.waitFor(() => expect(ann.at(-1)).toBe("1012"));
  } finally {
    sockets.clients.forEach((socket) => socket.terminate());
    await new Promise((resolve) => server.close(resolve));
  }
});
