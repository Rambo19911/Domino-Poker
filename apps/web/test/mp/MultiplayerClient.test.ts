import { clientMessageSchema, type ServerEvent } from "@domino-poker/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ClientView } from "../../lib/mp/clientView";
import {
  MultiplayerClient,
  type ClientSocket,
  type ClientSocketHandlers,
  type CupClientFrame,
  type MultiplayerClientOptions
} from "../../lib/mp/MultiplayerClient";

interface ParsedMessage {
  readonly type: string;
  readonly [key: string]: unknown;
}

class FakeSocket implements ClientSocket {
  readonly sent: ParsedMessage[] = [];
  closed = false;

  constructor(readonly handlers: ClientSocketHandlers) {}

  send(data: string): void {
    this.sent.push(JSON.parse(data) as ParsedMessage);
  }

  close(): void {
    this.closed = true;
  }

  // ---- testa vadība ----
  open(): void {
    this.handlers.onOpen();
  }

  emit(event: ServerEvent): void {
    this.handlers.onMessage(JSON.stringify(event));
  }

  serverClose(code?: number): void {
    this.handlers.onClose(code);
  }

  sentTypes(): string[] {
    return this.sent.map((message) => message.type);
  }
}

interface Timer {
  readonly id: number;
  readonly run: () => void;
}

function buildHarness(overrides: Partial<MultiplayerClientOptions> = {}) {
  const sockets: FakeSocket[] = [];
  const views: ClientView[] = [];
  let token: string | undefined;
  let timerSeq = 0;
  let timers: Timer[] = [];

  const client = new MultiplayerClient({
    url: "ws://test/ws",
    clientId: "client-A",
    clientBuild: "test",
    socketFactory: (_url, handlers) => {
      const socket = new FakeSocket(handlers);
      sockets.push(socket);
      return socket;
    },
    onView: (view) => views.push(view),
    getReconnectToken: () => token,
    onReconnectToken: (next) => {
      token = next;
    },
    now: () => 1000,
    setTimeoutFn: (run) => {
      timerSeq += 1;
      timers.push({ id: timerSeq, run });
      return timerSeq as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeoutFn: (handle) => {
      timers = timers.filter((timer) => timer.id !== (handle as unknown as number));
    },
    reconnectDelaysMs: [500],
    pingIntervalMs: 15_000,
    ...overrides
  });

  /** Izpilda šobrīd ieplānotos timerus (vienu "raundu"; re-arm nonāk jaunā rindā). */
  const runTimers = (): void => {
    const due = timers;
    timers = [];
    for (const timer of due) timer.run();
  };

  const welcome = (socket: FakeSocket): void => {
    socket.emit({
      type: "WELCOME",
      sessionId: "s1",
      playerId: "client-A",
      displayId: "#00001",
      reconnectToken: "tok-1",
      serverNow: 1
    });
  };

  return { client, sockets, views, runTimers, welcome, getToken: () => token };
}

afterEach(() => {
  // nekas globāls
});

describe("MultiplayerClient handshake + sending (8.1)", () => {
  it("sends HELLO with clientId and protocol version on open", () => {
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();

    const hello = sockets[0]!.sent[0]!;
    expect(hello.type).toBe("HELLO");
    expect(hello.clientId).toBe("client-A");
    expect(hello.protocolVersion).toBe("1");
    expect(hello.reconnectToken).toBeUndefined();
  });

  it("marks the view connected and stores identity on WELCOME", () => {
    const { client, sockets, views, getToken } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);

    expect(client.getView().connection).toBe("connected");
    expect(client.getView().identity?.displayId).toBe("#00001");
    expect(getToken()).toBe("tok-1"); // reconnectToken saglabāts
    expect(views.length).toBeGreaterThan(0);
  });

  it("sends lobby intents only after the socket is open", () => {
    const { client, sockets } = buildHarness();
    client.createRoom(); // vēl nav savienots → izlaists
    client.connect();
    sockets[0]!.open();
    client.createRoom({ visibility: "private", numberOfRounds: 9, fillWithBots: true });
    client.viewRoom("room-1");
    client.joinRoom("room-1", undefined, 1);
    client.joinRoom(undefined, "abc123", 2);

    expect(sockets[0]!.sentTypes()).toContain("CREATE_ROOM");
    const create = sockets[0]!.sent.find((message) => message.type === "CREATE_ROOM")!;
    expect(create.visibility).toBe("private");
    expect(create.numberOfRounds).toBe(9);
    expect(create.fillWithBots).toBe(true);
    expect(sockets[0]!.sent).toContainEqual({ type: "VIEW_ROOM", roomId: "room-1" });
    expect(sockets[0]!.sent).toContainEqual({ type: "JOIN_ROOM", roomId: "room-1", seatIndex: 1 });
    expect(sockets[0]!.sent).toContainEqual({ type: "JOIN_ROOM", code: "ABC123", seatIndex: 2 });
  });

  it("says whether a chat message went: not before the server has welcomed the socket", () => {
    const { client, sockets } = buildHarness();
    expect(client.sendChat("good luck")).toBe(false);
    client.connect();
    sockets[0]!.open();
    expect(client.sendChat("good luck")).toBe(false);
    welcomeEmit(sockets[0]!);

    expect(client.sendChat("good luck")).toBe(true);
    expect(sockets[0]!.sent.filter(({ type }) => type === "SEND_CHAT")).toMatchObject([{ text: "good luck" }]);
  });

  it("includes roomId and turnId when submitting a bid for the active turn", () => {
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    sockets[0]!.emit({ type: "ROOM_JOINED", room: roomView("room-1") });
    sockets[0]!.emit(turnStarted(2, "turn-7"));

    client.submitBid(0);

    const bid = sockets[0]!.sent.find((message) => message.type === "SUBMIT_BID");
    expect(bid).toMatchObject({ type: "SUBMIT_BID", roomId: "room-1", turnId: "turn-7", bid: 0 });
  });

  it("drops a bid when there is no active turn", () => {
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);

    client.submitBid(3);
    expect(sockets[0]!.sentTypes()).not.toContain("SUBMIT_BID");
  });
});

