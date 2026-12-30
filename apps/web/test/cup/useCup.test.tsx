// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CupCommandAnswer, CupLoad } from "../../lib/cup/cupApi";
import { useCup, type CupAuth } from "../../lib/cup/useCup";
import { FEE, OPENS, START, viewOf, type ViewInput } from "./views";

const api = vi.hoisted(() => ({ fetchCup: vi.fn(), sendCupCommand: vi.fn(), sendCupDonation: vi.fn() }));
vi.mock("../../lib/cup/cupApi", () => api);

const MINUTE = 60_000;
/** The device's clock is 90 s behind the server's: every instant below is the server's. */
const DEVICE_LAG = 90_000;

const applyBalance = vi.fn();

function authOf(change: Partial<CupAuth> = {}): CupAuth {
  return { status: "authenticated", user: { id: "u1" }, getToken: () => "token-1", applyBalance, ...change };
}

interface Props {
  readonly enabled: boolean;
  readonly auth: CupAuth;
  readonly lobby: boolean;
  readonly arenaOpen: boolean;
}

function mount(change: Partial<Props> = {}) {
  return renderHook((props: Props) => useCup(props), {
    initialProps: { enabled: true, auth: authOf(), lobby: true, arenaOpen: false, ...change }
  });
}

const view = (input: ViewInput = {}): CupLoad => ({ kind: "view", view: viewOf(input) });

/** Sets the server's clock; the device's own runs behind it. */
function serverClock(now: number): void {
  vi.setSystemTime(now - DEVICE_LAG);
}

const serverView = (input: ViewInput & { readonly now: number }): CupLoad => view(input);

async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function setVisibility(state: "visible" | "hidden"): void {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  serverClock(OPENS - 3 * 60 * MINUTE);
  api.fetchCup.mockImplementation(() => Promise.resolve(serverView({ now: Date.now() + DEVICE_LAG })));
});

afterEach(() => {
  cleanup();
  setVisibility("visible");
  vi.useRealTimers();
  api.fetchCup.mockReset();
  api.sendCupCommand.mockReset();
  api.sendCupDonation.mockReset();
  sessionStorage.clear();
  applyBalance.mockReset();
});

describe("useCup: the cup as the client knows it", () => {
  it("is loading until the first answer, then holds the cup", async () => {
    const { result } = mount();
    expect(result.current.data).toEqual({ status: "loading" });
    await settle();
    expect(result.current.data).toMatchObject({ status: "ready", stale: null, cup: { id: "cup-2026-W51" } });
    expect(api.fetchCup).toHaveBeenCalledWith("token-1");
  });

  it("does not ask before it knows who is asking", async () => {
    const { rerender } = mount({ auth: authOf({ status: "loading", user: null, getToken: () => undefined }) });
    await settle();
    expect(api.fetchCup).not.toHaveBeenCalled();
    // Not later either: the timed question waits for the same thing.
    await pass(2 * MINUTE);
    expect(api.fetchCup).not.toHaveBeenCalled();
    rerender({ enabled: true, auth: authOf({ status: "anonymous", user: null, getToken: () => undefined }), lobby: true, arenaOpen: false });
    await settle();
    expect(api.fetchCup).toHaveBeenCalledTimes(1);
    expect(api.fetchCup).toHaveBeenCalledWith(undefined);
  });

  it("a client that was not told the cup is on has none and never asks for one", async () => {
    // A server without the cup answers 404, and a browser writes every 404 to its console as an error.
    const { result } = mount({ enabled: false });
    expect(result.current.data).toEqual({ status: "absent" });
    await pass(11 * MINUTE);
    act(() => result.current.refresh());
    await settle();
    expect(api.fetchCup).not.toHaveBeenCalled();
    expect(result.current.data).toEqual({ status: "absent" });
    await act(async () => {
      expect(await result.current.send("register")).toEqual({ kind: "failed", failure: "server" });
    });
    expect(api.sendCupCommand).not.toHaveBeenCalled();
  });

  it("where the server has no cup there is none, and that is not an error", async () => {
    api.fetchCup.mockResolvedValue({ kind: "absent" });
    const { result } = mount();
    await settle();
    expect(result.current.data).toEqual({ status: "absent" });
  });

  it("a first request that fails says why, and the next one that works brings the cup", async () => {
    api.fetchCup.mockResolvedValueOnce({ kind: "failed", failure: "offline" });
    const { result } = mount();
    await settle();
    expect(result.current.data).toEqual({ status: "failed", failure: "offline" });
    await pass(30_000);
    expect(result.current.data).toMatchObject({ status: "ready", stale: null });
  });

  it("keeps the cup it has when a later request fails, marked with the failure, until one works", async () => {
    const { result } = mount();
    await settle();
    api.fetchCup.mockResolvedValueOnce({ kind: "failed", failure: "offline" });
    await pass(30_000);
    expect(result.current.data).toMatchObject({ status: "ready", stale: "offline", cup: { id: "cup-2026-W51" } });
    await pass(30_000);
    expect(result.current.data).toMatchObject({ status: "ready", stale: null });
  });

  it("counts by the server's clock, not the device's", async () => {
    const { result } = mount();
    await settle();
    expect(result.current.serverNow()).toBe(OPENS - 3 * 60 * MINUTE);
    await pass(1_000);
    expect(result.current.serverNow()).toBe(OPENS - 3 * 60 * MINUTE + 1_000);
  });

  it("keeps the very same cup object while nothing about the cup changes", async () => {
    const { result } = mount();
    await settle();
    const first = result.current.data;
    await pass(30_000);
    expect(api.fetchCup).toHaveBeenCalledTimes(2);
    expect(result.current.data).toBe(first);
  });
});

