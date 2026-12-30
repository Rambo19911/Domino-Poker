// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LiveConnectionProvider } from "../../../lib/live/LiveConnection";
import type { CupLoad } from "../../../lib/cup/cupApi";
import { useCup, type CupAuth, type UseCup } from "../../../lib/cup/useCup";
import { fakeConnection } from "../../live/fakeServer";
import { FEE, viewOf } from "../views";

import afterCup from "./frames-after-cup.json";
import started from "./frames-cup-start.json";

const api = vi.hoisted(() => ({ fetchCup: vi.fn(), sendCupCommand: vi.fn(), sendCupDonation: vi.fn() }));
vi.mock("../../../lib/cup/cupApi", async (actual) => ({ ...(await actual<object>()), ...api }));

const MINUTE = 60_000;

type Json = Record<string, unknown>;

function recorded(frames: readonly unknown[], type: string, topic?: string): Json {
  const found = frames.find((frame) => (frame as Json).type === type && (topic === undefined || (frame as Json).topic === topic));
  if (found === undefined) throw new Error(`no ${type} ${topic ?? ""} was recorded`);
  return structuredClone(found) as Json;
}

const signedIn: CupAuth = { status: "authenticated", user: { id: "u1" }, getToken: () => "token-1", applyBalance: () => undefined };
const guest: CupAuth = { status: "anonymous", user: null, getToken: () => undefined, applyBalance: () => undefined };

interface Props {
  readonly auth: CupAuth;
  readonly arenaOpen: boolean;
}

function mount(world: ReturnType<typeof fakeConnection>, props: Props) {
  const wrapper = ({ children }: { readonly children: ReactNode }) => (
    <LiveConnectionProvider connection={world.connection} token="token-1">
      {children}
    </LiveConnectionProvider>
  );
  return renderHook((change: Props) => useCup({ enabled: true, lobby: true, ...change }), { wrapper, initialProps: props });
}

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-12-19T03:00:00Z"));
  // Over HTTP the server tells an older cup: what the socket tells must win.
  api.fetchCup.mockImplementation(() => Promise.resolve({ kind: "view", view: viewOf({ now: Date.now() }) }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  api.fetchCup.mockReset();
});

