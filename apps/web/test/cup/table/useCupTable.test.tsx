// @vitest-environment happy-dom
import type { cup } from "@domino-poker/shared";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { parseCupFrame } from "../../../lib/cup/live/frames";
import { EMPTY_LIVE, receive, type LiveState } from "../../../lib/cup/live/liveState";
import type { CupLiveApi } from "../../../lib/cup/live/useCupLive";
import { useCupTable } from "../../../lib/cup/table/useCupTable";
import type { UseCup } from "../../../lib/cup/useCup";
import type { LinkState } from "../../../lib/live/sharedConnection";
import afterCup from "../live/frames-after-cup.json";

// The hook as the arena uses it, over a socket that records what is sent: the
// server forgets a watch when the socket drops, and must be told when it ends.

afterEach(cleanup);

function summaryHeld(): LiveState {
  const frame = parseCupFrame((afterCup as readonly { type: string; topic?: string }[]).find((f) => f.type === "CUP_SNAPSHOT" && f.topic === "summary"));
  if (frame === null) throw new Error("the recorded summary was refused");
  return receive(EMPTY_LIVE, frame, 1_000).state;
}

function socket() {
  const sent: cup.TableClientMessage[] = [];
  const state = summaryHeld();
  const cupApi = (link: LinkState): UseCup => {
    const live: CupLiveApi = {
      link,
      state,
      stage: null,
      showStage: vi.fn(),
      players: vi.fn(),
      champions: vi.fn(),
      table: {
        subscribe: () => () => {},
        send: (message) => {
          if (link !== "open") return false;
          sent.push(message);
          return true;
        }
      }
    };
    return { data: { status: "absent" }, pending: null, serverNow: () => 0, refresh: vi.fn(), send: vi.fn(), live };
  };
  return { sent, cupApi, cupId: state.summary?.data.played?.cupId };
}

describe("watching a table over the app's socket", () => {
  it("asks for the watched table again once the socket is back", () => {
    const { sent, cupApi, cupId } = socket();
    const hook = renderHook(({ api }) => useCupTable(api, "u-1", () => {}), { initialProps: { api: cupApi("open") } });
    act(() => hook.result.current.watch(0, 2));
    hook.rerender({ api: cupApi("lost") });
    hook.rerender({ api: cupApi("open") });
    const asked = sent.filter((m) => m.type === "CUP_TABLE_WATCH");
    expect(asked).toHaveLength(2);
    expect(asked[1]).toMatchObject({ table: { cupId, stage: 0, tableNo: 2 } });
  });

  it("tells the server the watch ended when the player leaves the table", () => {
    const { sent, cupApi } = socket();
    const hook = renderHook(({ api }) => useCupTable(api, "u-1", () => {}), { initialProps: { api: cupApi("open") } });
    act(() => hook.result.current.watch(0, 2));
    act(() => hook.result.current.leave());
    expect(sent.map((m) => m.type)).toEqual(["CUP_TABLE_WATCH", "CUP_TABLE_UNWATCH"]);
    expect(hook.result.current.screen.kind).toBe("none");
  });
});
