import type { PublicLoadout, ServerEvent } from "@domino-poker/shared";
import { describe, expect, it, vi } from "vitest";

import { LobbyChat } from "../../src/chat/LobbyChat.js";
import { DisplayIdRegistry } from "../../src/identity/DisplayIdRegistry.js";
import type { GatewayConnection } from "../../src/net/GatewayConnection.js";
import type { ExtensionLink, GatewayExtension } from "../../src/net/GatewayExtension.js";
import { CoreMessageRouter } from "../../src/net/messageRouter.js";
import { WebSocketGateway, type AuthResolver, type MessageBudget } from "../../src/net/WebSocketGateway.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import { publicKeyOf } from "../cup/keys.js";

/**
 * The gateway's side of a capability: which connections are handed to an
 * extension, which frames, and what happens to a connection that cannot keep
 * up with what the extension sends. The extension here only records.
 */

class FakeConnection implements GatewayConnection {
  /** Every frame as it would go down the socket, in order. */
  readonly frames: string[] = [];
  closedWith: { readonly code: number | undefined; readonly reason: string | undefined } | undefined;
  buffered = 0;

  constructor(readonly id: string) {}

  send(event: ServerEvent): void {
    this.frames.push(JSON.stringify(event));
  }

  sendSerialized(payload: string): void {
    this.frames.push(payload);
  }

  close(code?: number, reason?: string): void {
    this.closedWith = { code, reason };
  }

  bufferedAmount(): number {
    return this.buffered;
  }

  types(): string[] {
    return this.frames.map((frame) => (JSON.parse(frame) as { type: string }).type);
  }

  last(): unknown {
    return JSON.parse(this.frames.at(-1) ?? "null");
  }
}

interface ExtensionSpec {
  readonly capability: string;
  readonly messagePrefix: string;
  readonly maxBufferedBytes: number;
}

const NOTES: ExtensionSpec = { capability: "notes1", messagePrefix: "NOTE_", maxBufferedBytes: 1000 };
const TASKS: ExtensionSpec = { capability: "tasks1", messagePrefix: "TASK_", maxBufferedBytes: 3000 };

class RecordingExtension implements GatewayExtension {
  readonly capability: string;
  readonly messagePrefix: string;
  readonly maxBufferedBytes: number;
  readonly calls: string[] = [];
  readonly links: ExtensionLink[] = [];
  readonly frames: { readonly link: ExtensionLink; readonly frame: unknown }[] = [];
  /** What the connection had been sent by the time the extension was told of it. */
  seenAtConnect: string[] = [];

  constructor(
    private readonly peek: () => string[] = () => [],
    spec: ExtensionSpec = NOTES
  ) {
    this.capability = spec.capability;
    this.messagePrefix = spec.messagePrefix;
    this.maxBufferedBytes = spec.maxBufferedBytes;
  }

  connected(link: ExtensionLink): void {
    this.calls.push(`connected ${link.connectionId}`);
    this.links.push(link);
    this.seenAtConnect = this.peek();
  }

  message(link: ExtensionLink, frame: unknown): void {
    this.frames.push({ link, frame });
  }

  profileChanged(link: ExtensionLink): void {
    this.calls.push(`changed ${link.connectionId}`);
  }

  disconnected(link: ExtensionLink): void {
    this.calls.push(`disconnected ${link.connectionId}`);
  }

  linkOf(conn: FakeConnection): ExtensionLink {
    const link = this.links.find((candidate) => candidate.connectionId === conn.id);
    if (link === undefined) throw new Error(`${conn.id} was not handed to the extension.`);
    return link;
  }
}

const resolveAuth: AuthResolver = async (token) =>
  token.startsWith("token-of-")
    ? { userId: token.slice("token-of-".length), publicKey: publicKeyOf(token.slice("token-of-".length)), username: token.slice("token-of-".length), avatar: "avatar-01", title: "student" }
    : undefined;

interface Net {
  readonly gateway: WebSocketGateway;
  now: number;
}

