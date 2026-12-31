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
import type { ReactionNews } from "../../../lib/reactions/news";
import afterCup from "../live/frames-after-cup.json";
import { closedFrame, KEY, NEXT_KEY, OTHER_KEY, reply, RESULT, seatFrame } from "./messages";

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
  const listeners = new Set<(message: cup.TableServerMessage) => void>();
  const subscribe: CupLiveApi["table"]["subscribe"] = (listener) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  const state = summaryHeld();
  const cupApi = (link: LinkState, isTold = false): UseCup => {
    const live: CupLiveApi = {
      link,
      state: isTold ? { ...state, me: { v: 1, data: {} as cup.MeTopic } } : state,
      stage: null,
      showStage: vi.fn(),
      players: vi.fn(),
      champions: vi.fn(),
      table: {
        subscribe,
        send: (message) => {
          if (link !== "open") return false;
          sent.push(message);
          return true;
        }
      }
    };
    return { data: { status: "absent" }, pending: null, serverNow: () => 0, refresh: vi.fn(), send: vi.fn(), donate: vi.fn(), live };
  };
  const emit = (message: cup.TableServerMessage) => act(() => listeners.forEach((listener) => listener(message)));
  return { sent, emit, cupApi, cupId: state.summary?.data.played?.cupId };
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

describe("whether the account's own match is played now", () => {
  const start = () => {
    const { emit, cupApi } = socket();
    const hook = renderHook(({ api }) => useCupTable(api, "u-1", () => {}), { initialProps: { api: cupApi("open") } });
    return { emit, become: (link: LinkState, isTold: boolean) => hook.rerender({ api: cupApi(link, isTold) }), leave: () => act(() => hook.result.current.leave()), match: () => hook.result.current.ownMatch };
  };

  it("is so from the countdown on, also for who has left the table to the autopilot, until its result, and again at the next table", () => {
    const { emit, leave, match } = start();
    emit(seatFrame({ v: 10, moment: { kind: "countdown", startsAt: 2_000_000 } }));
    expect(match()).toBe("playing");
    leave();
    expect(match()).toBe("playing");
    emit(seatFrame({ v: 11, result: RESULT, moment: { kind: "over" } }));
    expect(match()).toBe("none");
    emit(seatFrame({ key: NEXT_KEY, v: 1, moment: { kind: "countdown", startsAt: 3_000_000 } }));
    expect(match()).toBe("playing");
  });

  it("stays so while the server restarts in the middle of it", () => {
    const { emit, match } = start();
    emit(seatFrame({ v: 10 }));
    emit(closedFrame(KEY, 11));
    expect(match()).toBe("playing");
  });

  it("is not known before the server has told: it sends the table first, and what it knows of the account after it", () => {
    const { become, match } = start();
    expect(match()).toBe("unknown");
    become("open", true);
    expect(match()).toBe("none");
  });

  it("is not waited for on a line that is not tried again", () => {
    const { become, match } = start();
    become("lost", false);
    expect(match()).toBe("unknown");
    become("stopped", false);
    expect(match()).toBe("none");
  });
});

describe("a press on a back with Crystal Eye", () => {
  it("goes out for the turn that is open, and says whether it could", () => {
    const { sent, emit, cupApi } = socket();
    const hook = renderHook(({ api }) => useCupTable(api, "u-1", () => {}), { initialProps: { api: cupApi("open") } });
    const press = () => {
      let isGone: boolean | undefined;
      act(() => void (isGone = hook.result.current.openEye({ seat: 3, back: 1 })));
      return isGone;
    };
    expect(press()).toBe(false);
    emit(seatFrame({ v: 10, game: { turnId: "t-1" } }));
    expect(press()).toBe(true);
    expect(sent).toEqual([{ type: "CUP_TABLE_OPEN_EYE", requestId: expect.any(String), table: KEY, turnId: "t-1", seat: 3, back: 1 }]);
    expect(hook.result.current.state.moving).toBeNull();
    emit(reply(sent[0]!.requestId, "eye_used"));
    expect(hook.result.current.state.eyeRefusal).toEqual({ code: "eye_used" });
    hook.rerender({ api: cupApi("lost") });
    expect([press(), sent.length, hook.result.current.state.turnProblem]).toEqual([false, 1, null]);
  });
});

