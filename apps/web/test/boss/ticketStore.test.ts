// @vitest-environment happy-dom
import type { BossTicketsAnswer, BossTicketTier } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createTicketStore } from "../../lib/boss/ticketStore";

/**
 * Boss tickets as the page keeps them, against a server that counts as the real one does: a
 * purchase is known by its uuid, every start counts, a finish counts once. The network is lost
 * before the server hears a request, or before the page hears the answer.
 */

type Reply = { readonly status: number; readonly body: unknown };
type Loss = "request" | "answer";

const server = {
  open: null as BossTicketsAnswer["open"],
  points: 0,
  balance: 200_000,
  trophies: [] as string[],
  settled: new Map<string, "won" | "lost">(),
  purchases: new Map<string, BossTicketTier>()
};
const calls: string[] = [];
/** What happens to the next requests of a path, one each; after them the network works. */
const losses = new Map<string, Loss[]>();
const refusals = new Map<string, Reply>();

const PRICE = { silver: 25_000, obsidian: 100_000 } as const;
const POINTS = { silver: 1, obsidian: 5 } as const;

function reply(path: string, body: { tier: BossTicketTier; uuid: string; ticketId: string; placement: number }): Reply {
  const refused = refusals.get(path);
  if (refused !== undefined) return refused;
  switch (path) {
    case "/sp/boss-ticket":
      return { status: 200, body: { open: server.open, points: server.points } };
    case "/profile/me":
      return { status: 200, body: { publicStats: true, showcase: null, earned: server.trophies } };
    case "/sp/boss-ticket/buy": {
      if (!server.purchases.has(body.uuid)) {
        if (server.open !== null && server.open.starts < 2) return { status: 409, body: { error: "ticket_open" } };
        if (server.balance < PRICE[body.tier]) return { status: 402, body: { error: "insufficient_coins", balance: server.balance } };
        server.balance -= PRICE[body.tier];
        server.purchases.set(body.uuid, body.tier);
        server.open = { id: body.uuid, tier: body.tier, starts: 0 };
      }
      return { status: 200, body: { ticket: { ...server.open, status: "open" }, balance: server.balance } };
    }
    case "/sp/boss-ticket/start": {
      if (server.open?.id !== body.ticketId || server.open.starts === 2) return { status: 409, body: { error: "ticket_used_up" } };
      server.open = { ...server.open, starts: server.open.starts + 1 };
      return { status: 200, body: { ticket: { ...server.open, status: "open" } } };
    }
    case "/sp/boss-ticket/finish": {
      if (!server.settled.has(body.ticketId)) {
        if (server.open?.id !== body.ticketId) return { status: 404, body: { error: "unknown_ticket" } };
        const status = body.placement === 1 ? "won" : "lost";
        server.settled.set(body.ticketId, status);
        if (status === "won") {
          server.points += POINTS[server.open.tier];
          server.trophies = ["trophy.boss-slayer"];
        }
        server.open = null;
      }
      const status = server.settled.get(body.ticketId)!;
      return { status: 200, body: { status, pointsAwarded: status === "won" ? 1 : 0, points: server.points } };
    }
    default:
      return { status: 404, body: { error: "not_found" } };
  }
}

const network = vi.fn(async (address: string, init: RequestInit) => {
  const path = new URL(address).pathname;
  calls.push(`${init.method} ${path}`);
  const loss = losses.get(path)?.shift();
  if (loss === "request") throw new TypeError("offline");
  const { status, body } = reply(path, init.body === undefined ? undefined : JSON.parse(init.body as string));
  if (loss === "answer") throw new TypeError("offline");
  return new Response(JSON.stringify(body), { status });
});

const onBalance = vi.fn();
const refreshBalance = vi.fn();
const begin = vi.fn((_ticket: { tier: BossTicketTier; lastStart: boolean }) => true);
const prepare = vi.fn(async () => undefined);
let stop: (() => void) | undefined;

