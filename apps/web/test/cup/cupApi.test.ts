import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchCup, fetchCupPatrons, sendCupCommand, sendCupDonation } from "../../lib/cup/cupApi";
import { LAST_PAID, LAST_REFUNDED, lastAs, patronsOf, viewOf } from "./views";

const requestJson = vi.hoisted(() => vi.fn());
vi.mock("../../lib/auth/authApi", () => ({
  requestJson,
  jsonInit: (method: string, body?: unknown, token?: string) => ({ method, body, token })
}));

const ok = (data: unknown) => ({ ok: true, data });
const failed = (status: number, error: string) => ({ ok: false, status, error });

afterEach(() => {
  requestJson.mockReset();
  vi.useRealTimers();
});

const paid = viewOf({ last: LAST_PAID, myLast: lastAs.finalist(2, 140_000) });
const refunded = viewOf({ last: LAST_REFUNDED, myLast: lastAs.refunded });

describe("fetchCup", () => {
  it("asks for the current cup with the account's token and gives the view", async () => {
    const view = viewOf();
    requestJson.mockResolvedValueOnce(ok(view));
    await expect(fetchCup("token-1")).resolves.toEqual({ kind: "view", view });
    expect(requestJson).toHaveBeenCalledWith("/cup/current", { method: "GET", body: undefined, token: "token-1" });
  });

  it("a guest asks without a token", async () => {
    requestJson.mockResolvedValueOnce(ok(viewOf({ guest: true })));
    await fetchCup(undefined);
    expect(requestJson).toHaveBeenCalledWith("/cup/current", { method: "GET", body: undefined, token: undefined });
  });

  it("404 means the server has no cup, which is not a failure", async () => {
    requestJson.mockResolvedValueOnce(failed(404, "not_found"));
    await expect(fetchCup(undefined)).resolves.toEqual({ kind: "absent" });
  });

  it("names why nothing came", async () => {
    requestJson.mockResolvedValueOnce(failed(0, "network_error"));
    await expect(fetchCup(undefined)).resolves.toEqual({ kind: "failed", failure: "offline" });
    requestJson.mockResolvedValueOnce(failed(429, "rate_limited"));
    await expect(fetchCup(undefined)).resolves.toEqual({ kind: "failed", failure: "rate_limited" });
    requestJson.mockResolvedValueOnce(failed(500, "internal_error"));
    await expect(fetchCup(undefined)).resolves.toEqual({ kind: "failed", failure: "server" });
    requestJson.mockResolvedValueOnce(failed(401, "unauthorized"));
    await expect(fetchCup(undefined)).resolves.toEqual({ kind: "failed", failure: "signed_out" });
  });

  it("a token the server no longer accepts still gets the cup, as a guest sees it", async () => {
    const guestView = viewOf({ guest: true });
    requestJson.mockResolvedValueOnce(failed(401, "unauthorized")).mockResolvedValueOnce(ok(guestView));
    await expect(fetchCup("old-token")).resolves.toEqual({ kind: "view", view: guestView });
    expect(requestJson).toHaveBeenCalledTimes(2);
    expect(requestJson).toHaveBeenLastCalledWith("/cup/current", { method: "GET", body: undefined, token: undefined });
  });

  it.each([
    ["a paid last cup and a finalist", viewOf({ last: LAST_PAID, myLast: lastAs.finalist(2, 140_000) })],
    ["a paid last cup and one who went out", viewOf({ last: LAST_PAID, myLast: lastAs.eliminated(0) })],
    ["a paid last cup and a missed check-in", viewOf({ last: LAST_PAID, myLast: lastAs.noShow })],
    ["a cancelled last cup and a refund", viewOf({ last: LAST_REFUNDED, myLast: lastAs.refunded })],
    ["a cancelled last cup that never had a seed", viewOf({ guest: true, last: { ...LAST_REFUNDED, seed: null, seedCommitment: null } })],
    ["patrons, one of them gone", viewOf({ patrons: [...patronsOf(11), { gone: true, name: "Deleted player", amount: 50_000 }], gave: 50_000 })],
    ["a cancelled cup with its reason", viewOf({ state: "cancelled", cancelReason: "below_min_field" })],
    // Words a later server may add: the view is still a view, and the model leaves them out.
    ["a cancel reason of a later server", { ...refunded, last: { ...refunded.last, cancelReason: "meteor" } }],
    ["a word about the account of a later server", { ...paid, me: { ...paid.me, last: { kind: "promoted" } } }]
  ])("takes every view the server builds (%s)", async (_name, view) => {
    requestJson.mockResolvedValueOnce(ok(view));
    await expect(fetchCup("token-1")).resolves.toEqual({ kind: "view", view });
  });

  it("lets through a view with fields this client does not know", async () => {
    const view = { ...viewOf(), lastCup: { champion: "x" }, cup: { ...viewOf().cup, cancelReason: "too_few" } };
    requestJson.mockResolvedValueOnce(ok(view));
    await expect(fetchCup(undefined)).resolves.toEqual({ kind: "view", view });
  });

  it.each([
    ["nothing", null],
    ["a text", "ok"],
    ["no clock", { cup: viewOf().cup }],
    ["no cup", { now: 1 }],
    ["a state it does not know", { ...viewOf(), cup: { ...viewOf().cup, state: "paused" } }],
    ["no id", { ...viewOf(), cup: { ...viewOf().cup, id: undefined } }],
    ["a pool that is not a number", { ...viewOf(), cup: { ...viewOf().cup, prizePool: "200000" } }],
    ["no start", { ...viewOf(), cup: { ...viewOf().cup, startsAt: undefined } }],
    ["an account part without a balance", { ...viewOf(), me: { ...viewOf().me, balance: null } }],
    ["an account part without actions", { ...viewOf(), me: { ...viewOf().me, actions: undefined } }],
    ["an action that is not a permission", { ...viewOf(), me: { ...viewOf().me, actions: { ...viewOf().me?.actions, checkIn: {} } } }],
    ["a refusal without a reason", { ...viewOf(), me: { ...viewOf().me, actions: { ...viewOf().me?.actions, register: { allowed: false } } } }],
    ["an entry that is not one", { ...viewOf(), me: { ...viewOf().me, entry: "registered" } }],
    ["no prizes", { ...viewOf(), cup: { ...viewOf().cup, prizes: undefined } }],
    ["a prize that is not a number", { ...viewOf(), cup: { ...viewOf().cup, prizes: [1, "2", 3, 4] } }],
    ["a cancel reason that is not a text", { ...viewOf(), cup: { ...viewOf().cup, cancelReason: 5 } }],
    ["patrons without a count", { ...viewOf(), cup: { ...viewOf().cup, patrons: { top: [] } } }],
    ["a patron without an amount", { ...viewOf(), cup: { ...viewOf().cup, patrons: { count: 1, top: [{ name: "a", publicKey: "k", avatar: "avatar-01" }] } } }],
    ["a last cup that is not one", { ...viewOf(), last: "cup-2026-W50" }],
    ["a last cup in a state that is not over", { ...paid, last: { ...paid.last, state: "running" } }],
    ["a last cup without its field", { ...paid, last: { ...paid.last, fieldSize: undefined } }],
    ["a paid cup without places", { ...paid, last: { ...paid.last, places: undefined } }],
    ["a place without a name", { ...paid, last: { ...paid.last, places: [{ place: 1, prize: 5 }] } }],
    ["a place whose prize is not a number", { ...paid, last: { ...paid.last, places: [{ place: 1, name: "a", prize: "5" }] } }],
    ["a place without its number", { ...paid, last: { ...paid.last, places: [{ name: "a", prize: 5 }] } }],
    ["a last cup without an id", { ...paid, last: { ...paid.last, id: undefined } }],
    ["a last cup without its start", { ...paid, last: { ...paid.last, startsAt: undefined } }],
    ["a finalist without a place", { ...paid, me: { ...paid.me, last: { kind: "finalist", prize: 5 } } }],
    ["a paid cup without its pool", { ...paid, last: { ...paid.last, prizePool: undefined } }],
    ["a cancelled cup without a reason", { ...refunded, last: { ...refunded.last, cancelReason: undefined } }],
    ["a word about the account that has no kind", { ...paid, me: { ...paid.me, last: {} } }],
    ["a finalist without a prize", { ...paid, me: { ...paid.me, last: { kind: "finalist", place: 2 } } }],
    ["one who went out, without a stage", { ...paid, me: { ...paid.me, last: { kind: "eliminated" } } }],
    ["a refund without an amount", { ...refunded, me: { ...refunded.me, last: { kind: "refunded" } } }]
  ])("an answer that is not a cup view (%s) is a server failure, never drawn", async (_name, data) => {
    requestJson.mockResolvedValueOnce(ok(data));
    await expect(fetchCup(undefined)).resolves.toEqual({ kind: "failed", failure: "server" });
  });
});