describe("MultiplayerClient reconnect (8.1)", () => {
  it("reconnects with backoff after an unexpected close and resyncs the room", () => {
    const { client, sockets, runTimers } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    sockets[0]!.emit({ type: "ROOM_JOINED", room: roomView("room-1") });
    sockets[0]!.emit(turnStarted(4, "turn-1"));

    sockets[0]!.serverClose();
    expect(client.getView().connection).toBe("reconnecting");

    runTimers(); // izpilda reconnect timeri
    expect(sockets).toHaveLength(2);

    sockets[1]!.open();
    expect(sockets[1]!.sent[0]!.type).toBe("HELLO");
    expect(sockets[1]!.sent[0]!.reconnectToken).toBe("tok-1"); // saglabātais token

    welcomeEmit(sockets[1]!);
    // Pēc atkārtota WELCOME ar zināmu istabu → REQUEST_SNAPSHOT(lastSeq).
    const resync = sockets[1]!.sent.find((message) => message.type === "REQUEST_SNAPSHOT");
    expect(resync).toMatchObject({ type: "REQUEST_SNAPSHOT", roomId: "room-1", lastSeq: 4 });
  });

  it("does not reconnect after an explicit close()", () => {
    const { client, sockets, runTimers } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);

    client.close();
    sockets[0]!.serverClose();
    runTimers();

    expect(sockets).toHaveLength(1); // nav jauna savienojuma
  });

  it("ignores stale socket messages after an explicit close()", () => {
    const { client, sockets, views } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    const viewCountAfterWelcome = views.length;

    client.close();
    sockets[0]!.emit({ type: "ROOM_JOINED", room: roomView("room-1") });

    expect(views).toHaveLength(viewCountAfterWelcome);
    expect(client.getView().room).toBeUndefined();
  });

  it("stops reconnecting on PROTOCOL_VERSION_MISMATCH", () => {
    const { client, sockets, runTimers } = buildHarness();
    client.connect();
    sockets[0]!.open();
    sockets[0]!.emit({ type: "ERROR", code: "PROTOCOL_VERSION_MISMATCH", message: "bad version" });
    sockets[0]!.serverClose();
    runTimers();

    expect(client.getView().connection).toBe("error");
    expect(sockets).toHaveLength(1);
  });

  it("does not reconnect when superseded by another connection (close 4003)", () => {
    const { client, sockets, runTimers } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);

    sockets[0]!.serverClose(4003); // cits tabs pārņēma → superseded
    runTimers();

    expect(client.getView().connection).toBe("error");
    expect(sockets).toHaveLength(1); // nav ping-pong reconnect
  });
});

