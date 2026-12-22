// @vitest-environment happy-dom
import { STORE_CATALOG, type StoreItem } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ShopWindow } from "../../components/shop/ShopWindow";
import { StoreDialog } from "../../components/StoreDialog";
import { getAppStrings, type Locale } from "../../lib/i18n";
import { SHOP_ITEMS } from "../../lib/store/shopTabs";
import type { AudioSettings } from "../../lib/useAudioSettings";

interface Setup {
  readonly items?: readonly StoreItem[];
  readonly balance?: number | null;
  readonly locale?: Locale;
}

const close = vi.fn();
const balanceChange = vi.fn();
let requests: string[] = [];

function store({ items, balance = 5_000, locale = "en" }: Setup = {}): HTMLElement {
  render(
    <StoreDialog
      audio={{ play: vi.fn() } as unknown as AudioSettings}
      labels={getAppStrings(locale)}
      locale={locale}
      onClose={close}
      getToken={() => (balance === null ? undefined : "token-1")}
      balance={balance}
      isAuthed={balance !== null}
      onBalanceChange={balanceChange}
      onRequireLogin={vi.fn()}
      {...(items === undefined ? {} : { items })}
    />
  );
  return screen.getByRole("dialog");
}

const names = (elements: readonly HTMLElement[]): (string | null)[] => elements.map((element) => element.textContent);
const tabs = (label: string): HTMLElement[] => within(screen.getByRole("tablist", { name: label })).getAllByRole("tab");
const cards = (): (string | null)[] => names(screen.queryAllByRole("listitem"));

beforeEach(() => {
  requests = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      const path = new URL(String(url), "http://localhost").pathname;
      requests.push(path);
      const answer = path.endsWith("/store/buy") ? { owned: true, alreadyOwned: false, balance: 1_000 } : { owned: [] };
      return Promise.resolve(Response.json(answer));
    })
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  close.mockReset();
  balanceChange.mockReset();
});

describe("the store today", () => {
  it("shows the balance and one tab, the advisor's, with The Sage in it", () => {
    const dialog = store();
    expect(within(dialog).getByLabelText("Gold balance: 5000")).toBeTruthy();
    expect(names(within(dialog).getAllByRole("tab"))).toEqual(["Advisor"]);
    expect(within(screen.getByRole("tabpanel", { name: "Advisor" })).getByRole("img", { name: "The Sage" })).toBeTruthy();
  });

  it("shows a guest no balance", () => {
    expect(store({ balance: null }).querySelector(".coinBalance")).toBeNull();
  });

  it("speaks the player's language", () => {
    store({ locale: "lv" });
    expect(names(tabs("Veikals"))).toEqual(["Padomnieks"]);
  });

  it("still sells The Sage from its card", async () => {
    const buy = store().querySelector<HTMLElement>(".storePriceButton");
    if (buy === null) throw new Error("no buy button");
    await act(async () => {
      fireEvent.click(buy);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(requests.filter((path) => path.endsWith("/store/buy"))).toHaveLength(1);
    expect(balanceChange).toHaveBeenCalledWith(1_000);
    expect(screen.getByText("Owned")).toBeTruthy();
  });

  it("keeps no empty place for an item's panel, and has one for a panel that is given", () => {
    store();
    expect(screen.queryByRole("complementary")).toBeNull();
    cleanup();
    render(
      <ShopWindow labels={getAppStrings("en")} locale="en" items={SHOP_ITEMS} balance={null} advisor={null} panel="The item" onPick={vi.fn()} onClose={close} />
    );
    expect(screen.getByRole("complementary").textContent).toBe("The item");
  });

  it("closes from its button and on Escape", () => {
    store();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(2);
  });
});

describe("the store with every item of the catalogue", () => {
  it("opens on the first section of the first tab that has items", () => {
    store({ items: STORE_CATALOG });
    expect(names(tabs("Store"))).toEqual(["Tiles", "Identity", "Table", "Advisor"]);
    expect(names(tabs("Tiles"))).toEqual(["Materials", "Backs"]);
    expect(cards()[0]).toBe(`Walnut${(50_000).toLocaleString()}`);
    expect(cards()).toHaveLength(6);
  });

  it("shows the items of the section picked, and a tab's first section each time the tab is picked", () => {
    store({ items: STORE_CATALOG });
    fireEvent.click(screen.getByRole("tab", { name: "Backs" }));
    expect(cards()[0]).toBe(`Emerald Geometry${(8_000).toLocaleString()}`);
    fireEvent.click(screen.getByRole("tab", { name: "Table" }));
    expect(names(tabs("Table"))).toEqual(["Themes", "Emblems", "Slams", "Victories", "Sounds", "Stickers"]);
    expect(cards()).toHaveLength(6);
    fireEvent.click(screen.getByRole("tab", { name: "Tiles" }));
    expect(screen.getByRole("tab", { name: "Materials" }).getAttribute("aria-selected")).toBe("true");
  });

  it("draws an item's picture where it has one", () => {
    store({ items: STORE_CATALOG });
    fireEvent.click(screen.getByRole("tab", { name: "Backs" }));
    const picture = screen.getAllByRole("listitem")[0]?.querySelector("img");
    expect(picture?.getAttribute("src")).toBe("/assets/shop/back/emerald-geometry.svg");
  });

  it("gives the advisor no row of sections", () => {
    store({ items: STORE_CATALOG });
    fireEvent.click(screen.getByRole("tab", { name: "Advisor" }));
    expect(screen.getAllByRole("tablist")).toHaveLength(1);
    expect(screen.getByRole("img", { name: "The Sage" })).toBeTruthy();
  });
});
