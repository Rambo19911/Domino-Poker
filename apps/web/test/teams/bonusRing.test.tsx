// @vitest-environment happy-dom
import { CRYSTAL_BONUSES, type LoadoutChoice } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAppStrings } from "../../lib/i18n";
import { shopTexts } from "../../lib/store/texts";
import { bonusAt, RING } from "../../lib/teams/bonuses";
import { teamTexts } from "../../lib/teams/texts";
import type { Wardrobe } from "../../lib/teams/wardrobe";
import { stubSockets } from "../live/stubSocket";
import { asLeader } from "./answers";
import { grown } from "./crystals";
import { after, endWorld, later, missing, picturesCome, startWorld, world } from "./filmKit";
import { onClose, openLayer, play, type Setup } from "./openLayer";
import { server, startServer } from "./server";

/** What the crystal opens stands round it: ten icons, and in the crystal's place the film of the one that was pressed. */

const t = teamTexts("en");
const shop = shopTexts("en");
const labels = getAppStrings("en");
const ids = (upTo: number): readonly string[] => CRYSTAL_BONUSES.filter(({ level }) => level <= upTo).map(({ id }) => id);

const wear = vi.fn<Wardrobe["wear"]>();
const load = vi.fn<Wardrobe["load"]>();
/** The account of who is in a team of this level, as the store knows it. */
const storeAt = (level: number, loadout: LoadoutChoice = {}): Partial<Wardrobe> => ({ owned: ids(level), worn: { loadout, public: {}, saved: true }, wear, load });

const openAt = async (level: number, setup: Partial<Setup> = {}) => {
  server.mine = grown(level);
  const page = await openLayer({ who: "Ben", store: storeAt(level), ...setup });
  await later();
  return page;
};
const ring = (): HTMLElement => screen.getByRole("list", { name: t("rulesBonusesTitle") });
const icons = (): readonly HTMLElement[] => within(ring()).getAllByRole("button");
const icon = (level: number): HTMLElement => icons()[level - 21]!;
const pictureOf = (level: number): string => icon(level).querySelector("img")!.getAttribute("src")!;
const press = async (button: HTMLElement): Promise<void> => {
  act(() => void fireEvent.click(button, { detail: 1 }));
  await later();
};
/** The film or its poster: all pictures that stand in the crystal's place, from the lowest up. */
const films = (): readonly string[] => [...document.querySelectorAll(".tmBonus img")].map((picture) => picture.getAttribute("src")!);
const words = (): readonly string[] => [...document.querySelectorAll(".tmBonus :is(h3, p)")].map(({ textContent }) => textContent!).filter((line) => line !== "");
const buttons = (): readonly string[] => [...document.querySelectorAll(".tmBonus button")].map(({ textContent }) => textContent!);
const button = (name: string): HTMLElement => within(document.querySelector<HTMLElement>(".tmBonus")!).getByRole("button", { name });
const over = (type: "pointerEnter" | "pointerLeave", level: number): Promise<void> => {
  act(() => void fireEvent[type](icon(level)));
  return later();
};
const escape = (at: Element = document.activeElement ?? document.body): void => act(() => void fireEvent.keyDown(at, { key: "Escape" }));

beforeEach(() => {
  startWorld();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  startServer();
  const toServer = fetch;
  vi.stubGlobal("fetch", (address: string, init?: RequestInit) => (address.startsWith("/assets/") ? (world.asked.push(address), (world.answers.get(address) ?? (async () => ({ ok: true, blob: async () => new Blob([address]) })))()) : toServer(address, init)));
  vi.stubGlobal("Image", class { onload: (() => void) | null = null; src = ""; decode = async (): Promise<void> => undefined; });
  stubSockets();
  for (const one of [play, onClose, wear, load]) one.mockReset();
  wear.mockResolvedValue(true);
  load.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  endWorld();
  sessionStorage.clear();
});

