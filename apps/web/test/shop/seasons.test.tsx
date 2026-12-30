// @vitest-environment happy-dom
import { isSeasonOpen, ownedWithRewards, SEASON_SETS, seasonAt, seasonSet, STORE_CATALOG, type LoadoutChoice, type SeasonId } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreDialog } from "../../components/StoreDialog";
import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import { usePlayerStore, type UsePlayerStore } from "../../lib/store/usePlayerStore";
import { endsInDays, seasonTexts } from "../../lib/store/texts";
import { intlLocale } from "../../lib/text/translate";
import { DEFAULT_THEME, showTheme, THEME_STORAGE_KEY } from "../../lib/theme";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { PUBLIC_KEY } from "../publicKey";
import { purseOf } from "../purse";

// The goods of the seasons in the store's window. The server here sells by its own clock,
// which is not the one of the computer the store is open on.

const DAY = 86_400_000;
const WINTER = Date.UTC(2026, 11, 23, 12);
const SPRING = Date.UTC(2027, 2, 1);
const NAMES: Readonly<Record<SeasonId, readonly string[]>> = {
  winter: ["Sapphire Frost", "Sapphire Frost", "Winter Frost", "Crystal Palace"],
  spring: ["Emerald Scales", "Emerald Botanical", "Spring Blossom", "Emerald Sanctuary"],
  summer: ["Golden Sunburst", "Solar Eclipse", "Summer Sun", "Imperial Eclipse"],
  autumn: ["Amber Oak", "Amber Oak", "Amber Oak", "Amber Oak"]
};

const play = vi.fn();
const audio = { play } as unknown as AudioSettings;
const openArena = vi.fn();
const getToken = (): string => "token-1";
const user = { id: "u1", publicKey: PUBLIC_KEY, username: "cup_p2", avatar: "avatar-03" };

/** How far the server's clock is ahead of the computer's. */
let ahead: number;
/** A server from before the seasons names none. */
let namesSeason: boolean;
let owned: string[];
let worn: LoadoutChoice;
/** Every choice that was sent to be kept, and whether the server keeps it. */
let saves: LoadoutChoice[];
let keeps: boolean;
let purchases: unknown[];
/** What the player has by the server, which may be less than the page knows. */
let coins: number;
/** Whose look is ready to be sold: none, unless a test says so. */
let ready: readonly SeasonId[];
/** What the server says to the next purchase of a whole collection, in place of selling it. */
let refusal: { readonly status: number; readonly body: object } | undefined;
let phone: boolean;
/** The store that is on the screen. */
let shown: UsePlayerStore;
const serverNow = (): number => Date.now() + ahead;

function Store({ guest = false, locale = "en" }: { readonly guest?: boolean; readonly locale?: Locale }) {
  const [balance, setBalance] = useState(coins);
  const [applyBalance] = useState(() => purseOf(setBalance));
  const store = usePlayerStore({ status: guest ? "anonymous" : "authenticated", user: guest ? null : user, getToken, applyBalance });
  shown = store;
  return (
    <StoreDialog
      audio={audio}
      labels={getAppStrings(locale)}
      locale={locale}
      store={store}
      user={guest ? null : user}
      balance={guest ? null : balance}
      isAuthed={!guest}
      onClose={vi.fn()}
      onRequireLogin={vi.fn()}
      onEarnCoins={vi.fn()}
      onOpenArena={openArena}
    />
  );
}

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    // An answer of the server is read in real time.
    for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  });
