// @vitest-environment happy-dom
import { getFullSet, tileKey } from "@domino-poker/core";
import { CRYSTAL_BONUSES, STORE_CATALOG, type LoadoutChoice, type PublicLoadout, type SeasonId, type StoreItem } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VaultNews } from "../../components/shop/VaultNews";
import { StoreDialog } from "../../components/StoreDialog";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { EarnedTitleContext, LoadoutContext, NOTHING_WORN } from "../../lib/store/LoadoutContext";
import { LOGO_SRC } from "../../lib/site";
import { stillOf, themeArt } from "../../lib/store/shopArt";
import type { ShopTabId } from "../../lib/store/shopTabs";
import { usePlayerStore } from "../../lib/store/usePlayerStore";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import { setUniformTiles } from "../../lib/uniformTiles";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { PUBLIC_KEY } from "../publicKey";

interface Setup {
  readonly items?: readonly StoreItem[];
  readonly balance?: number | null;
  readonly locale?: Locale;
  readonly initialTab?: ShopTabId;
  readonly avatar?: string;
}

const close = vi.fn();
const balanceChange = vi.fn();
const play = vi.fn();
const login = vi.fn();
const earn = vi.fn();
const audio = { play } as unknown as AudioSettings;
const getToken = (): string => "token-1";
const user = { id: "u1", publicKey: PUBLIC_KEY, username: "cup_p2", avatar: "avatar-03" };

/** The server's side of the account. */
let owned: string[];
let worn: LoadoutChoice;
/** What the others see of it. */
let look: PublicLoadout;
let coins: number;
let purchases: string[];
let broken: "nothing" | "loadout" | "put" | "buy";
/** The season whose goods it sells; `seasons.test.tsx` has more of them. */
let season: SeasonId | undefined;
let phone: boolean;

function Store({ items, balance = coins, locale = "en", initialTab, avatar = user.avatar }: Setup) {
  const [now, setNow] = useState(balance);
  const applyBalance = useState(() => (next: number) => {
    balanceChange(next);
    setNow(next);
  })[0];
  const signedIn = now !== null;
  const store = usePlayerStore({ status: signedIn ? "authenticated" : "anonymous", user: signedIn ? user : null, getToken, applyBalance });
  return (
    <LoadoutContext.Provider value={store.worn?.public ?? NOTHING_WORN}>
      <StoreDialog
        audio={audio}
        labels={getAppStrings(locale)}
        locale={locale}
        store={store}
        user={signedIn ? { ...user, avatar, avatarVersion: 7 } : null}
        balance={now}
        isAuthed={signedIn}
        onClose={close}
        onRequireLogin={login}
        onEarnCoins={earn}
        onOpenArena={vi.fn()}
        {...(items === undefined ? {} : { items })}
        {...(initialTab === undefined ? {} : { initialTab })}
      />
    </LoadoutContext.Provider>
  );
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

async function store(setup: Setup = {}): Promise<HTMLElement> {
  render(<Store {...setup} />);
  await settle();
  return screen.getByRole("dialog");
}

/** The store of the whole catalogue with one item of it picked. */
async function item(tab: string, section: string, name: string, setup: Setup = {}): Promise<HTMLElement> {
  await store({ items: STORE_CATALOG, ...setup });
  await click(screen.getByRole("tab", { name: tab }));
  await click(screen.getByRole("tab", { name: section }));
  await click(card(name));
  return panel();
}

const click = async (element: HTMLElement, detail = 1): Promise<void> => {
  act(() => void fireEvent.click(element, { detail }));
  await settle();
};
const names = (elements: readonly HTMLElement[]): (string | null)[] => elements.map((element) => element.textContent);
const tabs = (label: string): HTMLElement[] => within(screen.getByRole("tablist", { name: label })).getAllByRole("tab");
const cards = (): (string | null)[] => names(screen.queryAllByRole("listitem"));
const card = (name: string): HTMLElement => {
  const found = screen.getAllByRole("listitem").find((each) => each.querySelector(".shopCardName")?.textContent === name);
  if (found === undefined) throw new Error(`no card ${name}`);
  return within(found).getByRole("button");
};
const panel = (): HTMLElement => screen.getByRole("complementary");
const button = (name: string): HTMLButtonElement => within(panel()).getByRole<HTMLButtonElement>("button", { name });
/** What the panel says and offers: its line and its buttons. */
const offer = () => ({
  lines: [...panel().querySelectorAll(".shopItemLine, .shopItemUnder")].map((line) => line.textContent).filter((line) => line !== ""),
  buttons: [...panel().querySelectorAll<HTMLButtonElement>(".shopItemButtons button")].map((each) => `${each.textContent}${each.disabled ? " (off)" : ""}`)
});

/** The word of a purchase stands in the button's place for a moment; then comes what follows it. */
const faded = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 1_600))));

beforeEach(() => {
  owned = [];
  worn = {};
  look = {};
  coins = 200_000;
  purchases = [];
  broken = "nothing";
  season = undefined;
  phone = false;
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: phone && query.includes("max-width: 480px"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(String(url), "http://localhost").pathname;
      if (path === "/store/owned") return Response.json({ owned, ...(season === undefined ? {} : { season, seasonEndsAt: Date.now() + 86_400_000, serverNow: Date.now() }) });
      if (path === "/store/buy") {
        const { itemId } = JSON.parse(String(init.body)) as { itemId: string };
        purchases.push(itemId);
        const { price, season: sold } = STORE_CATALOG.find((each) => each.id === itemId)!;
        if (sold !== season && sold !== undefined) return Response.json({ error: "off_season", season: sold }, { status: 409 });
        if (broken === "buy") return Response.json({ error: "retired" }, { status: 409 });
        if (price > coins) return Response.json({ error: "insufficient_coins", balance: coins }, { status: 402 });
        coins -= price;
        owned = [...owned, itemId];
        return Response.json({ owned: true, alreadyOwned: false, balance: coins });
      }
      if (init.method === "PUT") {
        if (broken === "put") return Response.json({ error: "internal_error" }, { status: 500 });
        worn = (JSON.parse(String(init.body)) as { loadout: LoadoutChoice }).loadout;
      } else if (broken === "loadout") return Response.json({ error: "internal_error" }, { status: 500 });
      return Response.json({ loadout: worn, public: look, saved: true });
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const mock of [close, balanceChange, play, login, earn]) mock.mockReset();
});

