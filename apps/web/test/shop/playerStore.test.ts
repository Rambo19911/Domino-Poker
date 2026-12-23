import { seasonAt, type LoadoutChoice, type PublicLoadout } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPlayerStore } from "../../lib/store/playerStore";

/** The server's side of one account: what it owns, wears and has. Each PUT and purchase waits until it is let go. */
let owned: string[];
let worn: LoadoutChoice;
let balance: number;
let bought: string[];
let puts: LoadoutChoice[];
let refuse: "nothing" | "loadout" | "put" | "network";
let held: (() => void)[] | null;

const balances = vi.fn();
let token: string | undefined;
const account = () => createPlayerStore({ getToken: () => token, onBalance: balances, browserTheme: () => undefined });

/** What the server says the others see. */
let seen: PublicLoadout;
const view = () => ({ loadout: worn, public: seen, saved: true });
const letGo = async (): Promise<void> => {
  held?.shift()?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

async function answer(path: string, init: RequestInit): Promise<Response> {
  if (refuse === "network") throw new Error("offline");
  if (path === "/store/owned") return Response.json({ owned });
  if (init.method === "GET") return refuse === "loadout" ? Response.json({}, { status: 500 }) : Response.json(view());
  const body = JSON.parse(String(init.body)) as { itemId: string; loadout: LoadoutChoice };
  if (path === "/store/buy") bought.push(body.itemId);
  else puts.push(body.loadout);
  if (held !== null) await new Promise<void>((resolve) => held?.push(resolve));
  if (path === "/store/buy") {
    if (balance < 100) return Response.json({ error: "insufficient_coins", balance }, { status: 402 });
    const alreadyOwned = owned.includes(body.itemId);
    if (!alreadyOwned) balance -= 100;
    owned = [...new Set([...owned, body.itemId])];
    return Response.json({ owned: true, alreadyOwned, balance });
  }
  if (refuse === "put") return Response.json({ error: "not_owned" }, { status: 400 });
  worn = body.loadout;
  return Response.json(view());
}

beforeEach(() => {
  token = "token-1";
  owned = ["frame.clockwork", "frame.astrolabe", "title.night-owl"];
  worn = { title: "title.night-owl" };
  seen = {};
  balance = 1_000;
  bought = [];
  puts = [];
  refuse = "nothing";
  held = null;
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => answer(new URL(url, "http://localhost").pathname, init)));
});

afterEach(() => {
  vi.unstubAllGlobals();
  balances.mockReset();
});

