import type { ServerEvent } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import {
  MultiplayerClient,
  type ClientSocket,
  type ClientSocketHandlers,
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
    pendingDelays: (): number[] => timers.map((timer) => timer.delayMs)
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
function connectedHarness() {
  const harness = buildHarness(shortestDelays);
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
    advance(60_000);

    expect(sockets).toHaveLength(2);
    expect(sockets[1]!.closed).toBe(false);
    expect(client.getView().connection).toBe("reconnecting");
  });

  it("reconnects once when the server closes the socket while a PONG is awaited", () => {
    const { sockets, advance } = connectedHarness();

    advance(PING_INTERVAL_MS);
    sockets[0]!.serverClose(4002);
    advance(60_000);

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