describe("the ring", () => {
  it.each([[0, 0], [1, 0], [20, 0], [21, 1], [24, 4], [30, 10]])("at level %i has all ten, each with its number, and %i of them open", async (level, open) => {
    await openAt(level);
    expect(icons().map((one) => one.getAttribute("aria-label"))).toEqual(CRYSTAL_BONUSES.map(({ name, level: at }) => t(at <= level ? "bonusOpen" : "bonusLocked", { bonus: name, level: at })));
    expect(icons().map((one) => one.textContent)).toEqual(CRYSTAL_BONUSES.map(({ level: at }) => String(at)));
    expect(icons().filter((one) => one.dataset.open !== undefined)).toHaveLength(open);
    expect(icons().map((_, nth) => pictureOf(21 + nth))).toEqual(RING.map(({ icon: { still } }) => still));
  });

  it("is the same for the leader", async () => {
    server.mine = asLeader({ level: 24, crystal: grown(24).crystal });
    await openLayer({ who: "Ann", store: storeAt(24) });
    expect(icons()).toHaveLength(10);
  });

  it("is not there on a server that knows of no crystal", async () => {
    server.mine = { ...grown(7), crystal: undefined };
    await openLayer({ who: "Ben" });
    expect(document.querySelector(".tmRing")).toBeNull();
  });

  it("turns the icon under the pointer, from its first picture on each time, and none beside it; the crystal rests meanwhile", async () => {
    await openAt(24);
    const loops = (): readonly string[] => world.asked.filter((path) => path.includes("/bonus/"));
    const isAtRest = (): boolean => document.querySelector(".tmCrystal")!.hasAttribute("data-rests");
    expect([loops(), isAtRest()]).toEqual([[], false]);
    await over("pointerEnter", 23);
    const first = pictureOf(23);
    expect([first.startsWith("blob:"), loops(), pictureOf(24), isAtRest()]).toEqual([true, [bonusAt(23)!.icon.loop], bonusAt(24)!.icon.still, true]);
    await over("pointerLeave", 23);
    expect([pictureOf(23), isAtRest(), world.held.has(first)]).toEqual([bonusAt(23)!.icon.still, false, false]);
    await over("pointerEnter", 23);
    expect(pictureOf(23)).not.toBe(first);
    // A locked one turns as well.
    await over("pointerLeave", 23);
    await over("pointerEnter", 30);
    expect([pictureOf(23), pictureOf(30).startsWith("blob:")]).toEqual([bonusAt(23)!.icon.still, true]);
  });

  it("turns nothing for who wants less motion, nor a loop that comes when the pointer is gone", async () => {
    world.lessMotion = true;
    await openAt(24);
    await over("pointerEnter", 23);
    expect([pictureOf(23), world.asked]).toEqual([bonusAt(23)!.icon.still, []]);
    cleanup();
    world.lessMotion = false;
    world.answers.set(bonusAt(23)!.icon.loop, after(500));
    await openAt(24);
    await over("pointerEnter", 23);
    await over("pointerLeave", 23);
    await later(1_000);
    expect([pictureOf(23), world.held.size]).toEqual([bonusAt(23)!.icon.still, 0]);
  });
});