function makeNet(
  extension: GatewayExtension | undefined,
  options: { readonly messageBudget?: MessageBudget; readonly resolveAuth?: AuthResolver; readonly resolveLoadout?: (userId: string) => Promise<PublicLoadout> } = {}
): Net {
  const net: Net = {
    now: 1000,
    gateway: undefined as unknown as WebSocketGateway
  };
  const clock = (): number => net.now;
  const displayIds = new DisplayIdRegistry();
  const gateway = new WebSocketGateway({
    clock,
    displayIds,
    router: new CoreMessageRouter({ rooms: new RoomManager({ clock, displayIds }), chat: new LobbyChat({ clock }) }),
    resolveAuth,
    createSessionId: () => "session",
    createReconnectToken: () => "token",
    slowClientBufferCap: 5000,
    ...options
  });
  if (extension !== undefined) {
    gateway.attach(extension);
  }
  return Object.assign(net, { gateway });
}

function hello(clientId: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ type: "HELLO", protocolVersion: "1", clientBuild: "test", clientId, ...extra });
}

/** Opens a connection and finishes its handshake, signed in when `userId` is given. */
async function connect(
  net: Net,
  id: string,
  options: { readonly userId?: string; readonly capabilities?: readonly string[]; readonly clientId?: string; readonly reconnectToken?: string } = {}
): Promise<FakeConnection> {
  const conn = new FakeConnection(id);
  net.gateway.open(conn);
  net.gateway.message(
    conn,
    hello(options.clientId ?? `client-of-${id}`, {
      ...(options.userId !== undefined ? { authToken: `token-of-${options.userId}` } : {}),
      ...(options.capabilities !== undefined ? { capabilities: options.capabilities } : {}),
      ...(options.reconnectToken !== undefined ? { reconnectToken: options.reconnectToken } : {})
    })
  );
  await vi.waitFor(() => expect(conn.types()).toContain("WELCOME"));
  return conn;
}

describe("a capability named in HELLO", () => {
  it("hands the connection to the extension once it has its WELCOME, with the account it signed in as", async () => {
    const conn = new FakeConnection("c1");
    const extension = new RecordingExtension(() => conn.types());
    const net = makeNet(extension);
    net.gateway.open(conn);
    net.gateway.message(conn, hello("client-1", { authToken: "token-of-ann", capabilities: ["notes1"] }));
    await vi.waitFor(() => expect(extension.calls).toEqual(["connected c1"]));

    expect(extension.links).toHaveLength(1);
    expect(extension.links[0]).toMatchObject({ connectionId: "c1", userId: "ann" });
    expect(extension.seenAtConnect[0]).toBe("WELCOME");
  });

  it("says the name others see for the connection: the account's username as it signed in, a guest's generated id", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension, {
      resolveAuth: async () => ({ userId: "u-17", publicKey: publicKeyOf("u-17"), username: "Annie", avatar: "avatar-01", title: "student" })
    });

    const member = await connect(net, "c1", { userId: "ann", capabilities: ["notes1"] });
    const guest = await connect(net, "c2", { capabilities: ["notes1"] });

    expect(extension.linkOf(member)).toMatchObject({ userId: "u-17", displayId: "Annie" });
    const welcomed = JSON.parse(guest.frames[0]!) as { displayId: string };
    expect(welcomed.displayId).toMatch(/^#/);
    expect(extension.linkOf(guest).displayId).toBe(welcomed.displayId);
  });

  it("says which client the connection is: the same id when that client comes back, so a guest can be known again", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension);

    const first = await connect(net, "c1", { clientId: "device-7", capabilities: ["notes1"] });
    first.close();
    net.gateway.close(first);
    const again = await connect(net, "c2", { clientId: "device-7", reconnectToken: "token", capabilities: ["notes1"] });
    const other = await connect(net, "c3", { clientId: "device-8", capabilities: ["notes1"] });

    expect(extension.linkOf(first).clientId).toBe("device-7");
    expect(extension.linkOf(again).clientId).toBe("device-7");
    expect(extension.linkOf(other).clientId).toBe("device-8");
  });

  it("a guest is handed over too, as nobody", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension);

    const conn = await connect(net, "c1", { capabilities: ["other", "notes1"] });

    expect(extension.linkOf(conn).userId).toBeUndefined();
  });

  it("a connection that did not name it is never handed over and is sent what it always was", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension);
    const plain = makeNet(undefined);

    const silent = await connect(net, "c1", { userId: "ann" });
    const before = await connect(plain, "c1", { userId: "ann" });
    expect(silent.frames).toEqual(before.frames);
    expect(silent.types()).toEqual(["WELCOME", "CHAT_HISTORY", "LOBBY_STATE"]);

    const other = await connect(net, "c2", { userId: "ben", capabilities: ["cup1", "notes"] });
    const empty = await connect(net, "c3", { userId: "cid", capabilities: [] });

    expect(extension.calls).toEqual([]);
    for (const conn of [silent, other, empty]) {
      expect(conn.types().filter((type) => !["WELCOME", "CHAT_HISTORY", "LOBBY_STATE"].includes(type))).toEqual([]);
    }
  });

  it("the link says all that the client named, and what else it named hands it over to nobody", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension);

    const both = await connect(net, "c1", { userId: "ann", capabilities: ["notes1", "drawings1"] });
    const one = await connect(net, "c2", { userId: "ann", capabilities: ["notes1"] });
    await connect(net, "c3", { userId: "ann", capabilities: ["drawings1"] });

    expect(extension.linkOf(both).capabilities).toEqual(["notes1", "drawings1"]);
    expect(extension.linkOf(one).capabilities).toEqual(["notes1"]);
    expect(extension.calls).toEqual(["connected c1", "connected c2"]);
  });

  it("without an extension the capability means nothing", async () => {
    const net = makeNet(undefined);

    const conn = await connect(net, "c1", { userId: "ann", capabilities: ["notes1"] });
    net.gateway.message(conn, JSON.stringify({ type: "NOTE_ADD", text: "x" }));

    expect(conn.types()).toEqual(["WELCOME", "CHAT_HISTORY", "LOBBY_STATE", "ERROR"]);
    expect(conn.last()).toMatchObject({ type: "ERROR", code: "INVALID_MESSAGE" });
  });
});

