import { getStoreItem, seasonAt, seasonSet, SEASON_SETS, type LoadoutChoice, type PublicLoadout, type SeasonId } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPlayerStore } from "../../lib/store/playerStore";

/** The server's side of one account: what it owns, wears and has. Each PUT and purchase waits until it is let go. */
let owned: string[];
let worn: LoadoutChoice;
let balance: number;
let bought: string[];
let puts: LoadoutChoice[];
/** `answer`: the server does what it is asked, and what it says of it is lost on the way. */
let refuse: "nothing" | "loadout" | "put" | "network" | "answer";
let held: (() => void)[] | null;
/** The season whose goods the server sells and names; a server from before the seasons names none. */
let selling: SeasonId | null;
let orders: { readonly season: SeasonId; readonly price: number }[];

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
  if (path === "/store/owned") return Response.json({ owned, ...(selling && { season: selling, seasonEndsAt: Date.now() + 1_000_000, serverNow: Date.now() }) });
  if (path === "/store/buy-set") {
    const order = JSON.parse(String(init.body)) as (typeof orders)[number];
    orders.push(order);
    if (held !== null) await new Promise<void>((resolve) => held?.push(resolve));
    const said = sellSet(order);
    if (refuse === "answer") throw new Error("the line broke");
    return said;
  }
  if (init.method === "GET") return refuse === "loadout" ? Response.json({}, { status: 500 }) : Response.json(view());
  const body = JSON.parse(String(init.body)) as { itemId: string; loadout: LoadoutChoice };
  if (path === "/store/buy") bought.push(body.itemId);
  else puts.push(body.loadout);
  if (held !== null) await new Promise<void>((resolve) => held?.push(resolve));
  if (path === "/store/buy") {
    const { season } = getStoreItem(body.itemId) ?? {};
    if (selling !== null && season !== undefined && season !== selling) return Response.json({ error: "off_season", season }, { status: 409 });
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

/** As the server does it, in its order of refusals (`StoreService.purchaseSet`). */
function sellSet({ season, price }: (typeof orders)[number]): Response {
  const set = seasonSet(season, owned);
  if (set.missing.length === 0) return Response.json({ owned: true, alreadyOwned: true, balance });
  if (season !== selling) return Response.json({ error: "off_season", season }, { status: 409 });
  if (price !== set.price) return Response.json({ error: "changed" }, { status: 409 });
  if (balance < price) return Response.json({ error: "insufficient_coins", balance }, { status: 402 });
  balance -= price;
  owned = [...owned, ...set.missing.map(({ item }) => item.id)];
  return Response.json({ owned: true, alreadyOwned: false, balance });
}

/** The page takes the look of these seasons for ready. */
const ready = (...seasons: SeasonId[]): void => {
  vi.stubEnv("NEXT_PUBLIC_STILL", "on");
  vi.stubGlobal("window", { __seasons: seasons });
};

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
  selling = null;
  orders = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => answer(new URL(url, "http://localhost").pathname, init)));
});