describe("the store today", () => {
  it("shows the balance and opens on the vault", async () => {
    const dialog = await store({ balance: 5_000 });
    expect(within(dialog).getByLabelText("Gold balance: 5000")).toBeTruthy();
    expect(names(tabs("Store"))).toEqual(["Tiles", "Identity", "Table", "Advisor"]);
    expect(names(tabs("Tiles"))).toEqual(["Vault", "Materials", "Backs"]);
    expect(screen.getByRole("tab", { name: "Vault" }).getAttribute("aria-selected")).toBe("true");
    expect(cards()).toEqual([]);
  });

  it("has what tiles are made of beside it, cheapest first, after the standard look", async () => {
    await store({ balance: 5_000 });
    await click(screen.getByRole("tab", { name: "Materials" }));
    expect(cards()).toEqual(["DefaultEquippedYours", "Walnut50,000", "Obsidian150,000", "Jade300,000", "Marble600,000", "Crystal1,000,000", "Forged Gold1,500,000", "Living CrystalLockedLevel 27"]);
  });

  it("has the tile backs beside them, cheapest first, after the standard look", async () => {
    await store({ balance: 5_000 });
    await click(screen.getByRole("tab", { name: "Backs" }));
    expect(cards()).toHaveLength(14);
    expect(cards().slice(0, 3)).toEqual(["DefaultEquippedYours", "Emerald Geometry8,000", "Obsidian Hex20,000"]);
    expect(cards().slice(-2)).toEqual(["Crimson Deco450,000", "Frozen CrestLockedLevel 21"]);
  });

  it("has the frames on the tab of the player's identity, cheapest first, after the standard look", async () => {
    await store({ initialTab: "identity", balance: 5_000 });
    expect(names(tabs("Identity"))).toEqual(["Frames", "Titles", "Nameplates", "Banners"]);
    expect(cards()).toHaveLength(15);
    expect(cards().slice(0, 3)).toEqual(["DefaultDefaultEquippedYours", "Brushed Steel15,000", "Bronze Laurels40,000"]);
    expect(cards().slice(-2)).toEqual(["Domino Sovereign1,000,000", "Living FrameLockedLevel 23"]);
    expect(card("Brushed Steel").querySelector("img")?.getAttribute("src")).toBe("/assets/shop/frame/brushed-steel.webp");
  });

  it("has the six themes on the table's tab, after the standard look", async () => {
    await store({ initialTab: "table", balance: 5_000 });
    expect(names(tabs("Table"))).toEqual(["Themes", "Emblems", "Slams", "Victories", "Entrances", "Sounds", "Stickers", "Crystal Eye"]);
    expect(cards()).toEqual(["DefaultEquippedYours", ...["Twilight", "Rain Drops", "Pop Out", "Confetti", "Bubbles", "Luminous"].map((name) => `${name}200,000`), "Crystal CaveLockedLevel 29"]);
  });

  it("has the five levels of the Sage on the advisor's tab", async () => {
    await store({ initialTab: "advisor", balance: 5_000 });
    expect(cards()).toEqual([
      "Apprentice400,000",
      "TacticianLocked900,000",
      "The SageLocked1,700,000",
      "Match AnalystLocked2,500,000",
      "Grandmaster LabLocked3,500,000"
    ]);
    expect(card("Apprentice").querySelector("img")?.getAttribute("src")).toBe("/assets/shop/sage/apprentice.webp");
    expect(within(panel()).getByRole("heading").textContent).toBe("Apprentice");
  });

  it("shows a guest no balance", async () => {
    expect((await store({ balance: null })).querySelector(".coinBalance")).toBeNull();
  });

  it("speaks the player's language", async () => {
    await store({ locale: "lv" });
    expect(names(tabs("Veikals"))).toEqual(["Kauliņi", "Identitāte", "Galds", "Padomnieks"]);
  });

  it("sells the levels of the Sage one after another", async () => {
    coins = 1_300_000;
    await store({ initialTab: "advisor" });
    await click(card("Tactician"));
    expect(offer()).toEqual({ lines: ["Buy Apprentice first"], buttons: ["Locked (off)"] });
    await click(button("Apprentice"));
    await click(button("Buy · 400,000"));
    await click(button("Confirm · 400,000"));
    expect(purchases).toEqual(["bot.sage.apprentice"]);
    expect(play).toHaveBeenCalledWith("coinClaim");
    await faded();
    expect(offer()).toEqual({ lines: [], buttons: ["Owned (off)"] });
    await click(card("Tactician"));
    expect(offer().buttons).toEqual(["Buy · 900,000 "]);
  });

  it("tells what each level does, on its picture alone", async () => {
    await store({ initialTab: "advisor" });
    const abouts: string[] = [];
    for (const name of ["Apprentice", "Tactician", "The Sage", "Match Analyst", "Grandmaster Lab"]) {
      await click(card(name));
      abouts.push(panel().querySelector(".shopItemAbout")?.textContent ?? "");
    }
    expect(abouts).toEqual([
      "One tip each round. Domino Poker only. The table sees when you use one.",
      "Two tips each round. Domino Poker only. The table sees when you use one.",
      "Three tips each round. Domino Poker only. The table sees when you use one.",
      "After each of your games: how many points you lost, and where. Every bid and every tile is judged, with the better choice and why.",
      "Your bids, your win rate week by week, and your results against every bot."
    ]);
    expect(offer()).toEqual({ lines: ["Buy Match Analyst first"], buttons: ["Locked (off)"] });
    expect(panel().querySelector(".shopPreviewArt")?.getAttribute("src")).toBe("/assets/shop/sage/grandmaster-lab.webp");
    expect(panel().querySelector(".shopPreviewPlayer")).toBeNull();
  });

  it("sells the last two levels too, each behind the one before, and shows a review before it is bought", async () => {
    owned = ["bot.supportHuman"];
    coins = 9_000_000;
    await store({ initialTab: "advisor" });
    await click(card("Grandmaster Lab"));
    expect(offer()).toEqual({ lines: ["Buy Match Analyst first"], buttons: ["Locked (off)"] });
    await click(button("Match Analyst"));
    await click(button("See a review"));
    expect(document.querySelector(".reviewDialog")?.textContent).toContain("This is an example game, not yours. Buy Match Analyst to review your own games.");
    await click(within(document.querySelector<HTMLElement>(".reviewDialog")!).getByRole("button", { name: "Close" }));
    await click(button("Buy · 2,500,000"));
    await click(button("Confirm · 2,500,000"));
    await click(card("Grandmaster Lab"));
    await click(button("Buy · 3,500,000"));
    await click(button("Confirm · 3,500,000"));
    expect(purchases).toEqual(["bot.sage.match-analyst", "bot.sage.grandmaster-lab"]);
  });

  it("sells nothing again to who bought the Sage before it had levels", async () => {
    owned = ["bot.supportHuman"];
    coins = 9_000_000;
    await store({ initialTab: "advisor" });
    expect(cards().slice(0, 3)).toEqual(["ApprenticeOwned", "TacticianOwned", "The SageOwned"]);
    for (const name of ["Apprentice", "Tactician", "The Sage"]) {
      await click(card(name));
      expect(offer(), name).toEqual({ lines: [], buttons: ["Owned (off)"] });
    }
  });

  it("asks a guest to make an account first", async () => {
    await store({ balance: null });
    await click(button("Create a free account to buy"));
    expect(login).toHaveBeenCalledTimes(1);
  });

  it("closes from its button and on Escape", async () => {
    await store();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(2);
  });
});

