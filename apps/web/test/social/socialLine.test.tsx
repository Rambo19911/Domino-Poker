// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SocialLineProvider } from "../../lib/social/SocialLineProvider";
import { StubSocket, stubSockets } from "../live/stubSocket";

const MINUTE = 60_000;

/** Another tab is in front of the page, or the page is in front again. */
function look(state: "hidden" | "visible"): void {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
}

const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));

function mount(token: string | null) {
  const { rerender, unmount } = render(<SocialLineProvider token={token}>{null}</SocialLineProvider>);
  return { unmount, become: (next: string | null) => rerender(<SocialLineProvider token={next}>{null}</SocialLineProvider>) };
}

const hello = (socket: StubSocket) => socket.sent.find(({ type }) => type === "HELLO");
const pings = (socket: StubSocket) => socket.sent.filter(({ type }) => type === "PING").length;

beforeEach(() => {
  vi.useFakeTimers();
  stubSockets();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("who has a line", () => {
  it("is not opened for a guest", () => {
    mount(null);
    look("hidden");
    look("visible");
    pass(60 * MINUTE);
    expect(StubSocket.all).toHaveLength(0);
  });

  it("is opened as soon as there is an account, beside the games' connection, and closed as the account leaves", () => {
    const page = mount(null);
    page.become("token-1");
    StubSocket.last.up();

    expect(StubSocket.last.url).toMatch(/\/ws\/social$/);
    expect(hello(StubSocket.last)).toMatchObject({ authToken: "token-1" });

    page.become(null);
    expect(StubSocket.last.closed).toBe(true);
    pass(60 * MINUTE);
    expect(StubSocket.all).toHaveLength(1);
  });

  it("is another one for another account", () => {
    const page = mount("token-1");
    StubSocket.last.up();

    page.become("token-2");
    StubSocket.last.up();

    expect(StubSocket.all.map((socket) => [hello(socket)!.authToken, socket.closed])).toEqual([["token-1", true], ["token-2", false]]);
  });

  it("goes with the page's game, and leaves nothing behind that opens it again", () => {
    for (const hiddenFor of [0, 5 * MINUTE, 11 * MINUTE]) {
      const page = mount("token-1");
      StubSocket.last.up();
      const opened = StubSocket.all.length;
      if (hiddenFor > 0) look("hidden");
      pass(hiddenFor);
      page.unmount();
      expect(StubSocket.last.closed).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
      look("visible");
      window.dispatchEvent(new Event("pageshow"));
      expect(StubSocket.all).toHaveLength(opened);
    }
  });
});

describe("the games' connection is another one", () => {
  it("shares neither the browser's client id nor its reconnect token, so no table is taken over", () => {
    window.localStorage.setItem("domino-poker-client-id", "the-games-id");
    window.localStorage.setItem("domino-poker-reconnect-token", "the-games-token");

    mount("token-1");
    StubSocket.last.up();

    const said = hello(StubSocket.last)!;
    expect(said.clientId).toMatch(/^[0-9a-f-]{36}$/);
    expect(said.reconnectToken).toBeUndefined();
    expect({ ...window.localStorage }).toEqual({ "domino-poker-client-id": "the-games-id", "domino-poker-reconnect-token": "the-games-token" });
  });

  it("gives each page an id of its own", () => {
    mount("token-1");
    mount("token-1");
    StubSocket.all.forEach((socket) => socket.up());
    const [one, other] = StubSocket.all.map((socket) => hello(socket)!.clientId);
    expect(one).not.toBe(other);
  });
});

describe("a page nobody looks at", () => {
  it("lets the line go after ten minutes, and takes it again when it is seen", () => {
    mount("token-1");
    StubSocket.last.up();

    look("hidden");
    pass(10 * MINUTE - 1);
    expect(StubSocket.last.closed).toBe(false);
    pass(1);
    expect(StubSocket.last.closed).toBe(true);
    pass(60 * MINUTE);
    expect(StubSocket.all).toHaveLength(1);

    look("visible");
    expect(StubSocket.all).toHaveLength(2);
    expect(hello(StubSocket.last.up())).toMatchObject({ authToken: "token-1" });
  });

  it("keeps the same line when it is seen again before that, and counts the next ten minutes from their start", () => {
    mount("token-1");
    StubSocket.last.up();

    for (const state of ["hidden", "visible", "hidden"] as const) {
      look(state);
      pass(9 * MINUTE);
    }

    expect(StubSocket.all).toHaveLength(1);
    expect(StubSocket.last.closed).toBe(false);
  });

  it("has a line again when the browser brings the page back from its history and says only that", () => {
    mount("token-1");
    StubSocket.last.up();
    look("hidden");
    pass(10 * MINUTE);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    act(() => void window.dispatchEvent(new Event("pageshow")));
    expect(StubSocket.all).toHaveLength(2);
  });

  it("counts the ten minutes also when it was opened behind another tab", () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    mount("token-1");
    StubSocket.last.up();
    pass(10 * MINUTE);
    expect(StubSocket.last.closed).toBe(true);
  });
});

describe("a line the server ends", () => {
  it.each([["no account, or one that is banned", 4004], ["the line is switched off", 4008]])("is not tried again: %s", (_why, code) => {
    mount("token-1");
    StubSocket.last.up();

    StubSocket.last.end(code);
    pass(9 * MINUTE);
    look("hidden");
    pass(60 * MINUTE);
    look("visible");
    act(() => void window.dispatchEvent(new Event("online")));
    pass(60 * MINUTE);

    expect(StubSocket.all).toHaveLength(1);
  });

  it("is tried again once somebody signs in", () => {
    const page = mount("token-1");
    StubSocket.last.up();
    StubSocket.last.end(4004);

    page.become(null);
    page.become("token-2");

    expect(StubSocket.all).toHaveLength(2);
    expect(hello(StubSocket.last.up())).toMatchObject({ authToken: "token-2" });
  });

  it.each([["the account has another name", 4005, 1_000], ["the server could not say who it is", 4007, 1_000], ["the server restarts", 1012, 10_000]])("comes back by itself: %s", (_why, code, within) => {
    mount("token-1");
    StubSocket.last.up();
    StubSocket.last.end(code);
    expect(StubSocket.all).toHaveLength(1);
    pass(within);
    expect(StubSocket.all).toHaveLength(2);
  });

  it("asks a server that has no such line less and less often, at last once in five minutes", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.999_999);
    mount("token-1");
    const waited = [1_000, 3_000, 10_000, 60_000, 300_000, 300_000].map((ms) => {
      const before = StubSocket.all.length;
      StubSocket.last.end(1006);
      pass(ms - 100);
      expect(StubSocket.all, `not before ${ms} ms`).toHaveLength(before);
      pass(100);
      return StubSocket.all.length - before;
    });
    expect(waited).toEqual([1, 1, 1, 1, 1, 1]);

    StubSocket.last.end(1006);
    look("visible");
    expect(StubSocket.all, "somebody looks at the page: at once").toHaveLength(8);
  });
});

it("asks every 30 seconds whether the line is alive", () => {
  mount("token-1");
  const socket = StubSocket.last.up();
  for (const asked of [1, 2, 3]) {
    pass(30_000);
    expect(pings(socket)).toBe(asked);
  }
  expect(StubSocket.all).toHaveLength(1);
});
