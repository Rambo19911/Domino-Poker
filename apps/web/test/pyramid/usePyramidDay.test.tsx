// @vitest-environment happy-dom
import { dayDeal, moveText, solve } from "@domino-poker/core/pyramid";
import type { PyramidDay } from "@domino-poker/shared";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UseAuthUser } from "../../lib/auth/useAuthUser";
import { apiFinishPyramid, apiOpenPyramid, apiPyramidDay } from "../../lib/pyramid/api";
import { saveGame } from "../../lib/pyramid/saved";
import { deliveryKey, usePyramidDay } from "../../lib/pyramid/usePyramidDay";
import { keyOf } from "../publicKey";

/** When the server is asked for the day's pyramid, and what is shown when it does not answer. */
vi.mock("../../lib/pyramid/api", () => ({ apiPyramidDay: vi.fn(), apiOpenPyramid: vi.fn(), apiFinishPyramid: vi.fn() }));

/** The device's clock is five minutes behind the server's. */
const DEVICE_NOW = Date.parse("2026-12-24T23:50:00Z");
const BEHIND = 300_000;
const MIDNIGHT = Date.parse("2026-12-25T00:00:00Z");
const DAY_MS = 86_400_000;
const offline = { ok: false, status: 0, error: "network_error" } as const;

type Auth = Parameters<typeof usePyramidDay>[0];
const user = (id: string) => ({ id }) as UseAuthUser["user"];
const applyBalance = vi.fn();
const guest: Auth = { status: "anonymous", user: null, getToken: () => undefined, applyBalance };
const marta: Auth = { status: "authenticated", user: user("marta"), getToken: () => "token-m", applyBalance };
const loading: Auth = { status: "loading", user: null, getToken: () => undefined, applyBalance };

const day = (over: Partial<PyramidDay> = {}): PyramidDay => ({ day: "20261224", par: 4, pockets: 2, serverNow: Date.now() + BEHIND, endsAt: MIDNIGHT, run: null, top: [], me: null, ...over });
const answers = (over?: Partial<PyramidDay>) => vi.mocked(apiPyramidDay).mockImplementation(async () => ({ ok: true, data: day(over) }));
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const asked = () => vi.mocked(apiPyramidDay).mock.calls.length;

interface Seen {
  readonly auth: Auth;
  readonly inLobby: boolean;
  readonly layerOpen: boolean;
}
function open(first: Partial<Seen> = {}) {
  let seen: Seen = { auth: guest, inLobby: true, layerOpen: false, ...first };
  const hook = renderHook((props: Seen) => usePyramidDay(props.auth, props.inLobby, props.layerOpen), { initialProps: seen });
  return {
    today: () => hook.result.current,
    change: async (next: Partial<Seen>) => {
      hook.rerender((seen = { ...seen, ...next }));
      await pass(0);
    }
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: DEVICE_NOW });
  window.localStorage.clear();
  answers();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("asking for the day's pyramid", () => {
  it("happens as the lobby opens, for a guest without a token, once it is known who looks", async () => {
    const { today, change } = open({ auth: loading });
    await pass(0);
    expect(asked()).toBe(0);
    await change({ auth: guest });
    expect(vi.mocked(apiPyramidDay).mock.calls).toEqual([[undefined]]);
    expect(today().data).toMatchObject({ status: "ready", day: { par: 4 }, guestGame: null });
    expect(today().serverNow()).toBe(DEVICE_NOW + BEHIND);
  });

  it("happens again as the layer opens and as the lobby is come back to, not as the layer closes or in a game", async () => {
    const { change } = open();
    await pass(0);
    expect(asked()).toBe(1);
    await change({ layerOpen: true });
    expect(asked()).toBe(2);
    await change({ inLobby: false });
    expect(asked()).toBe(2);
    await change({ inLobby: true });
    expect(asked()).toBe(3);
    await change({ layerOpen: false });
    expect(asked()).toBe(3);
  });

  it("happens again at the midnight of the server's clock, once", async () => {
    const { today } = open();
    await pass(299_000);
    expect(asked()).toBe(1);
    answers({ day: "20261225", par: 5, endsAt: MIDNIGHT + DAY_MS });
    await pass(1_000);
    expect(asked()).toBe(2);
    expect(today().data).toMatchObject({ day: { day: "20261225" } });
    await pass(3_600_000);
    expect(asked()).toBe(2);
  });

  it("does not happen at midnight while a game is on the screen", async () => {
    const { change } = open();
    await pass(0);
    await change({ inLobby: false });
    await pass(600_000);
    expect(asked()).toBe(1);
  });
});