describe("frames of the extension", () => {
  it("go to the extension as they were parsed and nowhere else", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension);
    const conn = await connect(net, "c1", { userId: "ann", capabilities: ["notes1"] });
    const sentBefore = conn.frames.length;

    net.gateway.message(conn, JSON.stringify({ type: "NOTE_ADD", text: "x", nested: { n: 1 } }));
    net.gateway.message(conn, JSON.stringify({ type: "NOTE_", anything: [1, 2] }));

    expect(extension.frames).toEqual([
      { link: extension.linkOf(conn), frame: { type: "NOTE_ADD", text: "x", nested: { n: 1 } } },
      { link: extension.linkOf(conn), frame: { type: "NOTE_", anything: [1, 2] } }
    ]);
    expect(conn.frames).toHaveLength(sentBefore);
  });

  it("every other frame of the connection is a room message as before", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension);
    const conn = await connect(net, "c1", { userId: "ann", capabilities: ["notes1"] });

    net.gateway.message(conn, JSON.stringify({ type: "PING", clientTime: 5 }));
    net.gateway.message(conn, JSON.stringify({ type: "XNOTE_ADD" }));
    net.gateway.message(conn, JSON.stringify({ type: 7 }));
    net.gateway.message(conn, JSON.stringify(["NOTE_ADD"]));
    net.gateway.message(conn, JSON.stringify(null));
    net.gateway.message(conn, "NOTE_ADD {");

    expect(extension.frames).toEqual([]);
    expect(conn.types().slice(3)).toEqual(["PONG", "ERROR", "ERROR", "ERROR", "ERROR", "ERROR"]);
    expect(conn.last()).toMatchObject({ type: "ERROR", code: "INVALID_MESSAGE" });
  });

  it("from a connection that did not name the capability they are refused like any unknown message", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension);
    const conn = await connect(net, "c1", { userId: "ann" });
    const stranger = new FakeConnection("c2");
    net.gateway.open(stranger);

    net.gateway.message(conn, JSON.stringify({ type: "NOTE_ADD", text: "x" }));
    net.gateway.message(stranger, JSON.stringify({ type: "NOTE_ADD", text: "x" }));

    expect(extension.frames).toEqual([]);
    expect(conn.last()).toMatchObject({ type: "ERROR", code: "INVALID_MESSAGE" });
    expect(stranger.last()).toMatchObject({ type: "ERROR", code: "INVALID_MESSAGE" });
  });

  it("count against the connection's message budget like any frame", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension, { messageBudget: { burst: 3, refillPerSecond: 1, closeAfterRejected: 100 } });
    const conn = await connect(net, "c1", { userId: "ann", capabilities: ["notes1"] });

    for (let sent = 0; sent < 5; sent += 1) {
      net.gateway.message(conn, JSON.stringify({ type: "NOTE_ADD", n: sent }));
    }

    // HELLO took one of the three.
    expect(extension.frames.map(({ frame }) => (frame as { n: number }).n)).toEqual([0, 1]);
    expect(conn.last()).toMatchObject({ type: "ERROR", code: "RATE_LIMITED" });
  });
});

