import type { ServerEvent } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import {
  MultiplayerClient,
  type ClientSocket,
  type ClientSocketHandlers,
  type ConnectivityHandlers,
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

  welcome(): void {
    this.emit({
      type: "WELCOME",
      sessionId: "s1",
      playerId: "client-A",
      displayId: "#00001",
      reconnectToken: "tok-1",
      serverNow: 1
    });
  }

  pong(): void {
    this.emit({ type: "PONG", clientTime: 0, serverNow: 0 });
  }

  serverClose(code?: number): void {
    this.handlers.onClose(code);
  }

  count(type: string): number {
    return this.sent.filter((message) => message.type === type).length;
  }
}

interface Timer {
  readonly id: number;
  readonly dueAt: number;
  readonly delayMs: number;
  readonly run: () => void;
}

// Klienta noklusējuma skaitļi, kā tos redz spēlētājs (testi tos nepārraksta, lai tie būtu piesieti).
const PING_INTERVAL_MS = 15_000;
const PONG_TIMEOUT_MS = 5_000;
const HANDSHAKE_TIMEOUT_MS = 10_000;
/** Pirmā reconnect aizkave ar nejaušības avotu 0 (`shortestDelays`): puse no 500 ms. */
const FIRST_RECONNECT_DELAY_MS = 250;
const shortestDelays = { random: () => 0 };

/**
 * Klients ar virtuālu pulksteni: timeri izpildās tikai ar `advance(ms)`, to termiņu secībā —
 * tāpēc tests redz gan to, KAD klients kaut ko dara, gan to, cik timeru vispār gaida.
 */
function buildHarness(overrides: Partial<MultiplayerClientOptions> = {}) {
  const sockets: FakeSocket[] = [];
  let token: string | undefined;
  let nowMs = 0;
  let timerSeq = 0;
  let timers: Timer[] = [];
  /** Pārlūka notikumu klausītāji; `undefined`, kamēr klients neklausās (kā pēc removeEventListener). */
  let watched: ConnectivityHandlers | undefined;

  const client = new MultiplayerClient({
    url: "ws://test/ws",
    clientId: "client-A",
    clientBuild: "test",
    socketFactory: (_url, handlers) => {
      const socket = new FakeSocket(handlers);
      sockets.push(socket);
      return socket;
    },
    onView: () => undefined,
    getReconnectToken: () => token,
    onReconnectToken: (next) => {
      token = next;
    },
    now: () => nowMs,
    setTimeoutFn: (run, delayMs) => {
      timerSeq += 1;
      timers.push({ id: timerSeq, dueAt: nowMs + delayMs, delayMs, run });
      return timerSeq as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeoutFn: (handle) => {
      timers = timers.filter((timer) => timer.id !== (handle as unknown as number));
    },
    watchConnectivity: (handlers) => {
      watched = handlers;
      return () => {
        watched = undefined;
      };
    },
    ...overrides
  });

  /** Pavirza laiku par `ms`, izpildot katru timeri tā termiņā (arī tos, kas ieplānoti pa ceļam). */
  const advance = (ms: number): void => {
    const end = nowMs + ms;
    for (;;) {
      const next = timers
        .filter((timer) => timer.dueAt <= end)
        .sort((a, b) => a.dueAt - b.dueAt || a.id - b.id)[0];
      if (next === undefined) break;
      timers = timers.filter((timer) => timer !== next);
      nowMs = next.dueAt;
      next.run();
    }
    nowMs = end;
  };

  return {
    client,
    sockets,
    advance,
    pendingDelays: (): number[] => timers.map((timer) => timer.delayMs),
    /** Pārlūka notikumi; nesasniedz klientu, kas vairs neklausās. */
    browser: {
      online: (): void => watched?.onOnline(),
      visible: (): void => watched?.onVisible(),
      isWatched: (): boolean => watched !== undefined
    }
  };
}

/** Savienojums neizdodas `attempts` reizes pēc kārtas; atgriež aizkavi pirms katra mēģinājuma. */
function delaysOfFailedAttempts(random: number, attempts: number): number[] {
  const { client, sockets, advance, pendingDelays } = buildHarness({ random: () => random });
  client.connect();
  const delays: number[] = [];
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    sockets[attempt]!.serverClose();
    const [delay] = pendingDelays();
    delays.push(delay!);
    advance(delay!);
  }
  return delays;
}