describe("what the crystal of a team opens", () => {
  /** Where each lies: its tab and its section. */
  const PLACES = [
    ["Tiles", "Backs"], ["Identity", "Nameplates"], ["Identity", "Frames"], ["Table", "Emblems"], ["Table", "Slams"],
    ["Table", "Entrances"], ["Tiles", "Materials"], ["Table", "Victories"], ["Table", "Themes"], ["Table", "Crystal Eye"]
  ] as const;
  const ALL = CRYSTAL_BONUSES.map((bonus, nth) => ({ ...bonus, tab: PLACES[nth]![0], section: PLACES[nth]![1] }));
  /** Those that the game draws by now are shown as all of their kind are, by a picture of the Store. */
  const [DRAWN, STILL] = [ALL.filter(({ id }) => stillOf(id) === undefined), ALL.filter(({ id }) => stillOf(id) !== undefined)];
  const [PLATE, FRAME, ENTRANCE, TILES, EYE] = [ALL[1]!, ALL[2]!, ALL[5]!, ALL[6]!, ALL[9]!];
  /** A nameplate is shown with the player's own name on it, a material by a tile of it, all others by a picture. */
  const shownBy = (bonus: (typeof ALL)[number], name = user.username): string => (bonus === PLATE ? name : "");
  const open = async ({ tab, section, name }: (typeof ALL)[number]): Promise<void> => {
    await click(screen.getByRole("tab", { name: tab }));
    await click(screen.getByRole("tab", { name: section }));
    await click(card(name));
  };
  /** The words and pictures of a price, anywhere in the window but the player's own balance. */
  const prices = (): number => card(within(panel()).getByRole("heading").textContent!).querySelectorAll(".shopCoin").length + panel().querySelectorAll(".shopCoin, .shopBuy").length;

  it.each<[string, Setup]>([
    ["a member of a team of a lower level", { balance: 100_000_000 }],
    ["one without coins", { balance: 0 }],
    ["a guest", { balance: null }]
  ])("is seen by %s, each with its picture and its level, with no price, no way to buy it and none to put it on", async (_who, setup) => {
    await store(setup);
    for (const bonus of ALL) {
      await open(bonus);
      const isDrawn = DRAWN.includes(bonus);
      const picture = expect.stringMatching(isDrawn ? /^\/assets\/(?:shop\/[a-z-]+\/[a-z-]+\.webp|teams\/bonus\/(?:B04-crest-hologram|B10-crystal-eye)\.avif|seasons\/crystal-cave\/look-cup\.avif\?v=1)$/u : new RegExp(`^/assets/teams/bonus/B${String(bonus.level - 20).padStart(2, "0")}-[a-z-]+\\.avif$`, "u"));
      expect(card(bonus.name).textContent, bonus.name).toBe(`${shownBy(bonus, setup.balance === null ? "You" : undefined)}${bonus.name}LockedLevel ${bonus.level}`);
      expect([...card(bonus.name).querySelectorAll("img")].map((img) => img.getAttribute("src"))).toEqual(bonus === PLATE || bonus === TILES ? [] : [picture]);
      expect(card(bonus.name).querySelector('[data-mat="living-crystal"]') !== null, bonus.name).toBe(bonus === TILES);
      if (!isDrawn) expect([...panel().querySelectorAll(".shopPreview img")].map((img) => img.getAttribute("src"))).toEqual([picture]);
      expect(offer(), bonus.name).toEqual({ lines: [`Level ${bonus.level} of the team's crystal`], buttons: ["Locked (off)"] });
      expect(prices(), bonus.name).toBe(0);
    }
  });

  it("is seen whole while it is a still picture: its place on the shelf is as high as it is, and in the panel it is not in the frame of what the game draws", async () => {
    await store();
    for (const bonus of STILL) {
      await open(bonus);
      const still = card(bonus.name).querySelector("img")!;
      expect([still.parentElement!.style.minHeight, still.style.objectFit, panel().querySelector<HTMLElement>(".shopPreview")!.dataset.kind], bonus.name).toEqual(["min-content", "contain", undefined]);
    }
    await open({ ...ALL[8]!, name: "Twilight" });
    expect([card("Twilight").querySelector("img")!.style.objectFit, panel().querySelector<HTMLElement>(".shopPreview")!.dataset.kind]).toEqual(["", "theme"]);
  });

  it("is among the player's own once it is open: put on with its button, and taken off with the standard look", async () => {
    owned = ALL.map(({ id }) => id);
    await store();
    for (const bonus of ALL.filter(({ id }) => id !== EYE.id)) {
      await open(bonus);
      expect(card(bonus.name).textContent, bonus.name).toBe(`${shownBy(bonus)}${bonus.name}Owned`);
      expect(offer(), bonus.name).toEqual({ lines: [], buttons: ["Equip"] });
      expect(screen.getAllByRole("listitem").filter((each) => each.textContent!.startsWith(`${shownBy(bonus)}${bonus.name}`))).toHaveLength(1);
    }
    await open(ENTRANCE);
    await click(button("Equip"));
    expect([worn, offer().buttons, prices()]).toEqual([{ entrance: ENTRANCE.id }, ["Equipped (off)"], 0]);
    await click(card("Default"));
    expect(panel().querySelector(".shopPreview")!.childElementCount).toBe(1);
    await click(button("Equip"));
    expect(worn).toEqual({});
  });

  it("is not a thing to wear when it is the Eye: its section says what it does, and that the player has it", async () => {
    owned = [EYE.id];
    await store();
    await open(EYE);
    expect(cards()).toEqual(["Crystal EyeOwned"]);
    expect(panel().querySelector(".shopItemAbout")!.textContent).toBe("Once each round, in your turn, you open one hidden tile of another player. Your team at the table sees it too. Domino Poker only.");
    expect(offer()).toEqual({ lines: [], buttons: ["Owned (off)"] });
  });

  it("says where the frame and the hologram are seen, and whose tile the Eye opens", async () => {
    await store();
    const said: Record<string, string | null | undefined> = {};
    for (const bonus of ALL.filter(({ name }) => ["Living Frame", "Crest Hologram", "Crystal Eye"].includes(name))) {
      await open(bonus);
      said[bonus.name] = panel().querySelector(".shopItemAbout")?.textContent;
    }
    expect(said).toEqual({
      "Living Frame": "Worn around your avatar. Where the avatar is small, as in lists, it is a ring of its color.",
      "Crest Hologram": "In the middle of the table in rooms you host, and in those whose host wears no emblem. Everyone there sees it. It is also in your games against bots.",
      "Crystal Eye": "Once each round, in your turn, you open one hidden tile of another player. Your team at the table sees it too. Domino Poker only."
    });
  });

  it("offers to play again only what is played: not a still picture of it", async () => {
    await item("Table", "Slams", "Phoenix Flame", { items: STORE_CATALOG });
    expect(panel().querySelector(".shopSample")).not.toBeNull();
    cleanup();
    await store();
    for (const bonus of ALL) {
      await open(bonus);
      const isPlayed = DRAWN.includes(bonus) && ["slam_fx", "victory_fx", "entrance", "eye"].includes(bonus.kind);
      expect(panel().querySelector(".shopSample") !== null, bonus.name).toBe(isPlayed);
    }
  });

  it("changes nothing of how the names on plates are laid out, and has its picture among pictures in the two new sections", async () => {
    await store();
    const hasPictures = (): boolean => document.querySelector<HTMLElement>(".shopGrid")!.dataset.pictures !== undefined;
    await open(ALL[1]!);
    expect(hasPictures()).toBe(false);
    for (const bonus of [FRAME, ENTRANCE, EYE]) {
      await open(bonus);
      expect(hasPictures(), bonus.name).toBe(true);
    }
  });

  it("is shown only to who has it while Teams is switched off", async () => {
    owned = [FRAME.id];
    const switches = { isSettled: true, isOn: (part: string) => part !== "teams" };
    const off = { get: () => switches, subscribe: () => () => undefined };
    render(<SwitchesContext.Provider value={off}><Store /></SwitchesContext.Provider>);
    await settle();
    await click(screen.getByRole("tab", { name: "Table" }));
    expect(names(tabs("Table"))).toEqual(["Themes", "Emblems", "Slams", "Victories", "Sounds", "Stickers"]);
    expect(cards().join()).not.toContain("Crystal Cave");
    await open(FRAME);
    expect(offer().buttons).toEqual(["Equip"]);
  });
});

describe("the store with every item of the catalogue", () => {
  it("shows a section with its first item in the panel", async () => {
    await store({ items: STORE_CATALOG });
    expect(names(tabs("Store"))).toEqual(["Tiles", "Identity", "Table", "Advisor"]);
    expect(names(tabs("Tiles"))).toEqual(["Vault", "Materials", "Backs"]);
    await click(screen.getByRole("tab", { name: "Materials" }));
    expect(cards().slice(0, 2)).toEqual(["DefaultEquippedYours", "Walnut50,000"]);
    expect(cards()).toHaveLength(7);
    expect(within(panel()).getByRole("heading").textContent).toBe("Walnut");
  });

  it("opens on the tab asked for", async () => {
    await store({ items: STORE_CATALOG, initialTab: "table" });
    expect(screen.getByRole("tab", { name: "Table" }).getAttribute("aria-selected")).toBe("true");
  });

  it("opens on the first tab when the one asked for is not there", async () => {
    await store({ initialTab: "club" });
    expect(screen.getByRole("tab", { name: "Tiles" }).getAttribute("aria-selected")).toBe("true");
  });

  it("shows the items of the section picked, and a tab's first section each time the tab is picked", async () => {
    await store({ items: STORE_CATALOG });
    await click(screen.getByRole("tab", { name: "Backs" }));
    expect(cards()[1]).toBe("Emerald Geometry8,000");
    await click(screen.getByRole("tab", { name: "Table" }));
    expect(names(tabs("Table"))).toEqual(["Themes", "Emblems", "Slams", "Victories", "Sounds", "Stickers"]);
    await click(screen.getByRole("tab", { name: "Tiles" }));
    expect(screen.getByRole("tab", { name: "Vault" }).getAttribute("aria-selected")).toBe("true");
  });

  it("begins every section with the standard look, but not the stickers, which are not worn", async () => {
    await store({ items: STORE_CATALOG });
    await click(screen.getByRole("tab", { name: "Identity" }));
    await click(screen.getByRole("tab", { name: "Titles" }));
    expect(cards()[0]).toContain("Earned title");
    await click(screen.getByRole("tab", { name: "Table" }));
    await click(screen.getByRole("tab", { name: "Stickers" }));
    expect(cards()).toHaveLength(4);
    expect(cards()[0]).toContain("Moods");
  });

  it("draws an item's picture where it has one", async () => {
    await store({ items: STORE_CATALOG });
    await click(screen.getByRole("tab", { name: "Backs" }));
    expect(card("Emerald Geometry").querySelector("img")?.getAttribute("src")).toBe("/assets/shop/back/emerald-geometry.svg");
  });

  it("writes prices as the game's language does", async () => {
    await item("Identitāte", "Rāmji", "Casino Gold", { locale: "lv" });
    expect(card("Casino Gold").textContent).toContain("125\u00a0000");
  });

  it("gives the advisor no row of sections and no standard look", async () => {
    await store({ items: STORE_CATALOG });
    await click(screen.getByRole("tab", { name: "Advisor" }));
    expect(screen.getAllByRole("tablist")).toHaveLength(1);
    expect(cards().some((each) => each?.includes("Default"))).toBe(false);
  });
});