describe("sendCupCommand", () => {
  it("posts the cup's id to the command's route and gives the view that comes back", async () => {
    const view = viewOf({ entry: "registered" });
    requestJson.mockResolvedValueOnce(ok(view));
    await expect(sendCupCommand("register", "cup-2026-W51", "token-1")).resolves.toEqual({ kind: "view", view });
    expect(requestJson).toHaveBeenCalledWith("/cup/register", {
      method: "POST",
      body: { cupId: "cup-2026-W51" },
      token: "token-1"
    });
  });

  it("uses the route of each command", async () => {
    requestJson.mockResolvedValue(ok(viewOf()));
    await sendCupCommand("withdraw", "c", "t");
    await sendCupCommand("check-in", "c", "t");
    expect(requestJson.mock.calls.map((call) => call[0])).toEqual(["/cup/withdraw", "/cup/check-in"]);
  });

  it("a refusal of the cup comes back as its code", async () => {
    requestJson.mockResolvedValueOnce(failed(402, "CUP_INSUFFICIENT_COINS"));
    await expect(sendCupCommand("register", "c", "t")).resolves.toEqual({
      kind: "refused",
      code: "CUP_INSUFFICIENT_COINS"
    });
    requestJson.mockResolvedValueOnce(failed(409, "CUP_CHECK_IN_NOT_OPEN"));
    await expect(sendCupCommand("check-in", "c", "t")).resolves.toEqual({ kind: "refused", code: "CUP_CHECK_IN_NOT_OPEN" });
  });

  it("anything else that is not a view is a failure with its kind", async () => {
    requestJson.mockResolvedValueOnce(failed(401, "unauthorized"));
    await expect(sendCupCommand("register", "c", "t")).resolves.toEqual({ kind: "failed", failure: "signed_out" });
    requestJson.mockResolvedValueOnce(failed(409, "SOMETHING_ELSE"));
    await expect(sendCupCommand("register", "c", "t")).resolves.toEqual({ kind: "failed", failure: "server" });
    requestJson.mockResolvedValueOnce(failed(404, "not_found"));
    await expect(sendCupCommand("register", "c", "t")).resolves.toEqual({ kind: "absent" });
    requestJson.mockResolvedValueOnce(failed(0, "network_error"));
    await expect(sendCupCommand("register", "c", "t")).resolves.toEqual({ kind: "failed", failure: "offline" });
  });
});