async function open(setup: Parameters<typeof Store>[0] = {}): Promise<void> {
  render(<Store {...setup} />);
  await pass(1);
}
async function click(element: HTMLElement): Promise<void> {
  act(() => void fireEvent.click(element, { detail: 1 }));
  await pass(1);
}
const tab = (name: string) => screen.getByRole("tab", { name });
const names = () => [...document.querySelectorAll(".shopCardName")].map((name) => name.textContent);
const tags = () => [...document.querySelectorAll('.shopCardTag[data-tag="season"]')].map((tag) => tag.textContent);
const card = (name: string): HTMLElement => within(screen.getAllByRole("listitem").find((each) => each.querySelector(".shopCardName")?.textContent === name)!).getByRole("button");
const panel = () => screen.getByRole("complementary");
const offer = () => [...panel().querySelectorAll<HTMLButtonElement>(".shopItemLine, .shopItemButtons button")].map((each) => `${each.textContent?.trim()}${each.disabled ? " (off)" : ""}`);
const club = () => document.querySelector<HTMLElement>(".club")!;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: WINTER });
  ahead = 0;
  namesSeason = true;
  owned = [];
  worn = {};
  saves = [];
  keeps = true;
  purchases = [];
  coins = 1_000_000;
  ready = [];
  refusal = undefined;
  phone = false;
  openArena.mockReset();
  play.mockReset();
  vi.stubEnv("NEXT_PUBLIC_STILL", "on");
  Object.defineProperty(window, "__seasons", { configurable: true, get: () => ready });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: phone && query.includes("max-width: 480px"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(String(url), "http://localhost").pathname;
      const now = serverNow();
      if (path === "/store/owned") {
        const { id, endsAt } = seasonAt(now);
        return Response.json({ owned: ownedWithRewards(owned, undefined, ready), ...(namesSeason ? { season: id, seasonEndsAt: endsAt, serverNow: now } : {}) });
      }
      if (path === "/store/buy") {
        const { itemId } = JSON.parse(String(init.body)) as { itemId: string };
        const { season } = STORE_CATALOG.find(({ id }) => id === itemId)!;
        purchases.push(itemId);
        if (season !== undefined && !isSeasonOpen(season, now)) return Response.json({ error: "off_season", season }, { status: 409 });
        owned = [...owned, itemId];
        return Response.json({ owned: true, alreadyOwned: false, balance: 1 });
      }
      if (path === "/store/buy-set") {
        const { season, price } = JSON.parse(String(init.body)) as { season: SeasonId; price: number };
        purchases.push({ season, price });
        if (refusal !== undefined) return Response.json(refusal.body, { status: refusal.status });
        const { missing, price: due } = seasonSet(season, owned);
        if (missing.length === 0) return Response.json({ owned: true, alreadyOwned: true, balance: coins });
        if (!isSeasonOpen(season, now)) return Response.json({ error: "off_season", season }, { status: 409 });
        if (price !== due) return Response.json({ error: "changed" }, { status: 409 });
        if (coins < due) return Response.json({ error: "insufficient_coins", balance: coins }, { status: 402 });
        coins -= due;
        owned = [...owned, ...missing.map(({ item }) => item.id)];
        return Response.json({ owned: true, alreadyOwned: false, balance: coins });
      }
      if (init.method === "PUT") {
        saves.push((JSON.parse(String(init.body)) as { loadout: LoadoutChoice }).loadout);
        if (!keeps) return Response.json({ error: "internal_error" }, { status: 500 });
        worn = saves.at(-1)!;
      }
      return Response.json({ loadout: worn, public: {}, saved: true });
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  delete window.__seasons;
  vi.useRealTimers();
});

