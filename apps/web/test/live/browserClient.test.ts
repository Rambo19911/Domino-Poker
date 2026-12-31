// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";

import { browserClient } from "../../lib/live/browserConnection";

import { StubSocket, stubSockets } from "./stubSocket";

const hooks = { onView: () => undefined, onCupFrame: () => undefined, onClassicFrame: () => undefined, onLeagueFrame: () => undefined, onSocialFrame: () => undefined, onHintResponse: () => undefined, onReaction: () => undefined, onServerRestart: () => undefined };

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("the browser's game client", () => {
  it("says hello with the account's token and this browser's reconnect token, and keeps the one the server gives", () => {
    stubSockets();
    window.localStorage.setItem("domino-poker-reconnect-token", "kept-token");

    const client = browserClient(hooks, "account-token");
    client.connect();
    StubSocket.last.fire("open");

    expect(StubSocket.last.sent[0]).toMatchObject({ type: "HELLO", authToken: "account-token", reconnectToken: "kept-token", capabilities: expect.arrayContaining(["league1"]) });
    StubSocket.last.fire("message", { data: JSON.stringify({ type: "WELCOME", sessionId: "s", playerId: "p", displayId: "#1", reconnectToken: "new-token", serverNow: 1 }) });
    expect(window.localStorage.getItem("domino-poker-reconnect-token")).toBe("new-token");
    client.close();
  });

  it("says hello with no tokens for a guest in a browser the server has not seen", () => {
    stubSockets();

    const client = browserClient(hooks, null);
    client.connect();
    StubSocket.last.fire("open");

    const hello = StubSocket.last.sent[0]!;
    expect(hello.type).toBe("HELLO");
    expect(hello.authToken).toBeUndefined();
    expect(hello.reconnectToken).toBeUndefined();
    client.close();
  });
});