describe("the decor of a shelf", () => {
  /** The place of each decor there is, in a window with room for it, whose column is 918 x 645 with goods down to `end`. */
  const places = () => [...document.querySelectorAll<HTMLElement>(".decor")].map(({ dataset }) => dataset.place).sort();
  const roomy = () => document.querySelector(".shopBody")!.hasAttribute("data-roomy");
  function layOut(end: number): void {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: !query.includes("max-width: 480px"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal("ResizeObserver", class {
      constructor(private readonly told: (entries: readonly unknown[]) => void) {}
      observe() {
        queueMicrotask(() => act(() => this.told([{ contentRect: { width: 918, height: 645 } }])));
      }
      disconnect() {}
    });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(918);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.matches(".shopGrid") ? end : 645;
    });
  }
  afterEach(() => vi.restoreAllMocks());

  it("is not there while the goods are not known, but for the light behind the one picked", async () => {
    layOut(400);
    const answer = vi.mocked(fetch).getMockImplementation()!;
    let known = () => {};
    const asked = new Promise<void>((resolve) => (known = resolve));
    vi.mocked(fetch).mockImplementation(async (...call) => {
      await asked;
      return answer(...call);
    });
    await store({ initialTab: "table" });
    expect(places()).toEqual(["storePanel", "storePicked"]);
    known();
    await settle();
    expect(places()).toEqual(["store.theme", "storePanel", "storePicked"]);
    expect(roomy()).toBe(true);
  });

  it.each(["Entrances", "Crystal Eye"])("is only that of the panel where a section is one thing that a team's crystal opens (%s)", async (section) => {
    layOut(400);
    await store({ initialTab: "table" });
    await click(screen.getByRole("tab", { name: section }));
    expect(places()).toEqual(["storePanel", "storePicked"]);
    expect(roomy()).toBe(false);
  });

  it("is light alone behind the tiles of the vault, which fill it", async () => {
    layOut(400);
    await store({ initialTab: "tiles" });
    expect(places()).toEqual(["store.vault_tier", "storePanel", "storePicked"]);
    expect(roomy()).toBe(false);
  });

  it("has no object once the goods leave it no room", async () => {
    layOut(600);
    await store({ initialTab: "table" });
    expect(places()).toEqual(["store.theme", "storePanel", "storePicked"]);
    expect(roomy()).toBe(false);
  });
});