describe("reactions at the table shown", () => {
  const reaction = (seat: number, key = KEY) => ({ type: "CUP_TABLE_REACTION", ...key, seat, reactionId: "😂" }) as cup.TableServerMessage;

  function seated() {
    const { sent, emit, cupApi } = socket();
    const hook = renderHook(({ api }) => useCupTable(api, "u-1", () => {}), { initialProps: { api: cupApi("open") } });
    emit(seatFrame());
    const heard: ReactionNews[] = [];
    const line = hook.result.current.reactions!;
    act(() => void line.subscribe((news) => heard.push(news)));
    return { sent, emit, cupApi, hook, heard, line };
  }

  it("are told apart from what the table draws, and only this table's", () => {
    const { emit, hook, heard, line } = seated();
    const { state } = hook.result.current;
    emit(reaction(3));
    emit(reaction(3, OTHER_KEY));
    expect(heard).toEqual([{ kind: "shown", seat: 3, reactionId: "😂" }]);
    expect(hook.result.current.state).toBe(state);
    // The table goes on, and its line of reactions is the same.
    emit(seatFrame({ v: 11 }));
    expect(hook.result.current.reactions).toBe(line);
  });

  it("go out as requests, and the answer to one says why it was not taken", () => {
    const { sent, emit, heard, line } = seated();
    const codes = [["reaction_not_owned", "reaction_not_owned"], ["reaction_rate_limited", "reaction_rate_limited"], ["CUP_TABLE_NOT_SEATED", "not_playing"]] as const;
    for (const [code] of codes) {
      expect(line.send("sticker.bravo")).toBe(true);
      const { type, requestId, table, reactionId } = sent.at(-1) as cup.TableClientMessage & { readonly table: cup.TableKey; readonly reactionId: string };
      expect({ type, table, reactionId }).toEqual({ type: "CUP_TABLE_REACTION_SEND", table: KEY, reactionId: "sticker.bravo" });
      emit(reply(requestId, code));
      emit(reply(requestId, code));
    }
    line.send("🙂");
    emit(reply(sent.at(-1)!.requestId));
    emit(reply("another", "CUP_TABLE_NOT_SEATED"));
    expect(heard).toEqual(codes.map(([, reason]) => ({ kind: "refused", reason })));
  });

  it("are the same for gifts: each request has a name of its own, and the gift is by the seat until the table's next message", () => {
    const { sent, emit, heard, line, hook } = seated();
    const rose = { toSeat: 1, giftId: "gift.rose", uuid: "0b0f5a52-5d0e-4c7e-9d0c-2f6a4b7c1d11" } as const;
    const codes = [["gift_rate_limited", "again"], ["insufficient_coins", "short"], ["CUP_TABLE_SIGN_IN_REQUIRED", "guest"], ["CUP_TABLE_NOT_SEATED", "notPlaying"], ["CUP_TABLE_BAD_REQUEST", "other"]] as const;
    for (const [code] of codes) {
      expect(line.give(rose)).toBe(true);
      expect(sent.at(-1)).toMatchObject({ type: "CUP_TABLE_GIFT_SEND", table: KEY, ...rose });
      emit(reply(sent.at(-1)!.requestId, code));
    }
    line.give(rose);
    expect(new Set(sent.map(({ requestId }) => requestId)).size).toBe(codes.length + 1);
    emit(reply(sent.at(-1)!.requestId));
    expect(heard.splice(0)).toEqual([...codes.map(([, reason]) => ({ kind: "giftRefused", reason })), { kind: "giftTaken" }]);

    const gift = { fromSeat: 0, toSeat: 1, giftId: "gift.rose" } as const;
    emit({ type: "CUP_TABLE_GIFT", ...OTHER_KEY, ...gift });
    emit({ type: "CUP_TABLE_GIFT", ...KEY, ...gift });
    emit({ type: "CUP_TABLE_GIFT", ...KEY, ...gift, giftId: "gift.crown" });
    expect(heard).toEqual([{ kind: "given", gift }, { kind: "given", gift: { ...gift, giftId: "gift.crown" } }]);
    const giftNow = () => hook.result.current.state.seat!.message.view.seats[1].gift;
    expect(giftNow()).toEqual({ giftId: "gift.crown", count: 2 });
    emit(seatFrame({ v: 11 }));
    expect(giftNow()).toBeUndefined();
  });

  it("have no line while no table is shown", () => {
    const { cupApi } = socket();
    const hook = renderHook(() => useCupTable(cupApi("open"), "u-1", () => {}));
    expect(hook.result.current.reactions).toBeNull();
  });
});