describe("without an answer", () => {
  it("says that it failed, until it is asked for again", async () => {
    vi.mocked(apiPyramidDay).mockResolvedValue(offline);
    const { today } = open();
    expect(today().data.status).toBe("loading");
    await pass(0);
    expect(today().data.status).toBe("failed");
    answers();
    await act(() => today().refresh());
    expect(today().data.status).toBe("ready");
  });

  it("keeps what is shown while its day lasts, and no longer", async () => {
    const { today, change } = open();
    await pass(0);
    vi.mocked(apiPyramidDay).mockResolvedValue(offline);
    await change({ layerOpen: true });
    expect(today().data.status).toBe("ready");
    await pass(300_000);
    expect(today().data.status).toBe("failed");
  });
});

describe("whose pyramid it is", () => {
  it("shows a guest the game this browser has, and an account only what the server says", async () => {
    saveGame(null, { day: "20261224", moves: ["t21"], undos: 0, startedAt: 5 });
    const { today, change } = open();
    await pass(0);
    expect(today().data).toMatchObject({ guestGame: { moves: ["t21"] } });
    await change({ auth: marta });
    expect(vi.mocked(apiPyramidDay)).toHaveBeenLastCalledWith("token-m");
    expect(today().data).toMatchObject({ status: "ready", guestGame: null });
  });

  it("forgets one player's day as another comes, and drops an answer that was asked for before", async () => {
    let answerMarta: (value: { ok: true; data: PyramidDay }) => void = () => undefined;
    vi.mocked(apiPyramidDay).mockImplementation(() => new Promise((resolve) => (answerMarta = resolve)));
    const { today, change } = open({ auth: marta });
    await pass(0);
    const first = answerMarta;
    await change({ auth: guest });
    expect(today().data.status).toBe("loading");
    first({ ok: true, data: day({ run: { status: "open", startedAt: 5 } }) });
    await pass(0);
    expect(today().data.status).toBe("loading");
  });
});