/** The page of the account, or of a guest. */
function page(token: string | null = "token") {
  stop?.();
  const store = createTicketStore({ getToken: () => token ?? undefined, userId: "u1", onBalance, refreshBalance });
  stop = store.run();
  return store;
}
async function readyPage() {
  const store = page();
  await store.load();
  return store;
}
const sent = (what: string) => calls.filter((call) => call === `POST /sp/boss-ticket/${what}`).length;
const openTicket = (starts: number, tier: BossTicketTier = "silver") => (server.open = { id: "11111111-1111-4111-8111-111111111111", tier, starts });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", network);
  window.localStorage.clear();
  Object.assign(server, { open: null, points: 0, balance: 200_000, trophies: [] });
  server.settled.clear();
  server.purchases.clear();
  losses.clear();
  refusals.clear();
  calls.length = 0;
});
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("what the server has", () => {
  it("is the open ticket and the points", async () => {
    openTicket(1);
    server.points = 4;
    expect((await readyPage()).get().list).toEqual({ kind: "ready", open: server.open, points: 4 });
  });

  it("is nothing on a server from before the tickets, for an account and for a guest", async () => {
    refusals.set("/sp/boss-ticket", { status: 404, body: { error: "not_found" } });
    for (const token of ["token", null]) {
      const store = page(token);
      await store.load();
      expect(store.get().list.kind).toBe("absent");
    }
  });

  it("is told to a guest as something to sign in for", async () => {
    refusals.set("/sp/boss-ticket", { status: 401, body: { error: "unauthorized" } });
    const store = page(null);
    await store.load();
    expect(store.get().list.kind).toBe("guest");
  });

  it("did not come: it says so, and what was known before stays", async () => {
    losses.set("/sp/boss-ticket", ["request"]);
    const store = await readyPage();
    expect(store.get().list.kind).toBe("failed");
    await store.load();
    losses.set("/sp/boss-ticket", ["request"]);
    await store.load();
    expect(store.get().list.kind).toBe("ready");
  });
});

describe("a purchase", () => {
  it("takes the price once however often it is pressed, and tells the new balance", async () => {
    const store = await readyPage();
    const answers = await Promise.all([store.buy("silver"), store.buy("silver"), store.buy("obsidian")]);
    expect(answers).toEqual([true, false, false]);
    expect(server.balance).toBe(175_000);
    expect(onBalance.mock.calls).toEqual([[175_000]]);
    expect(store.get().list).toMatchObject({ open: { tier: "silver", starts: 0 } });
  });

  it("whose answer was lost is asked for again as the same one", async () => {
    losses.set("/sp/boss-ticket/buy", ["answer"]);
    const store = await readyPage();
    const buying = store.buy("silver");
    await vi.runAllTimersAsync();
    expect(await buying).toBe(true);
    expect(server.balance).toBe(175_000);
  });

  it("nobody answered is the same purchase when it is pressed again", async () => {
    losses.set("/sp/boss-ticket/buy", ["answer", "request"]);
    const store = await readyPage();
    const first = store.buy("silver");
    await vi.runAllTimersAsync();
    expect(await first).toBe(false);
    expect(store.get()).toMatchObject({ problem: "noAnswer", busy: null });
    expect(await store.buy("silver")).toBe(true);
    expect(server.balance).toBe(175_000);
  });

  it("that went through unheard shows its ticket and has the balance asked for", async () => {
    losses.set("/sp/boss-ticket/buy", ["answer", "request"]);
    const store = await readyPage();
    const first = store.buy("silver");
    await vi.runAllTimersAsync();
    await first;
    await store.load();
    expect(store.get().list).toMatchObject({ open: { tier: "silver", starts: 0 } });
    expect(refreshBalance).toHaveBeenCalledTimes(1);
  });

  it("without the coins takes none, and tells how many there are", async () => {
    const store = await readyPage();
    server.balance = 10;
    expect(await store.buy("silver")).toBe(false);
    expect(onBalance.mock.calls).toEqual([[10]]);
  });

  it("beside a ticket bought in another window shows that ticket", async () => {
    const store = await readyPage();
    openTicket(0, "obsidian");
    expect(await store.buy("silver")).toBe(false);
    expect(store.get()).toMatchObject({ problem: "alreadyOpen", list: { open: { tier: "obsidian" } } });
    expect(server.balance).toBe(200_000);
  });

  it.each([[401, "unauthorized", "signedOut"], [429, "rate_limited", "limited"], [409, "ticket_mismatch", "other"], [500, "internal_error", "other"]])(
    "refused with %i %s says why", async (status, error, problem) => {
      const store = await readyPage();
      refusals.set("/sp/boss-ticket/buy", { status, body: { error } });
      expect(await store.buy("silver")).toBe(false);
      expect(store.get().problem).toBe(problem);
    }
  );
});

