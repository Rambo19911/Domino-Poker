import type { PyramidDay, PyramidFinished } from "@domino-poker/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AuthResult } from "../../lib/auth/authApi";
import { apiFinishPyramid, apiOpenPyramid, apiPyramidDay } from "../../lib/pyramid/api";
import { deliveryOf, endLine, endOf, endPlace, type Delivery } from "../../lib/pyramid/endView";
import type { SavedGame } from "../../lib/pyramid/saved";
import { computerPlaces } from "../../lib/pyramid/tableLayout";
import { pyramidTexts } from "../../lib/pyramid/texts";
import { keyOf } from "../publicKey";

const RUN = { status: "cleared", parks: 5, undos: 3, timeMs: 154_000, place: 12 } as const;
const DAY: PyramidDay = { day: "20261224", par: 4, pockets: 2, serverNow: 0, endsAt: 1, run: RUN, top: [], me: { place: 12, publicKey: keyOf("marta"), username: "Marta", avatar: "avatar-01", parks: 5, timeMs: 154_000 } };
const SENT: SavedGame = { day: "20261224", moves: ["t0"], undos: 3, result: { parks: 5, timeMs: 150_000 } };
const yes = (coins: number, run: PyramidDay["run"] = RUN): AuthResult<PyramidFinished> => ({ ok: true, data: { day: { ...DAY, run }, coins, balance: 7 } });
const no = (status: number, error = "request_failed"): AuthResult<PyramidFinished> => ({ ok: false, status, error });
const waiting = (over: Partial<Extract<Delivery, { kind: "waiting" }>> = {}): Delivery => ({ kind: "waiting", loggedOut: false, mayBeSaved: false, ...over });

describe("what has become of a cleared game", () => {
  it("is saved as the player's own when it was paid, or when a try before was lost on its way back", () => {
    expect(deliveryOf(yes(1000), SENT, undefined)).toEqual({ kind: "saved", day: DAY, isOwn: true });
    expect(deliveryOf(yes(0), SENT, waiting({ mayBeSaved: true }))).toMatchObject({ isOwn: true });
  });

  it.each([
    ["no try before", RUN, undefined],
    ["no try before that the server can have taken", RUN, waiting()],
    ["other parks", { ...RUN, parks: 6 }, waiting({ mayBeSaved: true })],
    ["other undos", { ...RUN, undos: 0 }, waiting({ mayBeSaved: true })]
  ] as const)("is another device's result when nothing was paid and there was %s", (_what, run, before) => {
    expect(deliveryOf(yes(0, run), SENT, before)).toMatchObject({ kind: "saved", isOwn: false });
  });

  it.each([
    [0, true],
    [502, true],
    [500, true],
    [429, false],
    [404, false]
  ])("waits after %i, and remembers whether the server may have taken it: %s", (status, mayBeSaved) => {
    expect(deliveryOf(no(status), SENT, undefined)).toEqual(waiting({ mayBeSaved }));
    expect(deliveryOf(no(status), SENT, waiting({ mayBeSaved: true }))).toEqual(waiting({ mayBeSaved: true }));
  });

  it("waits for a login after 401", () => {
    expect(deliveryOf(no(401, "unauthorized"), SENT, undefined)).toEqual(waiting({ loggedOut: true }));
  });

  it.each([["day_over", "late"], ["wrong_move", "wrong"], ["not_cleared", "wrong"], ["not_opened", "wrong"], ["invalid_input", "wrong"]])("is decided by the server's %s", (error, kind) => {
    expect(deliveryOf(no(409, error), SENT, waiting())).toEqual({ kind });
  });
});

