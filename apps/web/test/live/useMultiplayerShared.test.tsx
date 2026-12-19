// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { useMultiplayer } from "../../lib/mp/useMultiplayer";

import { fakeConnection } from "./fakeServer";

afterEach(cleanup);

function inside(world: ReturnType<typeof fakeConnection>) {
  return ({ children }: { readonly children: ReactNode }) => (
    <LiveConnectionProvider connection={world.connection} token={null}>
      {children}
    </LiveConnectionProvider>
  );
}

describe("the multiplayer lobby on the app's one connection", () => {
  it("plays on the shared socket: its view follows that socket and its intents go out on it", () => {
    const world = fakeConnection();
    const { result } = renderHook(() => useMultiplayer(), { wrapper: inside(world) });
    expect(world.sockets).toHaveLength(1);

    act(() => {
      world.last().up();
    });
    expect(result.current.view.connection).toBe("connected");

    act(() => result.current.actions.listRooms());
    expect(world.last().sent.at(-1)).toEqual({ type: "LIST_ROOMS" });
  });

  it("shares the socket the cup already holds, and gives it back to the cup on leaving with a fresh session", () => {
    const world = fakeConnection();
    world.connection.hold("cup");
    world.last().up();

    const { unmount } = renderHook(() => useMultiplayer(), { wrapper: inside(world) });
    expect(world.sockets).toHaveLength(1);

    unmount();
    expect(world.sockets[0]!.closed).toBe(true);
    expect(world.sockets).toHaveLength(2);
  });

  it("closes the socket on leaving when nothing else holds it", () => {
    const world = fakeConnection();
    const { unmount } = renderHook(() => useMultiplayer(), { wrapper: inside(world) });
    act(() => {
      world.last().up();
    });

    unmount();

    expect(world.sockets[0]!.closed).toBe(true);
    expect(world.sockets).toHaveLength(1);
  });

  it("keeps working after the account changes: the new session's socket takes its intents", () => {
    const world = fakeConnection();
    const { result, rerender } = renderHook(() => useMultiplayer(), { wrapper: inside(world) });
    act(() => {
      world.last().up();
    });

    act(() => world.connection.setAuthToken("token-2"));
    rerender();
    act(() => {
      world.last().up();
    });
    act(() => result.current.actions.listRooms());

    expect(world.sockets).toHaveLength(2);
    expect(world.sockets[1]!.sent.at(-1)).toEqual({ type: "LIST_ROOMS" });
    expect(result.current.view.connection).toBe("connected");
  });
});