describe("MultiplayerClient reconnect jitter", () => {
  // Šodienas (pirms jitter) aizkaves; pēdējā atkārtojas visiem tālākajiem mēģinājumiem.
  const todaysDelays = [500, 1_000, 2_000, 4_000, 8_000, 8_000];

  it("waits half of today's delay when the random source returns 0", () => {
    expect(delaysOfFailedAttempts(0, 6)).toEqual([250, 500, 1_000, 2_000, 4_000, 4_000]);
  });

  it("never waits longer than today's delay, even just under the top of the random source", () => {
    const delays = delaysOfFailedAttempts(0.999_999, 6);

    delays.forEach((delay, attempt) => {
      expect(delay).toBeLessThan(todaysDelays[attempt]!);
      expect(delay).toBeGreaterThan(todaysDelays[attempt]! * 0.99);
    });
  });

  it("spreads two clients that drew different random values", () => {
    const [first] = delaysOfFailedAttempts(0.2, 1);
    const [second] = delaysOfFailedAttempts(0.8, 1);

    expect(first).toBe(300);
    expect(second).toBe(450);
  });

  it("draws from a real random source when none is injected", () => {
    const firstDelays = Array.from({ length: 20 }, () => {
      const { client, sockets, pendingDelays } = buildHarness();
      client.connect();
      sockets[0]!.serverClose();
      return pendingDelays()[0]!;
    });

    for (const delay of firstDelays) {
      expect(delay).toBeGreaterThanOrEqual(250);
      expect(delay).toBeLessThan(500);
    }
    expect(new Set(firstDelays).size).toBeGreaterThan(1);
  });
});

/** Savienots un sveikts klients: viens atvērts socket, kas zina `tok-1`. */
function connectedHarness(overrides: Partial<MultiplayerClientOptions> = {}) {
  const harness = buildHarness({ ...shortestDelays, ...overrides });
  harness.client.connect();
  harness.sockets[0]!.open();
  harness.sockets[0]!.welcome();
  return harness;
}

describe("MultiplayerClient waiting to reconnect", () => {
  it("stays closed when the user closes during the wait", () => {
    const { client, sockets, advance, pendingDelays } = connectedHarness();
    sockets[0]!.serverClose();
    expect(pendingDelays()).toEqual([FIRST_RECONNECT_DELAY_MS]);

    client.close();

    expect(pendingDelays()).toEqual([]);
    advance(60_000);
    expect(sockets).toHaveLength(1);
  });
});

describe("MultiplayerClient liveness: a PING must be answered", () => {
  it("drops a socket that stays silent after a PING and reconnects like any lost connection", () => {
    const { client, sockets, advance, pendingDelays } = connectedHarness();

    advance(PING_INTERVAL_MS);
    expect(sockets[0]!.count("PING")).toBe(1);

    advance(PONG_TIMEOUT_MS - 1);
    expect(sockets[0]!.closed).toBe(false);
    expect(client.getView().connection).toBe("connected");

    advance(1);
    expect(sockets[0]!.closed).toBe(true);
    expect(client.getView().connection).toBe("reconnecting");
    expect(pendingDelays()).toEqual([FIRST_RECONNECT_DELAY_MS]);

    advance(FIRST_RECONNECT_DELAY_MS);
    expect(sockets).toHaveLength(2);
    sockets[1]!.open();
    expect(sockets[1]!.sent[0]).toMatchObject({ type: "HELLO", reconnectToken: "tok-1" });
    sockets[1]!.welcome();
    expect(client.getView().connection).toBe("connected");
  });

  it("keeps a socket that answers every PING", () => {
    const { client, sockets, advance } = connectedHarness();

    for (let ping = 0; ping < 8; ping += 1) {
      advance(PING_INTERVAL_MS);
      sockets[0]!.pong();
    }
    advance(PING_INTERVAL_MS - 1);

    expect(sockets[0]!.count("PING")).toBe(8);
    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.closed).toBe(false);
    expect(client.getView().connection).toBe("connected");
  });

  it.each([
    ["another server event", JSON.stringify({ type: "LOBBY_STATE", rooms: [], onlineCount: 1 })],
    ["a frame the client cannot parse", "{ not json"]
  ])("takes %s as proof of life, not only a PONG", (_name, frame) => {
    const { sockets, advance } = connectedHarness();

    advance(PING_INTERVAL_MS);
    sockets[0]!.handlers.onMessage(frame);
    advance(PING_INTERVAL_MS - 1);

    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.closed).toBe(false);
  });

  it("ignores the dropped socket afterwards: its late close opens nothing more", () => {
    const { client, sockets, advance } = connectedHarness();
    advance(PING_INTERVAL_MS + PONG_TIMEOUT_MS + FIRST_RECONNECT_DELAY_MS);
    expect(sockets).toHaveLength(2);

    sockets[0]!.pong();
    sockets[0]!.serverClose(1006);
    // Within the new socket's handshake window: anything opened now would be the old socket's doing.
    advance(HANDSHAKE_TIMEOUT_MS - 1);

    expect(sockets).toHaveLength(2);
    expect(sockets[1]!.closed).toBe(false);
    expect(client.getView().connection).toBe("reconnecting");
  });

  it("reconnects once when the server closes the socket while a PONG is awaited", () => {
    const { sockets, advance } = connectedHarness();

    advance(PING_INTERVAL_MS);
    sockets[0]!.serverClose(4002);
    advance(FIRST_RECONNECT_DELAY_MS + HANDSHAKE_TIMEOUT_MS - 1);

    expect(sockets).toHaveLength(2);
    expect(sockets[1]!.closed).toBe(false);
  });

  it("stays closed when the user closes while a PONG is awaited", () => {
    const { client, sockets, advance, pendingDelays } = connectedHarness();

    advance(PING_INTERVAL_MS);
    client.close();

    expect(pendingDelays()).toEqual([]);
    advance(60_000);
    expect(sockets).toHaveLength(1);
  });
});