describe("an item in the panel", () => {
  it("is shown on the player who looks at it, with what it is for", async () => {
    const shown = await item("Table", "Emblems", "Wisdom Owl");
    expect(shown.querySelector(".shopPreviewArt")?.getAttribute("src")).toBe("/assets/shop/emblem/owl.webp");
    expect(shown.querySelector(".shopPreviewPlayer")?.textContent).toBe("cup_p2");
    expect(shown.querySelector(".shopPreviewPlayer img")?.getAttribute("src")).toContain("avatar-03");
    expect(shown.textContent).toContain("In the middle of the table in rooms you host.");
  });

  it("shows an emblem in the middle of a table, as bright as a room's host has it there, and the game's own mark for the standard look", async () => {
    const middle = () => [...panel().querySelectorAll(".table > .tableLogo")].map((picture) => [picture.getAttribute("src"), picture.hasAttribute("data-worn")]);
    const shown = await item("Table", "Emblems", "Wisdom Owl");
    expect(middle()).toEqual([["/assets/shop/emblem/owl.webp", true]]);
    expect(shown.textContent).toContain("Everyone there sees it.");
    await click(card("Imperial Phoenix"));
    expect(middle()).toEqual([["/assets/shop/emblem/phoenix.webp", true]]);
    await click(card("Default"));
    expect(middle()).toEqual([[LOGO_SRC, false]]);
    expect(card("Default").querySelector("img")?.getAttribute("src")).toBe(LOGO_SRC);
  });

  describe("a material", () => {
    /** What each open tile is made of and what the game says of it. */
    const tiles = (place: HTMLElement) => [...place.querySelectorAll<HTMLElement>(".dominoTile")].map(({ dataset }) => [dataset.mat, dataset.st]);
    const everyCard = () => screen.getAllByRole("listitem").map((each) => tiles(each).map(([material]) => material ?? "standard"));
    const MADE = [["standard"], ["walnut"], ["obsidian"], ["jade"], ["marble"], ["crystal"], ["gold"]];

    it("is a real tile on its card, and in the panel a trump, an ace and a tile that may not be played", async () => {
      const shown = await item("Tiles", "Materials", "Jade");
      expect(everyCard()).toEqual(MADE);
      expect(tiles(shown)).toEqual([["jade", "trump"], ["jade", "ace"], ["jade", "off"]]);
      expect(shown.textContent).toContain("Every tile you play looks like this to the whole table.");
      await click(card("Default"));
      expect(panel().querySelectorAll(".dominoTile:not([data-mat])")).toHaveLength(3);
      expect([...panel().querySelectorAll(".dominoTile")].map((tile) => tile.className)).toEqual(["dominoTile trumpTile", "dominoTile aceTile", "dominoTile disabledTile"]);
    });

    it("is seen here also by who has all tiles the same at the tables", async () => {
      act(() => setUniformTiles(true));
      const shown = await item("Tiles", "Materials", "Jade");
      expect(everyCard()).toEqual(MADE);
      expect(tiles(shown).map(([material]) => material)).toEqual(["jade", "jade", "jade"]);
      act(() => setUniformTiles(false));
    });
  });

  it("shows the standard back on the card of the standard look", async () => {
    await item("Tiles", "Backs", "Obsidian Hex");
    expect(card("Default").querySelectorAll(".hiddenTile .hiddenTileSide")).toHaveLength(2);
    expect(card("Obsidian Hex").querySelector(".hiddenTile")).toBeNull();
  });

  it("shows a tile back as the others at the table see it: on tiles beside the player's avatar, in the frame worn now", async () => {
    look = { frame: "frame.gold-casino" };
    const drawn = (shown: HTMLElement) => [...shown.querySelectorAll(".hiddenTile")].map((tile) => tile.querySelector("img")?.getAttribute("src") ?? "standard");
    const shown = await item("Tiles", "Backs", "Obsidian Hex");
    expect(new Set(drawn(shown))).toEqual(new Set(["/assets/shop/back/obsidian-hex.svg"]));
    expect(shown.querySelector(".playerProfile img")?.getAttribute("src")).toContain("avatar-03");
    expect(shown.querySelector(".profileName")?.textContent).toBe("cup_p2");
    expect(shown.querySelector(".frameImg")?.getAttribute("src")).toContain("gold-casino");
    expect(shown.textContent).toContain("Opponents see it on your face-down tiles. On a phone, Classic Domino shows only its color, and Domino Poker just the number of tiles.");
    await click(card("Default"));
    expect(new Set(drawn(panel()))).toEqual(new Set(["standard"]));
  });

  it("shows a player's uploaded picture, asked for by their public key and never by the account's id", async () => {
    const shown = await item("Identity", "Frames", "Casino Gold", { avatar: "custom" });
    expect(shown.querySelector(".playerProfile img")!.getAttribute("src")).toMatch(new RegExp(`/auth/avatar/${PUBLIC_KEY}\\?v=7$`, "u"));
  });

  it("shows a frame as the table will: around the player's own avatar, their name over it; without one the avatar alone", async () => {
    const shown = await item("Identity", "Frames", "Casino Gold");
    const frame = shown.querySelector(".frameImg")!;
    expect(frame.getAttribute("src")).toBe("/assets/shop/frame/gold-casino.webp");
    expect(frame.parentElement!.querySelector(".playerProfile img")!.getAttribute("src")).toContain("avatar-03");
    expect(frame.parentElement!.querySelector(".profileName")!.textContent).toBe("cup_p2");
    expect(shown.textContent).toContain("Worn around your avatar. Where the avatar is small, as in lists, it is a ring of its color.");
    await click(card("Default"));
    expect(panel().querySelector(".frameImg")).toBeNull();
    expect(panel().querySelector(".playerProfile")!.textContent).toBe("cup_p2");
  });

  describe("a title", () => {
    /** The name on the preview's avatar and the line under it. */
    const words = () => [...panel().querySelectorAll(".profileName, .profileTitle")].map((line) => line.textContent);
    const titles = async (name: string) => {
      render(<EarnedTitleContext.Provider value="Sēne"><Store initialTab="identity" /></EarnedTitleContext.Provider>);
      await settle();
      await click(screen.getByRole("tab", { name: "Titles" }));
      await click(card(name));
    };

    it("is a card with the title itself, the first with the title earned", async () => {
      await titles("Night Owl");
      expect(cards().slice(0, 3)).toEqual(["SēneEarned titleEquippedEarned title", "Club MemberClub Member10,000", "Night OwlNight Owl20,000"]);
      expect(cards()).toHaveLength(11);
    });

    it("is shown under the player's name, with the frame and the nameplate worn now; the standard look is the title earned", async () => {
      look = { frame: "frame.gold-casino", plate: "plate.gold", title: "title.cool-head" };
      await titles("Night Owl");
      expect(words()).toEqual(["cup_p2", "Night Owl"]);
      expect(panel().querySelector(".frameImg")?.getAttribute("src")).toContain("gold-casino");
      expect(panel().querySelector<HTMLElement>(".plateBox")?.dataset.plate).toBe("gold");
      expect(panel().textContent).toContain("Shown under your name instead of the title you earned.");
      await click(card("Earned title"));
      expect(words()).toEqual(["cup_p2", "Sēne"]);
    });
  });

  it("shows a nameplate behind the player's own name, on its card and on their avatar; the standard look has the name alone", async () => {
    look = { title: "title.cool-head" };
    const shown = await item("Identity", "Nameplates", "Gold");
    const plateOn = (name: string) => card(name).querySelector<HTMLElement>("[data-plate]");
    expect([plateOn("Gold")?.dataset.plate, plateOn("Gold")?.textContent]).toEqual(["gold", "cup_p2"]);
    expect(plateOn("Default")).toBeNull();
    expect(card("Default").textContent).toContain("cup_p2");
    const plate = shown.querySelector<HTMLElement>(".nameLayer [data-plate]");
    expect([plate?.dataset.plate, plate?.textContent]).toEqual(["gold", "cup_p2"]);
    expect(shown.querySelector(".profileTitle")?.textContent).toBe("Cool Head");
    expect(shown.textContent).toContain("The plate behind your name.");
  });

  it("shows a banner on the top of the player's own card, with all they wear now; the standard look is a card without one", async () => {
    look = { frame: "frame.clockwork", plate: "plate.steel", title: "title.cool-head", banner: "banner.aurora" };
    const shown = await item("Identity", "Banners", "Obsidian Art Deco");
    const pictures = () => [...panel().querySelectorAll(".cardHead img")].map((img) => img.getAttribute("src"));
    expect(shown.querySelector(".cardWords")?.textContent).toBe("cup_p2Cool Head");
    expect(shown.querySelector('[data-plate="steel"]')).not.toBeNull();
    expect(pictures()).toEqual(["/assets/shop/banner/art-deco.webp", "/assets/avatars/avatar-03.svg", "/assets/shop/frame/clockwork.webp"]);
    await click(card("Default"));
    expect(pictures()).toEqual(["/assets/avatars/avatar-03.svg", "/assets/shop/frame/clockwork.webp"]);
    expect(card("Default").querySelector(".cardBanner")).not.toBeNull();
  });

  it("has words of its own for Lightning", async () => {
    expect((await item("Table", "Slams", "Lightning")).textContent).toContain("Once per game one of your tiles is charged.");
  });

  it("can be bought at once when it is cheap: the button itself says so for a moment, and is then the one to wear it", async () => {
    const dialog = (await item("Tiles", "Backs", "Obsidian Hex")).closest<HTMLElement>("[role=dialog]")!;
    expect(offer()).toEqual({ lines: ["Purchases can't be refunded."], buttons: ["Buy · 20,000 "] });
    button("Buy · 20,000").focus();
    await click(button("Buy · 20,000"));
    expect(purchases).toEqual(["back.obsidian-hex"]);
    expect(play).toHaveBeenCalledWith("coinClaim");
    expect(balanceChange).toHaveBeenCalledWith(180_000);
    expect(offer().buttons).toEqual(["Bought"]);
    // It is said to a screen reader too, and nowhere else in the window.
    expect(within(panel()).getByRole("status").textContent).toBe("Bought");
    expect(within(dialog).getAllByText("Bought").every((said) => panel().contains(said))).toBe(true);
    expect(card("Obsidian Hex").textContent).toBe("Obsidian HexOwned");
    await faded();
    expect(offer()).toEqual({ lines: [], buttons: ["Equip"] });
    expect(document.activeElement).toBe(button("Equip"));
    expect(screen.getByRole("status").textContent).toBe("");
    expect(worn).toEqual({});
  });

  it("is said to be bought only where it was: another item picked meanwhile has its own button", async () => {
    await item("Tiles", "Backs", "Obsidian Hex");
    act(() => {
      fireEvent.click(button("Buy · 20,000"), { detail: 1 });
      fireEvent.click(card("Art Deco Brass"), { detail: 1 });
    });
    await settle();
    expect(purchases).toEqual(["back.obsidian-hex"]);
    expect(offer().buttons).toEqual(["Buy · 100,000 "]);
  });

  it("is bought once by a double click, and not worn by its second half", async () => {
    await item("Tiles", "Backs", "Obsidian Hex");
    const buy = button("Buy · 20,000");
    act(() => {
      fireEvent.click(buy, { detail: 1 });
      fireEvent.click(buy, { detail: 2 });
    });
    await settle();
    await click(button("Bought"), 2);
    expect(purchases).toEqual(["back.obsidian-hex"]);
    expect(worn).toEqual({});
  });

  it("says that it is being bought", async () => {
    await item("Tiles", "Backs", "Obsidian Hex");
    act(() => void fireEvent.click(button("Buy · 20,000"), { detail: 1 }));
    expect(offer().buttons).toEqual(["Buying… (off)"]);
    await settle();
  });

  it("is asked about once more from 100,000", async () => {
    await item("Tiles", "Backs", "Art Deco Brass");
    await click(button("Buy · 100,000"));
    expect(offer()).toEqual({ lines: ["Spend 100,000? Purchases can't be refunded."], buttons: ["Confirm · 100,000 ", "Cancel"] });
    expect(document.activeElement).toBe(button("Cancel"));
    await click(button("Confirm · 100,000"), 2);
    expect(purchases).toEqual([]);
    await click(button("Cancel"));
    expect(offer().buttons).toEqual(["Buy · 100,000 "]);
    expect(document.activeElement).toBe(button("Buy · 100,000"));
    await click(button("Buy · 100,000"));
    await click(button("Confirm · 100,000"));
    expect(purchases).toEqual(["back.art-deco-brass"]);
    expect(document.activeElement).toBe(button("Bought"));
    await faded();
    expect(document.activeElement).toBe(button("Equip"));
  });

  it("tells how many coins are missing, and leads to where they are earned", async () => {
    await item("Identity", "Frames", "Emerald Circuit", { balance: 135_000 });
    expect(offer()).toEqual({ lines: ["You need 40,000 more ", "Earn coins: daily tasks"], buttons: ["Buy · 175,000  (off)"] });
    await click(button("Earn coins: daily tasks"));
    expect(earn).toHaveBeenCalledTimes(1);
  });

  it("counts what is missing from the balance the server refuses with", async () => {
    coins = 12_000;
    await item("Tiles", "Backs", "Obsidian Hex", { balance: 50_000 });
    await click(button("Buy · 20,000"));
    expect(offer().lines[0]).toBe("You need 8,000 more ");
    expect(balanceChange).toHaveBeenCalledWith(12_000);
  });

  it("says so beside its button when it could not be bought, until something else is done", async () => {
    broken = "buy";
    await item("Tiles", "Backs", "Obsidian Hex");
    await click(button("Buy · 20,000"));
    await faded();
    expect(within(panel()).getByRole("alert").textContent).toBe("Something went wrong. Please try again.");
    expect(offer().buttons).toEqual(["Buy · 20,000 "]);
    await click(card("Default"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is locked behind another item, and leads to it wherever it is", async () => {
    const items = STORE_CATALOG.map((each) => (each.id === "back.obsidian-hex" ? { ...each, requires: "frame.clockwork" } : each));
    await item("Tiles", "Backs", "Obsidian Hex", { items });
    expect(offer()).toEqual({ lines: ["Buy Clockwork first"], buttons: ["Locked (off)"] });
    await click(button("Clockwork"));
    expect(screen.getByRole("tab", { name: "Frames" }).getAttribute("aria-selected")).toBe("true");
    expect(within(panel()).getByRole("heading").textContent).toBe("Clockwork");
    expect(document.activeElement).toBe(card("Clockwork"));
  });

  it.each([
    ["en", "Tiles", "Backs", "Emerald Scales", "Returns in March", "spring"],
    ["en", "Tiles", "Backs", "Sapphire Frost", "Returns in December", "winter"]
  ] as const)("is out of season (%s, %s, %s, %s)", async (locale, tab, section, name, line, sold) => {
    // It is there to pick only in its season, which ends while the store is open.
    season = sold;
    coins = 1_000_000;
    await item(tab, section, name, { locale });
    season = "summer";
    await click(button("Buy · 250,000"));
    await click(button("Confirm · 250,000"));
    expect(offer()).toEqual({ lines: [line], buttons: ["Out of season (off)"] });
  });

  it("is worn from its button, and taken off with the standard look", async () => {
    owned = ["back.obsidian-hex"];
    await item("Tiles", "Backs", "Obsidian Hex");
    await click(button("Equip"));
    expect(worn).toEqual({ back: "back.obsidian-hex" });
    expect(offer().buttons).toEqual(["Equipped (off)"]);
    expect(card("Obsidian Hex").textContent).toBe("Obsidian HexEquipped");
    expect(card("Default").textContent).toBe("DefaultYours");
    await click(card("Default"));
    expect(panel().textContent).toContain("The look you start with.");
    await click(button("Equip"));
    expect(worn).toEqual({});
    expect(offer().buttons).toEqual(["Equipped (off)"]);
  });

  it("is still worn when the store is opened again", async () => {
    owned = ["back.obsidian-hex"];
    worn = { back: "back.obsidian-hex" };
    await item("Tiles", "Backs", "Obsidian Hex");
    expect(offer().buttons).toEqual(["Equipped (off)"]);
  });

  it("goes back to what was worn when the choice is not saved", async () => {
    owned = ["back.obsidian-hex"];
    broken = "put";
    await item("Tiles", "Backs", "Obsidian Hex");
    await click(button("Equip"));
    expect(offer()).toEqual({ lines: ["That didn't save. Try again."], buttons: ["Equip"] });
  });

  it("is only owned when it is not a thing to wear", async () => {
    owned = ["stickers.moods"];
    await item("Table", "Stickers", "Moods");
    expect(offer()).toEqual({ lines: [], buttons: ["Owned (off)"] });
  });

  it("asks a guest for an account, and shows the guest a player like any", async () => {
    const shown = await item("Tiles", "Backs", "Obsidian Hex", { balance: null });
    expect(shown.querySelector(".profileName")?.textContent).toBe("You");
    expect(shown.querySelector(".playerProfile img")?.getAttribute("src")).toContain("avatar-01");
    await click(button("Create a free account to buy"));
    expect(login).toHaveBeenCalledTimes(1);
  });
});

describe("a theme", () => {
  /** The pictures of its lobby and of its table. */
  const pictures = (shown: HTMLElement) => [...shown.querySelectorAll(".shopPreview img")].map((image) => image.getAttribute("src"));
  const files = (folder: string): string[] => ["lobby", "mp-room"].map((name) => `/assets/backgrounds/${folder}${name}.jpg?v=1`);

  it("is shown as the lobby and the table it makes, without the player", async () => {
    const shown = await item("Table", "Themes", "Rain Drops");
    expect(pictures(shown)).toEqual(files("themes/rain/poster/"));
    expect(card("Rain Drops").querySelector("img")?.getAttribute("src")).toBe(files("themes/rain/poster/")[0]);
    expect(shown.textContent).toContain("The background of the lobby and the table. Only you see it.");
    await click(card("Default"));
    expect(pictures(panel()).filter((src) => /\/(?:lobby|mp-room)\.svg/u.test(src!))).toEqual(["/assets/backgrounds/lobby.svg?v=2", "/assets/backgrounds/mp-room.svg?v=2"]);
  });

  it("moves in the preview of the standard look, whose pictures stand still, and not over a theme's own picture, which has it all", async () => {
    const shown = await item("Table", "Themes", "Rain Drops");
    const moving = (): number[] => [...panel().querySelectorAll(".shopPreviewScreen")].map((screen) => screen.querySelectorAll(".backgroundMotion .backgroundLight").length);
    expect(shown.querySelectorAll(".shopPreviewScreen")).toHaveLength(2);
    expect(moving()).toEqual([0, 0]);
    await click(card("Default"));
    expect(Math.min(...moving())).toBeGreaterThan(5);
  });

  it("has the pictures the page itself is drawn with, and is as dark", () => {
    /** The page's own picture. A theme's is shown in the Store as it is with all its things on it, at one moment. */
    const onPage = (src: string): string => src.replace(/\/poster\/([\w-]+)\.jpg.*$/u, "/$1.svg");
    const tokens = readFileSync(join(process.cwd(), "styles/tokens.css"), "utf8");
    /** The dark layer over a screen, in the rule with this selector. */
    const scrim = (selector: string): number => Number(tokens.split(`\n${selector} {`)[1]?.split("}")[0]?.match(/--scrim: ([\d.]+);/u)?.[1]);
    for (const id of [undefined, ...STORE_CATALOG.filter(({ kind }) => kind === "theme").map((theme) => theme.id)]) {
      const { lobby, table } = themeArt(id);
      const theme = `[data-theme="${id?.replace("theme.", "")}"]`;
      expect(tokens, id).toContain(`url("${onPage(lobby.src)}`);
      expect(tokens, id).toContain(`url("${onPage(table.src)}`);
      expect(lobby.scrim, `${id}, lobby`).toBe(scrim(id === undefined ? ":root" : `${theme} .lobbyShell`));
      expect(table.scrim, `${id}, table`).toBe(scrim(id === undefined ? ":root" : `${theme} .gameShell.mpRoomBg`));
    }
  });

  it("is drawn with its own dark layer, the standard look with none, whatever the page wears", async () => {
    const layers = (shown: HTMLElement) => [...shown.querySelectorAll<HTMLElement>(".shopPreviewScreen")].map((screen) => screen.style.getPropertyValue("--scrim"));
    const layer = (name: string) => card(name).querySelector<HTMLElement>(".shopCardArt")?.style.getPropertyValue("--scrim");
    expect(layers(await item("Table", "Themes", "Twilight"))).toEqual(["0.58", "0.55"]);
    expect(layer("Twilight")).toBe("0.58");
    await click(card("Default"));
    expect(layers(panel())).toEqual(["0", "0"]);
    expect(layer("Default")).toBe("0");
  });

  it("is bought, and then put on by its button", async () => {
    coins = 250_000;
    await item("Table", "Themes", "Rain Drops");
    await click(button("Buy · 200,000"));
    await click(button("Confirm · 200,000"));
    expect(purchases).toEqual(["theme.rain"]);
    expect(worn).toEqual({});
    await faded();
    await click(button("Equip"));
    expect(worn).toEqual({ theme: "theme.rain" });
  });
});

describe("before the server has answered", () => {
  it("shows eight empty cards and a button that is off", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    const dialog = await store({ items: STORE_CATALOG });
    await click(screen.getByRole("tab", { name: "Materials" }));
    expect(dialog.querySelectorAll(".shopCardWaiting")).toHaveLength(8);
    expect(offer().buttons).toEqual(["Buy · 50,000  (off)"]);
  });

  it("says when it did not load, and tries again", async () => {
    broken = "loadout";
    await store({ items: STORE_CATALOG });
    expect(screen.getByRole("alert").textContent).toContain("The store didn't load.");
    broken = "nothing";
    await click(screen.getByRole("button", { name: "Try again" }));
    await click(screen.getByRole("tab", { name: "Materials" }));
    expect(cards()).toHaveLength(7);
  });
});

describe("on a phone", () => {
  beforeEach(() => {
    phone = true;
  });

  it("shows the panel only while an item is picked, and picking it again puts it away", async () => {
    await store({ items: STORE_CATALOG });
    await click(screen.getByRole("tab", { name: "Materials" }));
    expect(screen.queryByRole("complementary")).toBeNull();
    await click(card("Walnut"));
    expect(within(panel()).getByRole("heading").textContent).toBe("Walnut");
    await click(card("Walnut"));
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("puts the panel away with its button and with Escape, back to the card, and the store with the next Escape", async () => {
    await store({ items: STORE_CATALOG });
    await click(screen.getByRole("tab", { name: "Materials" }));
    await click(card("Walnut"));
    await click(button("Close: Walnut"));
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(document.activeElement).toBe(card("Walnut"));
    await click(card("Jade"));
    act(() => void fireEvent.keyDown(document.body, { key: "Escape" }));
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(close).not.toHaveBeenCalled();
    act(() => void fireEvent.keyDown(document.body, { key: "Escape" }));
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe("the vault", () => {
  const TILES = getFullSet().map(tileKey);
  const engraved = (tiles: readonly string[], ...levels: readonly number[]): string[] => tiles.flatMap((tile) => levels.map((level) => `vault.${tile}.${level}`));
  const pyramid = (): HTMLElement => screen.getByRole("group", { name: "Vault" });
  const tiles = (): HTMLElement[] => within(pyramid()).getAllByRole("button");
  /** By its two numbers. */
  const tile = (key: string): HTMLElement => within(pyramid()).getByRole("button", { name: new RegExp(`^${key}, `, "u") });
  const label = (element: Element | null): string | null | undefined => element?.getAttribute("aria-label");
  const picked = (): (string | null | undefined)[] => tiles().filter((each) => each.getAttribute("aria-pressed") === "true").map(label);
  const progress = (): string | null => screen.getByRole("progressbar").textContent;
  const sets = (): HTMLElement[] => within(screen.getByRole("dialog")).getAllByRole("button", { name: /\d+\/\d+$/u });
  const about = (): string | null | undefined => panel().querySelector(".shopItemAbout")?.textContent;
  /** The engraving and the material of each tile drawn. */
  const drawn = (place: HTMLElement): string[] => [...place.querySelectorAll<HTMLElement>(".dominoTile")].map(({ dataset }) => `${dataset.vault ?? 0} ${dataset.mat ?? "standard"}`);
  /** The next level comes where the last one was bought, and its button does not answer right away. */
  const rested = async (): Promise<void> => {
    await faded();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 700))));
  };

  beforeEach(() => {
    coins = 2_000_000;
  });

  it("lays the 28 tiles out in seven rows, each a tile longer, and says of each what it is", async () => {
    owned = [...engraved(["1-5"], 1), ...engraved(["6-6"], 1, 2, 3)];
    await store();
    const rows = [...pyramid().children].map((row) => within(row as HTMLElement).getAllByRole("button").map(label));
    expect(rows.map((row) => row.length)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(rows.slice(0, 3)).toEqual([["0-0, Trump, Standard"], ["0-1, Trump, Standard", "1-1, Trump, Standard"], ["0-2, Standard", "1-2, Trump, Standard", "2-2, Ace, Standard"]]);
    expect([label(tile("1-5")), label(tile("0-6")), label(tile("6-6"))]).toEqual(["1-5, Trump, Silver", "0-6, Ace, Standard", "6-6, Ace, Royal Relic"]);
    expect(progress()).toBe("4 / 84");
  });

  it("begins with the first tile that can still be improved: how it is, how it will be, and the price", async () => {
    owned = [...engraved(["0-0"], 1, 2, 3), ...engraved(["0-1"], 1)];
    await store();
    expect(picked()).toEqual(["0-1, Trump, Silver"]);
    expect(within(panel()).getByRole("heading").textContent).toBe("0-1 Trump");
    expect(about()).toBe("Silver → Gold");
    expect(drawn(panel())).toEqual(["1 standard", "2 standard"]);
    expect(offer()).toEqual({ lines: ["Purchases can't be refunded."], buttons: ["Forge · 120,000 "] });
    await click(tile("3-6"));
    expect(within(panel()).getByRole("heading").textContent).toBe("3-6");
    expect(about()).toBe("Standard → Silver");
    expect(offer().buttons).toEqual(["Forge · 14,000 "]);
  });

  it("draws every tile as the player's own, also for who has all tiles the same at the tables", async () => {
    look = { material: "mat.walnut" };
    owned = engraved(["6-6"], 1, 2);
    act(() => setUniformTiles(true));
    await store();
    expect(drawn(pyramid())).toEqual([...Array.from({ length: 27 }, () => "0 walnut"), "2 walnut"]);
    act(() => setUniformTiles(false));
  });

  it("tells what a set gives while its tiles are shown, in the place of the bar or the trophy", async () => {
    await store();
    const given = () => screen.getByRole("dialog").querySelector(".vaultReward")?.textContent;
    const [doubles, , all] = sets();
    expect(given()).toBeUndefined();
    await click(doubles!);
    expect(given()).toBe("“Lord of Doubles” title");
    expect(screen.getByRole("dialog").querySelector(".vaultBar")).toBeNull();
    await click(all!);
    expect(given()).toBe("Master Vault back and trophy");
    await click(all!);
    expect(given()).toBeUndefined();
    expect(screen.getByRole("dialog").querySelector(".vaultBar")).not.toBeNull();
  });

  it("forges the next level: the tile, the count and the sets change at once, and the tile stays picked", async () => {
    owned = engraved(["6-6"], 1);
    await store();
    await click(tile("6-6"));
    expect(names(sets())).toEqual(["Doubles in Gold 0/7", "Trumps in Relic 0/8", "All in Relic 0/28"]);
    const lit = () => [...screen.getByRole("dialog").querySelectorAll(".vaultShine")];
    expect(lit()).toEqual([]);
    button("Forge · 120,000").focus();
    await click(button("Forge · 120,000"));
    expect(offer().lines).toEqual(["Spend 120,000? Purchases can't be refunded."]);
    await click(button("Confirm · 120,000"));
    expect(purchases).toEqual(["vault.6-6.2"]);
    expect(play).toHaveBeenLastCalledWith("coinClaim");
    expect(picked()).toEqual(["6-6, Ace, Gold"]);
    // The tile lights up among the others and in the panel.
    const first = lit();
    expect(first.map((shine) => label(shine.closest("button, aside")))).toEqual(["6-6, Ace, Gold", "6-6 Ace"]);
    expect(progress()).toBe("2 / 84");
    expect(names(sets())[0]).toBe("Doubles in Gold 1/7");
    expect(about()).toBe("Gold → Royal Relic");
    await rested();
    expect(document.activeElement).toBe(button("Forge · 380,000"));
    await click(button("Forge · 380,000"));
    await click(button("Confirm · 380,000"));
    // And again with the next level.
    expect(lit()).toHaveLength(2);
    expect(lit().filter((shine) => first.includes(shine))).toEqual([]);
  });

  it("leaves the focus where it is when it was not on the button that is gone", async () => {
    owned = engraved(["0-0"], 1, 2);
    await store();
    await click(button("Forge · 380,000"));
    const close = screen.getByRole("button", { name: "Close" });
    act(() => close.focus());
    await click(button("Confirm · 380,000"));
    await faded();
    expect(about()).toBe("Royal Relic. This tile is finished.");
    expect(document.activeElement).toBe(close);
    act(() => close.blur());
    await click(sets()[0]!);
    expect(document.activeElement).toBe(document.body);
  });

  it("keeps the first tile picked when it is finished, though it can no longer be improved", async () => {
    owned = engraved(["0-0"], 1, 2);
    await store();
    button("Forge · 380,000").focus();
    await click(button("Forge · 380,000"));
    await click(button("Confirm · 380,000"));
    expect(picked()).toEqual(["0-0, Trump, Royal Relic"]);
    expect(about()).toBe("Royal Relic. This tile is finished.");
    expect(drawn(panel())).toEqual(["3 standard"]);
    expect(offer().buttons).toEqual(["Bought"]);
    await faded();
    expect(within(panel()).queryAllByRole("button")).toEqual([]);
    // The button is gone, and the focus that was on it is on the tile.
    expect(document.activeElement).toBe(tile("0-0"));
  });

  it("never sells two levels to a double click, however slow, nor to a key held down", async () => {
    await store();
    await click(tile("3-6"));
    const forge = button("Forge · 14,000");
    forge.focus();
    await click(forge);
    await click(button("Bought"), 2);
    await click(button("Bought"), 1);
    await faded();
    await click(button("Forge · 65,000"), 1);
    expect(purchases).toEqual(["vault.3-6.1"]);
    expect(button("Forge · 65,000").disabled).toBe(true);
    await rested();
    const next = button("Forge · 65,000");
    expect(next.disabled).toBe(false);
    // A browser presses a button again for every repeat of the key, unless that is refused.
    expect(fireEvent.keyDown(next, { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(next, { key: "Enter" })).toBe(true);
    await click(next);
    expect(purchases).toEqual(["vault.3-6.1", "vault.3-6.2"]);
  });

  it("shows which tiles a set is of, until its button is pressed again, and what the set gives", async () => {
    owned = [...engraved(["0-0", "1-1"], 1, 2, 3), ...engraved(["2-2"], 1, 2)];
    await store();
    const faint = () => tiles().filter((each) => each.dataset.faint !== undefined).length;
    expect(sets().map((set) => [set.textContent, set.title])).toEqual([
      ["Doubles in Gold 3/7", "“Lord of Doubles” title"],
      ["Trumps in Relic 2/8", "Sparkling trumps"],
      ["All in Relic 2/28", "Master Vault back and trophy"]
    ]);
    const [doubles, trumps, all] = sets() as [HTMLElement, HTMLElement, HTMLElement];
    await click(doubles);
    expect(tiles().filter((each) => each.dataset.faint === undefined).map((each) => each.dataset.tile)).toEqual(["0-0", "1-1", "2-2", "3-3", "4-4", "5-5", "6-6"]);
    await click(trumps);
    expect([faint(), doubles.getAttribute("aria-pressed"), trumps.getAttribute("aria-pressed")]).toEqual([20, "false", "true"]);
    await click(all);
    expect(faint()).toBe(0);
    await click(trumps);
    await click(trumps);
    expect([faint(), trumps.getAttribute("aria-pressed")]).toEqual([0, "false"]);
  });

  it("is one stop for the Tab key, and the arrow keys go along its rows and columns", async () => {
    await store();
    await click(tile("2-3"));
    const stops = () => tiles().filter((each) => each.tabIndex === 0).map((each) => each.dataset.tile);
    expect(stops()).toEqual(["2-3"]);
    act(() => tile("2-3").focus());
    const go = (key: string): string | undefined => {
      expect(fireEvent.keyDown(document.activeElement!, { key })).toBe(false);
      return (document.activeElement as HTMLElement).dataset.tile;
    };
    expect(["ArrowRight", "ArrowRight", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowRight", "ArrowLeft", "ArrowLeft"].map(go)).toEqual([
      "3-3", "3-3", "2-2", "1-1", "0-0", "0-0", "0-1", "0-2", "1-2", "0-2", "0-2"
    ]);
    expect(stops()).toEqual(["0-2"]);
    for (const key of ["Tab", "Enter", " "]) expect(fireEvent.keyDown(tile("0-2"), { key }), `${key} is the browser's`).toBe(true);
    // Going past a tile does not pick it.
    expect(picked()).toEqual(["2-3, Standard"]);
  });

  it("tells who is short of coins how many are missing, and says when it could not be forged", async () => {
    coins = 20_000;
    broken = "buy";
    await store();
    expect(offer()).toEqual({ lines: ["You need 8,000 more ", "Earn coins: daily tasks"], buttons: ["Forge · 28,000  (off)"] });
    await click(tile("3-6"));
    await click(button("Forge · 14,000"));
    expect(within(panel()).getByRole("alert").textContent).toBe("Something went wrong. Please try again.");
    expect(button("Forge · 14,000").disabled).toBe(false);
  });

  it("is empty for a guest, who is asked for an account", async () => {
    await store({ balance: null });
    expect(progress()).toBe("0 / 84");
    await click(button("Create a free account to buy"));
    expect(login).toHaveBeenCalledTimes(1);
  });

  it("is seen whole when everything is forged", async () => {
    owned = engraved(TILES, 1, 2, 3);
    await store();
    expect(progress()).toBe("84 / 84");
    expect(names(sets())).toEqual(["Doubles in Gold 7/7", "Trumps in Relic 8/8", "All in Relic 28/28"]);
    expect(picked()).toEqual(["0-0, Trump, Royal Relic"]);
    expect(new Set(drawn(pyramid()))).toEqual(new Set(["3 standard"]));
  });

  describe("a set that is complete", () => {
    const DOUBLES = ["0-0", "1-1", "2-2", "3-3", "4-4", "5-5", "6-6"];
    const TRUMPS = ["0-0", "0-1", "1-1", "1-2", "1-3", "1-4", "1-5", "1-6"];
    /** It stands in the panel, by the button the last tile was forged with. */
    const said = (): HTMLElement => panel().querySelector<HTMLElement>(".vaultNews")!;
    const news = (): (string | null)[] => [...said().querySelectorAll("p")].map((line) => line.textContent);
    const done = (): (string | undefined)[] => sets().filter((set) => set.dataset.done !== undefined).map((set) => set.querySelector("span")?.textContent ?? undefined);
    const sparks = (place: HTMLElement): number => place.querySelectorAll(".trumpSpark").length;
    const finish = async (key: string, price: string): Promise<void> => {
      await click(tile(key));
      await click(button(`Forge · ${price}`));
      await click(button(`Confirm · ${price}`));
    };

    it("says so with its last tile, not before, and leads to the title it gives, ready to wear", async () => {
      owned = [...engraved(DOUBLES.slice(0, 5), 1, 2), ...engraved(["5-5", "6-6"], 1)];
      await store();
      await finish("5-5", "120,000");
      expect([news(), done()]).toEqual([[], []]);
      expect(offer().buttons).toEqual(["Bought"]);
      await finish("6-6", "120,000");
      expect([news(), done()]).toEqual([["Set complete: “Lord of Doubles” title"], ["Doubles in Gold"]]);
      expect(sets()[0]!.querySelector("svg")).not.toBeNull();
      expect(said().getAttribute("role")).toBe("status");
      await click(within(said()).getByRole("button", { name: "Titles" }));
      expect(screen.getByRole("tab", { name: "Titles" }).getAttribute("aria-selected")).toBe("true");
      expect(document.activeElement).toBe(card("Lord of Doubles"));
      expect(offer()).toEqual({ lines: [], buttons: ["Equip"] });
      await click(button("Equip"));
      expect(worn).toEqual({ title: "reward.title.lord-of-doubles" });
      expect(cards().at(-1)).toBe("Lord of DoublesLord of DoublesEquipped");
      expect(purchases).toEqual(["vault.5-5.2", "vault.6-6.2"]);
    });

    it("keeps saying it until the player goes on", async () => {
      owned = [...engraved(DOUBLES.slice(0, 6), 1, 2), ...engraved(["6-6"], 1)];
      await store();
      await finish("6-6", "120,000");
      await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 1_700))));
      expect(news()).toHaveLength(1);
      await click(tile("0-1"));
      expect(news()).toEqual([]);
      expect(done()).toEqual(["Doubles in Gold"]);
    });

    it("lets the trumps sparkle with the last of the eight, among the tiles and in the panel, which shows it before", async () => {
      owned = [...engraved(TRUMPS.slice(1), 1, 2, 3), ...engraved(["0-0"], 1, 2)];
      await store();
      expect([sparks(pyramid()), sparks(panel())]).toEqual([0, 1]);
      await finish("0-0", "380,000");
      expect(news()).toEqual(["Set complete: Sparkling trumps"]);
      expect(within(said()).queryByRole("button")).toBeNull();
      expect([sparks(pyramid()), sparks(panel())]).toEqual([8, 1]);
    });

    it("with the last of the 28 gives the back and the trophy, beside the sparkle when that tile is a trump", async () => {
      owned = [...engraved(TILES, 1, 2), ...engraved(TILES.filter((key) => key !== "1-6"), 3)];
      const dialog = await store();
      expect(within(dialog).queryByText("Vault Master")).toBeNull();
      await finish("1-6", "380,000");
      expect(news()).toEqual(["Set complete: Sparkling trumps", "Set complete: Master Vault back and trophy"]);
      expect(within(dialog).getByText("Vault Master").querySelector("img")?.getAttribute("src")).toBe("/assets/shop/trophy/vault-master.webp");
      await click(within(said()).getByRole("button", { name: "Backs" }));
      await click(button("Equip"));
      expect(worn).toEqual({ back: "reward.back.master-vault" });
      expect(cards().at(-1)).toBe("Master VaultEquipped");
      expect(card("Master Vault").querySelector("img")?.getAttribute("src")).toBe("/assets/shop/back/master-vault.svg");
    });

    it("is not news when the store is opened again", async () => {
      owned = [...engraved(TILES, 1, 2, 3), "reward.title.lord-of-doubles", "reward.back.master-vault"];
      await store();
      expect([news(), done()]).toEqual([[], ["Doubles in Gold", "Trumps in Relic", "All in Relic"]]);
      await click(screen.getByRole("tab", { name: "Backs" }));
      expect(cards()).toHaveLength(15);
      expect(cards().at(-1)).toBe("Master VaultOwned");
    });

    it("says nothing of what the crystal of the player's team has opened meanwhile", () => {
      const before = [...engraved(DOUBLES.slice(0, 6), 1, 2), ...engraved(["6-6"], 1)];
      const now = [...before, "vault.6-6.2", "reward.title.lord-of-doubles", ...CRYSTAL_BONUSES.map(({ id }) => id)];
      render(<VaultNews locale="en" before={before} owned={now} onGo={vi.fn()} />);
      expect(names(screen.getAllByRole("button"))).toEqual(["Titles"]);
    });

    it("gives nothing to wear before that: the store does not even show it", async () => {
      await store({ initialTab: "identity" });
      await click(screen.getByRole("tab", { name: "Titles" }));
      expect(cards().filter((each) => each?.includes("Lord of Doubles"))).toEqual([]);
    });
  });

  it("calls the levels by the player's language", async () => {
    owned = engraved(["0-0"], 1, 2);
    await store({ locale: "lv" });
    expect(about()).toBe("Zelts → Karaliskā relikvija");
    expect(label(screen.getByRole("group", { name: "Seifs" }).querySelector("button"))).toBe("0-0, Trumpis, Zelts");
  });

  it("waits for the server with the places of the 28 tiles, and then nothing of what is owned lights up", async () => {
    owned = engraved(TILES, 1);
    render(<Store />);
    expect(pyramid().querySelectorAll(".vaultWaiting")).toHaveLength(28);
    expect(offer().buttons).toEqual(["Forge · 28,000  (off)"]);
    await settle();
    expect(progress()).toBe("28 / 84");
    expect(pyramid().querySelector(".vaultShine")).toBeNull();
  });

  it("on a phone shows the panel only for a tile picked, and puts it away back to the tile", async () => {
    phone = true;
    await store();
    expect(screen.queryByRole("complementary")).toBeNull();
    await click(tile("6-6"));
    expect(offer().buttons).toEqual(["Forge · 28,000 "]);
    await click(button("Close: 6-6 Ace"));
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(document.activeElement).toBe(tile("6-6"));
  });
});
