import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { askForMatch, sendRecord, sendWaitingRecords } from "../../lib/classic/soloRecord";
import { reloadGate } from "../../lib/pwa/reloadGate";

/**
 * A match against bots that the server can check: its deals are asked for before
 * it, its plays are sent after it, and whatever goes wrong, the player neither
 * waits long nor hears of it.
 */

const SETUP = { rules: "classic", target: 100, level: "easy" } as const;
const STARTED = { id: "6a1c0f5e-0d0b-4a53-9a55-0a4c86f1b001", seed: "6a1c0f5e-0d0b-4a53-9a55-0a4c86f1b002" };
const RECORD = { id: STARTED.id, plays: "15R56L" };

/** The server's answers in turn, the last one for good; 0: nobody answers. */
function server(...answers: readonly (readonly [status: number, body?: unknown])[]) {
  const fetched = vi.fn(async (_url: string, _init?: RequestInit) => {
    const [status, body] = answers[Math.min(fetched.mock.calls.length, answers.length) - 1]!;
    if (status === 0) throw new TypeError("no connection");
    return new Response(JSON.stringify(body ?? {}), { status });
  });
  vi.stubGlobal("fetch", fetched);
  return fetched;
}

const sent = (fetched: ReturnType<typeof server>) =>
  fetched.mock.calls.map(([url, init]) => ({
    path: new URL(url).pathname,
    method: init?.method,
    account: new Headers(init?.headers).get("authorization"),
    body: JSON.parse(String(init?.body)) as unknown
  }));

afterEach(() => vi.unstubAllGlobals());

describe("askForMatch", () => {
  it("gives the id and the seed the server made for this setup", async () => {
    const fetched = server([200, STARTED]);
    expect(await askForMatch("token-1", SETUP)).toEqual(STARTED);
    expect(sent(fetched)).toEqual([{ path: "/classic/solo/start", method: "POST", account: "Bearer token-1", body: SETUP }]);
  });

  it("asks nothing for a guest", async () => {
    const fetched = server([200, STARTED]);
    expect(await askForMatch(undefined, SETUP)).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });

  it.each([
    ["nobody answers", [0]],
    ["the account's hour is used up", [429, { error: "rate_limited" }]],
    ["the server does not know the route", [404, { error: "not_found" }]],
    ["the server fails", [500, STARTED]],
    ["the answer is no match", [200, { id: STARTED.id }]]
  ] as const)("gives nothing when %s, and asks once", async (_when, answer) => {
    const fetched = server(answer);
    expect(await askForMatch("token-1", SETUP)).toBeNull();
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it("waits a second and a half for a server that does not answer, and no longer", async () => {
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted")))));
    const from = performance.now();
    expect(await askForMatch("token-1", SETUP)).toBeNull();
    const waited = performance.now() - from;
    expect(waited).toBeGreaterThan(1_400);
    expect(waited).toBeLessThan(2_500);
  });
});

describe("sendRecord", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    reloadGate.setPlace("free");
  });
  afterEach(() => {
    reloadGate.setPlace("unknown");
    vi.useRealTimers();
  });

  it("sends the plays at once, and once when the server takes them", async () => {
    const fetched = server([200, { place: 2 }]);
    await sendRecord("token-1", RECORD);
    expect(sent(fetched)).toEqual([{ path: "/classic/solo/finish", method: "POST", account: "Bearer token-1", body: RECORD }]);
    sendWaitingRecords();
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it("sends nothing for who is no longer signed in", async () => {
    const fetched = server([200, { place: 2 }]);
    await sendRecord(undefined, RECORD);
    expect(fetched).not.toHaveBeenCalled();
  });

  it.each([400, 401, 404, 409])("does not send a record again that was refused with %i", async (status) => {
    const fetched = server([status]);
    await sendRecord("token-1", RECORD);
    sendWaitingRecords();
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it.each([0, 429, 500, 503])("tries again after 2, 6 and 20 seconds on %i, then once when the lobby shows", async (status) => {
    const fetched = server([status]);
    const tries = () => fetched.mock.calls.length;
    void sendRecord("token-1", RECORD);
    for (const [wait, before] of [[2_000, 1], [6_000, 2], [20_000, 3]] as const) {
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(tries()).toBe(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(tries()).toBe(before + 1);
    }
    await vi.advanceTimersByTimeAsync(600_000);
    expect(tries()).toBe(4);
    sendWaitingRecords();
    sendWaitingRecords();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(tries()).toBe(5);
    expect(sent(fetched).every(({ account, body }) => account === "Bearer token-1" && JSON.stringify(body) === JSON.stringify(RECORD))).toBe(true);
  });

  it("stops at the first try that arrives", async () => {
    const fetched = server([0], [200, { place: 1 }]);
    void sendRecord("token-1", RECORD);
    await vi.advanceTimersByTimeAsync(600_000);
    sendWaitingRecords();
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it("keeps the page from being loaded again by itself until the tries are over", async () => {
    server([0]);
    void sendRecord("token-1", RECORD);
    await vi.advanceTimersByTimeAsync(27_000);
    expect(reloadGate.isOpen()).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(reloadGate.isOpen()).toBe(true);
    sendWaitingRecords();
  });
});