describe("useCup: when it asks again", () => {
  it("asks every 30 seconds in the lobby", async () => {
    mount();
    await settle();
    await pass(29_999);
    expect(api.fetchCup).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(api.fetchCup).toHaveBeenCalledTimes(2);
    await pass(30_000);
    await pass(30_000);
    expect(api.fetchCup).toHaveBeenCalledTimes(4);
  });

  it("does not ask while another screen is shown, and asks at once on the way back", async () => {
    const { rerender } = mount({ lobby: false });
    await pass(5 * MINUTE);
    expect(api.fetchCup).not.toHaveBeenCalled();
    rerender({ enabled: true, auth: authOf(), lobby: true, arenaOpen: false });
    await settle();
    expect(api.fetchCup).toHaveBeenCalledTimes(1);
  });

  it("never asks while the page is hidden, and asks at once when it is seen again", async () => {
    mount();
    await settle();
    setVisibility("hidden");
    await pass(10 * MINUTE);
    expect(api.fetchCup).toHaveBeenCalledTimes(1);
    setVisibility("visible");
    await settle();
    expect(api.fetchCup).toHaveBeenCalledTimes(2);
  });

  it("an open arena asks every 5 seconds inside the last 20 minutes and while the cup runs", async () => {
    serverClock(START - 10 * MINUTE);
    api.fetchCup.mockImplementation(() =>
      Promise.resolve(serverView({ state: "check_in", now: Date.now() + DEVICE_LAG }))
    );
    mount({ arenaOpen: true });
    await settle();
    await pass(4_999);
    expect(api.fetchCup).toHaveBeenCalledTimes(1);
    await pass(1);
    await pass(5_000);
    await pass(5_000);
    expect(api.fetchCup).toHaveBeenCalledTimes(4);
  });

  it("opening the arena asks at once", async () => {
    const { rerender } = mount();
    await settle();
    rerender({ enabled: true, auth: authOf(), lobby: true, arenaOpen: true });
    await settle();
    expect(api.fetchCup).toHaveBeenCalledTimes(2);
  });

  it("asks at the instant check-in opens, by the server's clock", async () => {
    serverClock(OPENS - 10_000);
    mount();
    await settle();
    await pass(10_000 - 1);
    expect(api.fetchCup).toHaveBeenCalledTimes(1);
    await pass(1 + 300);
    expect(api.fetchCup).toHaveBeenCalledTimes(2);
  });

  it("asks again with the new account's token when the one who looks changes", async () => {
    const { result, rerender } = mount({ auth: authOf({ status: "anonymous", user: null, getToken: () => undefined }) });
    await settle();
    rerender({ enabled: true, auth: authOf({ user: { id: "u2" }, getToken: () => "token-2" }), lobby: true, arenaOpen: false });
    await settle();
    expect(api.fetchCup).toHaveBeenLastCalledWith("token-2");
    expect(result.current.data).toMatchObject({ status: "ready" });
  });

  it("drops an answer that was asked for by the one who looked before", async () => {
    let answerGuest: (load: CupLoad) => void = () => undefined;
    api.fetchCup.mockImplementationOnce(() => new Promise<CupLoad>((resolve) => (answerGuest = resolve)));
    const { result, rerender } = mount({ auth: authOf({ status: "anonymous", user: null, getToken: () => undefined }) });
    api.fetchCup.mockResolvedValueOnce(view({ entry: "registered" }));
    rerender({ enabled: true, auth: authOf(), lobby: true, arenaOpen: false });
    await settle();
    expect(result.current.data).toMatchObject({ cup: { player: { code: "registered" } } });
    answerGuest(view({ guest: true }));
    await settle();
    expect(result.current.data).toMatchObject({ cup: { player: { code: "registered" } } });
  });

  it("drops the answer for the one who looked before even when it comes first", async () => {
    let answerGuest: (load: CupLoad) => void = () => undefined;
    let answerAccount: (load: CupLoad) => void = () => undefined;
    api.fetchCup.mockImplementationOnce(() => new Promise<CupLoad>((resolve) => (answerGuest = resolve)));
    const { result, rerender } = mount({ auth: authOf({ status: "anonymous", user: null, getToken: () => undefined }) });
    api.fetchCup.mockImplementationOnce(() => new Promise<CupLoad>((resolve) => (answerAccount = resolve)));
    rerender({ enabled: true, auth: authOf(), lobby: true, arenaOpen: false });
    await settle();
    answerGuest(view({ guest: true }));
    await settle();
    // The guest's cup is not the account's: nothing is shown until the account's own answer.
    expect(result.current.data).toEqual({ status: "loading" });
    answerAccount(view({ entry: "registered" }));
    await settle();
    expect(result.current.data).toMatchObject({ cup: { player: { code: "registered" } } });
  });

  it("stops asking once it is gone", async () => {
    const { unmount } = mount();
    await settle();
    unmount();
    await pass(5 * MINUTE);
    expect(api.fetchCup).toHaveBeenCalledTimes(1);
  });
});