describe("what the extension sends", () => {
  it("goes down that one connection as it was given", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension);
    const ann = await connect(net, "c1", { userId: "ann", capabilities: ["notes1"] });
    const ben = await connect(net, "c2", { userId: "ben", capabilities: ["notes1"] });
    const benBefore = ben.frames.length;

    extension.linkOf(ann).send('{"type":"NOTE_SAVED","n":1}');

    expect(ann.frames.at(-1)).toBe('{"type":"NOTE_SAVED","n":1}');
    expect(ben.frames).toHaveLength(benBefore);
  });

  it("a connection that cannot take raw frames is not handed over", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension);
    const sent: ServerEvent[] = [];
    const conn: GatewayConnection = { id: "c1", send: (event) => void sent.push(event), close: () => undefined };
    net.gateway.open(conn);

    net.gateway.message(conn, hello("client-1", { capabilities: ["notes1"] }));

    expect(sent.map((event) => event.type)).toEqual(["WELCOME", "CHAT_HISTORY", "LOBBY_STATE"]);
    expect(extension.calls).toEqual([]);
  });
});

describe("a connection that falls behind what the extension sends", () => {
  it("is closed with the resync code instead of being left with what it has", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension);
    const conn = await connect(net, "c1", { userId: "ann", capabilities: ["notes1"] });
    const link = extension.linkOf(conn);
    const sentBefore = conn.frames.length;

    conn.buffered = 1000;
    link.send('{"type":"NOTE_SAVED","n":1}');
    expect(conn.closedWith).toBeUndefined();
    expect(conn.frames).toHaveLength(sentBefore + 1);

    conn.buffered = 1001;
    link.send('{"type":"NOTE_SAVED","n":2}');

    expect(conn.closedWith).toEqual({ code: 4007, reason: "resync" });
    expect(conn.frames).toHaveLength(sentBefore + 1);
    expect(extension.calls).toEqual(["connected c1", "disconnected c1"]);
    expect(net.gateway.onlineCount()).toBe(0);
  });

  it("already behind when it is handed over, it is closed by the extension's first send and taken back at once", async () => {
    const conn = new FakeConnection("c1");
    const extension = new RecordingExtension();
    const greet = extension.connected.bind(extension);
    extension.connected = (link) => {
      greet(link);
      link.send('{"type":"NOTE_HELLO"}');
    };
    const net = makeNet(extension);
    conn.buffered = 1001;
    net.gateway.open(conn);
    net.gateway.message(conn, hello("client-1", { authToken: "token-of-ann", capabilities: ["notes1"] }));

    await vi.waitFor(() => expect(conn.closedWith).toEqual({ code: 4007, reason: "resync" }));
    expect(extension.calls).toEqual(["connected c1", "disconnected c1"]);
    expect(conn.types()).not.toContain("NOTE_HELLO");
    expect(net.gateway.onlineCount()).toBe(0);
  });

  it("a transport that cannot say how much it has unsent is never taken as behind", async () => {
    const extension = new RecordingExtension(() => [], { ...NOTES, maxBufferedBytes: 0 });
    const net = makeNet(extension);
    const sent: string[] = [];
    const conn: GatewayConnection = { id: "c1", send: () => undefined, sendSerialized: (payload) => void sent.push(payload), close: () => undefined };
    net.gateway.open(conn);
    net.gateway.message(conn, hello("client-1", { capabilities: ["notes1"] }));
    await vi.waitFor(() => expect(extension.calls).toEqual(["connected c1"]));

    const sentBefore = sent.length;

    extension.links[0]!.send('{"type":"NOTE_SAVED"}');

    expect(sent.slice(sentBefore)).toEqual(['{"type":"NOTE_SAVED"}']);
    expect(extension.calls).toEqual(["connected c1"]);
  });

  it("room messages to the same connection are skipped only at the rooms' own limit, as before", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension);
    const conn = await connect(net, "c1", { userId: "ann", capabilities: ["notes1"] });
    const sentBefore = conn.frames.length;

    conn.buffered = 4000;
    net.gateway.broadcast({ type: "LOBBY_STATE", rooms: [], onlineCount: 1 });
    expect(conn.frames).toHaveLength(sentBefore + 1);

    conn.buffered = 5001;
    net.gateway.broadcast({ type: "LOBBY_STATE", rooms: [], onlineCount: 1 });

    expect(conn.frames).toHaveLength(sentBefore + 1);
    expect(conn.closedWith).toBeUndefined();
    expect(extension.calls).toEqual(["connected c1"]);
  });
});