describe("one that was pressed", () => {
  it("stands in the crystal's place, a locked one too: its film, its name and its line, and no way to wear it", async () => {
    await openAt(24);
    await press(icon(28));
    expect([words(), buttons()]).toEqual([["Crystal Victory", t("aboutCrystalVictory")], [t("tryBonus")]]);
    expect(icons().map((one) => one.getAttribute("aria-pressed"))).toEqual(RING.map(({ bonus }) => String(bonus.level === 28)));
    expect(films()[0]).toBe(bonusAt(28)!.film.poster);
    expect(play).toHaveBeenCalledWith("uiClick");
  });

  it("asks for its film only now, and its poster stands until that is here; then the film alone is seen", async () => {
    const { film, poster } = bonusAt(24)!.film;
    world.answers.set(film, after(4_000));
    await openAt(24);
    expect(world.asked.filter((path) => path.includes("/films/"))).toEqual([]);
    await press(icon(24));
    await later(3_900);
    await picturesCome();
    expect([films(), world.asked.filter((path) => path.includes("/films/"))]).toEqual([[poster], [film]]);
    expect(document.querySelector(".tmBonus img")!.hasAttribute("data-under")).toBe(false);
    await later(200);
    expect(films()).toEqual([poster, expect.stringMatching(/^blob:/u)]);
    expect(document.querySelector(".tmBonus img")!.hasAttribute("data-under"), "until the first picture of the film is there").toBe(false);
    await picturesCome();
    expect(document.querySelector(".tmBonus img")!.hasAttribute("data-under")).toBe(true);
    // It goes round for as long as one looks.
    await later(60_000);
    expect(films()).toHaveLength(2);
  });

  it.each([
    ["for who wants less motion", () => void (world.lessMotion = true), 0],
    ["on a phone", () => void (world.isPhone = true), 0],
    ["where the film does not come", () => void world.answers.set(bonusAt(24)!.film.film, missing), 1]
  ])("stands as its poster %s", async (_where, given, asked) => {
    given();
    await openAt(24);
    if (world.isPhone) await press(screen.getByRole("tab", { name: t("tabCrystal") }));
    await press(icon(24));
    await picturesCome();
    await later(3_000);
    expect([films(), world.asked.filter((path) => path.includes("/films/")).length]).toEqual([[bonusAt(24)!.film.poster], asked]);
  });

  it("gives way to another, and only one film is there at a time", async () => {
    await openAt(24);
    await press(icon(24));
    await picturesCome();
    const [, first] = films();
    await press(icon(30));
    await picturesCome();
    expect([words()[0], films()[0], films().length, world.held.has(first!)]).toEqual(["Crystal Eye", bonusAt(30)!.film.poster, 2, false]);
    expect(icons().filter((one) => one.getAttribute("aria-pressed") === "true")).toEqual([icon(30)]);
  });

  it("shows the poster of another until its film is here, and nothing more of the one before", async () => {
    world.answers.set(bonusAt(30)!.film.film, after(4_000));
    await openAt(24);
    await press(icon(24));
    await picturesCome();
    await press(icon(30));
    await picturesCome();
    expect([films(), document.querySelector(".tmBonus img")!.hasAttribute("data-under")]).toEqual([[bonusAt(30)!.film.poster], false]);
  });

  it("turns no icon beside its film", async () => {
    await openAt(24);
    await press(icon(24));
    await over("pointerEnter", 25);
    expect([pictureOf(25), ring().hasAttribute("data-calm")]).toEqual([bonusAt(25)!.icon.still, true]);
    await press(icon(24));
    expect(ring().hasAttribute("data-calm")).toBe(false);
    await over("pointerEnter", 25);
    expect(pictureOf(25)).toMatch(/^blob:/u);
  });

  it("stands still under a window, and begins anew after it", async () => {
    await openAt(24, { balance: 50_000_000 });
    await press(icon(24));
    await picturesCome();
    const [, first] = films();
    await press(screen.getByRole("button", { name: t("deposit") }));
    // One picture goes over into the other.
    await later(250);
    expect([films(), document.querySelector(".tmBonus img")!.hasAttribute("data-under")]).toEqual([[bonusAt(24)!.film.poster], false]);
    escape(screen.getByRole("dialog"));
    await later(1_000);
    await picturesCome();
    expect([films().length, films()[1] === first]).toEqual([2, false]);
  });
});