describe("what the account has", () => {
  it("is asked for once, and given whole", async () => {
    const store = account();
    expect(store.get().status).toBe("loading");
    await Promise.all([store.load(), store.load()]);
    expect(store.get()).toEqual({ status: "ready", owned, worn: view(), buying: null });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("is not known when one answer is missing, and can be asked for again", async () => {
    refuse = "loadout";
    const store = account();
    await store.load();
    expect(store.get()).toMatchObject({ status: "failed", owned });
    refuse = "nothing";
    await store.load();
    expect(store.get().status).toBe("ready");
  });

  it("stays when a later look at it fails", async () => {
    const store = account();
    await store.load();
    refuse = "network";
    await store.load();
    expect(store.get()).toMatchObject({ status: "ready", owned });
  });

  it("is nothing for a guest, without a question", async () => {
    token = undefined;
    const store = account();
    await store.load();
    expect(store.get()).toEqual({ status: "ready", owned: [], worn: { loadout: {}, public: {}, saved: false }, buying: null, season: { ...seasonAt(Date.now()), now: expect.any(Function) } });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("buying", () => {
  it("sends one purchase for two quick clicks", async () => {
    const store = account();
    await store.load();
    const outcomes = await Promise.all([store.buy("back.obsidian-hex"), store.buy("back.obsidian-hex")]);
    expect(outcomes).toEqual(["bought", "busy"]);
    expect(bought).toEqual(["back.obsidian-hex"]);
    expect(store.get()).toMatchObject({ buying: null, owned: [...new Set([...owned, "back.obsidian-hex"])] });
    expect(balances.mock.calls).toEqual([[900]]);
  });

  it("has the reward of a set with the last tile of it, before the server is asked again", async () => {
    const title = "reward.title.lord-of-doubles";
    owned = ["0-0", "1-1", "2-2", "3-3", "4-4", "5-5"].flatMap((tile) => [`vault.${tile}.1`, `vault.${tile}.2`]).concat("vault.6-6.1");
    const store = account();
    await store.load();
    expect(store.get().owned).not.toContain(title);
    await store.buy("vault.6-6.2");
    expect(store.get().owned).toContain(title);
    // Worn like anything owned: the others see it before it is saved.
    held = [];
    void store.wear("title", title);
    expect(store.get().worn).toMatchObject({ loadout: { title }, public: { title } });
    held = null;
  });

  it("engraves a tile at once also where the others' view of the player is drawn", async () => {
    owned = [...owned, "vault.0-1.1"];
    seen = { title: "title.night-owl", vault: "01".padEnd(28, "0") };
    const store = account();
    await store.load();
    await store.buy("vault.0-1.2");
    expect(store.get().worn?.public).toEqual({ title: "title.night-owl", vault: "02".padEnd(28, "0") });
  });

  it("takes the true balance from a refusal for want of coins", async () => {
    balance = 40;
    const store = account();
    await store.load();
    expect(await store.buy("back.obsidian-hex")).toBe("insufficient");
    expect(balances).toHaveBeenCalledWith(40);
    expect(store.get().owned).not.toContain("back.obsidian-hex");
  });

  it("tells a purchase that did not happen, and one of an item owned before", async () => {
    const store = account();
    await store.load();
    expect(await store.buy("frame.clockwork")).toBe("owned");
    refuse = "network";
    expect(await store.buy("back.obsidian-hex")).toBe("failed");
  });

  it("is not lost to an older answer about what is owned", async () => {
    const store = account();
    const first = store.load();
    await store.buy("back.obsidian-hex");
    await first;
    expect(store.get().owned).toContain("back.obsidian-hex");
  });

  it("gives its balance to nobody else once the account has changed", async () => {
    held = [];
    const store = account();
    const buying = store.buy("back.obsidian-hex");
    token = "token-2";
    await letGo();
    await buying;
    expect(balances).not.toHaveBeenCalled();
  });
});

describe("wearing", () => {
  it("shows the choice at once, and sends it whole", async () => {
    const store = account();
    await store.load();
    const saved = store.wear("frame", "frame.clockwork");
    expect(store.get().worn?.loadout).toEqual({ title: "title.night-owl", frame: "frame.clockwork" });
    expect(await saved).toBe(true);
    expect(worn).toEqual({ title: "title.night-owl", frame: "frame.clockwork" });
  });

  it("shows the choice at once also where the others' view of the player is drawn, the engravings with it", async () => {
    refuse = "put";
    seen = { title: "title.night-owl", vault: "1".padEnd(28, "0") };
    const before = seen;
    const store = account();
    await store.load();
    const saved = store.wear("frame", "frame.clockwork");
    expect(store.get().worn?.public).toEqual({ ...before, frame: "frame.clockwork" });
    // It was not saved: the others do not see it.
    expect(await saved).toBe(false);
    expect(store.get().worn?.public).toEqual(before);
  });

  it("empties a place for the standard look", async () => {
    const store = account();
    await store.load();
    await store.wear("title", undefined);
    expect(puts).toEqual([{}]);
    expect(store.get().worn?.loadout).toEqual({});
  });

  it("sends quick choices one after another and leaves the last on the server", async () => {
    held = [];
    const store = account();
    await store.load();
    const all = [store.wear("frame", "frame.clockwork"), store.wear("frame", undefined), store.wear("frame", "frame.astrolabe")];
    expect(puts).toHaveLength(1);
    await letGo();
    expect(puts).toHaveLength(2);
    expect(store.get().worn?.loadout.frame).toBe("frame.astrolabe");
    await letGo();
    expect(await Promise.all(all)).toEqual([true, true, true]);
    expect(puts.map((put) => put.frame)).toEqual(["frame.clockwork", "frame.astrolabe"]);
    expect(worn.frame).toBe("frame.astrolabe");
  });

  it("goes back to what the server has when it does not save", async () => {
    refuse = "put";
    const store = account();
    await store.load();
    expect(await store.wear("frame", "frame.clockwork")).toBe(false);
    expect(store.get().worn?.loadout).toEqual({ title: "title.night-owl" });
  });
});