describe("a connection of the extension that ends", () => {
  it("is taken from the extension once, however it ended, and takes nothing after", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension);
    const closed = await connect(net, "c1", { userId: "ann", capabilities: ["notes1"] });
    const silent = await connect(net, "c2", { userId: "ben", capabilities: ["notes1"] });
    const plain = await connect(net, "c3", { userId: "cid" });
    const outdated = await connect(net, "c4", { userId: "dan", capabilities: ["notes1"] });

    net.gateway.message(outdated, hello("client-of-c4", { protocolVersion: "2" }));
    net.gateway.close(outdated);
    expect(extension.calls.splice(2)).toEqual(["connected c4", "disconnected c4"]);

    net.gateway.close(closed);
    net.gateway.close(closed);
    net.gateway.close(plain);
    expect(extension.calls.slice(2)).toEqual(["disconnected c1"]);

    net.now += 30_000;
    net.gateway.sweepHeartbeats();
    expect(extension.calls.slice(3)).toEqual(["disconnected c2"]);
    expect(silent.closedWith?.code).toBe(4002);

    const sentBefore = closed.frames.length;
    extension.linkOf(closed).send('{"type":"NOTE_SAVED"}');
    net.gateway.message(closed, JSON.stringify({ type: "NOTE_ADD" }));
    expect(closed.frames).toHaveLength(sentBefore);
    expect(extension.frames).toEqual([]);
  });

  it("a client that connects again is handed over before its old connection is taken away", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension);
    const old = await connect(net, "c1", { userId: "ann", capabilities: ["notes1"], clientId: "phone" });

    await connect(net, "c2", { userId: "ann", capabilities: ["notes1"], clientId: "phone", reconnectToken: "token" });

    expect(extension.calls).toEqual(["connected c1", "connected c2", "disconnected c1"]);
    expect(old.closedWith?.code).toBe(4003);
  });
});

describe("a player whose look changed", () => {
  const STEEL: PublicLoadout = { frame: "frame.brushed-steel" };
  const GOLD: PublicLoadout = { frame: "frame.gold-casino" };

  it("the extension is told of each connection of that account it holds, once the gateway shows the new look", async () => {
    let look = {};
    const extension = new RecordingExtension();
    const net = makeNet(extension, { resolveLoadout: async () => look });
    await connect(net, "phone", { userId: "ann", capabilities: ["notes1"] });
    await connect(net, "laptop", { userId: "ann", capabilities: ["notes1"] });
    await connect(net, "lobby", { userId: "ann" });
    await connect(net, "other", { userId: "ben", capabilities: ["notes1"] });
    await connect(net, "guest", { capabilities: ["notes1"] });
    extension.calls.length = 0;
    const shown: unknown[] = [];
    const heard = extension.profileChanged.bind(extension);
    extension.profileChanged = (link) => {
      heard(link);
      shown.push(net.gateway.getSeatProfile(link.clientId)?.loadout);
    };

    look = STEEL;
    await net.gateway.refreshLoadout("ann");

    expect(extension.calls).toEqual(["changed phone", "changed laptop"]);
    expect(shown).toEqual([STEEL, STEEL]);

    await net.gateway.refreshLoadout("ann");
    expect(extension.calls, "the same look again is no change").toHaveLength(2);
  });

  it("a look read after the sign-in is told of after the connection was handed over", async () => {
    const extension = new RecordingExtension();
    const net = makeNet(extension, { resolveLoadout: async () => GOLD });

    await connect(net, "c1", { userId: "ann", capabilities: ["notes1"] });

    await vi.waitFor(() => expect(extension.calls).toEqual(["connected c1", "changed c1"]));
  });

  it("an extension that does not ask to be told is left alone, and the one beside it is told", async () => {
    let look = {};
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const extension = new RecordingExtension();
    const net = makeNet({ ...TASKS, connected: () => undefined, message: () => undefined, disconnected: () => undefined }, { resolveLoadout: async () => look });
    net.gateway.attach(extension);
    await connect(net, "c1", { userId: "ann", capabilities: ["tasks1", "notes1"] });

    look = GOLD;
    await net.gateway.refreshLoadout("ann");

    expect(extension.calls).toEqual(["connected c1", "changed c1"]);
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
  });
});

