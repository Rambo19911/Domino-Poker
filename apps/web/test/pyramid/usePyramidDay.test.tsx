// @vitest-environment happy-dom
import type { PyramidDay } from "@domino-poker/shared";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UseAuthUser } from "../../lib/auth/useAuthUser";
import { apiPyramidDay } from "../../lib/pyramid/api";
import { saveGame } from "../../lib/pyramid/saved";
import { usePyramidDay } from "../../lib/pyramid/usePyramidDay";

/** When the server is asked for the day's pyramid, and what is shown when it does not answer. */
vi.mock("../../lib/pyramid/api", () => ({ apiPyramidDay: vi.fn() }));

/** The device's clock is five minutes behind the server's. */
const DEVICE_NOW = Date.parse("2026-12-24T23:50:00Z");
const BEHIND = 300_000;
const MIDNIGHT = Date.parse("2026-12-25T00:00:00Z");
const DAY_MS = 86_400_000;
const offline = { ok: false, status: 0, error: "network_error" } as const;

type Auth = Parameters<typeof usePyramidDay>[0];
const user = (id: string) => ({ id }) as UseAuthUser["user"];
const guest: Auth = { status: "anonymous", user: null, getToken: () => undefined };
const marta: Auth = { status: "authenticated", user: user("marta"), getToken: () => "token-m" };
const loading: Auth = { status: "loading", user: null, getToken: () => undefined };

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