describe("useCup: commands", () => {
  const registered = (): CupCommandAnswer => view({ entry: "registered", balance: 50_000 - FEE, entries: 23 });

  it("shows the view a command brings at once and gives the new balance to the wallet", async () => {
    api.sendCupCommand.mockResolvedValue(registered());
    const { result } = mount();
    await settle();
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.send("register");
    });
    expect(outcome).toEqual({ kind: "done" });
    expect(api.sendCupCommand).toHaveBeenCalledWith("register", "cup-2026-W51", "token-1");
    expect(result.current.data).toMatchObject({ cup: { player: { code: "registered" }, entries: 23 } });
    expect(applyBalance).toHaveBeenCalledWith(50_000 - FEE);
    expect(api.fetchCup).toHaveBeenCalledTimes(1);
  });

  it("shows which command is on its way and does not send a second one meanwhile", async () => {
    let answer: (value: CupCommandAnswer) => void = () => undefined;
    api.sendCupCommand.mockImplementation(() => new Promise<CupCommandAnswer>((resolve) => (answer = resolve)));
    const { result } = mount();
    await settle();
    let first: Promise<unknown> = Promise.resolve();
    act(() => {
      first = result.current.send("register");
    });
    expect(result.current.pending).toBe("register");
    await expect(result.current.send("register")).resolves.toEqual({ kind: "busy" });
    await expect(result.current.send("withdraw")).resolves.toEqual({ kind: "busy" });
    expect(api.sendCupCommand).toHaveBeenCalledTimes(1);
    await act(async () => {
      answer(registered());
      await first;
    });
    expect(result.current.pending).toBeNull();
    // Once the first is answered, the next command goes out.
    let second: Promise<unknown> = Promise.resolve();
    act(() => {
      second = result.current.send("withdraw");
    });
    expect(api.sendCupCommand).toHaveBeenCalledTimes(2);
    await act(async () => {
      answer(registered());
      await expect(second).resolves.toEqual({ kind: "done" });
    });
  });

  it.each<[string, CupAuth]>([
    ["has signed out", authOf({ status: "anonymous", user: null, getToken: () => undefined })],
    ["plays with another account", authOf({ user: { id: "u2" }, getToken: () => "token-2" })]
  ])("the balance of an answer is for nobody else: who pressed %s meanwhile", async (_name, auth) => {
    let answer: (value: CupCommandAnswer) => void = () => undefined;
    api.sendCupCommand.mockImplementation(() => new Promise<CupCommandAnswer>((resolve) => (answer = resolve)));
    const { result, rerender } = mount();
    await settle();
    let sent: Promise<unknown> = Promise.resolve();
    act(() => void (sent = result.current.send("register")));
    rerender({ enabled: true, auth, lobby: true, arenaOpen: false });
    await act(async () => {
      answer(registered());
      await sent;
    });
    expect(applyBalance).not.toHaveBeenCalled();
    expect(result.current.data).toMatchObject({ cup: { player: { code: "not_registered" } } });
  });

  it("a refusal comes back as its code, the wallet is left alone, and the cup is asked for again", async () => {
    api.sendCupCommand.mockResolvedValue({ kind: "refused", code: "CUP_REGISTRATION_CLOSED" });
    const { result } = mount();
    await settle();
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.send("register");
    });
    expect(outcome).toEqual({ kind: "refused", code: "CUP_REGISTRATION_CLOSED" });
    expect(applyBalance).not.toHaveBeenCalled();
    await settle();
    expect(api.fetchCup).toHaveBeenCalledTimes(2);
    expect(result.current.pending).toBeNull();
  });

  it("a command that did not arrive says why and leaves the cup as it was", async () => {
    api.sendCupCommand.mockResolvedValue({ kind: "failed", failure: "offline" });
    const { result } = mount();
    await settle();
    const before = result.current.data;
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.send("check-in");
    });
    expect(outcome).toEqual({ kind: "failed", failure: "offline" });
    expect(result.current.data).toBe(before);
    expect(result.current.pending).toBeNull();
    expect(applyBalance).not.toHaveBeenCalled();
  });

  it("without a session nothing is sent", async () => {
    const { result } = mount({ auth: authOf({ status: "anonymous", user: null, getToken: () => undefined }) });
    await settle();
    await expect(result.current.send("register")).resolves.toEqual({ kind: "failed", failure: "signed_out" });
    expect(api.sendCupCommand).not.toHaveBeenCalled();
  });

  it("without a cup nothing is sent", async () => {
    api.fetchCup.mockResolvedValue({ kind: "absent" });
    const { result } = mount();
    await settle();
    await expect(result.current.send("register")).resolves.toEqual({ kind: "failed", failure: "server" });
    expect(api.sendCupCommand).not.toHaveBeenCalled();
  });

  it("an older answer that arrives after a command's does not undo it", async () => {
    const { result } = mount();
    await settle();
    let answerPoll: (load: CupLoad) => void = () => undefined;
    api.fetchCup.mockImplementationOnce(() => new Promise<CupLoad>((resolve) => (answerPoll = resolve)));
    await pass(30_000);
    api.sendCupCommand.mockResolvedValue(registered());
    await act(async () => {
      await result.current.send("register");
    });
    answerPoll(view());
    await settle();
    expect(result.current.data).toMatchObject({ cup: { player: { code: "registered" } } });
  });

  it("a server that lost its cup in the answer to a command has none", async () => {
    api.sendCupCommand.mockResolvedValue({ kind: "absent" });
    const { result } = mount();
    await settle();
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.send("register");
    });
    expect(outcome).toEqual({ kind: "failed", failure: "server" });
    expect(result.current.data).toEqual({ status: "absent" });
  });
});