describe("two extensions side by side", () => {
  function twoExtensions(): { readonly net: Net; readonly notes: RecordingExtension; readonly tasks: RecordingExtension } {
    const notes = new RecordingExtension();
    const tasks = new RecordingExtension(() => [], TASKS);
    const net = makeNet(notes);
    net.gateway.attach(tasks);
    return { net, notes, tasks };
  }

  it("each is handed only the connections that named it and reads only its own frames", async () => {
    const { net, notes, tasks } = twoExtensions();
    const both = await connect(net, "c1", { userId: "ann", capabilities: ["notes1", "tasks1"] });
    const onlyNotes = await connect(net, "c2", { userId: "ben", capabilities: ["notes1"] });
    const onlyTasks = await connect(net, "c3", { userId: "cid", capabilities: ["tasks1"] });
    const sentBefore = new Map([both, onlyNotes, onlyTasks].map((conn) => [conn, conn.frames.length]));
    const answers = (conn: FakeConnection): string[] => conn.types().slice(sentBefore.get(conn));

    for (const conn of [both, onlyNotes, onlyTasks]) {
      net.gateway.message(conn, JSON.stringify({ type: "NOTE_ADD", from: conn.id }));
      net.gateway.message(conn, JSON.stringify({ type: "TASK_ADD", from: conn.id }));
      net.gateway.message(conn, JSON.stringify({ type: "PING", clientTime: 5 }));
    }

    expect(notes.calls).toEqual(["connected c1", "connected c2"]);
    expect(tasks.calls).toEqual(["connected c1", "connected c3"]);
    expect(notes.frames).toEqual([
      { link: notes.linkOf(both), frame: { type: "NOTE_ADD", from: "c1" } },
      { link: notes.linkOf(onlyNotes), frame: { type: "NOTE_ADD", from: "c2" } }
    ]);
    expect(tasks.frames).toEqual([
      { link: tasks.linkOf(both), frame: { type: "TASK_ADD", from: "c1" } },
      { link: tasks.linkOf(onlyTasks), frame: { type: "TASK_ADD", from: "c3" } }
    ]);
    expect(answers(both)).toEqual(["PONG"]);
    expect(answers(onlyNotes)).toEqual(["ERROR", "PONG"]);
    expect(answers(onlyTasks)).toEqual(["ERROR", "PONG"]);
  });

  it("each holds the connection by its own link, sends under its own limit, and both hear it go once", async () => {
    const { net, notes, tasks } = twoExtensions();
    const conn = await connect(net, "c1", { userId: "ann", capabilities: ["notes1", "tasks1"] });
    const sentBefore = conn.frames.length;
    expect(notes.linkOf(conn)).not.toBe(tasks.linkOf(conn));

    conn.buffered = 2000;
    tasks.linkOf(conn).send('{"type":"TASK_SAVED"}');
    expect(conn.frames.slice(sentBefore)).toEqual(['{"type":"TASK_SAVED"}']);
    expect(conn.closedWith).toBeUndefined();

    notes.linkOf(conn).send('{"type":"NOTE_SAVED"}');
    expect(conn.closedWith).toEqual({ code: 4007, reason: "resync" });
    expect(notes.calls).toEqual(["connected c1", "disconnected c1"]);
    expect(tasks.calls).toEqual(["connected c1", "disconnected c1"]);

    tasks.linkOf(conn).send('{"type":"TASK_SAVED"}');
    net.gateway.close(conn);
    expect(conn.frames.slice(sentBefore)).toEqual(['{"type":"TASK_SAVED"}']);
    expect(tasks.calls).toEqual(["connected c1", "disconnected c1"]);
  });

  it("are told of a connection in the order they were attached, and of its end in the same order", async () => {
    const { net } = twoExtensions();
    const heard: string[] = [];
    const listen = (name: string, spec: ExtensionSpec): GatewayExtension => ({
      ...spec,
      connected: () => void heard.push(`${name} connected`),
      message: () => undefined,
      disconnected: () => void heard.push(`${name} disconnected`)
    });
    net.gateway.attach(listen("first", { capability: "a1", messagePrefix: "A_", maxBufferedBytes: 1 }));
    net.gateway.attach(listen("second", { capability: "b1", messagePrefix: "B_", maxBufferedBytes: 1 }));

    const conn = await connect(net, "c1", { userId: "ann", capabilities: ["b1", "a1"] });
    net.gateway.close(conn);

    expect(heard).toEqual(["first connected", "second connected", "first disconnected", "second disconnected"]);
  });

  it("a connection the first closes as it greets it is never handed to the second", async () => {
    const { net, notes, tasks } = twoExtensions();
    const greet = notes.connected.bind(notes);
    notes.connected = (link) => {
      greet(link);
      link.send('{"type":"NOTE_HELLO"}');
    };
    const conn = new FakeConnection("c1");
    conn.buffered = 1001;
    net.gateway.open(conn);
    net.gateway.message(conn, hello("client-1", { authToken: "token-of-ann", capabilities: ["notes1", "tasks1"] }));

    await vi.waitFor(() => expect(conn.closedWith).toEqual({ code: 4007, reason: "resync" }));
    expect(notes.calls).toEqual(["connected c1", "disconnected c1"]);
    expect(tasks.calls).toEqual([]);
  });

  it("a prefix that is not a start of the other is a different family", async () => {
    const { net, notes } = twoExtensions();
    const near = new RecordingExtension(() => [], { capability: "noted1", messagePrefix: "NOTES", maxBufferedBytes: 1 });
    net.gateway.attach(near);
    const conn = await connect(net, "c1", { userId: "ann", capabilities: ["notes1", "noted1"] });

    net.gateway.message(conn, JSON.stringify({ type: "NOTES_ADD" }));
    net.gateway.message(conn, JSON.stringify({ type: "NOTE_ADD" }));

    expect(near.frames.map(({ frame }) => frame)).toEqual([{ type: "NOTES_ADD" }]);
    expect(notes.frames.map(({ frame }) => frame)).toEqual([{ type: "NOTE_ADD" }]);
  });
});