describe("MultiplayerClient liveness + recovery (8.1)", () => {
  it("sends PING on the heartbeat interval", () => {
    const { client, sockets, runTimers } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);

    runTimers(); // ping tick
    expect(sockets[0]!.sentTypes()).toContain("PING");
  });

  it("requests a snapshot when a GAME_EVENT seq gap appears", () => {
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    sockets[0]!.emit({ type: "ROOM_JOINED", room: roomView("room-1") });
    sockets[0]!.emit(turnStarted(5, "turn-1")); // seq 5
    sockets[0]!.emit(turnStarted(9, "turn-2")); // robs (5 → 9)

    const resync = sockets[0]!.sent.find((message) => message.type === "REQUEST_SNAPSHOT");
    expect(resync).toMatchObject({ type: "REQUEST_SNAPSHOT", roomId: "room-1", lastSeq: 5 });
  });

  it("deduplicates snapshot requests until recovery arrives", () => {
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    sockets[0]!.emit({ type: "ROOM_JOINED", room: roomView("room-1") });
    sockets[0]!.emit(turnStarted(5, "turn-1"));
    sockets[0]!.emit(turnStarted(9, "turn-2"));
    // Of a game that is on the room alone is no answer.
    sockets[0]!.emit({ type: "ROOM_JOINED", room: { ...roomView("room-1"), status: "IN_GAME" } });
    sockets[0]!.emit(turnStarted(12, "turn-3"));

    expect(snapshotRequests(sockets[0]!)).toEqual([
      { type: "REQUEST_SNAPSHOT", roomId: "room-1", lastSeq: 5 }
    ]);

    sockets[0]!.emit(snapshotEvent(12));
    sockets[0]!.emit(turnStarted(16, "turn-4"));

    expect(snapshotRequests(sockets[0]!)).toEqual([
      { type: "REQUEST_SNAPSHOT", roomId: "room-1", lastSeq: 5 },
      { type: "REQUEST_SNAPSHOT", roomId: "room-1", lastSeq: 12 }
    ]);
  });
});

