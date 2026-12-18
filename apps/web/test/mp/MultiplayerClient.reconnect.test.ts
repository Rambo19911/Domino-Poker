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
  serverClose(code?: number): void {
    this.handlers.onClose(code);
  }
}

interface Timer {
  readonly id: number;
  readonly dueAt: number;
  readonly delayMs: number;
  readonly run: () => void;
}

/**
 * Klients ar virtuālu pulksteni: timeri izpildās tikai ar `advance(ms)`, to termiņu secībā —
 * tāpēc tests redz gan to, KAD klients kaut ko dara, gan to, cik timeru vispār gaida.
 */
function buildHarness(overrides: Partial<MultiplayerClientOptions> = {}) {
  const sockets: FakeSocket[] = [];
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
