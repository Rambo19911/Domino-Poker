// @vitest-environment happy-dom
import { STORE_CATALOG, type LoadoutChoice, type PublicLoadout, type StoreItem } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreDialog } from "../../components/StoreDialog";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { EarnedTitleContext, LoadoutContext, NOTHING_WORN } from "../../lib/store/LoadoutContext";
import { themeArt } from "../../lib/store/shopArt";
import type { ShopTabId } from "../../lib/store/shopTabs";
import { usePlayerStore } from "../../lib/store/usePlayerStore";
import { setUniformTiles } from "../../lib/uniformTiles";
import type { AudioSettings } from "../../lib/useAudioSettings";

interface Setup {
  readonly items?: readonly StoreItem[];
  readonly balance?: number | null;
  readonly locale?: Locale;
  readonly initialTab?: ShopTabId;
}

const close = vi.fn();
const balanceChange = vi.fn();
const play = vi.fn();
const login = vi.fn();
const earn = vi.fn();
const audio = { play } as unknown as AudioSettings;
const getToken = (): string => "token-1";
const user = { id: "u1", username: "cup_p2", avatar: "avatar-03" };

/** The server's side of the account. */
let owned: string[];
let worn: LoadoutChoice;
/** What the others see of it. */
let look: PublicLoadout;
let coins: number;
let purchases: string[];
let broken: "nothing" | "loadout" | "put" | "buy";
let phone: boolean;

function Store({ items, balance = coins, locale = "en", initialTab }: Setup) {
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
        user={signedIn ? user : null}
        balance={now}
        isAuthed={signedIn}
        onClose={close}
        onRequireLogin={login}
        onEarnCoins={earn}
        {...(items === undefined ? {} : { items })}
        {...(initialTab === undefined ? {} : { initialTab })}
      />
    </LoadoutContext.Provider>
  );
}

/** The whole catalogue but the engravings: the vault is to have a screen of its own, not 84 cards. */
const EVERY_CARD = STORE_CATALOG.filter((each) => each.kind !== "vault_tier");

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

async function store(setup: Setup = {}): Promise<HTMLElement> {
  render(<Store {...setup} />);
  await settle();
  return screen.getByRole("dialog");
}

/** The store of the whole catalogue with one item of it picked. */
async function item(tab: string, section: string, name: string, setup: Setup = {}): Promise<HTMLElement> {
  await store({ items: EVERY_CARD, ...setup });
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
  lines: [...panel().querySelectorAll(".shopItemLine, .shopItemUnder")].map((line) => line.textContent),
  buttons: [...panel().querySelectorAll<HTMLButtonElement>(".shopItemButtons button")].map((each) => `${each.textContent}${each.disabled ? " (off)" : ""}`)
});