describe("the way back to the crystal", () => {
  const isBack = (): boolean => films().length === 0 && words().length === 0 && buttons().length === 0;

  it("is a second press on its icon", async () => {
    await openAt(24);
    await press(icon(24));
    expect(isBack()).toBe(false);
    await press(icon(24));
    expect([isBack(), icon(24).getAttribute("aria-pressed")]).toEqual([true, "false"]);
  });

  it("is a press beside it, and the keyboard stays with its icon", async () => {
    await openAt(24);
    await press(icon(24));
    button(t("tryBonus")).focus();
    await press(document.querySelector<HTMLElement>(".tmBesideBonus")!);
    expect([isBack(), document.activeElement]).toEqual([true, icon(24)]);
  });

  it("is Escape, which closes the whole screen only after that, and is a window's own while one is open", async () => {
    await openAt(24);
    await press(icon(24));
    await press(button(t("tryBonus")));
    escape(screen.getByRole("dialog"));
    await later(1_000);
    expect([screen.queryByRole("dialog"), isBack(), onClose.mock.calls.length]).toEqual([null, false, 0]);
    act(() => void fireEvent.keyDown(document.body, { key: "Shift" }));
    expect(isBack(), "no other key").toBe(false);
    escape();
    expect([isBack(), onClose.mock.calls.length]).toEqual([true, 0]);
    escape();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("leaves the keyboard with whoever writes to the team meanwhile", async () => {
    await openAt(24);
    await press(icon(24));
    const line = document.querySelector<HTMLElement>(".tmChat :is(input, textarea)")!;
    line.focus();
    escape();
    expect([isBack(), document.activeElement]).toEqual([true, line]);
  });

  it("is not Escape's in a window too small for the ring: that is the screen's", async () => {
    await openAt(24);
    await press(icon(24));
    ring().getClientRects = () => [] as unknown as DOMRectList;
    escape();
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("an open one", () => {
  it("is put on in its place, as the store does it, and says so", async () => {
    const page = await openAt(24);
    await press(icon(23));
    expect(buttons()).toEqual([t("tryBonus"), shop("equip")]);
    await press(button(shop("equip")));
    expect(wear.mock.calls).toEqual([["frame", "reward.frame.living"]]);
    await page.become({ store: storeAt(24, { frame: "reward.frame.living" }) });
    expect(buttons()).toEqual([t("tryBonus"), shop("equipped")]);
    expect(button(shop("equipped"))).toHaveProperty("disabled", true);
  });

  it("says when it was not saved, until it is tried again", async () => {
    await openAt(24);
    await press(icon(23));
    wear.mockResolvedValueOnce(false);
    await press(button(shop("equip")));
    expect(screen.getByRole("alert").textContent).toBe(shop("saveFailed"));
    // Before it is known how that went.
    wear.mockReturnValueOnce(new Promise(() => undefined));
    await press(button(shop("equip")));
    expect(screen.queryByRole("alert")).toBeNull();
    // Of another one nothing is said.
    wear.mockResolvedValueOnce(false);
    await press(button(shop("equip")));
    await press(icon(24));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is not worn where it is no look", async () => {
    await openAt(30);
    await press(icon(30));
    expect(buttons()).toEqual([t("tryBonus")]);
  });

  it("asks the store when that has not heard of it yet, and only then", async () => {
    const page = await openAt(24, { store: storeAt(23) });
    await press(icon(23));
    await press(icon(28));
    expect(load).not.toHaveBeenCalled();
    await press(icon(24));
    expect([buttons(), load.mock.calls.length]).toEqual([[t("tryBonus")], 1]);
    await page.become({ store: storeAt(24) });
    expect([buttons(), load.mock.calls.length]).toEqual([[t("tryBonus"), shop("equip")], 1]);
  });
});

describe("to try it", () => {
  const window_ = (): HTMLElement => screen.getByRole("dialog");

  it("opens a window with it on the player, for a locked one too: which level opens it, and nothing to put on", async () => {
    await openAt(24);
    await press(icon(28));
    await press(button(t("tryBonus")));
    expect(screen.getByRole("dialog", { name: "Crystal Victory" })).toBe(window_());
    expect(window_().querySelector(".shopPreview img")!.getAttribute("src")).toBe("/assets/shop/victory/crystal.webp");
    expect(within(window_()).getByText(shop("bonusOf", { level: 28 }))).toBeTruthy();
    expect(within(window_()).getByRole("button", { name: shop("locked") })).toHaveProperty("disabled", true);
    await press(within(window_()).getByRole("button", { name: labels.close }));
    await later(1_000);
    expect([screen.queryByRole("dialog"), words()[0]]).toEqual([null, "Crystal Victory"]);
  });

  it("puts an open one on from there as well", async () => {
    await openAt(24);
    await press(icon(21));
    await press(button(t("tryBonus")));
    await press(within(window_()).getByRole("button", { name: shop("equip") }));
    expect(wear.mock.calls).toEqual([["back", "reward.back.frozen-crest"]]);
  });
});