/** Klients, kas zaudējis savienojumu un gaida pirmo reconnect (viens timeris, nav socketa). */
function waitingHarness() {
  const harness = connectedHarness();
  harness.sockets[0]!.serverClose();
  return harness;
}

describe("MultiplayerClient when the browser says the network is back (online)", () => {
  it("reconnects at once, and the timer it was waiting on never opens another socket", () => {
    const { sockets, advance, pendingDelays, browser } = waitingHarness();

    browser.online();

    expect(sockets).toHaveLength(2);
    expect(pendingDelays()).toEqual([HANDSHAKE_TIMEOUT_MS]);
    advance(HANDSHAKE_TIMEOUT_MS - 1);
    expect(sockets).toHaveLength(2);
  });

  /** Tīkls ir prom: savienojums neizdodas piecas reizes, un klients gaida jau 4 s soli. */
  function afterFiveFailedAttempts() {
    const harness = waitingHarness();
    for (const delay of [250, 500, 1_000, 2_000]) {
      harness.advance(delay);
      harness.sockets.at(-1)!.serverClose();
    }
    expect(harness.pendingDelays()).toEqual([4_000]);
    return harness;
  }

  it("keeps today's pace while the network is down, then starts over from the shortest delay", () => {
    const { sockets, pendingDelays, browser } = afterFiveFailedAttempts();

    browser.online();
    expect(sockets).toHaveLength(6);

    // `online` mēdz pienākt mirkli pirms tīkls tiešām strādā: arī šis mēģinājums neizdodas.
    sockets[5]!.serverClose();
    expect(pendingDelays()).toEqual([FIRST_RECONNECT_DELAY_MS]);
  });

  it("does not forget failed attempts just because the page became visible", () => {
    const { sockets, pendingDelays, browser } = afterFiveFailedAttempts();

    browser.visible();
    expect(sockets).toHaveLength(6);

    sockets[5]!.serverClose();
    expect(pendingDelays()).toEqual([4_000]);
  });

  it("checks an open socket, because the path it used may be gone", () => {
    const { sockets, advance, browser } = connectedHarness();

    browser.online();
    expect(sockets[0]!.count("PING")).toBe(1);

    advance(PONG_TIMEOUT_MS);
    expect(sockets[0]!.closed).toBe(true);
  });
});