describe("an extension that would be ambiguous", () => {
  const cases: readonly { readonly name: string; readonly spec: ExtensionSpec; readonly error: RegExp }[] = [
    { name: "the same prefix", spec: { ...TASKS, messagePrefix: "NOTE_" }, error: /"NOTE_" overlaps "NOTE_" of notes1/ },
    { name: "a longer prefix that starts with one there is", spec: { ...TASKS, messagePrefix: "NOTE_X" }, error: /"NOTE_X" overlaps "NOTE_" of notes1/ },
    { name: "a shorter prefix that one there is starts with", spec: { ...TASKS, messagePrefix: "NOTE" }, error: /"NOTE" overlaps "NOTE_" of notes1/ },
    { name: "the same capability", spec: { ...TASKS, capability: "notes1" }, error: /capability notes1 is already attached/ },
    { name: "an empty prefix", spec: { ...TASKS, messagePrefix: "" }, error: /tasks1 has no message prefix/ }
  ];

  for (const { name, spec, error } of cases) {
    it(`is refused when it is attached: ${name}`, async () => {
      const notes = new RecordingExtension();
      const refused = new RecordingExtension(() => [], spec);
      const net = makeNet(notes);

      expect(() => net.gateway.attach(refused)).toThrow(error);

      const conn = await connect(net, "c1", { userId: "ann", capabilities: ["notes1", "tasks1"] });
      net.gateway.message(conn, JSON.stringify({ type: "NOTE_ADD" }));
      net.gateway.message(conn, JSON.stringify({ type: "TASK_ADD" }));
      expect(refused.calls).toEqual([]);
      expect(refused.frames).toEqual([]);
      expect(notes.frames.map(({ frame }) => frame)).toEqual([{ type: "NOTE_ADD" }]);
    });
  }

  it("an empty prefix is refused even as the only one", () => {
    const net = makeNet(undefined);

    expect(() => net.gateway.attach(new RecordingExtension(() => [], { ...NOTES, messagePrefix: "" }))).toThrow(/notes1 has no message prefix/);
  });
});