describe("a pyramid that was cleared at an earlier visit", () => {
  const LINE = solve(dayDeal("day-a").deal, 2)!.line.map(moveText);
  const ME = keyOf("marta");
  const me: Auth = { ...marta, user: { id: "marta", publicKey: ME } as UseAuthUser["user"] };
  const cleared = (of: string) => ({ day: of, moves: LINE, undos: 0, result: { parks: 4, timeMs: 5_000 } });
  const taken = (of: string) => ({ ok: true, data: { day: day({ day: of, run: { status: "cleared", parks: 4, undos: 0, timeMs: 6_000, place: 1 } }), coins: 1000, balance: 2_000 } }) as const;
  const sentDays = () => vi.mocked(apiFinishPyramid).mock.calls.map(([token, game]) => [token, game.day]);

  it("without a connection at 23:59 is sent at 00:05, and today's is shown", async () => {
    saveGame(ME, cleared("20261224"));
    vi.setSystemTime(MIDNIGHT + 300_000);
    answers({ day: "20261225", endsAt: MIDNIGHT + DAY_MS });
    vi.mocked(apiFinishPyramid).mockResolvedValue(taken("20261224"));
    const { today } = open({ auth: me, layerOpen: true });
    await pass(0);
    expect(sentDays()).toEqual([["token-m", "20261224"]]);
    expect(today().data).toMatchObject({ day: { day: "20261225", run: null } });
    expect(applyBalance.mock.calls).toEqual([[2_000]]);
    expect(window.localStorage).toHaveLength(0);
  });

  it("is thrown away without a word when its day has been over for too long", async () => {
    saveGame(ME, cleared("20261220"));
    vi.mocked(apiFinishPyramid).mockResolvedValue({ ok: false, status: 409, error: "day_over" });
    const { today } = open({ auth: me });
    await pass(600_000);
    expect(sentDays()).toHaveLength(1);
    expect(today().data.status).toBe("ready");
    expect(applyBalance).not.toHaveBeenCalled();
    expect(window.localStorage).toHaveLength(0);
  });

  it("is shown as cleared as soon as the server has taken it, and is asked for in the lobby only", async () => {
    saveGame(ME, cleared("20261224"));
    answers({ run: { status: "open", startedAt: 5 } });
    let take: () => void = () => undefined;
    vi.mocked(apiFinishPyramid).mockImplementation(() => new Promise((resolve) => (take = () => resolve(taken("20261224")))));
    const { today, change } = open({ auth: me });
    await pass(0);
    expect(today().data).toMatchObject({ day: { run: { status: "open" } } });
    answers({ run: taken("20261224").data.day.run });
    take();
    await pass(0);
    expect(today().data).toMatchObject({ day: { run: { status: "cleared" } } });

    await change({ inLobby: false });
    const before = asked();
    void today().results.send(ME, cleared("20261224"));
    await pass(0);
    take();
    await pass(0);
    expect(asked()).toBe(before);
  });

  it("goes with every other one that waits, each once a try", async () => {
    saveGame(ME, cleared("20261223"));
    saveGame(ME, cleared("20261224"));
    vi.mocked(apiFinishPyramid).mockImplementation(async (_token, { day: of }) => (of === "20261223" ? offline : taken(of)));
    open({ auth: me });
    await pass(0);
    expect(sentDays().map(([, of]) => of)).toEqual(["20261223", "20261224"]);
    await pass(10_000);
    expect(sentDays().map(([, of]) => of)).toEqual(["20261223", "20261224", "20261223"]);
  });

  it("is sent once however often it is asked for, and never after the server has decided", async () => {
    let take: () => void = () => undefined;
    vi.mocked(apiFinishPyramid).mockImplementation(() => new Promise((resolve) => (take = () => resolve(taken("20261224")))));
    const { today } = open({ auth: me });
    await pass(0);
    // Not in this browser's storage: the table gives it.
    void today().results.send(ME, cleared("20261224"));
    void today().results.send(ME);
    await pass(0);
    expect(sentDays()).toHaveLength(1);
    take();
    await pass(0);
    void today().results.send(ME);
    await pass(0);
    expect(sentDays()).toHaveLength(1);
  });

  it("is the player's own when the answer to an earlier try was lost", async () => {
    saveGame(ME, cleared("20261224"));
    const { data } = taken("20261224");
    vi.mocked(apiFinishPyramid).mockResolvedValueOnce(offline).mockResolvedValue({ ok: true, data: { ...data, coins: 0 } });
    const { today } = open({ auth: me });
    await pass(10_000);
    expect(today().results.deliveries[deliveryKey(ME, "20261224")]).toMatchObject({ kind: "saved", isOwn: true });
  });

  it("is waited for anew from the shortest wait when another is cleared", async () => {
    saveGame(ME, cleared("20261223"));
    vi.mocked(apiFinishPyramid).mockResolvedValue(offline);
    const { today } = open({ auth: me });
    await pass(80_000);
    expect(sentDays()).toHaveLength(4);
    void today().results.send(ME, cleared("20261224"));
    await pass(0);
    expect(sentDays()).toHaveLength(6);
    await pass(10_000);
    expect(sentDays()).toHaveLength(8);
  });

  it("stops with its player: nothing more is sent, and another's balance is left alone", async () => {
    saveGame(ME, cleared("20261223"));
    saveGame(ME, cleared("20261224"));
    let answer: (value: Awaited<ReturnType<typeof apiFinishPyramid>>) => void = () => undefined;
    vi.mocked(apiFinishPyramid).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { today, change } = open({ auth: me });
    await pass(0);
    await change({ auth: { ...me, user: { id: "ozols", publicKey: keyOf("ozols") } as UseAuthUser["user"], getToken: () => "token-o" } });
    answer(taken("20261223"));
    await pass(600_000);
    expect(sentDays()).toEqual([["token-m", "20261223"]]);
    expect(applyBalance).not.toHaveBeenCalled();
    // Who left the table's game behind is told to log in; it is not sent as somebody else's.
    void today().results.send(ME, cleared("20261224"));
    await pass(0);
    expect(sentDays()).toHaveLength(1);
    expect(today().results.deliveries[deliveryKey(ME, "20261224")]).toMatchObject({ kind: "waiting", loggedOut: true });
  });

  it("is not tried again for a player who left while no answer came", async () => {
    saveGame(ME, cleared("20261224"));
    let answer: (value: typeof offline) => void = () => undefined;
    vi.mocked(apiFinishPyramid).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { change } = open({ auth: me });
    await pass(0);
    await change({ auth: guest });
    answer(offline);
    await pass(0);
    expect(vi.getTimerCount()).toBe(1); // The midnight's.
  });

  it("does not take the place of a day that is being opened", async () => {
    saveGame(ME, cleared("20261223"));
    let take: () => void = () => undefined;
    let answerOpen: () => void = () => undefined;
    vi.mocked(apiFinishPyramid).mockImplementation(() => new Promise((resolve) => (take = () => resolve(taken("20261223")))));
    vi.mocked(apiOpenPyramid).mockImplementation(() => new Promise((resolve) => (answerOpen = () => resolve({ ok: true, data: { ...day({ run: { status: "open", startedAt: 5 } }), deal: "" } }))));
    const { today } = open({ auth: me });
    await pass(0);
    const opening = today().open();
    take();
    await pass(0);
    answerOpen();
    await pass(0);
    expect(await opening).toMatchObject({ day: "20261224" });
  });

  it("is still shown as cleared after an opening that went wrong", async () => {
    vi.mocked(apiOpenPyramid).mockRejectedValue(new Error("wrong"));
    vi.mocked(apiFinishPyramid).mockResolvedValue(taken("20261224"));
    const { today } = open({ auth: me });
    await pass(0);
    await expect(today().open()).rejects.toThrow("wrong");
    const before = asked();
    void today().results.send(ME, cleared("20261224"));
    await pass(0);
    expect(asked()).toBe(before + 1);
  });
});
