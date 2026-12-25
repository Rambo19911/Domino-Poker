// @vitest-environment happy-dom
import { isSeasonOpen, seasonAt, STORE_CATALOG, type LoadoutChoice, type SeasonId } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreDialog } from "../../components/StoreDialog";
import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import { usePlayerStore } from "../../lib/store/usePlayerStore";
import { endsInDays, seasonTexts } from "../../lib/store/texts";
import { intlLocale } from "../../lib/text/translate";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { PUBLIC_KEY } from "../publicKey";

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

const audio = { play: vi.fn() } as unknown as AudioSettings;
const openArena = vi.fn();
const getToken = (): string => "token-1";
const applyBalance = vi.fn();
const user = { id: "u1", publicKey: PUBLIC_KEY, username: "cup_p2", avatar: "avatar-03" };

/** How far the server's clock is ahead of the computer's. */
let ahead: number;
/** A server from before the seasons names none. */
let namesSeason: boolean;
let owned: string[];
let worn: LoadoutChoice;
let purchases: unknown[];
let phone: boolean;
const serverNow = (): number => Date.now() + ahead;

function Store({ guest = false, locale = "en" }: { readonly guest?: boolean; readonly locale?: Locale }) {
  const store = usePlayerStore({ status: guest ? "anonymous" : "authenticated", user: guest ? null : user, getToken, applyBalance });
  return (
    <StoreDialog
      audio={audio}
      labels={getAppStrings(locale)}
      locale={locale}
      store={store}
      user={guest ? null : user}
      balance={guest ? null : 1_000_000}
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
  purchases = [];
  phone = false;
  openArena.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: phone && query.includes("max-width: 480px"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(String(url), "http://localhost").pathname;
      const now = serverNow();
      if (path === "/store/owned") {
        const { id, endsAt } = seasonAt(now);
        return Response.json({ owned, ...(namesSeason ? { season: id, seasonEndsAt: endsAt, serverNow: now } : {}) });
      }
      if (path === "/store/buy") {
        const { itemId } = JSON.parse(String(init.body)) as { itemId: string };
        const { season } = STORE_CATALOG.find(({ id }) => id === itemId)!;
        purchases.push(itemId);
        if (season !== undefined && !isSeasonOpen(season, now)) return Response.json({ error: "off_season", season }, { status: 409 });
        owned = [...owned, itemId];
        return Response.json({ owned: true, alreadyOwned: false, balance: 1 });
      }
      if (init.method === "PUT") worn = (JSON.parse(String(init.body)) as { loadout: LoadoutChoice }).loadout;
      return Response.json({ loadout: worn, public: {}, saved: true });
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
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
    expect(names().slice(-2)).toEqual(["Crimson Deco", "Sapphire Frost"]);
    expect(tags()).toEqual(["Winter"]);
    await click(card("Sapphire Frost"));
    expect(offer()).toEqual(["Buy · 250,000"]);
  });

  it("is there for its owner all year, to be put on", async () => {
    owned = ["back.golden-sunburst"];
    await open();
    await click(tab("Backs"));
    expect(names().slice(-2)).toEqual(["Sapphire Frost", "Golden Sunburst"]);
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
    expect(names().at(-1)).toBe("Sapphire Frost");
    await pass(2_000);
    expect(names().at(-1)).toBe("Emerald Scales");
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
    expect(names().slice(-2)).toEqual(["Crimson Deco", "Emerald Scales"]);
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