describe("a start", () => {
  it("begins the game only once the server has counted it, and says whether it is the last", async () => {
    openTicket(0);
    const store = await readyPage();
    const starting = store.start(prepare, begin);
    expect(begin).not.toHaveBeenCalled();
    await starting;
    expect(begin.mock.calls).toEqual([[expect.objectContaining({ tier: "silver", lastStart: false })]]);
    await store.start(prepare, begin);
    expect(begin).toHaveBeenLastCalledWith(expect.objectContaining({ lastStart: true }));
    expect(store.get().list).toMatchObject({ open: { starts: 2 } });
  });

  it("pressed twice is one start", async () => {
    openTicket(0);
    const store = await readyPage();
    await Promise.all([store.start(prepare, begin), store.start(prepare, begin)]);
    expect(server.open?.starts).toBe(1);
    expect(begin).toHaveBeenCalledTimes(1);
  });

  it("is not asked for while the game itself has not come", async () => {
    openTicket(0);
    const store = await readyPage();
    await store.start(() => Promise.reject(new Error("offline")), begin);
    expect(sent("start")).toBe(0);
    expect(store.get().problem).toBe("noAnswer");
  });

  it("whose answer was lost is never sent again: the server's list says it was counted, and the game begins", async () => {
    openTicket(0);
    losses.set("/sp/boss-ticket/start", ["answer"]);
    const store = await readyPage();
    await store.start(prepare, begin);
    expect(sent("start")).toBe(1);
    expect(begin).toHaveBeenCalledTimes(1);
    expect(server.open?.starts).toBe(1);
  });

  it("the server never heard is not sent again by itself, and says that nothing was used up", async () => {
    openTicket(0);
    losses.set("/sp/boss-ticket/start", ["request"]);
    const store = await readyPage();
    await store.start(prepare, begin);
    await vi.runAllTimersAsync();
    expect(sent("start")).toBe(1);
    expect(begin).not.toHaveBeenCalled();
    expect(store.get()).toMatchObject({ problem: "notStarted", list: { open: { starts: 0 } } });
    await store.start(prepare, begin);
    expect(begin).toHaveBeenCalledTimes(1);
    expect(server.open?.starts).toBe(1);
  });

  it("counted while nobody could tell is still there to be played, the last one too", async () => {
    openTicket(1);
    losses.set("/sp/boss-ticket/start", ["answer"]);
    const store = await readyPage();
    losses.set("/sp/boss-ticket", ["request"]);
    await store.start(prepare, begin);
    expect(store.get().problem).toBe("noAnswer");
    // The server has counted both starts, and only one game was played.
    await store.load();
    expect(store.get().list).toMatchObject({ open: { starts: 1 } });
    await store.start(prepare, begin);
    expect(sent("start")).toBe(1);
    expect(begin).toHaveBeenCalledWith(expect.objectContaining({ lastStart: true }));
  });

  it("whose game could not be shown is kept for the next press", async () => {
    openTicket(0);
    const store = await readyPage();
    await store.start(prepare, () => false);
    expect(store.get().list).toMatchObject({ open: { starts: 0 } });
    await store.start(prepare, begin);
    expect(server.open?.starts).toBe(1);
    expect(begin).toHaveBeenCalledTimes(1);
  });

  it("used up in another window begins no game", async () => {
    openTicket(1);
    const store = await readyPage();
    openTicket(2);
    await store.start(prepare, begin);
    expect(begin).not.toHaveBeenCalled();
    expect(store.get().list).toMatchObject({ open: { starts: 2 } });
  });
});