describe("MultiplayerClient server-event validation (boundary)", () => {
  it("drops a malformed server event without breaking the view", () => {
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    expect(client.getView().connection).toBe("connected");

    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    // WELCOME ar iztrūkstošiem obligātajiem laukiem + pilnīgi nederīgs kadrs.
    sockets[0]!.handlers.onMessage(JSON.stringify({ type: "WELCOME" }));
    sockets[0]!.handlers.onMessage(JSON.stringify({ type: "NONSENSE", foo: 1 }));
    sockets[0]!.handlers.onMessage("{ not json");

    // View paliek nesalauzts (joprojām connected, identitāte saglabāta).
    expect(client.getView().connection).toBe("connected");
    expect(client.getView().identity?.displayId).toBe("#00001");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("still applies a valid event after dropping an invalid one", () => {
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    sockets[0]!.handlers.onMessage(JSON.stringify({ type: "STATE_SNAPSHOT" })); // nederīgs
    sockets[0]!.emit({ type: "ROOM_JOINED", room: roomView("room-1") }); // derīgs

    expect(client.getView().room?.id).toBe("room-1");
    warn.mockRestore();
  });

  it("re-requests a snapshot if an invalid event arrives mid-recovery (no wedge)", () => {
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    sockets[0]!.emit({ type: "ROOM_JOINED", room: roomView("room-1") });
    sockets[0]!.emit(turnStarted(5, "turn-1"));
    sockets[0]!.emit(turnStarted(9, "turn-2")); // robs → snapshot pieprasīts (recovery sākts)
    expect(snapshotRequests(sockets[0]!).length).toBe(1);

    // Recovery events ir bojāts → nomests. Bez atbloķēšanas snapshotRequest paliktu
    // iestrēdzis un klients nekad neatgūtos.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    sockets[0]!.handlers.onMessage(JSON.stringify({ type: "GAME_EVENT" })); // nederīgs

    expect(snapshotRequests(sockets[0]!).length).toBe(2); // recovery atkārtoti pieprasīts
    warn.mockRestore();
  });
});

describe("MultiplayerClient game-over return to lobby", () => {
  it("returnToLobby clears the room locally without sending LEAVE_ROOM", () => {
    // Pie GAME_OVER serveris jau iznīcina istabu un izņem spēlētāju
    // (RoomManager.destroyFinishedRoom). Tāpēc spēles-beigu "OK" NEDRĪKST sūtīt
    // LEAVE_ROOM (serveris atbildētu "is not in a room") — atgriežamies lobby lokāli.
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    sockets[0]!.emit({ type: "ROOM_JOINED", room: roomView("room-1") });
    expect(client.getView().room?.id).toBe("room-1");
    // Poda izmaksa pirms "OK": coinsWon iestatās; pēc returnToLobby tas jānotīra (citādi
    // "+N nopelnīts" paliktu nākamajai spēlei/sesijai — šis ceļš neemitē ROOM_LEFT).
    sockets[0]!.emit({ type: "WALLET_UPDATED", balance: 5350, coinsWon: 350 });
    expect(client.getView().coinsWon).toBe(350);

    client.returnToLobby();

    expect(sockets[0]!.sentTypes()).not.toContain("LEAVE_ROOM");
    expect(client.getView().room).toBeUndefined();
    expect(client.getView().coinsWon).toBeUndefined();
  });
});

describe("a press on a back with Crystal Eye", () => {
  it("goes out with the room and the turn, and says under what name; without a turn or a server that listens it does not go", () => {
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();
    const pressed = () => client.openEye({ seat: 2, back: 3 });
    const presses = () => sockets[0]!.sent.filter(({ type }) => type === "OPEN_EYE");
    welcomeEmit(sockets[0]!);
    sockets[0]!.emit({ type: "ROOM_JOINED", room: roomView("room-1") });
    expect([pressed(), presses()]).toEqual([undefined, []]);
    sockets[0]!.emit(turnStarted(2, "turn-7"));
    const requestId = pressed();
    expect(requestId).toEqual(expect.any(String));
    expect(presses()).toEqual([{ type: "OPEN_EYE", requestId, roomId: "room-1", turnId: "turn-7", seat: 2, back: 3 }]);
    sockets[0]!.serverClose();
    expect([pressed(), presses().length]).toEqual([undefined, 1]);
  });
});

describe("MultiplayerClient hint requests (B daļa)", () => {
  it("sends REQUEST_HINT with roomId and turnId for the active turn", () => {
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    sockets[0]!.emit({ type: "ROOM_JOINED", room: roomView("room-1") });
    sockets[0]!.emit(turnStarted(2, "turn-7"));

    const requestId = client.requestHint();

    const hint = sockets[0]!.sent.find((message) => message.type === "REQUEST_HINT");
    expect(hint).toMatchObject({ type: "REQUEST_HINT", roomId: "room-1", turnId: "turn-7" });
    expect(hint!.requestId).toBe(requestId);
  });

  it("is a no-op without an active turn (returns undefined, sends nothing)", () => {
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    sockets[0]!.emit({ type: "ROOM_JOINED", room: roomView("room-1") }); // nav turnStarted → nav turnId

    expect(client.requestHint()).toBeUndefined();
    expect(sockets[0]!.sentTypes()).not.toContain("REQUEST_HINT");
  });

  it("gives no name for a request that could not go: while the line is away, and before the server has welcomed the page again", () => {
    const { client, sockets, runTimers } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    sockets[0]!.emit({ type: "ROOM_JOINED", room: roomView("room-1") });
    sockets[0]!.emit(turnStarted(2, "turn-7"));
    const first = client.requestHint();

    sockets[0]!.serverClose();
    expect(client.requestHint(first)).toBeUndefined();
    runTimers();
    sockets[1]!.open();
    expect(client.requestHint(first)).toBeUndefined();
    welcomeEmit(sockets[1]!);
    // Asked again under its name: the server counts it once.
    expect(client.requestHint(first)).toBe(first);
    expect(sockets.flatMap(({ sent }) => sent).filter(({ type }) => type === "REQUEST_HINT").map(({ requestId }) => requestId)).toEqual([first, first]);
  });

  it("forwards HINT_GRANTED / HINT_DENIED to onHintResponse", () => {
    const received: Array<{ readonly type: string }> = [];
    const { client, sockets } = buildHarness({ onHintResponse: (event) => received.push(event) });
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);

    sockets[0]!.emit({
      type: "HINT_GRANTED",
      roomId: "room-1",
      requestId: "h1",
      turnId: "turn-7",
      hintsRemaining: 2
    });
    sockets[0]!.emit({
      type: "HINT_DENIED",
      roomId: "room-1",
      requestId: "h2",
      reason: "no_quota",
      hintsRemaining: 0
    });

    expect(received.map((event) => event.type)).toEqual(["HINT_GRANTED", "HINT_DENIED"]);
  });
});

describe("MultiplayerClient in a match that the player began with an earlier one", () => {
  /** What a player sends in a turn: the frames that carry a request id. */
  const pressesOfANewClient = (): ParsedMessage[] => {
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    sockets[0]!.emit({ type: "ROOM_JOINED", room: roomView("room-1") });
    sockets[0]!.emit(turnStarted(2, "turn-7"));
    client.submitBid(2);
    client.submitMove({ tile: { side1: 6, side2: 5 } });
    client.requestHint();
    client.sendChat("good luck");
    return sockets[0]!.sent.filter((message) => "requestId" in message);
  };

  it("sends no press under a request id used before the page was loaded again or the session taken back", () => {
    // The server keeps the ids for the whole match: one that it knows is the same press sent again, and is not carried out.
    const sent = [...pressesOfANewClient(), ...pressesOfANewClient()];

    expect(sent.map(({ type }) => type)).toEqual([...Array(2)].flatMap(() => ["SUBMIT_BID", "SUBMIT_MOVE", "REQUEST_HINT", "SEND_CHAT"]));
    expect(sent.filter((message) => !clientMessageSchema.safeParse(message).success)).toEqual([]);
    expect(new Set(sent.map(({ requestId }) => requestId)).size).toBe(sent.length);
  });
});

// ---- helperi ----

function welcomeEmit(socket: FakeSocket): void {
  socket.emit({
    type: "WELCOME",
    sessionId: "s1",
    playerId: "client-A",
    displayId: "#00001",
    reconnectToken: "tok-1",
    serverNow: 1
  });
}

describe("MultiplayerClient carries the Weekly Cup's frames on the same socket", () => {
  it("names the cup's capability in HELLO only when asked to", () => {
    const plain = buildHarness();
    plain.client.connect();
    plain.sockets[0]!.open();
    expect(plain.sockets[0]!.sent[0]).not.toHaveProperty("capabilities");

    const withCup = buildHarness({ capabilities: ["cup1"] });
    withCup.client.connect();
    withCup.sockets[0]!.open();
    expect(withCup.sockets[0]!.sent[0]).toMatchObject({ type: "HELLO", capabilities: ["cup1"] });
  });

  it("hands a CUP_ frame to the cup and leaves the game's view as it was", () => {
    const frames: unknown[] = [];
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { client, sockets, views } = buildHarness({ onCupFrame: (frame) => frames.push(frame) });
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    const viewsBefore = views.length;
    const viewBefore = client.getView();

    const snapshot = { type: "CUP_SNAPSHOT", topic: "me", v: 7, now: 5, data: { status: "x" } };
    sockets[0]!.handlers.onMessage(JSON.stringify(snapshot));

    expect(frames).toEqual([snapshot]);
    expect(client.getView()).toBe(viewBefore);
    expect(views).toHaveLength(viewsBefore);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("counts a CUP_ frame as a sign of life: the socket is not dropped after a PING", () => {
    const { client, sockets, runTimers } = buildHarness({ onCupFrame: () => undefined });
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    runTimers(); // the PING goes out; the pong wait starts
    sockets[0]!.handlers.onMessage(JSON.stringify({ type: "CUP_DELTA", topic: "summary", v: 2, from: 1, ops: [] }));
    runTimers(); // the pong wait would drop the socket now, had nothing come

    expect(sockets[0]!.closed).toBe(false);
    expect(sockets).toHaveLength(1);
  });

  it("sends a cup frame only on a socket the server has welcomed", () => {
    const { client, sockets } = buildHarness({ capabilities: ["cup1"] });
    const subscribe: CupClientFrame = { type: "CUP_SUBSCRIBE", topics: ["summary"] };

    expect(client.sendCup(subscribe)).toBe(false);
    client.connect();
    sockets[0]!.open();
    expect(client.sendCup(subscribe)).toBe(false);
    welcomeEmit(sockets[0]!);

    expect(client.sendCup(subscribe)).toBe(true);
    expect(sockets[0]!.sent.at(-1)).toEqual(subscribe);
  });
});

describe("MultiplayerClient carries Classic Domino's frames on the same socket", () => {
  it("hands a CLASSIC_ frame to Classic, never to the cup or the game", () => {
    const classicFrames: unknown[] = [];
    const cupFrames: unknown[] = [];
    const { client, sockets } = buildHarness({ onClassicFrame: (frame) => classicFrames.push(frame), onCupFrame: (frame) => cupFrames.push(frame) });
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    const viewBefore = client.getView();

    const rooms = { type: "CLASSIC_ROOMS", serverNow: 5, rooms: [] };
    sockets[0]!.handlers.onMessage(JSON.stringify(rooms));

    expect(classicFrames).toEqual([rooms]);
    expect(cupFrames).toEqual([]);
    expect(client.getView()).toBe(viewBefore);
  });

  it("passes over a frame nobody here reads, whosever it is, without a word", () => {
    const warned = vi.spyOn(console, "warn");
    const { client, sockets } = buildHarness();
    client.connect();
    sockets[0]!.open();
    welcomeEmit(sockets[0]!);
    const viewBefore = client.getView();

    for (const type of ["CUP_SNAPSHOT", "CLASSIC_ROOMS", "LEAGUE_TABLE", "SOCIAL_STATE"]) sockets[0]!.handlers.onMessage(JSON.stringify({ type }));

    expect(client.getView()).toBe(viewBefore);
    expect(warned).not.toHaveBeenCalled();
    warned.mockRestore();
  });

  it("sends a Classic frame only on a socket the server has welcomed", () => {
    const { client, sockets } = buildHarness({ capabilities: ["classic1"] });
    expect(client.sendClassic({ type: "CLASSIC_LIST_SUBSCRIBE" })).toBe(false);
    client.connect();
    sockets[0]!.open();
    expect(sockets[0]!.sent[0]).toMatchObject({ type: "HELLO", capabilities: ["classic1"] });
    expect(client.sendClassic({ type: "CLASSIC_LIST_SUBSCRIBE" })).toBe(false);
    welcomeEmit(sockets[0]!);

    expect(client.sendClassic({ type: "CLASSIC_LIST_SUBSCRIBE" })).toBe(true);
    expect(sockets[0]!.sent.at(-1)).toEqual({ type: "CLASSIC_LIST_SUBSCRIBE" });
  });
});

function roomView(id: string) {
  return {
    id,
    code: "CODE",
    visibility: "public" as const,
    isPrivate: false,
    status: "WAITING" as const,
    seatsFilled: 1,
    seatsTotal: 4,
    hostDisplayId: "#00001",
    createdAt: 0,
    expiresAt: 0,
    numberOfRounds: 7,
    entryFee: 0,
    pot: 0,
    seats: []
  };
}

function turnStarted(seq: number, turnId: string): ServerEvent {
  return {
    type: "GAME_EVENT",
    roomId: "room-1",
    seq,
    event: {
      type: "TURN_STARTED",
      gameId: "room-1",
      eventSeq: seq,
      turn: {
        turnId,
        playerId: "1",
        startedAt: 1000,
        deadlineAt: 11_000,
        allowedActionTypes: ["SUBMIT_BID"],
        phase: "bidding"
      }
    },
    serverNow: 1
  } as ServerEvent;
}

function snapshotEvent(seq: number): ServerEvent {
  return {
    type: "STATE_SNAPSHOT",
    roomId: "room-1",
    seq,
    snapshot: { hand: [], turnId: "turn-snapshot" },
    serverNow: 1
  } as unknown as ServerEvent;
}

function snapshotRequests(socket: FakeSocket): ParsedMessage[] {
  return socket.sent.filter((message) => message.type === "REQUEST_SNAPSHOT");
}
