// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { useClassicRooms } from "../../../lib/classic/rooms/useClassicRooms";
import { LiveConnectionProvider } from "../../../lib/live/LiveConnection";
import { fakeConnection } from "../../live/fakeServer";

afterEach(cleanup);

function within(world: ReturnType<typeof fakeConnection>) {
  return ({ children }: { children: ReactNode }) => (
    <LiveConnectionProvider connection={world.connection} token={null}>
      {children}
    </LiveConnectionProvider>
  );
}

describe("the open rooms for the screens", () => {
  it("holds the app's connection while its screen is open, and lets it go after", () => {
    const world = fakeConnection();
    const { result, unmount } = renderHook(() => useClassicRooms({ enabled: true, identity: "guest" }), { wrapper: within(world) });

    expect(result.current).not.toBeNull();
    expect(world.sockets).toHaveLength(1);
    unmount();
    expect(world.sockets[0]!.closed).toBe(true);
  });

  it("stops following the list when its screen closes while the connection stays open for another part of the app", () => {
    const world = fakeConnection();
    world.connection.hold("game");
    const { unmount } = renderHook(() => useClassicRooms({ enabled: true, identity: "guest" }), { wrapper: within(world) });
    const socket = world.last().up();
    expect(socket.sent.filter((frame) => frame.type.startsWith("CLASSIC_LIST"))).toEqual([{ type: "CLASSIC_LIST_SUBSCRIBE" }]);
    unmount();
    expect(socket.sent.filter((frame) => frame.type.startsWith("CLASSIC_LIST"))).toEqual([{ type: "CLASSIC_LIST_SUBSCRIBE" }, { type: "CLASSIC_LIST_UNSUBSCRIBE" }]);
  });

  it("is nothing, and opens nothing, while Classic is off", () => {
    const world = fakeConnection();
    const { result } = renderHook(() => useClassicRooms({ enabled: false, identity: "guest" }), { wrapper: within(world) });

    expect(result.current).toBeNull();
    expect(world.sockets).toHaveLength(0);
  });

  it("is nothing without the app's connection", () => {
    const { result } = renderHook(() => useClassicRooms({ enabled: true, identity: "guest" }));

    expect(result.current).toBeNull();
  });
});