describe("the end's window", () => {
  const ENDED = { parks: 6, timeMs: 150_000, undos: 1 };
  const nothing = { place: null, coins: null, notes: [], canRetry: false, rows: null };

  it("has this browser's own numbers and no more for a game that is for oneself, and until the server has answered", () => {
    const own = { ...ENDED, over: 2, ...nothing };
    expect(endOf("oneself", 4, ENDED, undefined)).toEqual({ player: "oneself", ...own });
    expect(endOf("account", 4, ENDED, undefined)).toEqual({ player: "account", ...own });
    expect(endOf("guest", 4, ENDED, undefined)).toEqual({ player: "guest", ...own, notes: ["guestLine"] });
  });

  it("has the server's numbers, the place, the coins and the day's list once it is saved", () => {
    expect(endOf("account", 4, ENDED, { kind: "saved", day: DAY, isOwn: true })).toEqual({ player: "account", parks: 5, timeMs: 154_000, undos: 3, over: 1, place: 12, coins: 1000, notes: [], canRetry: false, rows: [DAY.me] });
  });

  it("has another device's result without coins", () => {
    expect(endOf("account", 4, ENDED, { kind: "saved", day: DAY, isOwn: false })).toMatchObject({ parks: 5, place: 12, coins: null, notes: ["otherDevice"] });
  });

  it("offers another try only where one can help", () => {
    expect(endOf("account", 4, ENDED, waiting())).toMatchObject({ parks: 6, notes: ["notSaved"], canRetry: true });
    expect(endOf("account", 4, ENDED, waiting({ loggedOut: true }))).toMatchObject({ notes: ["notSaved", "guestLine"], canRetry: false });
    expect(endOf("account", 4, ENDED, { kind: "late" })).toMatchObject({ parks: 6, notes: ["dayOver"], canRetry: false });
  });

  it.each([
    [{ undos: 0, place: null }, "Time 2:30"],
    [{ undos: 1, place: null }, "Time 2:30 · 1 undo"],
    [{ undos: 7, place: 1234 }, "Time 2:30 · 7 undos · number 1,234 today"]
  ])("tells the time, the undos if there were any and the place: %j", (over, line) => {
    expect(endLine({ ...endOf("account", 4, ENDED, undefined), ...over }, pyramidTexts("en"))).toBe(line);
  });
});

describe("the window's place", () => {
  const { emblem } = computerPlaces(2);

  it("is where the emblem lit up on the stage, in a window of any shape", () => {
    expect(endPlace({ width: 1920, height: 1080, phone: false }, emblem)).toEqual({ x: 720, y: 390, scale: 1.4 });
    expect(endPlace({ width: 1960, height: 1080, phone: false }, emblem)).toMatchObject({ x: 740, y: 390 });
    expect(endPlace({ width: 960, height: 640, phone: false }, emblem)).toEqual({ x: 360, y: 245, scale: 0.7 });
  });

  it("is the middle of the screen on a phone, upright or sideways", () => {
    expect(endPlace({ width: 390, height: 844, phone: true }, emblem)).toBeUndefined();
    expect(endPlace({ width: 844, height: 390, phone: false }, emblem)).toBeUndefined();
  });
});

describe("asking the server", () => {
  const answer = (body: string | ReadableStream, status = 200) => vi.stubGlobal("fetch", vi.fn(async (_url: string, _init: RequestInit) => new Response(body, { status })));
  const sentBody = () => JSON.parse(String(vi.mocked(fetch).mock.calls[0]![1]!.body)) as unknown;
  afterEach(() => vi.unstubAllGlobals());

  it("sends the day, the moves and as many undos as the server takes, with the account's token", async () => {
    answer(JSON.stringify({ day: DAY, coins: 1000, balance: 7 }));
    expect(await apiFinishPyramid("token-m", { ...SENT, undos: 12_345, startedAt: 5 })).toMatchObject({ ok: true, data: { coins: 1000 } });
    expect(sentBody()).toEqual({ day: "20261224", moves: ["t0"], undos: 9_999 });
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect([String(url).endsWith("/daily/pyramid/finish"), init!.method, new Headers(init!.headers).get("authorization")]).toEqual([true, "POST", "Bearer token-m"]);
  });

  it("passes a refusal on", async () => {
    answer('{"error":"day_over"}', 409);
    expect(await apiFinishPyramid("token-m", SENT)).toMatchObject({ ok: false, status: 409, error: "day_over" });
  });

  describe.each([
    ["the day", () => apiPyramidDay("token-m")],
    ["the opened day", () => apiOpenPyramid("token-m")],
    ["the result", () => apiFinishPyramid("token-m", SENT)]
  ])("when %s was asked for", (_what, ask) => {
    it.each(["<html>Log in to the network</html>", "{}", "null", ""])("has no answer in what is not the server's: %j", async (body) => {
      answer(body);
      expect(await ask()).toEqual({ ok: false, status: 0, error: "network_error" });
    });

    it("has no answer in one that breaks off after its headers", async () => {
      answer(new ReadableStream({ pull: (body) => body.error(new TypeError("terminated")) }));
      expect(await ask()).toEqual({ ok: false, status: 0, error: "network_error" });
    });
  });
});