describe("a result", () => {
  const ID = "11111111-1111-4111-8111-111111111111";
  const GAME = { id: ID, owner: "u1" };
  const played = async () => {
    openTicket(1);
    return readyPage();
  };

  it("of a won game brings the point, the first title and the trophy", async () => {
    const store = await played();
    store.finish(GAME, 1);
    expect(store.get().result).toEqual({ kind: "sending" });
    await vi.runAllTimersAsync();
    expect(store.get()).toMatchObject({ pending: false, result: { kind: "won", awarded: 1, points: 1, trophy: true }, list: { open: null, points: 1 } });
  });

  it("names no trophy as new to a player who has it", async () => {
    server.trophies = ["trophy.boss-slayer"];
    const store = await played();
    store.finish(GAME, 1);
    await vi.runAllTimersAsync();
    expect(store.get().result).toMatchObject({ kind: "won", trophy: false });
  });

  it("of any other place is known at once, and settles the ticket", async () => {
    const store = await played();
    store.finish(GAME, 3);
    expect(store.get().result).toEqual({ kind: "noPoints" });
    await vi.runAllTimersAsync();
    expect(store.get()).toMatchObject({ pending: false, list: { open: null, points: 0 } });
  });

  it("waits out a lost network, however long, and is counted once", async () => {
    const store = await played();
    losses.set("/sp/boss-ticket/finish", [...Array<Loss>(9).fill("request"), "answer"]);
    store.finish(GAME, 1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.get()).toMatchObject({ pending: true, result: { kind: "sending" } });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(store.get()).toMatchObject({ pending: false, result: { kind: "won" } });
    expect(server.points).toBe(1);
  });

  it("goes at once when the connection is back", async () => {
    const store = await played();
    losses.set("/sp/boss-ticket/finish", Array<Loss>(6).fill("request"));
    store.finish(GAME, 1);
    await vi.advanceTimersByTimeAsync(35_000);
    losses.clear();
    store.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.get().pending).toBe(false);
  });

  it("outlives the page: the next one sends it, and sells and starts nothing before that", async () => {
    openTicket(2);
    const store = await readyPage();
    losses.set("/sp/boss-ticket/finish", ["request", "request"]);
    store.finish(GAME, 1);
    await vi.advanceTimersByTimeAsync(0);
    const next = await readyPage();
    expect(next.get().pending).toBe(true);
    // The ticket looks used up; a new one would write the won game off.
    expect(await next.buy("silver")).toBe(false);
    expect(server.balance).toBe(200_000);
    await vi.runAllTimersAsync();
    expect(next.get()).toMatchObject({ pending: false, list: { open: null, points: 1 } });
    expect(server.points).toBe(1);
    const last = page();
    expect(last.get().pending).toBe(false);
  });

  it("is kept while the server answers with its own trouble, or has no such route for now", async () => {
    const store = await played();
    for (const refusal of [{ status: 500, body: {} }, { status: 404, body: { error: "not_found" } }, { status: 429, body: { error: "rate_limited" } }]) {
      refusals.set("/sp/boss-ticket/finish", refusal);
      store.finish(GAME, 1);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(store.get().pending, `${refusal.status}`).toBe(true);
    }
    refusals.clear();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.points).toBe(1);
  });

  it("of a ticket that ended in another window says that this game did not count", async () => {
    const store = await played();
    server.settled.set(ID, "lost");
    store.finish(GAME, 1);
    await vi.runAllTimersAsync();
    expect(store.get().result).toEqual({ kind: "notCounted" });
  });

  it("belongs to its account: another one that signs in here does not send it", async () => {
    const store = await played();
    losses.set("/sp/boss-ticket/finish", ["request"]);
    store.finish(GAME, 1);
    await vi.advanceTimersByTimeAsync(0);
    stop?.();
    calls.length = 0;
    const other = createTicketStore({ getToken: () => "other", userId: "u2", onBalance, refreshBalance });
    stop = other.run();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(other.get().pending).toBe(false);
    expect(sent("finish")).toBe(0);
  });

  describe("that a version up to 10.2 left without its owner", () => {
    const leave = (ticketId: string) => window.localStorage.setItem("domino-poker-boss-result:undefined", JSON.stringify({ ticketId, placement: 1 }));

    it("is sent once by the account whose open ticket it is of", async () => {
      openTicket(1);
      leave(ID);
      const store = await readyPage();
      expect(store.get().pending).toBe(true);
      await vi.runAllTimersAsync();
      expect(store.get()).toMatchObject({ pending: false, result: { kind: "won" }, list: { open: null, points: 1 } });
      await (await readyPage()).load();
      expect(window.localStorage).toHaveLength(0);
      expect(sent("finish")).toBe(1);
    });

    it("is not touched by an account with another ticket: its owner may still come", async () => {
      openTicket(1);
      leave("22222222-2222-4222-8222-222222222222");
      const store = await readyPage();
      await vi.runAllTimersAsync();
      expect(store.get().pending).toBe(false);
      expect(sent("finish")).toBe(0);
      server.open = { id: "22222222-2222-4222-8222-222222222222", tier: "silver", starts: 1 };
      await readyPage();
      await vi.runAllTimersAsync();
      expect(server.points).toBe(1);
    });
  });
});