beforeEach(() => {
  owned = [];
  worn = {};
  look = {};
  coins = 200_000;
  purchases = [];
  broken = "nothing";
  phone = false;
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: phone && query.includes("max-width: 480px"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(String(url), "http://localhost").pathname;
      if (path === "/store/owned") return Response.json({ owned });
      if (path === "/store/buy") {
        const { itemId } = JSON.parse(String(init.body)) as { itemId: string };
        purchases.push(itemId);
        const price = STORE_CATALOG.find((each) => each.id === itemId)?.price ?? 0;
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
  it("shows the balance and opens on what tiles are made of, cheapest first, after the standard look", async () => {
    const dialog = await store({ balance: 5_000 });
    expect(within(dialog).getByLabelText("Gold balance: 5000")).toBeTruthy();
    expect(names(tabs("Store"))).toEqual(["Tiles", "Identity", "Table", "Advisor"]);
    expect(names(tabs("Tiles"))).toEqual(["Materials", "Backs"]);
    expect(cards()).toEqual(["DefaultEquippedYours", "Walnut50,000", "Obsidian150,000", "Jade300,000", "Marble600,000", "Crystal1,000,000", "Forged Gold1,500,000"]);
  });

  it("has the tile backs beside them, cheapest first, after the standard look", async () => {
    await store({ balance: 5_000 });
    await click(screen.getByRole("tab", { name: "Backs" }));
    expect(cards()).toHaveLength(13);
    expect(cards().slice(0, 3)).toEqual(["DefaultEquippedYours", "Emerald Geometry8,000", "Obsidian Hex20,000"]);
    expect(cards().at(-1)).toBe("Crimson Deco450,000");
  });

  it("has the frames on the tab of the player's identity, cheapest first, after the standard look", async () => {
    await store({ initialTab: "identity", balance: 5_000 });
    expect(names(tabs("Identity"))).toEqual(["Frames", "Titles", "Nameplates"]);
    expect(cards()).toHaveLength(14);
    expect(cards().slice(0, 3)).toEqual(["DefaultDefaultEquippedYours", "Brushed Steel15,000", "Bronze Laurels40,000"]);
    expect(cards().at(-1)).toBe("Domino Sovereign1,000,000");
    expect(card("Brushed Steel").querySelector("img")?.getAttribute("src")).toBe("/assets/shop/frame/brushed-steel.webp");
  });

  it("has the six themes on the table's tab, after the standard look", async () => {
    await store({ initialTab: "table", balance: 5_000 });
    expect(names(tabs("Table"))).toEqual(["Themes"]);
    expect(cards()).toEqual(["DefaultEquippedYours", ...["Twilight", "Rain Drops", "Pop Out", "Confetti", "Bubbles", "Luminous"].map((name) => `${name}200,000`)]);
  });

  it("has the five levels of the Sage on the advisor's tab", async () => {
    await store({ initialTab: "advisor", balance: 5_000 });
    expect(cards()).toEqual([
      "Apprentice400,000",
      "TacticianLocked900,000",
      "The SageLocked1,700,000",
      "Match AnalystSoon2,500,000",
      "Grandmaster LabSoon3,500,000"
    ]);
    expect(card("Apprentice").querySelector("img")?.getAttribute("src")).toBe("/assets/shop/sage/1.webp");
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
    expect(purchases).toEqual(["bot.sage.1"]);
    expect(play).toHaveBeenCalledWith("coinClaim");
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
      "After a game, see your three biggest mistakes.",
      "Your bids, your win rate week by week, and your results against every bot."
    ]);
    expect(offer()).toEqual({ lines: [], buttons: ["Coming soon (off)"] });
    expect(panel().querySelector(".shopPreviewArt")?.getAttribute("src")).toBe("/assets/shop/sage/5.webp");
    expect(panel().querySelector(".shopPreviewPlayer")).toBeNull();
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

describe("the store with every item of the catalogue", () => {
  it("opens on the first section of the first tab that has items, with its first item in the panel", async () => {
    await store({ items: EVERY_CARD });
    expect(names(tabs("Store"))).toEqual(["Tiles", "Identity", "Table", "Advisor"]);
    expect(names(tabs("Tiles"))).toEqual(["Materials", "Backs"]);
    expect(cards().slice(0, 2)).toEqual(["DefaultEquippedYours", "Walnut50,000"]);
    expect(cards()).toHaveLength(7);
    expect(within(panel()).getByRole("heading").textContent).toBe("Walnut");
  });

  it("opens on the tab asked for", async () => {
    await store({ items: EVERY_CARD, initialTab: "table" });
    expect(screen.getByRole("tab", { name: "Table" }).getAttribute("aria-selected")).toBe("true");
  });

  it("opens on the first tab when the one asked for is not there", async () => {
    await store({ initialTab: "club" });
    expect(screen.getByRole("tab", { name: "Tiles" }).getAttribute("aria-selected")).toBe("true");
  });

  it("shows the items of the section picked, and a tab's first section each time the tab is picked", async () => {
    await store({ items: EVERY_CARD });
    await click(screen.getByRole("tab", { name: "Backs" }));
    expect(cards()[1]).toBe("Emerald Geometry8,000");
    await click(screen.getByRole("tab", { name: "Table" }));
    expect(names(tabs("Table"))).toEqual(["Themes", "Emblems", "Slams", "Victories", "Sounds", "Stickers"]);
    await click(screen.getByRole("tab", { name: "Tiles" }));
    expect(screen.getByRole("tab", { name: "Materials" }).getAttribute("aria-selected")).toBe("true");
  });

  it("begins every section with the standard look, but not the stickers, which are not worn", async () => {
    await store({ items: EVERY_CARD });
    await click(screen.getByRole("tab", { name: "Identity" }));
    await click(screen.getByRole("tab", { name: "Titles" }));
    expect(cards()[0]).toContain("Earned title");
    await click(screen.getByRole("tab", { name: "Table" }));
    await click(screen.getByRole("tab", { name: "Stickers" }));
    expect(cards()).toHaveLength(4);
    expect(cards()[0]).toContain("Moods");
  });

  it("draws an item's picture where it has one", async () => {
    await store({ items: EVERY_CARD });
    await click(screen.getByRole("tab", { name: "Backs" }));
    expect(card("Emerald Geometry").querySelector("img")?.getAttribute("src")).toBe("/assets/shop/back/emerald-geometry.svg");
  });

  it("writes prices as the game's language does", async () => {
    await item("Identitāte", "Rāmji", "Casino Gold", { locale: "lv" });
    expect(card("Casino Gold").textContent).toContain("125\u00a0000");
  });

  it("gives the advisor no row of sections and no standard look", async () => {
    await store({ items: EVERY_CARD });
    await click(screen.getByRole("tab", { name: "Advisor" }));
    expect(screen.getAllByRole("tablist")).toHaveLength(1);
    expect(cards().some((each) => each?.includes("Default"))).toBe(false);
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

  it("shows a frame as the table will: around the player's own avatar, their name over it; without one the avatar alone", async () => {
    const shown = await item("Identity", "Frames", "Casino Gold");
    const frame = shown.querySelector(".frameImg")!;
    expect(frame.getAttribute("src")).toBe("/assets/shop/frame/gold-casino.webp");
    expect(frame.parentElement!.querySelector(".playerProfile img")!.getAttribute("src")).toContain("avatar-03");
    expect(frame.parentElement!.querySelector(".profileName")!.textContent).toBe("cup_p2");
    expect(shown.textContent).toContain("Worn around your avatar at every table and in every list.");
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
      expect(cards().slice(0, 3)).toEqual(["SēneEarned titleEquippedYours", "Club MemberClub Member10,000", "Night OwlNight Owl20,000"]);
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

  it("has words of its own for Lightning", async () => {
    expect((await item("Table", "Slams", "Lightning")).textContent).toContain("Once per game one of your tiles is charged.");
  });

  it("can be bought at once when it is cheap, and is then ready to wear", async () => {
    await item("Tiles", "Backs", "Obsidian Hex");
    expect(offer()).toEqual({ lines: ["Purchases can't be refunded."], buttons: ["Buy · 20,000 "] });
    await click(button("Buy · 20,000"));
    expect(purchases).toEqual(["back.obsidian-hex"]);
    expect(play).toHaveBeenCalledWith("coinClaim");
    expect(balanceChange).toHaveBeenCalledWith(180_000);
    expect(screen.getByRole("status").textContent).toBe("Purchased");
    expect(offer()).toEqual({ lines: [], buttons: ["Equip"] });
    expect(card("Obsidian Hex").textContent).toBe("Obsidian HexOwned");
    expect(worn).toEqual({});
  });

  it("is bought once by a double click, and not worn by its second half", async () => {
    await item("Tiles", "Backs", "Obsidian Hex");
    const buy = button("Buy · 20,000");
    act(() => {
      fireEvent.click(buy, { detail: 1 });
      fireEvent.click(buy, { detail: 2 });
    });
    await settle();
    await click(button("Equip"), 2);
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

  it("says so when it could not be bought", async () => {
    broken = "buy";
    await item("Tiles", "Backs", "Obsidian Hex");
    await click(button("Buy · 20,000"));
    expect(within(panel()).getByRole("alert").textContent).toBe("Something went wrong. Please try again.");
  });

  it("is locked behind another item, and leads to it wherever it is", async () => {
    const items = EVERY_CARD.map((each) => (each.id === "back.obsidian-hex" ? { ...each, requires: "frame.clockwork" } : each));
    await item("Tiles", "Backs", "Obsidian Hex", { items });
    expect(offer()).toEqual({ lines: ["Buy Clockwork first"], buttons: ["Locked (off)"] });
    await click(button("Clockwork"));
    expect(screen.getByRole("tab", { name: "Frames" }).getAttribute("aria-selected")).toBe("true");
    expect(within(panel()).getByRole("heading").textContent).toBe("Clockwork");
    expect(document.activeElement).toBe(card("Clockwork"));
  });

  it.each([
    ["en", "Tiles", "Backs", "Emerald Scales", "Returns in March"],
    ["en", "Tiles", "Backs", "Sapphire Frost", "Returns in December"]
  ] as const)("is out of season (%s, %s, %s, %s)", async (locale, tab, section, name, line) => {
    await item(tab, section, name, { locale });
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
  const files = (folder: string, type: string): string[] => ["lobby", "mp-room"].map((name) => `/assets/backgrounds/${folder}${name}.${type}?v=1`);

  it("is shown as the lobby and the table it makes, without the player", async () => {
    const shown = await item("Table", "Themes", "Rain Drops");
    expect(pictures(shown)).toEqual(files("themes/rain/poster/", "jpg"));
    expect(card("Rain Drops").querySelector("img")?.getAttribute("src")).toBe(files("themes/rain/poster/", "jpg")[0]);
    expect(shown.textContent).toContain("The background of the lobby and the table. Only you see it.");
    await click(card("Default"));
    expect(pictures(panel())).toEqual(files("", "svg"));
  });

  it("has the pictures the page itself is drawn with, and is as dark", () => {
    const tokens = readFileSync(join(process.cwd(), "styles/tokens.css"), "utf8");
    /** The dark layer over a screen, in the rule with this selector. */
    const scrim = (selector: string): number => Number(tokens.split(`\n${selector} {`)[1]?.split("}")[0]?.match(/--scrim: ([\d.]+);/u)?.[1]);
    for (const id of [undefined, ...STORE_CATALOG.filter(({ kind }) => kind === "theme").map((theme) => theme.id)]) {
      const { lobby, table } = themeArt(id);
      const theme = `[data-theme="${id?.replace("theme.", "")}"]`;
      expect(tokens, id).toContain(`url("${lobby.src}")`);
      expect(tokens, id).toContain(`url("${table.src}")`);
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
    await click(button("Equip"));
    expect(worn).toEqual({ theme: "theme.rain" });
  });
});

describe("before the server has answered", () => {
  it("shows eight empty cards and a button that is off", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    const dialog = await store({ items: EVERY_CARD });
    expect(dialog.querySelectorAll(".shopCardWaiting")).toHaveLength(8);
    expect(offer().buttons).toEqual(["Buy · 50,000  (off)"]);
  });

  it("says when it did not load, and tries again", async () => {
    broken = "loadout";
    await store({ items: EVERY_CARD });
    expect(screen.getByRole("alert").textContent).toContain("The store didn't load.");
    broken = "nothing";
    await click(screen.getByRole("button", { name: "Try again" }));
    expect(cards()).toHaveLength(7);
  });
});

describe("on a phone", () => {
  beforeEach(() => {
    phone = true;
  });

  it("shows the panel only while an item is picked, and picking it again puts it away", async () => {
    await store({ items: EVERY_CARD });
    expect(screen.queryByRole("complementary")).toBeNull();
    await click(card("Walnut"));
    expect(within(panel()).getByRole("heading").textContent).toBe("Walnut");
    await click(card("Walnut"));
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("puts the panel away with its button and with Escape, back to the card, and the store with the next Escape", async () => {
    await store({ items: EVERY_CARD });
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