describe("useCup over the app's one connection", () => {
  it("holds the connection only while the arena is open, and follows the summary, the race and its own topic", async () => {
    const world = fakeConnection();
    const { rerender } = mount(world, { auth: signedIn, arenaOpen: false });
    await pass(0);
    expect(world.sockets).toHaveLength(0);

    rerender({ auth: signedIn, arenaOpen: true });
    act(() => {
      world.last().up();
    });
    expect(world.last().cupSent()).toEqual([{ type: "CUP_SUBSCRIBE", topics: ["summary", "me", "race"] }]);

    rerender({ auth: signedIn, arenaOpen: false });
    expect(world.last().closed).toBe(true);
  });

  it("shows the cup the socket tells, with the stages it plays, and stops asking over HTTP while the socket serves", async () => {
    const world = fakeConnection();
    const { result } = mount(world, { auth: signedIn, arenaOpen: true });
    await pass(0);
    act(() => {
      world.last().up();
      world.last().emit(recorded(started, "CUP_SNAPSHOT", "summary"));
      world.last().emit(recorded(started, "CUP_DELTA", "summary"));
      world.last().emit(recorded(started, "CUP_SNAPSHOT", "me"));
    });
    const asked = api.fetchCup.mock.calls.length;

    expect(result.current.data).toMatchObject({ status: "ready", cup: { id: "cup-2026-W53", phase: "running", field: 101, current: 0 } });
    expect(result.current.data.status === "ready" && result.current.data.cup.stages.map((row) => row.stage.tables)).toEqual([26, 8, 4, 1]);
    expect(result.current.live?.stage).toBe(0);
    expect(world.last().cupSent().at(-1)).toEqual({
      type: "CUP_SUBSCRIBE",
      topics: ["summary", "me", "race", "stage:0", "stage:1", "stage:2", "stage:3"],
      have: { summary: (recorded(started, "CUP_DELTA", "summary").v as number) }
    });

    await pass(10 * MINUTE);
    expect(api.fetchCup).toHaveBeenCalledTimes(asked);
  });

  it.each<[string, (cup: UseCup) => Promise<unknown>]>([
    ["register", (cup) => cup.send("register")],
    ["withdraw", (cup) => cup.send("withdraw")],
    ["check-in", (cup) => cup.send("check-in")],
    ["donate", (cup) => cup.donate({ cupId: "cup-2026-W53", amount: 50_000 })]
  ])("gives the purse what a command left in it, also when the socket told a newer cup before the answer (%s)", async (_name, press) => {
    const world = fakeConnection();
    const told: number[] = [];
    const { result } = mount(world, { auth: { ...signedIn, applyBalance: (sum) => void told.push(sum) }, arenaOpen: true });
    await pass(0);
    act(() => {
      world.last().up();
      world.last().emit(recorded(started, "CUP_SNAPSHOT", "summary"));
      world.last().emit(recorded(started, "CUP_SNAPSHOT", "me"));
    });
    let answer: (load: CupLoad) => void = () => undefined;
    const onItsWay = new Promise<CupLoad>((resolve) => (answer = resolve));
    api.sendCupCommand.mockReturnValue(onItsWay);
    api.sendCupDonation.mockReturnValue(onItsWay);
    let outcome: Promise<unknown> = Promise.resolve();
    act(() => void (outcome = press(result.current)));
    act(() => world.last().emit(recorded(started, "CUP_DELTA", "summary")));
    const newest = result.current.data;

    await act(async () => {
      answer({ kind: "view", view: viewOf({ entry: "registered", balance: 60_000 - FEE }) });
      await expect(outcome).resolves.toEqual({ kind: "done" });
    });

    expect(told).toEqual([60_000 - FEE]);
    expect(result.current.data).toBe(newest);
  });

  it("asks over HTTP again while the socket is lost, and keeps what it showed", async () => {
    const world = fakeConnection();
    const { result } = mount(world, { auth: signedIn, arenaOpen: true });
    await pass(0);
    act(() => {
      world.last().up();
      world.last().emit(recorded(afterCup, "CUP_SNAPSHOT", "summary"));
      world.last().emit(recorded(afterCup, "CUP_SNAPSHOT", "me"));
    });
    const asked = api.fetchCup.mock.calls.length;
    api.fetchCup.mockImplementation(() => Promise.resolve({ kind: "failed", failure: "offline" }));

    act(() => world.last().handlers.onClose(1006));
    await pass(MINUTE);

    expect(api.fetchCup.mock.calls.length).toBeGreaterThan(asked);
    expect(result.current.live?.link).toBe("lost");
    expect(result.current.data).toMatchObject({ status: "ready", stale: "offline", cup: { id: "cup-2026-W53" } });
  });

  it("waits for the account's own topic before it shows the cup to an account", async () => {
    const world = fakeConnection();
    api.fetchCup.mockImplementation(() => new Promise(() => undefined));
    const { result } = mount(world, { auth: signedIn, arenaOpen: true });
    act(() => {
      world.last().up();
      world.last().emit(recorded(afterCup, "CUP_SNAPSHOT", "summary"));
    });
    expect(result.current.data.status).toBe("loading");

    act(() => world.last().emit(recorded(afterCup, "CUP_SNAPSHOT", "me")));
    expect(result.current.data).toMatchObject({ status: "ready", cup: { balance: 60_000, player: { code: "not_registered" } } });
  });

  it("shows a guest the cup without an account's part, and does not ask for one", async () => {
    const world = fakeConnection();
    api.fetchCup.mockImplementation(() => new Promise(() => undefined));
    const { result } = mount(world, { auth: guest, arenaOpen: true });
    act(() => {
      world.last().up();
      world.last().emit(recorded(afterCup, "CUP_SNAPSHOT", "summary"));
    });

    expect(world.last().cupSent()[0]).toEqual({ type: "CUP_SUBSCRIBE", topics: ["summary", "race"] });
    expect(result.current.data).toMatchObject({ status: "ready", cup: { balance: null, player: { code: "guest" } } });
  });

  it("keeps the connection for an account in play after the arena closes, and follows the stage of its table", async () => {
    const world = fakeConnection();
    const { rerender } = mount(world, { auth: signedIn, arenaOpen: true });
    await pass(0);
    act(() => {
      world.last().up();
      world.last().emit(recorded(started, "CUP_SNAPSHOT", "summary"));
      world.last().emit(recorded(started, "CUP_DELTA", "summary"));
      world.last().emit(recorded(started, "CUP_SNAPSHOT", "me"));
    });
    const playing = started.filter((frame) => (frame as Json).type === "CUP_SNAPSHOT" && (frame as Json).topic === "me").at(-1);
    act(() => world.last().emit(structuredClone(playing) as Json));

    rerender({ auth: signedIn, arenaOpen: false });

    expect(world.last().closed).toBe(false);
    expect(world.last().cupSent().at(-1)).toMatchObject({ type: "CUP_SUBSCRIBE", topics: ["summary", "me", "stage:0"] });
  });
});
