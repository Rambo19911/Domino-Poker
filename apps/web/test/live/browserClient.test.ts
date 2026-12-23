// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";

import { browserClient } from "../../lib/live/browserConnection";

/** The browser's socket, as far as the app's client uses it: what it sent, and a way to answer. */
class StubSocket {
  static readonly OPEN = 1;
  static last: StubSocket | null = null;
  readonly sent: unknown[] = [];
  readyState = 0;
  private readonly listeners = new Map<string, ((event: { data?: string; code?: number }) => void)[]>();

  constructor(readonly url: string) {
    StubSocket.last = this;
  }

  addEventListener(type: string, listener: (event: { data?: string; code?: number }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }

  close(): void {
    this.readyState = 3;
  }

  fire(type: string, event: { data?: string; code?: number } = {}): void {
    if (type === "open") this.readyState = StubSocket.OPEN;
    (this.listeners.get(type) ?? []).forEach((listener) => listener(event));
  }
}

const hooks = { onView: () => undefined, onCupFrame: () => undefined, onClassicFrame: () => undefined, onHintResponse: () => undefined, onReaction: () => undefined, onServerRestart: () => undefined };

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("the browser's game client", () => {
  it("says hello with the account's token and this browser's reconnect token, and keeps the one the server gives", () => {
    vi.stubGlobal("WebSocket", StubSocket);
    window.localStorage.setItem("domino-poker-reconnect-token", "kept-token");

    const client = browserClient(hooks, "account-token");
    client.connect();
    StubSocket.last!.fire("open");

    expect(StubSocket.last!.sent[0]).toMatchObject({ type: "HELLO", authToken: "account-token", reconnectToken: "kept-token" });
    StubSocket.last!.fire("message", { data: JSON.stringify({ type: "WELCOME", sessionId: "s", playerId: "p", displayId: "#1", reconnectToken: "new-token", serverNow: 1 }) });
    expect(window.localStorage.getItem("domino-poker-reconnect-token")).toBe("new-token");
    client.close();
  });

  it("says hello with no tokens for a guest in a browser the server has not seen", () => {
    vi.stubGlobal("WebSocket", StubSocket);

    const client = browserClient(hooks, null);
    client.connect();
    StubSocket.last!.fire("open");

    const hello = StubSocket.last!.sent[0] as Record<string, unknown>;
    expect(hello.type).toBe("HELLO");
    expect(hello.authToken).toBeUndefined();
    expect(hello.reconnectToken).toBeUndefined();
    client.close();
  });
});
