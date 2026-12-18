// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useMultiplayer } from "../../lib/mp/useMultiplayer";

/** Pārlūka `WebSocket` aizstājējs: pieraksta katru atvērto savienojumu un ļauj to aizvērt no "servera". */
class FakeWebSocket {
  static readonly OPEN = 1;
  static opened: FakeWebSocket[] = [];

  readonly readyState = 0;
  closedByPage = false;
  private readonly listeners = new Map<string, ((event: { code?: number }) => void)[]>();

  constructor(readonly url: string) {
    FakeWebSocket.opened.push(this);
  }

  addEventListener(type: string, listener: (event: { code?: number }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  send(): void {}

  close(): void {
    this.closedByPage = true;
  }

  // ---- testa vadība ----
  dropFromServer(): void {
    for (const listener of this.listeners.get("close") ?? []) listener({ code: 1006 });
  }
}

/** Mūsu trīs pārlūka notikumi; React pats tos neklausās, tāpēc skaitām tikai šos. */
const WATCHED_EVENTS = ["online", "visibilitychange", "pageshow"];

beforeEach(() => {
  FakeWebSocket.opened = [];
  vi.stubGlobal("WebSocket", FakeWebSocket);
  // Viltus timeri: reconnect aizkave pati nekad nepaiet, tāpēc jauns socket var rasties tikai no notikuma.
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useMultiplayer and the browser's network/visibility events", () => {
  it("reconnects as soon as the browser says the network is back", () => {
    const { result } = renderHook(() => useMultiplayer());
    act(() => FakeWebSocket.opened[0]!.dropFromServer());
    expect(result.current.view.connection).toBe("reconnecting");
    expect(FakeWebSocket.opened).toHaveLength(1);

    act(() => {
      window.dispatchEvent(new Event("online"));
    });

    expect(FakeWebSocket.opened).toHaveLength(2);
  });

  it("reconnects as soon as the page is visible again", () => {
    renderHook(() => useMultiplayer());
    act(() => FakeWebSocket.opened[0]!.dropFromServer());

    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(FakeWebSocket.opened).toHaveLength(2);
  });

  it("leaves no browser listener behind after unmount, also when React mounts it twice", () => {
    const outstanding = new Map<string, number>();
    const count = (target: EventTarget, method: "addEventListener" | "removeEventListener", by: number) =>
      vi.spyOn(target, method).mockImplementation((type: string) => {
        outstanding.set(type, (outstanding.get(type) ?? 0) + by);
      });
    const added = [count(window, "addEventListener", 1), count(document, "addEventListener", 1)];
    count(window, "removeEventListener", -1);
    count(document, "removeEventListener", -1);

    const { unmount } = renderHook(() => useMultiplayer(), { wrapper: StrictMode });
    const watchedWhileMounted = WATCHED_EVENTS.map((type) => outstanding.get(type));
    unmount();

    // StrictMode: pirmais klients aizvērts, otrais dzīvs — klausās tieši viens.
    expect(watchedWhileMounted).toEqual([1, 1, 1]);
    expect(WATCHED_EVENTS.map((type) => outstanding.get(type))).toEqual([0, 0, 0]);
    expect(added.flatMap((spy) => spy.mock.calls.map(([type]) => type))).toEqual(
      expect.arrayContaining(WATCHED_EVENTS)
    );
    expect(FakeWebSocket.opened.map((socket) => socket.closedByPage)).toEqual([true, true]);
  });
});
