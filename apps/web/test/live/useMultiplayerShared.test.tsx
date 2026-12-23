// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { useMultiplayer } from "../../lib/mp/useMultiplayer";
import type { ReactionNews } from "../../lib/reactions/news";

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

  it("tells of the reactions at the table apart from its view, and sends the player's", () => {
    const world = fakeConnection();
    const { result } = renderHook(() => useMultiplayer(), { wrapper: inside(world) });
    expect(result.current.reactions.send("🙂"), "no socket yet").toBe(false);
    act(() => {
      world.last().up();
    });
    const heard: ReactionNews[] = [];
    const line = result.current.reactions;
    const stop = line.subscribe((news) => heard.push(news));
    const { view } = result.current;

    expect(line.send("sticker.bravo")).toBe(true);
    expect(world.last().sent.at(-1)).toEqual({ type: "SEND_REACTION", reactionId: "sticker.bravo" });
    act(() => {
      world.last().emit({ type: "REACTION_RECEIVED", seat: 1, reactionId: "😂" });
      world.last().emit({ type: "ERROR", code: "reaction_not_owned", message: "no" });
    });
    expect(heard).toEqual([{ kind: "shown", seat: 1, reactionId: "😂" }, { kind: "refused", reason: "reaction_not_owned" }]);
    expect(result.current.view, "no error to tell in a toast, and nothing to draw anew").toBe(view);
    expect(result.current.reactions).toBe(line);
    stop();
    act(() => world.last().emit({ type: "REACTION_RECEIVED", seat: 1, reactionId: "😂" }));
    expect(heard).toHaveLength(2);
  });

  it("tells of the gifts at the table the same way, and why the player's own was not taken only while one is asked for", () => {
    const world = fakeConnection();
    const { result } = renderHook(() => useMultiplayer(), { wrapper: inside(world) });
    const heard: ReactionNews[] = [];
    const line = result.current.reactions;
    line.subscribe((news) => heard.push(news));
    const rose = { toSeat: 1, giftId: "gift.rose", uuid: "0b0f5a52-5d0e-4c7e-9d0c-2f6a4b7c1d11" } as const;
    expect(line.give(rose), "no socket yet").toBe(false);
    act(() => void world.last().up());
    const { view } = result.current;
    const tell = (event: object) => act(() => world.last().emit(event));
    const refused = (code: string, more = {}) => ({ type: "ERROR", code, message: "no", ...more });

    for (const [code, reason] of [["gift_rate_limited", "again"], ["INTERNAL_ERROR", "again"], ["insufficient_coins", "short"], ["gift_mismatch", "other"], ["FORBIDDEN", "notPlaying"]] as const) {
      expect(line.give(rose)).toBe(true);
      expect(world.last().sent.at(-1)).toEqual({ type: "SEND_GIFT", ...rose });
      tell(refused(code));
      expect(heard.splice(0)).toEqual([{ kind: "giftRefused", reason }]);
    }
    tell({ type: "GIFT_RECEIVED", fromSeat: 2, toSeat: 3, giftId: "gift.crown" });
    expect(heard.splice(0)).toEqual([{ kind: "given", gift: { fromSeat: 2, toSeat: 3, giftId: "gift.crown" } }]);
    expect(result.current.view, "nothing of it is an error in a toast").toBe(view);

    line.give(rose);
    tell(refused("INTERNAL_ERROR", { requestId: "a move" }));
    expect(heard, "that was the answer to something else").toEqual([]);
    expect(result.current.view.lastError?.code).toBe("INTERNAL_ERROR");
    tell(refused("gift_rate_limited"));
    tell(refused("FORBIDDEN"));
    expect(heard).toHaveLength(1);
    expect(result.current.view.lastError?.code).toBe("FORBIDDEN");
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