describe("useCup: coins given to the prizes", () => {
  const GIFT = { cupId: "cup-2026-W51", amount: 50_000 };
  const given = (): CupLoad => view({ gave: 50_000, balance: 150_000 });
  const idsSent = (): string[] => api.sendCupDonation.mock.calls.map(([gift]) => (gift as { donationId: string }).donationId);

  /** The hook with the cup in it, and one press after another. */
  async function giver(props: Partial<Props> = {}) {
    const hook = mount(props);
    await settle();
    const press = async (gift = GIFT): Promise<unknown> => {
      let outcome: unknown;
      await act(async () => {
        outcome = await hook.result.current.donate(gift);
      });
      return outcome;
    };
    return { ...hook, press };
  }

  it("shows what the gift made of the cup and gives the new balance to the wallet", async () => {
    api.sendCupDonation.mockResolvedValue(given());
    const { press, result } = await giver();
    await expect(press()).resolves.toEqual({ kind: "done" });
    expect(api.sendCupDonation).toHaveBeenCalledExactlyOnceWith({ ...GIFT, donationId: expect.stringMatching(/^[0-9a-f-]{36}$/u) }, "token-1");
    expect(result.current.data).toMatchObject({ cup: { donated: 50_000 } });
    expect(applyBalance).toHaveBeenCalledWith(150_000);
  });

  it("a second press while the first is on its way sends nothing", async () => {
    let answer: (value: CupLoad) => void = () => undefined;
    api.sendCupDonation.mockImplementation(() => new Promise<CupLoad>((resolve) => (answer = resolve)));
    const { result } = await giver();
    let first: Promise<unknown> = Promise.resolve();
    act(() => void (first = result.current.donate(GIFT)));
    expect(result.current.pending).toBe("donate");
    await expect(result.current.donate(GIFT)).resolves.toEqual({ kind: "busy" });
    await act(async () => {
      answer(given());
      await first;
    });
    expect(api.sendCupDonation).toHaveBeenCalledTimes(1);
  });

  it.each(["offline", "server", "rate_limited", "signed_out"] as const)("is the same gift until the server says what became of it, also on a page loaded again (%s)", async (failure) => {
    api.sendCupDonation.mockResolvedValue({ kind: "failed", failure });
    const before = await giver();
    await expect(before.press()).resolves.toEqual({ kind: "failed", failure });
    await before.press();
    before.unmount();
    api.sendCupDonation.mockResolvedValue(given());
    const after = await giver();
    await expect(after.press()).resolves.toEqual({ kind: "done" });
    expect(new Set(idsSent()).size).toBe(1);
    // That one is over: the next press is another gift.
    await after.press();
    expect(new Set(idsSent()).size).toBe(2);
  });

  it("asks the cup again when nobody answered, for the coins may be gone", async () => {
    api.sendCupDonation.mockResolvedValue({ kind: "failed", failure: "offline" });
    const { press, result } = await giver();
    const asked = api.fetchCup.mock.calls.length;
    api.fetchCup.mockResolvedValue(given());
    await press();
    await settle();
    expect(api.fetchCup.mock.calls.length).toBeGreaterThan(asked);
    expect(result.current.data).toMatchObject({ cup: { donated: 50_000 } });
  });

  it("a refused gift is over: the next press is another one", async () => {
    api.sendCupDonation.mockResolvedValue({ kind: "refused", code: "CUP_INSUFFICIENT_COINS" });
    const { press } = await giver();
    await expect(press()).resolves.toEqual({ kind: "refused", code: "CUP_INSUFFICIENT_COINS" });
    await press();
    expect(new Set(idsSent()).size).toBe(2);
  });

  it("another amount, or another account, is another gift", async () => {
    api.sendCupDonation.mockResolvedValue({ kind: "failed", failure: "offline" });
    const { press, unmount } = await giver();
    await press();
    await press({ ...GIFT, amount: 250_000 });
    unmount();
    const other = await giver({ auth: authOf({ user: { id: "u2" } }) });
    await other.press();
    expect(new Set(idsSent()).size).toBe(3);
  });

  it("a guest sends nothing", async () => {
    const { press } = await giver({ auth: authOf({ status: "anonymous", user: null, getToken: () => undefined }) });
    await press();
    expect(api.sendCupDonation).not.toHaveBeenCalled();
  });
});