afterEach(() => {
  vi.unstubAllEnvs();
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

  it("keeps the crest of the player's team on while a choice is being saved: it is given, not chosen", async () => {
    const crest = { code: "3-7-12-4-11-2-v1", setting: 10 } as const;
    seen = { vault: "0".repeat(28), crest };
    owned = ["title.night-owl"];
    const store = account();
    await store.load();
    held = [];
    const saving = store.wear("title", "title.night-owl");
    expect(store.get().worn?.public).toEqual({ title: "title.night-owl", vault: "0".repeat(28), crest });
    await letGo();
    await saving;
  });

  it("leaves out of the look what only a later release can draw, and keeps the rest of it", async () => {
    const later = { frame: "frame.clockwork", hat: "hat.of-tomorrow", crest: { code: "3-7-12-4-11-2-v2", setting: 10 } };
    seen = later as PublicLoadout;
    owned = ["frame.clockwork"];
    const store = account();
    await store.load();
    expect(store.get().worn?.public).toEqual({ frame: "frame.clockwork" });
    seen = { ...later, crest: { code: "3-7-12-4-11-2-v1", setting: 25 } } as unknown as PublicLoadout;
    await store.wear("frame", "frame.clockwork");
    expect(store.get().worn?.public).toEqual({ frame: "frame.clockwork", crest: { code: "3-7-12-4-11-2-v1", setting: 0 } });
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

  it("tells an item whose season has ended only once it is known which season it is", async () => {
    selling = "winter";
    const store = account();
    await store.load();
    selling = "spring";
    expect(await store.buy("frame.sapphire-frost")).toBe("offSeason");
    expect(store.get()).toMatchObject({ buying: null, season: { id: "spring" } });

    held = [];
    const buying = store.buy("frame.botanical");
    await new Promise((resolve) => setTimeout(resolve, 0));
    selling = "summer";
    vi.mocked(fetch).mockImplementation(() => Promise.reject(new Error("offline")));
    await letGo();
    expect(await buying).toBe("failed");
    // Any other failure is no word about a season.
    expect(await store.buy("back.obsidian-hex")).toBe("failed");
  });

  it("is not lost to an older answer about what is owned", async () => {
    const store = account();
    const first = store.load();
    await store.buy("back.obsidian-hex");
    await first;
    expect(store.get().owned).toContain("back.obsidian-hex");
  });

  it("has a season's look with the last of its goods, once that look is ready", async () => {
    ready();
    owned = SEASON_SETS.winter.slice(1);
    const early = account();
    await early.load();
    await early.buy(SEASON_SETS.winter[0]!);
    expect(early.get().owned).toEqual(expect.arrayContaining([...SEASON_SETS.winter]));
    expect(early.get().owned).not.toContain("reward.theme.winter");

    ready("winter");
    owned = SEASON_SETS.winter.slice(1);
    const store = account();
    await store.load();
    await store.buy(SEASON_SETS.winter[0]!);
    expect(store.get().owned).toContain("reward.theme.winter");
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

describe("buying a season's whole collection", () => {
  const LOOK = "reward.theme.winter";
  const FRAME = "frame.sapphire-frost";
  const goods = SEASON_SETS.winter;
  /** Which of the four goods and the look the page takes for the player's. */
  const has = (store: ReturnType<typeof account>): readonly string[] => [...goods, LOOK].filter((id) => store.get().owned?.includes(id));

  beforeEach(() => {
    ready("winter");
    selling = "winter";
    balance = 1_000_000;
  });

  const opened = async (): Promise<ReturnType<typeof account>> => {
    const store = account();
    await store.load();
    return store;
  };

  it("brings the four goods, the look and the new balance", async () => {
    const store = await opened();
    expect(await store.buySet("winter")).toBe("bought");
    expect(orders).toEqual([{ season: "winter", price: 855_000 }]);
    expect(has(store)).toEqual([...goods, LOOK]);
    expect(store.get()).toMatchObject({ buying: null, worn: { loadout: worn } });
    expect(balances.mock.calls).toEqual([[145_000]]);
  });

  it("costs who has a part the full price of the rest, and leaves what was owned", async () => {
    owned = [...owned, FRAME];
    const before = owned;
    const store = await opened();
    expect(await store.buySet("winter")).toBe("bought");
    expect(orders).toEqual([{ season: "winter", price: 650_000 }]);
    expect(store.get().owned).toEqual(expect.arrayContaining([...before, ...goods, LOOK]));
    expect(balances.mock.calls).toEqual([[350_000]]);
  });

  it("is sent once for two quick clicks, and no other purchase beside it", async () => {
    held = [];
    const store = await opened();
    const first = store.buySet("winter");
    expect(store.get().buying).toBe(LOOK);
    expect(await Promise.all([store.buySet("winter"), store.buy(FRAME)])).toEqual(["busy", "busy"]);
    await letGo();
    expect(await first).toBe("bought");
    expect([orders.length, bought.length]).toEqual([1, 0]);
    expect(balance).toBe(145_000);
  });

  it("waits for a single purchase that is still under way", async () => {
    held = [];
    const store = await opened();
    const single = store.buy(FRAME);
    expect(await store.buySet("winter")).toBe("busy");
    await letGo();
    expect(await single).toBe("bought");
    expect(orders).toEqual([]);
  });

  it("takes the true balance from a refusal for want of coins, and nothing is owned", async () => {
    balance = 800_000;
    const store = await opened();
    expect(await store.buySet("winter")).toBe("insufficient");
    expect(balances.mock.calls).toEqual([[800_000]]);
    expect(has(store)).toEqual([]);
    expect(store.get().buying).toBeNull();
  });

  it("knows by the time it is refused which season it is now", async () => {
    const store = await opened();
    selling = "spring";
    expect(await store.buySet("winter")).toBe("offSeason");
    expect(store.get()).toMatchObject({ buying: null, season: { id: "spring" } });
    expect(has(store)).toEqual([]);
    expect(balances).not.toHaveBeenCalled();
  });

  it("did not happen when the season has ended and which it is now could not be asked", async () => {
    held = [];
    const store = await opened();
    const buying = store.buySet("winter");
    selling = "spring";
    vi.mocked(fetch).mockImplementation(() => Promise.reject(new Error("offline")));
    await letGo();
    expect(await buying).toBe("failed");
    expect(store.get()).toMatchObject({ buying: null, status: "ready", season: { id: "winter" } });
  });

  it("takes nothing when a part was bought in another window: the goods are asked for again, and the new price is the next one sent", async () => {
    const store = await opened();
    owned = [...owned, FRAME];
    expect(await store.buySet("winter")).toBe("changed");
    expect(has(store)).toEqual([FRAME]);
    expect(store.get().buying).toBeNull();
    expect([balance, balances.mock.calls.length]).toEqual([1_000_000, 0]);

    expect(await store.buySet("winter")).toBe("bought");
    expect(orders.map(({ price }) => price)).toEqual([855_000, 650_000]);
    expect(balances.mock.calls).toEqual([[350_000]]);
  });

  it("can not be bought again before the goods are known anew", async () => {
    const store = await opened();
    owned = [...owned, FRAME];
    const answers: (() => void)[] = [];
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const { pathname } = new URL(String(url), "http://localhost");
      if (pathname === "/store/owned") await new Promise<void>((resolve) => answers.push(resolve));
      return answer(pathname, init!);
    });
    const refused = store.buySet("winter");
    await letGo();
    expect([store.get().buying, answers.length]).toEqual([LOOK, 1]);
    expect(await store.buySet("winter")).toBe("busy");
    answers[0]!();
    expect(await refused).toBe("changed");
  });

  it("did not happen when the price is another and the goods could not be asked for", async () => {
    held = [];
    const store = await opened();
    owned = [...owned, FRAME];
    const buying = store.buySet("winter");
    await new Promise((resolve) => setTimeout(resolve, 0));
    const real = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(() => Promise.reject(new Error("offline")));
    await letGo();
    // The old price would only be refused again: this is not told as a new one.
    expect(await buying).toBe("failed");
    expect(store.get()).toMatchObject({ buying: null, status: "ready" });

    vi.mocked(fetch).mockImplementation(real);
    held = null;
    expect(await store.buySet("winter")).toBe("changed");
    expect(await store.buySet("winter")).toBe("bought");
    expect(balance).toBe(350_000);
  });

  it("was bought in another window: the page has it all, and only the balance the server says", async () => {
    const store = await opened();
    owned = [...owned, ...goods];
    balance = 145_000;
    expect(await store.buySet("winter")).toBe("owned");
    expect(has(store)).toEqual([...goods, LOOK]);
    expect(balances.mock.calls).toEqual([[145_000]]);
    expect(balance).toBe(145_000);
  });

  it("is paid for once also when the answer is lost and the button pressed again", async () => {
    const store = await opened();
    refuse = "answer";
    expect(await store.buySet("winter")).toBe("failed");
    // The page can not know: it says that it failed, and takes no coins away by itself.
    expect(has(store)).toEqual([]);
    expect(store.get().buying).toBeNull();
    expect(balances).not.toHaveBeenCalled();

    refuse = "nothing";
    expect(await store.buySet("winter")).toBe("owned");
    expect(has(store)).toEqual([...goods, LOOK]);
    expect([balance, balances.mock.calls]).toEqual([145_000, [[145_000]]]);
  });

  it("holds the button for as long as no answer comes, and lets it go when the line breaks", async () => {
    const store = await opened();
    let breaks: (reason: Error) => void = () => undefined;
    vi.mocked(fetch).mockImplementation(() => new Promise((_resolve, reject) => (breaks = reject)));
    const buying = store.buySet("winter");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(store.get().buying).toBe(LOOK);
    expect(await store.buySet("winter")).toBe("busy");
    breaks(new Error("timed out"));
    expect(await buying).toBe("failed");
    expect(store.get().buying).toBeNull();
  });

  it.each([400, 401, 404, 429, 500])("did not happen when the server answers %i", async (status) => {
    const store = await opened();
    vi.mocked(fetch).mockImplementation(async () => Response.json({ error: "whatever" }, { status }));
    expect(await store.buySet("winter")).toBe("failed");
    expect(has(store)).toEqual([]);
    expect(store.get().buying).toBeNull();
    expect(balances).not.toHaveBeenCalled();
  });

  it("is not lost to an older answer about what is owned", async () => {
    const store = await opened();
    const older = store.load();
    await store.buySet("winter");
    await older;
    expect(has(store)).toEqual(expect.arrayContaining([...goods]));
  });

  it("gives its balance to nobody else once the account has changed", async () => {
    held = [];
    const store = await opened();
    const buying = store.buySet("winter");
    token = "token-2";
    await letGo();
    expect(await buying).toBe("bought");
    expect(balances).not.toHaveBeenCalled();
  });

  it("is not asked for by a guest, before it is known what is owned, or while the look is not ready", async () => {
    const unknown = account();
    expect(await unknown.buySet("winter")).toBe("failed");
    token = undefined;
    expect(await account().buySet("winter")).toBe("failed");
    token = "token-1";
    ready("spring");
    const store = await opened();
    expect(await store.buySet("winter")).toBe("failed");
    expect(orders).toEqual([]);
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

  it("puts several things on with one request, over what is worn", async () => {
    worn = { title: "title.night-owl", frame: "frame.astrolabe" };
    const store = account();
    await store.load();
    const saved = store.wearAll({ frame: "frame.clockwork", back: "back.obsidian-hex" });
    expect(store.get().worn?.loadout).toEqual({ title: "title.night-owl", frame: "frame.clockwork", back: "back.obsidian-hex" });
    expect(await saved).toBe(true);
    expect(puts).toEqual([{ title: "title.night-owl", frame: "frame.clockwork", back: "back.obsidian-hex" }]);
  });

  it("puts on all of it or nothing", async () => {
    refuse = "put";
    const store = account();
    await store.load();
    expect(await store.wearAll({ frame: "frame.clockwork", back: "back.obsidian-hex" })).toBe(false);
    expect(puts).toHaveLength(1);
    expect(store.get().worn?.loadout).toEqual({ title: "title.night-owl" });
  });

  it("does not ask for a guest, or before it is known what is worn", async () => {
    expect(await account().wearAll({ frame: "frame.clockwork" })).toBe(false);
    token = undefined;
    expect(await account().wearAll({ frame: "frame.clockwork" })).toBe(false);
    expect(puts).toEqual([]);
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