describe("MultiplayerClient when the page is visible again", () => {
  it("reconnects at once if it was waiting, and the old timer never opens another socket", () => {
    const { sockets, advance, pendingDelays, browser } = waitingHarness();

    browser.visible();

    expect(sockets).toHaveLength(2);
    expect(pendingDelays()).toEqual([HANDSHAKE_TIMEOUT_MS]);
    advance(HANDSHAKE_TIMEOUT_MS - 1);
    expect(sockets).toHaveLength(2);
  });

  it("sends a PING at once on an open socket and drops it when nothing answers", () => {
    const { client, sockets, advance, pendingDelays, browser } = connectedHarness();
    advance(1_000);

    browser.visible();
    expect(sockets[0]!.count("PING")).toBe(1);

    advance(PONG_TIMEOUT_MS - 1);
    expect(sockets[0]!.closed).toBe(false);

    advance(1);
    expect(sockets[0]!.closed).toBe(true);
    expect(client.getView().connection).toBe("reconnecting");
    expect(pendingDelays()).toEqual([FIRST_RECONNECT_DELAY_MS]);

    advance(FIRST_RECONNECT_DELAY_MS);
    expect(sockets).toHaveLength(2);
    sockets[1]!.open();
    expect(sockets[1]!.sent[0]).toMatchObject({ type: "HELLO", reconnectToken: "tok-1" });
  });

  it("does nothing more when the PONG comes in time", () => {
    const { client, sockets, advance, browser } = connectedHarness();
    advance(1_000);

    browser.visible();
    advance(100);
    sockets[0]!.pong();
    advance(PING_INTERVAL_MS - 1_101);

    expect(sockets[0]!.count("PING")).toBe(1);
    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.closed).toBe(false);
    expect(client.getView().connection).toBe("connected");
  });

  it("opens no second socket on a healthy connection, however often the page comes back", () => {
    const { client, sockets, advance, browser } = connectedHarness();
    sockets[0]!.emit({ type: "LOBBY_STATE", rooms: [], onlineCount: 1 });

    // Divas atgriešanās, pirms pienāk pirmā atbilde; tad viena atbilde.
    browser.visible();
    advance(1_000);
    browser.visible();
    sockets[0]!.pong();
    advance(PING_INTERVAL_MS - 1_001);

    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.closed).toBe(false);
    expect(client.getView().connection).toBe("connected");
  });

  it("counts the wait from the first unanswered PING, so coming back again cannot postpone it", () => {
    const { sockets, advance, browser } = connectedHarness();

    browser.visible();
    advance(3_000);
    browser.visible();
    advance(PONG_TIMEOUT_MS - 3_000 - 1);
    expect(sockets[0]!.closed).toBe(false);

    advance(1);
    expect(sockets[0]!.closed).toBe(true);
  });

  it("leaves a handshake alone: no second socket, and no PING before WELCOME", () => {
    const { client, sockets, pendingDelays, browser } = buildHarness(shortestDelays);
    client.connect();

    browser.visible();
    browser.online();
    expect(sockets).toHaveLength(1);

    sockets[0]!.open();
    browser.visible();
    browser.online();

    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.sent.map((message) => message.type)).toEqual(["HELLO"]);
    expect(pendingDelays()).toEqual([HANDSHAKE_TIMEOUT_MS, PING_INTERVAL_MS]);
  });

  it.each([
    ["online then visible", ["online", "visible"] as const],
    ["visible then online", ["visible", "online"] as const]
  ])("opens one socket when both events arrive together (%s)", (_name, events) => {
    const { sockets, advance, pendingDelays, browser } = waitingHarness();

    for (const event of events) browser[event]();

    expect(sockets).toHaveLength(2);
    expect(pendingDelays()).toEqual([HANDSHAKE_TIMEOUT_MS]);
    advance(HANDSHAKE_TIMEOUT_MS - 1);
    expect(sockets).toHaveLength(2);
  });
});

describe("MultiplayerClient gives up a handshake that never ends", () => {
  // A proxy can hold an upgrade without an answer, and a phone can lose its network mid-handshake:
  // the browser itself may wait for minutes. Nothing else would end such an attempt, because
  // `visible` and `online` leave a handshake alone.
  it.each([
    ["the socket never opens", (_socket: FakeSocket) => undefined],
    ["the socket opens, but WELCOME never comes", (socket: FakeSocket) => socket.open()]
  ])("drops it after %s for 10 s, and tries again", (_name, reach) => {
    const { client, sockets, advance } = buildHarness(shortestDelays);
    client.connect();
    reach(sockets[0]!);

    advance(HANDSHAKE_TIMEOUT_MS - 1);
    expect(sockets[0]!.closed).toBe(false);
    advance(1);
    expect(sockets[0]!.closed).toBe(true);

    advance(FIRST_RECONNECT_DELAY_MS);
    expect(sockets).toHaveLength(2);
  });

  it("keeps a socket welcomed in time, and its late close of the dropped one opens nothing", () => {
    const { client, sockets, advance, pendingDelays } = buildHarness(shortestDelays);
    client.connect();
    sockets[0]!.open();
    advance(HANDSHAKE_TIMEOUT_MS - 1);
    sockets[0]!.welcome();

    expect(pendingDelays()).toEqual([PING_INTERVAL_MS]);
    advance(1);
    expect(sockets[0]!.closed).toBe(false);
    expect(sockets).toHaveLength(1);
  });

  it("opens nothing more when the dropped socket's own close arrives later", () => {
    const { client, sockets, advance } = buildHarness(shortestDelays);
    client.connect();
    advance(HANDSHAKE_TIMEOUT_MS);
    sockets[0]!.serverClose();

    advance(FIRST_RECONNECT_DELAY_MS);
    expect(sockets).toHaveLength(2);
    advance(HANDSHAKE_TIMEOUT_MS - 1);
    expect(sockets).toHaveLength(2);
  });

  it("forgets the handshake deadline of a socket that closed by itself, so it reconnects once", () => {
    const { client, sockets, advance, pendingDelays } = buildHarness({ random: () => 0.999 });
    client.connect();
    advance(HANDSHAKE_TIMEOUT_MS - 100);
    sockets[0]!.serverClose();

    expect(pendingDelays()).toHaveLength(1);
    advance(HANDSHAKE_TIMEOUT_MS - 1);
    expect(sockets).toHaveLength(2);
  });

  it("holds no handshake timer once the user has closed", () => {
    const { client, sockets, advance, pendingDelays } = buildHarness(shortestDelays);
    client.connect();
    client.close();

    expect(pendingDelays()).toEqual([]);
    advance(60_000);
    expect(sockets).toHaveLength(1);
  });
});