describe("sendCupDonation", () => {
  const GIFT = { cupId: "cup-2026-W51", amount: 50_000, donationId: "7d0ed0a8-0000-4000-8000-000000000001" };

  it("posts the gift and gives the view that comes back", async () => {
    const view = viewOf({ patrons: patronsOf(1), gave: 50_000 });
    requestJson.mockResolvedValueOnce(ok(view));
    await expect(sendCupDonation(GIFT, "token-1")).resolves.toEqual({ kind: "view", view });
    expect(requestJson).toHaveBeenCalledExactlyOnceWith("/cup/donate", { method: "POST", body: GIFT, token: "token-1" });
  });

  it("asks once more by itself when nobody answered, and it is the very same gift", async () => {
    vi.useFakeTimers();
    requestJson.mockResolvedValueOnce(failed(0, "network_error")).mockResolvedValueOnce(failed(502, "bad_gateway"));
    const answer = sendCupDonation(GIFT, "token-1");
    await vi.runAllTimersAsync();
    await expect(answer).resolves.toMatchObject({ kind: "failed" });
    expect(requestJson.mock.calls.map(([path, init]) => [path, init.body])).toEqual([["/cup/donate", GIFT], ["/cup/donate", GIFT]]);
  });

  it.each([[402, "CUP_INSUFFICIENT_COINS"], [409, "CUP_DONATIONS_CLOSED"], [409, "CUP_NOT_CURRENT"], [409, "CUP_DONATION_MISMATCH"]])("a refusal comes back as its code and is not asked again (%s %s)", async (status, code) => {
    requestJson.mockResolvedValueOnce(failed(status, code));
    await expect(sendCupDonation(GIFT, "t")).resolves.toEqual({ kind: "refused", code });
    expect(requestJson).toHaveBeenCalledTimes(1);
  });

  it("the limit of an hour is not a refusal of the gift", async () => {
    requestJson.mockResolvedValueOnce(failed(429, "rate_limited"));
    await expect(sendCupDonation(GIFT, "t")).resolves.toEqual({ kind: "failed", failure: "rate_limited" });
  });
});

describe("fetchCupPatrons", () => {
  it("gives everyone who gave, and nothing when the answer is not a list of them", async () => {
    const list = { cupId: "cup-2026-W51", patrons: patronsOf(12) };
    requestJson.mockResolvedValueOnce(ok(list));
    await expect(fetchCupPatrons()).resolves.toEqual(list);
    expect(requestJson).toHaveBeenCalledWith("/cup/patrons", { method: "GET", body: undefined, token: undefined });
    requestJson.mockResolvedValueOnce(ok({ cupId: "cup-2026-W51", patrons: [{ name: "a" }] }));
    await expect(fetchCupPatrons()).resolves.toBeNull();
    requestJson.mockResolvedValueOnce(failed(500, "internal_error"));
    await expect(fetchCupPatrons()).resolves.toBeNull();
  });
});