describe("the club", () => {
  it.each<[SeasonId, number, string]>([
    ["winter", Date.UTC(2026, 11, 23), "Winter collectionEnds in 68 days. Returns every December."],
    ["spring", Date.UTC(2027, 4, 30), "Spring collectionEnds in 2 days. Returns every March."],
    ["summer", Date.UTC(2027, 7, 31), "Summer collectionEnds in 1 day. Returns every June."],
    ["autumn", Date.UTC(2027, 8, 1), "Autumn collectionEnds in 91 days. Returns every September."]
  ])("has the collection of the season it is: %s", async (season, now, words) => {
    vi.setSystemTime(now);
    await open();
    await click(tab("Club"));
    expect(club().dataset.season).toBe(season);
    expect(club().querySelector("header")?.textContent).toBe(words);
    expect(club().querySelector<HTMLElement>(".seasonDrift")?.dataset.season).toBe(season);
    expect(club().querySelectorAll(".seasonDrift .driftPiece")).toHaveLength(22);
    expect(names()).toEqual(NAMES[season]);
    expect(within(panel()).getByRole("heading").textContent).toBe(NAMES[season][0]);
  });

  it("counts the hours of the last day", async () => {
    vi.setSystemTime(SPRING - 5 * 3_600_000);
    await open();
    await click(tab("Club"));
    expect(club().querySelector("header")?.textContent).toContain("Ends in 05:00:00.");
  });

  it("sells its items as any tab does, and leads to the bosses", async () => {
    await open();
    await click(tab("Club"));
    await click(card("Winter Frost"));
    await click(within(panel()).getByRole("button", { name: "Buy · 250,000" }));
    await click(within(panel()).getByRole("button", { name: "Confirm · 250,000" }));
    expect(purchases).toEqual(["emblem.snowflake"]);
    expect(offer()).toEqual(["Bought"]);
    act(() => void vi.advanceTimersByTime(1_600));
    await click(within(panel()).getByRole("button", { name: "Equip" }));
    expect(worn).toEqual({ medallion: "emblem.snowflake" });
    await click(within(club()).getByRole("button", { name: /^Boss Arena/u }));
    expect(openArena).toHaveBeenCalledTimes(1);
  });

  it("opens on a phone with nothing picked", async () => {
    phone = true;
    await open();
    await click(tab("Club"));
    expect(screen.queryByRole("complementary")).toBeNull();
    await click(card("Crystal Palace"));
    expect(within(panel()).getByRole("heading").textContent).toBe("Crystal Palace");
  });

  it("goes by the server's clock, whatever the computer's says", async () => {
    vi.setSystemTime(Date.UTC(2031, 6, 4));
    ahead = WINTER - Date.now();
    await open();
    await click(tab("Club"));
    expect(club().querySelector("header")?.textContent).toBe("Winter collectionEnds in 67 days. Returns every December.");
  });

  it("goes by the computer's clock for a guest, who is asked for an account", async () => {
    await open({ guest: true });
    await click(tab("Club"));
    expect(names()).toEqual(NAMES.winter);
    expect(offer()).toEqual(["Create a free account to buy"]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("is not there, nor anything of a season, where the server names none", async () => {
    namesSeason = false;
    await open();
    expect(screen.queryByRole("tab", { name: "Club" })).toBeNull();
    await click(tab("Backs"));
    expect(names()).not.toContain("Sapphire Frost");
  });
});

describe("an item of a season among those of its kind", () => {
  it("is there in its season, and says which that is", async () => {
    await open();
    await click(tab("Backs"));
    expect(names().slice(-3)).toEqual(["Crimson Deco", "Sapphire Frost", "Frozen Crest"]);
    expect(tags()).toEqual(["Winter"]);
    await click(card("Sapphire Frost"));
    expect(offer()).toEqual(["Buy · 250,000"]);
  });

  it("is there for its owner all year, to be put on", async () => {
    owned = ["back.golden-sunburst"];
    await open();
    await click(tab("Backs"));
    expect(names().slice(-3)).toEqual(["Sapphire Frost", "Golden Sunburst", "Frozen Crest"]);
    expect(tags()).toEqual(["Winter", "Summer"]);
    await click(card("Golden Sunburst"));
    await click(within(panel()).getByRole("button", { name: "Equip" }));
    expect(worn).toEqual({ back: "back.golden-sunburst" });
  });
});

describe("a season that ends while the store is open", () => {
  it("gives way to the next one by itself, though it is months away", async () => {
    await open();
    await click(tab("Backs"));
    await pass(SPRING - WINTER - 1_000);
    expect(names().at(-2)).toBe("Sapphire Frost");
    await pass(2_000);
    expect(names().at(-2)).toBe("Emerald Scales");
    await click(tab("Club"));
    expect(club().dataset.season).toBe("spring");
    expect(names()).toEqual(NAMES.spring);
    expect(offer()).toEqual(["Buy · 250,000"]);
  });

  it("leaves the item looked at in the panel, and says when it returns", async () => {
    vi.setSystemTime(SPRING - DAY / 24);
    await open();
    await click(tab("Backs"));
    await click(card("Sapphire Frost"));
    await pass(DAY / 24);
    expect(offer()).toEqual(["Returns in December", "Out of season (off)"]);
    await click(card("Obsidian Hex"));
    expect(names().slice(-3)).toEqual(["Crimson Deco", "Emerald Scales", "Frozen Crest"]);
  });

  it("refuses a purchase that came too late, takes no coins and says when the item returns", async () => {
    vi.setSystemTime(SPRING - DAY / 24);
    await open();
    await click(tab("Club"));
    const buy = within(panel()).getByRole("button", { name: "Buy · 250,000" });
    await click(buy);
    ahead = DAY; // the server's clock was put right meanwhile
    await click(within(panel()).getByRole("button", { name: "Confirm · 250,000" }));
    expect(purchases).toEqual(["back.sapphire-frost"]);
    expect(within(panel()).getByRole("heading").textContent).toBe("Sapphire Frost");
    expect(offer()).toEqual(["Returns in December", "Out of season (off)"]);
    expect(within(panel()).queryByRole("alert")).toBeNull();
    expect(names()).toEqual(NAMES.spring);
  });
});

describe("a season's whole collection", () => {
  const [BACK, FRAME, EMBLEM, BANNER] = SEASON_SETS.winter as [string, string, string, string]; // 250,000 + 300,000 + 250,000 + 150,000
  const ALL = SEASON_SETS.winter;
  const JULY = Date.UTC(2027, 6, 1);
  const GIVES = "Own the whole collection and Winter is yours: snow, colors and ice on every screen, window and table. All year.";
  const YOURS = "Winter is yours all year: snow, colors and ice on every screen, window and table.";
  beforeEach(() => {
    ready = ["winter"];
  });

  /** All that the panel of a collection says, and the four goods in it. */
  const setPanel = () => ({
    title: within(panel()).getByRole("heading").textContent,
    beside: panel().querySelector(".setBeside")?.textContent,
    about: panel().querySelector(".shopItemAbout")?.textContent,
    goods: within(panel()).queryAllByRole("listitem").map((good) => `${within(good).getByRole("img").getAttribute("alt")}${good.textContent === "" ? "" : ` (${good.textContent})`}`)
  });
  /** What a screen reader says of it. */
  const said = (element: Element): string => {
    const copy = element.cloneNode(true) as Element;
    for (const silent of copy.querySelectorAll('[aria-hidden="true"]')) silent.remove();
    return copy.textContent!.replace(/\s+/gu, " ").trim();
  };
  /** The buttons as a screen reader hears them, and the lines round them. */
  const heard = () => ({
    lines: [...panel().querySelectorAll(".shopItemLine, .shopItemUnder")].map(said).filter((line) => line !== ""),
    buttons: within(panel().querySelector<HTMLElement>(".shopItemButtons")!).getAllByRole<HTMLButtonElement>("button").map((each) => `${said(each)}${each.disabled ? " (off)" : ""}`)
  });
  /** The line under the days left, and the one in the panel of a single one of the goods. */
  const clubLine = () => club().querySelector<HTMLButtonElement>(".setLink");
  const itemLine = () => panel().querySelector<HTMLButtonElement>(".setLink");
  const press = (name: string) => click(within(panel()).getByRole("button", { name }));
  const cardsNamed = (name: string) => names().filter((each) => each === name).length;
  /** What a card says under its picture and on it. */
  const cardSays = (name: string) => [...card(name).querySelectorAll(".shopCardTag, .shopCardPrice")].map((part) => part.textContent).filter((part) => part !== "");
  const balance = () => screen.getByLabelText(/^Gold balance/u).getAttribute("aria-label");
  async function openClub(setup: Parameters<typeof Store>[0] = {}): Promise<void> {
    await open(setup);
    await click(tab("Club"));
  }
  async function openThemes(setup: Parameters<typeof Store>[0] = {}): Promise<void> {
    await open(setup);
    await click(tab("Table"));
  }

  it.each<[string, readonly string[], string, readonly string[], string]>([
    ["none of the goods", [], "10% off for all at once", ["Sapphire Frost", "Sapphire Frost", "Winter Frost", "Crystal Palace"], "Buy all · 855,000 (instead of 950,000)"],
    ["one", [FRAME], "1 of 4", ["Sapphire Frost", "Sapphire Frost (Owned)", "Winter Frost", "Crystal Palace"], "Buy the other 3 · 650,000"],
    ["two", [FRAME, BACK], "2 of 4", ["Sapphire Frost (Owned)", "Sapphire Frost (Owned)", "Winter Frost", "Crystal Palace"], "Buy the other 2 · 400,000"],
    ["three", [FRAME, BACK, EMBLEM], "3 of 4", ["Sapphire Frost (Owned)", "Sapphire Frost (Owned)", "Winter Frost (Owned)", "Crystal Palace"], "Buy the last one · 150,000"]
  ])("is what the club shows first to who has %s", async (_who, has, beside, goods, buy) => {
    owned = [...has];
    await openClub();
    expect(setPanel()).toEqual({ title: "Winter", beside, about: GIVES, goods });
    expect(heard()).toEqual({ lines: ["Purchases can't be refunded."], buttons: ["Try on", buy] });
    // The old price is there to be seen for who has none of it, and for nobody else.
    expect([...panel().querySelectorAll("s")].map((old) => old.textContent)).toEqual(has.length === 0 ? ["950,000"] : []);
    expect([...panel().querySelectorAll<HTMLImageElement>(".shopPreview img")].map((picture) => picture.getAttribute("src"))).toEqual(["/assets/seasons/winter/look-cup.avif?v=1", "/assets/seasons/winter/look-table.avif?v=1"]);
    expect([...document.querySelectorAll('.club [aria-pressed="true"]')]).toEqual([clubLine()]);
  });

  it("leaves the first place in the club to a single one of the goods once all are owned", async () => {
    owned = [...ALL];
    await openClub();
    expect(within(panel()).getByRole("heading").textContent).toBe("Sapphire Frost");
  });

  it("is in the club that of the season it is, whatever else was begun", async () => {
    vi.setSystemTime(SPRING);
    ready = ["winter", "spring"];
    owned = [FRAME];
    await openClub();
    expect(setPanel()).toMatchObject({ title: "Spring", beside: "10% off for all at once" });
    await click(tab("Table"));
    expect(names().slice(-2)).toEqual(["Winter", "Spring"]);
  });

  it("gives the panel to one of its goods as it is picked", async () => {
    await openClub();
    await click(card("Crystal Palace"));
    expect(within(panel()).getByRole("heading").textContent).toBe("Crystal Palace");
    expect(heard().buttons).toEqual(["Buy · 150,000"]);
  });

  it("asks a guest for an account", async () => {
    await openClub({ guest: true });
    expect(setPanel()).toMatchObject({ title: "Winter", beside: "10% off for all at once" });
    expect(heard()).toEqual({ lines: [], buttons: ["Try on", "Create a free account to buy"] });
  });

  it("says how many coins are missing", async () => {
    coins = 800_000;
    await openClub();
    expect(heard()).toEqual({ lines: ["You need 55,000 more", "Earn coins: daily tasks"], buttons: ["Try on", "Buy all · 855,000 (instead of 950,000) (off)"] });
  });

  it("speaks the player's language", async () => {
    await open({ locale: "lv" });
    await click(tab("Klubs"));
    expect(setPanel()).toMatchObject({ title: "Ziema", beside: "10% atlaide, ja visu uzreiz" });
    expect(panel().getAttribute("aria-label")).toBe("Ziema");
    await click(tab("Galds"));
    expect(names().at(-1)).toBe("Ziema");
  });

  it("is not picked first on a phone", async () => {
    phone = true;
    await openClub();
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("is not there until it is known what is owned", async () => {
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
    await openThemes();
    expect(cardsNamed("Winter")).toBe(0);
    await click(tab("Club"));
    expect(screen.queryByRole("complementary")).toBeNull();
    vi.mocked(fetch).mockImplementation(answer);
  });

  describe("the way to it", () => {
    it.each<[string, readonly string[], string]>([
      ["none of it", [], "The whole collection = the Winter look −10%"],
      ["one of it", [FRAME], "1 of 4 to the Winter look"],
      ["a part of it", [FRAME, BACK], "2 of 4 to the Winter look"],
      ["all of it", ALL, "Winter is yours"]
    ])("is a line in the club, for who has %s", async (_who, has, words) => {
      owned = [...has];
      await openClub();
      expect(clubLine()?.textContent).toBe(words);
      await click(card("Winter Frost"));
      expect(clubLine()?.getAttribute("aria-pressed")).toBe("false");
      await click(clubLine()!);
      expect(setPanel().title).toBe("Winter");
      expect(clubLine()?.getAttribute("aria-pressed")).toBe("true");
    });

    it.each<[string, readonly string[], string]>([
      ["none of it: the discount ends with the first of them", [], "The whole collection: the Winter look −10%"],
      ["a part of it", [FRAME], "The whole collection: the Winter look"]
    ])("is a line with each single one of the goods, for who has %s", async (_who, has, words) => {
      owned = [...has];
      await openClub();
      for (const good of ["Winter Frost", "Crystal Palace"]) {
        await click(card(good));
        expect(itemLine()?.textContent).toBe(words);
      }
      itemLine()!.focus();
      await click(itemLine()!);
      expect(setPanel().title).toBe("Winter");
      expect(tab("Club").getAttribute("aria-selected")).toBe("true");
      expect(document.activeElement).toBe(clubLine());
    });

    it("leads from one of the goods among its kind to the card among the themes", async () => {
      vi.setSystemTime(JULY);
      owned = [FRAME];
      await open();
      await click(tab("Identity"));
      await click(card("Sapphire Frost"));
      await click(itemLine()!);
      expect(tab("Themes").getAttribute("aria-selected")).toBe("true");
      expect(setPanel()).toMatchObject({ title: "Winter", beside: "1 of 4" });
      expect(document.activeElement).toBe(card("Winter"));
    });

    it("steps back while the player is asked about a single one", async () => {
      await openClub();
      await click(card("Winter Frost"));
      await press("Buy · 250,000");
      expect(itemLine()).toBeNull();
      await press("Cancel");
      expect(itemLine()).not.toBeNull();
    });

    it("is not there with what belongs to no collection, nor with one that is whole", async () => {
      await open();
      await click(tab("Backs"));
      await click(card("Obsidian Hex"));
      expect(itemLine()).toBeNull();
      cleanup();
      owned = [...ALL];
      await openClub();
      await click(card("Winter Frost"));
      expect(itemLine()).toBeNull();
    });

    it("is not there while the look is not ready", async () => {
      ready = [];
      await openClub();
      expect(clubLine()).toBeNull();
      expect(itemLine()).toBeNull();
    });

    it("opens the strip on a phone, and has the focus again when that is put away", async () => {
      phone = true;
      await openClub();
      clubLine()!.focus();
      await click(clubLine()!);
      expect(setPanel().title).toBe("Winter");
      await press("Close: Winter");
      expect(screen.queryByRole("complementary")).toBeNull();
      expect(document.activeElement).toBe(clubLine());
      await click(clubLine()!);
      await click(clubLine()!);
      expect(screen.queryByRole("complementary")).toBeNull();
    });
  });

  describe("tried on", () => {
    const drawn = () => document.documentElement.dataset.theme;
    beforeEach(() => {
      showTheme("bubbles");
    });
    afterEach(() => {
      showTheme(DEFAULT_THEME);
    });

    /** Nothing is sold, sent or written down: what the page begins with the next time is what is worn. */
    function expectNothingKept(): void {
      expect([purchases, saves]).toEqual([[], []]);
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("bubbles");
    }

    it("is what the page is drawn in, until the button is pressed again", async () => {
      await openClub();
      expect(drawn()).toBe("bubbles");
      await press("Try on");
      expect(drawn()).toBe("winter");
      expect(heard().buttons[0]).toBe("Take off");
      expectNothingKept();
      await press("Take off");
      expect(drawn()).toBe("bubbles");
      expect(heard().buttons[0]).toBe("Try on");
      expectNothingKept();
    });

    it("stays on after a double click", async () => {
      await openClub();
      fireEvent.click(within(panel()).getByRole("button", { name: "Try on" }), { detail: 1 });
      fireEvent.click(within(panel()).getByRole("button", { name: "Take off" }), { detail: 2 });
      expect(drawn()).toBe("winter");
    });

    it.each<[string, () => Promise<void> | void]>([
      ["another thing is picked", () => click(card("Crystal Palace"))],
      ["another tab is", () => click(tab("Table"))],
      ["the Store is closed", () => cleanup()]
    ])("ends when %s", async (_when, end) => {
      await openClub();
      await press("Try on");
      await end();
      expect(drawn()).toBe("bubbles");
      expectNothingKept();
    });

    it("is not for the owner alone: a guest can, and who has too few coins, and off season", async () => {
      vi.setSystemTime(JULY);
      owned = [FRAME];
      await openThemes();
      await click(card("Winter"));
      await press("Try on");
      expect(drawn()).toBe("winter");
      cleanup();
      vi.setSystemTime(WINTER);
      await openClub({ guest: true });
      await press("Try on");
      expect(drawn()).toBe("winter");
    });

    it("steps back while the player is asked, and stays on for a no", async () => {
      await openClub();
      await press("Try on");
      await press("Buy all · 855,000 (instead of 950,000)");
      expect(heard().buttons).toEqual(["Confirm · 855,000", "Cancel"]);
      await press("Cancel");
      expect(heard().buttons).toEqual(["Take off", "Buy all · 855,000 (instead of 950,000)"]);
      expect(document.activeElement?.textContent).toContain("Buy all");
      expect(drawn()).toBe("winter");
    });

    it("ends with the purchase: the look is the player's, and is put on by the player alone", async () => {
      await openClub();
      await press("Try on");
      await press("Buy all · 855,000 (instead of 950,000)");
      await press("Confirm · 855,000");
      expect(heard().buttons).toEqual(["Bought"]);
      expect(drawn()).toBe("bubbles");
      expect([saves, localStorage.getItem(THEME_STORAGE_KEY)]).toEqual([[], "bubbles"]);
    });
  });

  describe("put on as a whole", () => {
    const WHOLE = { theme: "reward.theme.winter", back: BACK, frame: FRAME, medallion: EMBLEM, banner: BANNER };
    async function openWhole(): Promise<void> {
      owned = [...ALL];
      await openThemes();
      await click(card("Winter"));
    }

    it("stores all five at once, and leaves the rest as it was", async () => {
      worn = { title: "title.night-owl", banner: "banner.aurora" };
      await openWhole();
      expect(heard().buttons).toEqual(["Equip", "Put on the whole collection"]);
      await press("Put on the whole collection");
      expect(saves).toEqual([{ ...WHOLE, title: "title.night-owl" }]);
      expect(heard().buttons).toEqual(["Equipped (off)"]);
      expect(cardSays("Winter")).toEqual(["Winter", "Equipped"]);
    });

    it("is offered to who wears the look and not all of the goods", async () => {
      worn = { ...WHOLE, banner: "banner.aurora" };
      await openWhole();
      expect(heard().buttons).toEqual(["Equipped (off)", "Put on the whole collection"]);
      await press("Put on the whole collection");
      expect(saves).toEqual([WHOLE]);
    });

    it("is not what a second press of Equip would do", async () => {
      await openWhole();
      within(panel()).getByRole("button", { name: "Equip" }).focus();
      await press("Equip");
      expect(heard().buttons).toEqual(["Equipped (off)", "Put on the whole collection"]);
      expect(document.activeElement?.className).toBe("shopItemButtons");
    });

    it("says so when it was not kept, until it is", async () => {
      keeps = false;
      await openWhole();
      await press("Put on the whole collection");
      expect(within(panel()).getByRole("alert").textContent).toBe("That didn't save. Try again.");
      expect(heard().buttons).toEqual(["Equip", "Put on the whole collection"]);
      keeps = true;
      await press("Put on the whole collection");
      expect(within(panel()).queryByRole("alert")).toBeNull();
      expect(heard().buttons).toEqual(["Equipped (off)"]);
    });
  });

  describe("among the themes", () => {
    it("is one more card, with its price", async () => {
      await openThemes();
      expect(names()).toEqual(["Default", "Twilight", "Rain Drops", "Pop Out", "Confetti", "Bubbles", "Luminous", "Crystal Cave", "Winter"]);
      expect(cardSays("Winter")).toEqual(["Winter", "855,000"]);
      expect(within(panel()).getByRole("heading").textContent).toBe("Twilight");
      await click(card("Winter"));
      expect(setPanel()).toMatchObject({ title: "Winter", beside: "10% off for all at once" });
      expect(heard().buttons).toEqual(["Try on", "Buy all · 855,000 (instead of 950,000)"]);
    });

    it("says how much of it the player has, in place of the season", async () => {
      owned = [FRAME];
      await openThemes();
      expect(cardSays("Winter")).toEqual(["1 of 4", "650,000"]);
      expect(tags()).toEqual([]);
    });

    it("is not there off season for who has nothing of it", async () => {
      vi.setSystemTime(JULY);
      await openThemes();
      expect(cardsNamed("Winter")).toBe(0);
    });

    it("stays all year for who has a part of it, and the part can be put on", async () => {
      vi.setSystemTime(JULY);
      owned = [FRAME];
      await openThemes();
      expect(cardSays("Winter")[0]).toBe("1 of 4");
      await click(card("Winter"));
      expect(setPanel()).toMatchObject({ beside: "1 of 4", about: GIVES });
      expect(heard()).toEqual({ lines: ["Returns in December"], buttons: ["Try on", "Out of season (off)"] });
      await click(tab("Identity"));
      await click(card("Sapphire Frost"));
      await press("Equip");
      expect(worn).toEqual({ frame: FRAME });
    });

    it("is the player's own theme once all of it is owned, all year", async () => {
      vi.setSystemTime(JULY);
      owned = [...ALL];
      await openThemes();
      expect(cardsNamed("Winter")).toBe(1);
      expect(cardSays("Winter")).toEqual(["Winter", "Owned"]);
      await click(card("Winter"));
      expect(setPanel()).toEqual({ title: "Winter", beside: "4 of 4", about: YOURS, goods: ["Sapphire Frost (Owned)", "Sapphire Frost (Owned)", "Winter Frost (Owned)", "Crystal Palace (Owned)"] });
      await press("Equip");
      expect(worn).toEqual({ theme: "reward.theme.winter" });
      expect(heard().buttons).toEqual(["Equipped (off)", "Put on the whole collection"]);
      expect(cardSays("Winter")).toEqual(["Winter", "Equipped"]);
    });

    it("is not there for who has all the goods while the look is not ready, nor a button to it", async () => {
      ready = [];
      owned = [...ALL];
      await openThemes();
      expect(names()).toEqual(["Default", "Twilight", "Rain Drops", "Pop Out", "Confetti", "Bubbles", "Luminous", "Crystal Cave"]);
      await click(tab("Tiles"));
      expect(within(panel()).queryByRole("button", { name: "Themes" })).toBeNull();
      await click(tab("Club"));
      expect(within(panel()).getByRole("heading").textContent).toBe("Sapphire Frost");
    });
  });

  describe("bought", () => {
    it.each<[number, readonly string[], string, number, string]>([
      [4, [], "Buy all · 855,000 (instead of 950,000)", 855_000, "855,000"],
      [3, [FRAME], "Buy the other 3 · 650,000", 650_000, "650,000"],
      [2, [FRAME, BACK], "Buy the other 2 · 400,000", 400_000, "400,000"],
      [1, [FRAME, BACK, EMBLEM], "Buy the last one · 150,000", 150_000, "150,000"]
    ])("with %i goods missing: the price on the button is the one asked for, sent and taken", async (_missing, has, buy, price, written) => {
      owned = [...has];
      await openClub();
      await press(buy);
      expect(purchases).toEqual([]);
      expect(heard()).toEqual({ lines: [`Spend ${written}? Purchases can't be refunded.`], buttons: [`Confirm · ${written}`, "Cancel"] });
      await press(`Confirm · ${written}`);
      expect(purchases).toEqual([{ season: "winter", price }]);
      expect(coins).toBe(1_000_000 - price);
      expect(balance()).toBe(`Gold balance: ${1_000_000 - price}`);
      expect([...owned].sort()).toEqual([...ALL].sort());
    });

    it("takes nothing when the question is answered with no", async () => {
      await openClub();
      await press("Buy all · 855,000 (instead of 950,000)");
      await press("Cancel");
      expect(heard().buttons).toEqual(["Try on", "Buy all · 855,000 (instead of 950,000)"]);
      expect(purchases).toEqual([]);
    });

    it("stays in the panel, though it was never picked, says so, and can then be put on", async () => {
      await openClub();
      await press("Buy all · 855,000 (instead of 950,000)");
      const confirm = within(panel()).getByRole("button", { name: "Confirm · 855,000" });
      confirm.focus();
      await click(confirm);
      expect(heard().buttons).toEqual(["Bought"]);
      expect(within(panel()).getByRole("status").textContent).toBe("Bought");
      expect(play).toHaveBeenCalledWith("coinClaim");
      expect(setPanel()).toMatchObject({ title: "Winter", beside: "4 of 4", about: YOURS });
      await pass(1_600);
      expect(heard()).toEqual({ lines: [], buttons: ["Equip", "Put on the whole collection"] });
      expect(document.activeElement?.textContent).toBe("Equip");
      await press("Equip");
      expect(worn).toEqual({ theme: "reward.theme.winter" });
      await click(tab("Table"));
      expect(cardsNamed("Winter")).toBe(1);
    });

    it("is paid once, however often the button is pressed", async () => {
      await openClub();
      await press("Buy all · 855,000 (instead of 950,000)");
      const confirm = within(panel()).getByRole("button", { name: "Confirm · 855,000" });
      act(() => {
        fireEvent.click(confirm, { detail: 1 });
        fireEvent.click(confirm, { detail: 1 });
      });
      expect(heard().buttons).toEqual(["Try on (off)", "Buying… (off)"]);
      await pass(1);
      expect(purchases).toHaveLength(1);
      expect(coins).toBe(145_000);
    });

    it("waits while one of its goods is being paid for", async () => {
      await openClub();
      await click(card("Winter Frost"));
      await press("Buy · 250,000");
      act(() => void fireEvent.click(within(panel()).getByRole("button", { name: "Confirm · 250,000" }), { detail: 1 }));
      act(() => void fireEvent.click(clubLine()!, { detail: 1 }));
      act(() => void vi.advanceTimersByTime(700)); // longer than a button that has just come takes to answer
      expect(heard().buttons).toEqual(["Try on", "Buy all · 855,000 (instead of 950,000) (off)"]);
    });

    it("says that the price has changed, takes nothing, and asks again for the new one", async () => {
      await openClub();
      await press("Buy all · 855,000 (instead of 950,000)");
      owned = [FRAME]; // bought in another window meanwhile
      await press("Confirm · 855,000");
      expect(within(panel()).getByRole("alert").textContent).toBe("The price has changed. No coins were taken.");
      expect(setPanel()).toMatchObject({ title: "Winter", beside: "1 of 4" });
      expect(heard().buttons).toEqual(["Try on", "Buy the other 3 · 650,000 (off)"]);
      expect([coins, balance()]).toEqual([1_000_000, "Gold balance: 1000000"]);
      expect(play).not.toHaveBeenCalledWith("coinClaim");
      await pass(600);
      await press("Buy the other 3 · 650,000");
      await press("Confirm · 650,000");
      expect(purchases).toEqual([{ season: "winter", price: 855_000 }, { season: "winter", price: 650_000 }]);
      expect(coins).toBe(350_000);
      expect(within(panel()).queryByRole("alert")).toBeNull();
    });

    it("does not let a yes to one price stand for another", async () => {
      await openClub();
      await press("Buy all · 855,000 (instead of 950,000)");
      owned = [FRAME];
      await act(() => shown.load());
      expect(heard().buttons).toEqual(["Try on", "Buy the other 3 · 650,000 (off)"]);
      await pass(600);
      expect(heard().buttons).toEqual(["Try on", "Buy the other 3 · 650,000"]);
      expect(purchases).toEqual([]);
    });

    it("says how many coins are missing when the server knows of fewer", async () => {
      await openClub();
      await press("Buy all · 855,000 (instead of 950,000)");
      coins = 5_000;
      await press("Confirm · 855,000");
      expect(heard()).toEqual({ lines: ["You need 850,000 more", "Earn coins: daily tasks"], buttons: ["Try on", "Buy all · 855,000 (instead of 950,000) (off)"] });
      expect(coins).toBe(5_000);
    });

    it("says when it returns, if the season ended meanwhile", async () => {
      vi.setSystemTime(SPRING - DAY / 24);
      await openClub();
      await press("Buy all · 855,000 (instead of 950,000)");
      ahead = DAY;
      await press("Confirm · 855,000");
      expect(club().dataset.season).toBe("spring");
      expect(setPanel()).toMatchObject({ title: "Winter" });
      expect(heard()).toEqual({ lines: ["Returns in December"], buttons: ["Try on", "Out of season (off)"] });
      expect(within(panel()).queryByRole("alert")).toBeNull();
      expect(coins).toBe(1_000_000);
    });

    it("says that it did not work, and can be tried again", async () => {
      await openClub();
      await press("Buy all · 855,000 (instead of 950,000)");
      refusal = { status: 500, body: { error: "internal_error" } };
      await press("Confirm · 855,000");
      expect(within(panel()).getByRole("alert").textContent).toBe(getAppStrings("en").authErrorGeneric);
      expect(heard().buttons).toEqual(["Try on", "Buy all · 855,000 (instead of 950,000)"]);
      refusal = undefined;
      await press("Buy all · 855,000 (instead of 950,000)");
      await press("Confirm · 855,000");
      expect(coins).toBe(145_000);
    });

    it("is simply the player's when all of it was theirs already", async () => {
      await openClub();
      await press("Buy all · 855,000 (instead of 950,000)");
      owned = [...ALL]; // an answer that was lost on its way
      await press("Confirm · 855,000");
      expect(setPanel()).toMatchObject({ title: "Winter", beside: "4 of 4" });
      expect(play).not.toHaveBeenCalledWith("coinClaim");
      expect(within(panel()).getByRole("status").textContent).toBe("");
      expect(coins).toBe(1_000_000);
    });
  });

  it("stays in the panel once it is picked, though its season has ended, and gives way to the next thing picked", async () => {
    vi.setSystemTime(SPRING - DAY / 24);
    await openThemes();
    await click(card("Winter"));
    await pass(DAY / 24);
    expect(heard()).toEqual({ lines: ["Returns in December"], buttons: ["Try on", "Out of season (off)"] });
    await click(card("Bubbles"));
    expect(cardsNamed("Winter")).toBe(0);
  });

  it("gives way in the club to the next season, whose look is not ready", async () => {
    vi.setSystemTime(SPRING - DAY / 24);
    await openClub();
    await pass(DAY / 24);
    expect(within(panel()).getByRole("heading").textContent).toBe("Emerald Scales");
  });
});

describe.each(locales.map(({ code }) => code as Locale))("the words of the seasons: %s", (locale) => {
  it("name the month each season begins in, as the rule has it", () => {
    for (let month = 0; month < 12; month += 1) {
      const begins = Date.UTC(2027, month);
      const { id } = seasonAt(begins);
      if (seasonAt(begins - 1).id === id) continue;
      // Its first letters: the rest of a month's name changes with the sentence.
      const start = new Intl.DateTimeFormat(intlLocale(locale), { month: "long", timeZone: "UTC" }).format(begins).slice(0, 3).toLowerCase();
      const { returns, every } = seasonTexts(locale, id);
      expect(returns.toLowerCase(), returns).toContain(start);
      expect(every.toLowerCase(), every).toContain(start);
    }
  });

  it("say how many days are left", () => {
    for (const days of [1, 2, 5, 11, 21, 68]) expect(endsInDays(locale, days)).toMatch(new RegExp(`(?<!\\d)${days}(?!\\d)`, "u"));
  });
});

it.each<[Locale, readonly string[]]>([
  ["en", ["Ends in 1 day.", "Ends in 2 days.", "Ends in 11 days.", "Ends in 21 days."]],
  ["lv", ["Beidzas pēc 1 dienas.", "Beidzas pēc 2 dienām.", "Beidzas pēc 11 dienām.", "Beidzas pēc 21 dienas."]],
  ["lt", ["Baigsis po 1 dienos.", "Baigsis po 2 dienų.", "Baigsis po 11 dienų.", "Baigsis po 21 dienos."]],
  ["cs", ["Končí za 1 den.", "Končí za 2 dny.", "Končí za 11 dní.", "Končí za 21 dní."]],
  ["uk", ["Завершується через 1 день.", "Завершується через 2 дні.", "Завершується через 11 днів.", "Завершується через 21 день."]]
])("the days are counted in the forms the language has: %s", (locale, sentences) => {
  expect([1, 2, 11, 21].map((days) => endsInDays(locale, days))).toEqual(sentences);
});