describe("MultiplayerClient stops listening to the browser when it stops for good", () => {
  it("listens from connect() on", () => {
    const { client, browser } = buildHarness();
    client.connect();

    expect(browser.isWatched()).toBe(true);
  });

  it("removes its listeners on a user close; an event already on its way does nothing", () => {
    let late: ConnectivityHandlers | undefined;
    let removed = false;
    const { client, sockets, advance, pendingDelays } = buildHarness({
      ...shortestDelays,
      watchConnectivity: (handlers) => {
        late = handlers;
        return () => {
          removed = true;
        };
      }
    });
    client.connect();
    sockets[0]!.open();
    sockets[0]!.welcome();

    client.close();
    expect(removed).toBe(true);

    late!.onOnline();
    late!.onVisible();

    expect(pendingDelays()).toEqual([]);
    advance(60_000);
    expect(sockets).toHaveLength(1);
    expect(sockets[0]!.count("PING")).toBe(0);
  });

  it("removes its listeners when another tab takes over (close 4003)", () => {
    const { sockets, browser } = connectedHarness();

    sockets[0]!.serverClose(4003);

    expect(browser.isWatched()).toBe(false);
  });

  it("comes back after a close whose code it was not told to stop on, as a refused session of the games always did", () => {
    const { sockets, advance } = connectedHarness();

    sockets[0]!.serverClose(4004);
    advance(FIRST_RECONNECT_DELAY_MS);

    expect(sockets).toHaveLength(2);
  });

  it("waits up to a minute when it was refused at the door, each time, and goes on once it is let in", () => {
    const { client, sockets, advance } = buildHarness({ random: () => 0 });
    client.connect();
    for (let refusals = 1; refusals <= 3; refusals += 1) {
      sockets.at(-1)!.open();
      sockets.at(-1)!.emit({ type: "ERROR", code: "RATE_LIMITED", message: "Too many new guests came from your address." });
      sockets.at(-1)!.serverClose(4006);
      expect(client.getView()).toMatchObject({ connection: "reconnecting", lastError: { code: "RATE_LIMITED" } });
      advance(29_999);
      expect(sockets).toHaveLength(refusals);
      advance(1);
      expect(sockets).toHaveLength(refusals + 1);
    }
    sockets.at(-1)!.open();
    sockets.at(-1)!.welcome();
    expect(client.getView().connection).toBe("connected");
  });

  it("comes back at once, as before, when it was let in and then sent too much", () => {
    const { sockets, advance } = connectedHarness();
    sockets[0]!.serverClose(4006);
    advance(FIRST_RECONNECT_DELAY_MS);
    expect(sockets).toHaveLength(2);
  });

  it("stays closed after a code it was told to stop on, also when the page is seen or online again", () => {
    const { client, sockets, advance, browser, pendingDelays } = connectedHarness({ stopOn: [4004, 4008] });

    sockets[0]!.serverClose(4008);
    browser.visible();
    browser.online();
    advance(3_600_000);

    expect(sockets).toHaveLength(1);
    expect(client.getView().connection).toBe("error");
    expect(browser.isWatched()).toBe(false);
    expect(pendingDelays()).toEqual([]);
  });

  it("removes its listeners on a protocol version mismatch", () => {
    const { sockets, browser } = connectedHarness();

    sockets[0]!.emit({ type: "ERROR", code: "PROTOCOL_VERSION_MISMATCH", message: "bad version" });

    expect(browser.isWatched()).toBe(false);
  });
});
