// @vitest-environment happy-dom
import { CRYSTAL_BONUSES, type MyTeam, type Parcel } from "@domino-poker/shared";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { soundEffects } from "../../lib/audio/soundEffects";
import type { EffectName } from "../../lib/audio/effectFiles";
import { endFlights } from "../../lib/effects/coinFlight";
import { forgetClips } from "../../lib/live/clips";
import { drawShut } from "../../lib/parcels/draw";
import { parcelTexts } from "../../lib/parcels/texts";
import { shopTexts } from "../../lib/store/texts";
import { bonusAt } from "../../lib/teams/bonuses";
import { crystalGrowth, crystalPictures } from "../../lib/teams/crystalPictures";
import { levelWords } from "../../lib/teams/newLevel";
import { teamTexts } from "../../lib/teams/texts";
import type { Wardrobe } from "../../lib/teams/wardrobe";
import { forgetMoves, hidePage, inAir, movesInAir, stubMoves } from "../effects/flights";
import { StubSocket, stubSockets } from "../live/stubSocket";
import { layOut } from "../social/fakeLayout";
import { outside, person } from "./answers";
import { grown, type Grown } from "./crystals";
import { stubPens } from "./fakePen";
import { openLayer } from "./openLayer";
import { server, startServer } from "./server";

/**
 * The crystal of a team has grown to another level: whoever is in the team sees it once, on whichever device they look first,
 * after the coins that have brought it, and before those it has paid. What is their own falls out of it at the end.
 */

vi.mock("../../lib/parcels/art", async (load) => ({ ...(await load<object>()), loadParcelArt: async () => ({}) }));
vi.mock("../../lib/parcels/draw", () => ({ drawShut: vi.fn() }));
vi.mock("../../lib/slam/picture", () => ({ loadPicture: async () => new Image() }));

const t = teamTexts("en");
type Mine = Extract<MyTeam, { readonly role: "member" }>;
type Paid = NonNullable<NonNullable<Mine["crystal"]>["paid"]>;

/** How the player's page is: what it may show, and which files come, and how late. */
const page = { isStill: false, isPhone: false, isLow: false, late: new Map<string, number>(), missing: new Set<string>(), asked: [] as string[] };
/** The sounds that were played, and those that were cut off. */
let heard: string[] = [];

const team = (level: number, knownLevel: number, ahead = 0, more: Grown = {}): Mine => grown(level, ahead, { knownLevel, name: "Owls", ...more });
const later = (ms = 0): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** Time goes by as on a page: what is changed in it is seen at once, and not when all of it is over. */
const pass = async (ms: number): Promise<void> => {
  for (let left = ms; left > 0; left -= 50) await later(Math.min(50, left));
};
const openAs = async (mine: Mine, store: Partial<Wardrobe> = {}): Promise<void> => {
  server.mine = mine;
  await openLayer({ who: "Ben", isOnLine: true, balance: 50_000_000, store });
  act(() => void StubSocket.last.up());
  await later(1);
};
/** The server says that the team is another now. */
const become = async (mine: Mine): Promise<void> => {
  server.mine = mine;
  act(() => StubSocket.last.emit({ type: "SOCIAL_TEAM_CHANGED", what: "crystal", applicant: null }));
  await pass(150);
};
const press = (button: HTMLElement): void => act(() => void fireEvent.click(button, { detail: 1 }));

/** What of the crystal is on the page: "film 8" for the growth to that level, and else the still or the loop that stands there. */
const seen = (): string => {
  const of = (part: string): string | undefined => document.querySelector(`.tmCrystal ${part}`)?.getAttribute("src") ?? undefined;
  const film = /-to-(\d+)\.avif$/u.exec(of("img.liveFilm") ?? "")?.[1];
  return film === undefined ? `level ${/level-(\d+)\.avif/u.exec(of("img:not(.liveBefore)") ?? "")?.[1]}` : `film ${film}`;
};
const marble = (): HTMLElement => document.querySelector<HTMLElement>(".tmFoot")!;
const title = (): string => marble().querySelector("h3")!.textContent!;
const bar = (): string => marble().querySelector<HTMLElement>(".tmBar > i")!.style.transform;
/** The words the scene ends with, one line each. */
const words = (): readonly string[] => [...marble().querySelectorAll(".tmGrown p")].map(({ textContent }) => textContent!);
/** The boxes that were drawn. */
const drawn = (): readonly string[] => [...new Set(vi.mocked(drawShut).mock.calls.map(([, { kind }]) => kind))];
const gifts = (): number => document.querySelectorAll(".tmGifts [data-kind]").length;
const told = (): readonly unknown[] => server.came.filter(({ path, body }) => path === "seen" && "level" in body).map(({ body }) => body.level);

const back = (level: number, coins: number): Parcel => ({ ref: `team-Owls:${level}`, kind: coins >= 100_000 ? "casket" : "small", coins, item: null, why: { of: "crystalBack", team: "Owls", level } });
const EMERALD: Parcel = { ref: "trophy", kind: "egg", coins: 0, item: "trophy.emerald-keeper", why: { of: "newThing" } };

/** So long after it was opened the screen has been looked at. */
const OPENS = 1_000;
/** Longer than any scene is. */
const WHOLE = 12_000;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  startServer();
  stubSockets();
  layOut();
  stubMoves((part) => (part.matches(".tmHeart") ? [660, 360] : part.matches(".tmBank > .tmSafe") ? [80, 160] : part.matches(".tmSums dd") ? [800, 500] : undefined));
  stubPens();
  Object.assign(page, { isStill: false, isPhone: false, isLow: false, late: new Map(), missing: new Set(), asked: [] });
  Object.assign(window, { innerWidth: 1366, innerHeight: 768 });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") ? page.isStill : query.includes("max-height") ? page.isLow : query.includes("max-width: 820px") && page.isPhone, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  const toServer = fetch;
  vi.stubGlobal("fetch", async (address: string, init?: RequestInit) => {
    if (!address.startsWith("/assets/")) return toServer(address, init);
    page.asked.push(address);
    const late = page.late.get(address);
    if (late !== undefined) await new Promise((resolve) => setTimeout(resolve, late));
    return { ok: !page.missing.has(address), blob: async () => Object.assign(new Blob(["film"]), { address }) };
  });
  vi.spyOn(URL, "createObjectURL").mockImplementation((film) => (film as Blob & { readonly address: string }).address);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  vi.stubGlobal(
    "Image",
    class {
      onload: (() => void) | null = null;
      set src(_address: string) {
        setTimeout(() => this.onload?.(), 0);
      }
      decode = async (): Promise<void> => undefined;
    }
  );
  heard = [];
  vi.mocked(drawShut).mockClear();
  vi.spyOn(soundEffects, "loadSound").mockImplementation(() => undefined);
  vi.spyOn(soundEffects, "voice").mockImplementation((_pack, signal) => ({
    load: async () => undefined,
    play: (sound: EffectName) => {
      heard.push(sound);
      signal.addEventListener("abort", () => heard.push(`${sound} is cut off`));
    }
  }));
});
afterEach(() => {
  endFlights();
  hidePage(false);
  cleanup();
  forgetMoves();
  forgetClips();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  sessionStorage.clear();
});

describe("a level that comes while one looks", () => {
  it("is brought by own coins: they land, the bar is full, and then the crystal grows, with its sound; at the end the marble tells of it", async () => {
    await openAs(team(7, 7, 14_000_000));
    await pass(OPENS);
    press(screen.getByRole("button", { name: t("invest") }));
    const window_ = within(screen.getByRole("dialog"));
    act(() => void fireEvent.change(window_.getByRole("textbox"), { target: { value: "5000000" } }));
    server.mine = team(8, 7, 4_000_000);
    press(window_.getByRole("button", { name: t("doInvest", { coins: 5_000_000 }) }));
    await pass(50);
    expect([inAir().length > 3, seen(), title(), bar(), heard]).toEqual([true, "level 7", "Level 7", "scaleX(1)", []]);
    const landed = Math.max(...movesInAir().map(({ delay, duration }) => delay + duration));
    for (let ms = 100; ms < landed; ms += 50) {
      await pass(50);
      expect(seen(), "not while coins are on their way").toBe("level 7");
    }
    await pass(400);
    expect([seen(), heard, words(), told()]).toEqual(["film 8", ["crystal1"], [], [8]]);
    await pass(2_000);
    expect(words()).toEqual([levelWords(t, 8)]);
    await pass(WHOLE);
    expect([seen(), title(), bar(), words(), heard, told()]).toEqual(["level 8", "Level 8", `scaleX(${4 / 19})`, [], ["crystal1"], [8]]);
  });

  it("is brought by somebody else, or by the night: the same without coins", async () => {
    await openAs(team(7, 7, 14_000_000));
    await pass(OPENS);
    await become(team(8, 7, 1_000));
    expect([seen(), title(), bar(), inAir().length]).toEqual(["level 7", "Level 7", "scaleX(1)", 0]);
    await pass(500);
    expect([seen(), heard, told(), title()], "the marble tells of the new one with the words").toEqual(["film 8", ["crystal1"], [8], "Level 7"]);
    // The server says by now that it was seen, and nothing is taken back.
    await become(team(8, 8, 1_000));
    expect(seen()).toBe("film 8");
    await pass(WHOLE);
    expect([seen(), heard.length, told()]).toEqual(["level 8", 1, [8]]);
  });

  it("is followed by the next one within seconds: each has its time", async () => {
    await openAs(team(7, 7));
    await pass(OPENS);
    await become(team(8, 7));
    await pass(1_500);
    await become(team(9, 8));
    expect([seen(), heard]).toEqual(["film 8", ["crystal1"]]);
    await pass(2_500);
    expect([seen(), words(), title()]).toEqual(["level 8", [levelWords(t, 8)], "Level 8"]);
    await pass(3_500);
    expect([seen(), heard, told()]).toEqual(["film 9", ["crystal1", "crystal1"], [8, 9]]);
    await pass(WHOLE);
    expect([seen(), title()]).toEqual(["level 9", "Level 9"]);
  });

  it("is one with the next where that comes before it is shown", async () => {
    await openAs(team(7, 7));
    await pass(OPENS);
    await become(team(8, 7));
    await become(team(9, 7));
    await pass(600);
    expect(seen()).toBe("film 9");
    await pass(WHOLE);
    expect([heard, told()]).toEqual([["crystal1"], [9]]);
  });

  it("waits while a window lies over the hall, and for whoever has the page in a tab they do not see", async () => {
    await openAs(team(7, 7));
    await pass(OPENS);
    press(screen.getByRole("button", { name: t("deposit") }));
    await become(team(8, 7));
    await pass(3_000);
    expect([seen(), heard, told()]).toEqual(["level 7", [], []]);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    act(() => hidePage(true));
    await pass(3_000);
    expect([seen(), heard, told()]).toEqual(["level 7", [], []]);
    act(() => hidePage(false));
    await pass(700);
    expect([seen(), heard, told()]).toEqual(["film 8", ["crystal1"], [8]]);
  });

  it("is over at once for whoever goes away in the middle: they come back to the new level, and nothing sounds on", async () => {
    await openAs(team(7, 7));
    await pass(OPENS);
    await become(team(8, 7));
    await pass(1_000);
    act(() => hidePage(true));
    await later();
    expect(heard).toEqual(["crystal1", "crystal1 is cut off"]);
    act(() => hidePage(false));
    await pass(WHOLE);
    expect([seen(), title(), words(), heard.length, told()]).toEqual(["level 8", "Level 8", [], 2, [8]]);
  });

  it("is over with the team, when that is left meanwhile", async () => {
    await openAs(team(7, 7));
    await pass(OPENS);
    await become(team(8, 7));
    await pass(1_000);
    server.mine = outside();
    act(() => StubSocket.last.emit({ type: "SOCIAL_TEAM_CHANGED", what: "self", applicant: null }));
    await pass(300);
    expect([document.querySelector(".tmCrystal"), heard]).toEqual([null, ["crystal1", "crystal1 is cut off"]]);
  });

  it("is simply there where the server does not know what was seen", async () => {
    await openAs(grown(7));
    await pass(OPENS);
    await become(grown(8));
    await pass(500);
    expect([seen(), title(), heard, told()]).toEqual(["level 8", "Level 8", [], []]);
  });
});

describe("whoever was away", () => {
  it("sees one growth from the level they knew, of the size of the one that is reached, when the screen has opened", async () => {
    await openAs(team(8, 5));
    expect([seen(), title(), told()]).toEqual(["level 5", "Level 5", []]);
    await pass(OPENS - 100);
    expect(seen()).toBe("level 5");
    await pass(200);
    expect([seen(), heard, told()]).toEqual(["film 8", ["crystal1"], [8]]);
    await pass(2_000);
    // What they know of is what level 5 has paid.
    expect(words()).toEqual([t("levelPays", { level: 8, now: 220_000, before: 100_000 })]);
    await pass(WHOLE);
    expect([seen(), title(), heard.length, gifts(), server.asked.includes("parcels")]).toEqual(["level 8", "Level 8", 1, 0, false]);
  });

  it("waits a little for a film that is still on its way: it is shown only once", async () => {
    page.late.set(crystalGrowth(8), 2_500);
    await openAs(team(8, 5));
    await pass(2_400);
    expect([seen(), title(), told()]).toEqual(["level 5", "Level 5", []]);
    await pass(700);
    expect([seen(), heard, told()]).toEqual(["film 8", ["crystal1"], [8]]);
  });

  it("asks for no loop that goes in a moment", async () => {
    const loops: string[] = [];
    vi.stubGlobal("Image", class { onload: (() => void) | null = null; set src(address: string) { loops.push(address); } decode = async (): Promise<void> => undefined; });
    await openAs(team(8, 5));
    await pass(500);
    expect(loops).not.toContain(crystalPictures(5).loop);
  });

  it("has seen it for good: not the next time, nor on another device", async () => {
    await openAs(team(8, 7));
    await pass(OPENS + 500);
    cleanup();
    sessionStorage.clear();
    await openAs(team(8, 8));
    await pass(WHOLE);
    expect([seen(), heard, told()]).toEqual(["level 8", ["crystal1", "crystal1 is cut off"], [8]]);
  });

  it("does not see it again when the server has not heard of it, or the page was closed in the middle: it is told once more", async () => {
    await openAs(team(8, 7));
    server.fates = ["away", "away"];
    await pass(OPENS + 500);
    expect(told()).toEqual([8]);
    cleanup();
    server.fates = [];
    heard = [];
    await openAs(team(8, 7));
    expect([seen(), title()]).toEqual(["level 8", "Level 8"]);
    await pass(WHOLE);
    expect([heard, words()]).toEqual([[], []]);
    expect(told().at(-1)).toBe(8);
    // And of the next one from there on.
    await become(team(9, 7));
    expect(seen()).toBe("level 8");
    await pass(3_000);
    expect(words()).toEqual([levelWords(t, 9)]);
  });

  it("sees it the next time when the screen was closed before it began", async () => {
    await openAs(team(8, 7));
    cleanup();
    await pass(OPENS);
    expect([heard, told()]).toEqual([[], []]);
    await openAs(team(8, 7));
    await pass(OPENS + 200);
    expect([seen(), told()]).toEqual(["film 8", [8]]);
  });

  it("sees the coins of yesterday after it, and not at the same time", async () => {
    const paid: Paid = { day: "20261227", income: 143_500, own: 0, isSeen: false };
    const mine = team(8, 7, 0, { bank: 1_143_500 });
    await openAs({ ...mine, crystal: { ...mine.crystal!, paid } });
    const inBank = (): string => document.querySelector(".tmBankSum")!.textContent!;
    let wasOver = false;
    for (let ms = 0; ms < WHOLE; ms += 100) {
      await pass(100);
      const isOver = seen() === "level 8" && words().length === 0;
      if (inAir().length > 0) expect(isOver, `${ms} ms`).toBe(true);
      wasOver ||= isOver && inAir().length > 0;
      if (!isOver) expect(inBank()).toBe("1,000,000");
    }
    expect([wasOver, inBank(), heard]).toEqual([true, "1,143,500", ["crystal1"]]);
  });
});

describe("what is one's own", () => {
  it("falls out of the crystal once the film is over: the tenth, and the trophy after it; the words say what each is", async () => {
    server.parcels = [back(5, 70_000), EMERALD, back(10, 960_000), { ...back(10, 1), why: { of: "crystalBack", team: "Foxes", level: 10 } }];
    await openAs(team(10, 9));
    await pass(OPENS + 100);
    expect([seen(), heard]).toEqual(["film 10", ["crystal10"]]);
    await pass(4_500);
    expect([words(), gifts()], "not while it sounds").toEqual([[levelWords(t, 10)], 0]);
    await pass(700);
    expect(drawn(), "one after the other").toEqual(["casket"]);
    await pass(500);
    expect(drawn()).toEqual(["casket", "egg"]);
    expect(words()).toEqual([levelWords(t, 10), t("crystalBack", { coins: 960_000 }), `Emerald Keeper · ${parcelTexts("en")("newTrophy")}`]);
    expect([...document.querySelectorAll(".tmGifts [data-kind]")].map((gift) => gift.getAttribute("data-kind"))).toEqual(["casket", "egg"]);
    await pass(WHOLE);
    expect([gifts(), words(), title()]).toEqual([0, [], "Level 10"]);
    expect(server.came.filter(({ path }) => path.includes("parcel")), "it is opened in the lobby").toEqual([]);
  });

  it("of a level that went by while one was away falls as well", async () => {
    server.parcels = [back(5, 70_000)];
    await openAs(team(8, 4));
    await pass(OPENS + 3_000);
    expect([words(), gifts()]).toEqual([[levelWords(t, 8, 4), t("crystalBack", { coins: 70_000 })], 1]);
  });

  it.each([["who has got nothing", [] as readonly Parcel[]], ["who has opened it already", [back(5, 70_000)]], ["where the server does not answer", null]])("is not there for %s", async (_who, parcels) => {
    server.parcels = parcels;
    await openAs(team(10, 9));
    await pass(OPENS + 5_500);
    expect([words(), gifts()]).toEqual([[levelWords(t, 10)], 0]);
  });
});

describe("what the level opens", () => {
  const shop = shopTexts("en");
  /** The name of what stands in the crystal's place; `undefined`: the crystal itself. */
  const shown = (): string | undefined => document.querySelector(".tmBonus h3")?.textContent ?? undefined;
  const open = (): number => document.querySelectorAll(".tmRing [data-open]").length;
  const has = (level: number): Partial<Wardrobe> => ({ owned: CRYSTAL_BONUSES.filter((bonus) => bonus.level <= level).map(({ id }) => id), worn: { loadout: {}, public: {}, saved: true } });

  it("opens with the words, and shows itself as the last act: its film, its name and the way to put it on; once, and not the next day again", async () => {
    await openAs(team(22, 21), has(22));
    await pass(OPENS + 300);
    expect([seen(), open(), shown()], "while the crystal grows nothing tells of it").toEqual(["film 22", 1, undefined]);
    await pass(1_500);
    expect([words(), open(), shown()]).toEqual([[levelWords(t, 22)], 2, undefined]);
    for (let ms = 0; words().length > 0; ms += 50) {
      expect(shown(), `${ms} ms`).toBeUndefined();
      await pass(50);
    }
    expect([shown(), screen.getByRole("button", { name: shop("equip") }).hasAttribute("disabled")]).toEqual(["Crystal Nameplate", false]);
    expect([...document.querySelectorAll(".tmBonus img")].map((picture) => picture.getAttribute("src"))[0]).toBe(bonusAt(22)!.film.poster);
    expect(page.asked).toContain(bonusAt(22)!.film.film);
    cleanup();
    sessionStorage.clear();
    await openAs(team(22, 22), has(22));
    await pass(OPENS + WHOLE);
    expect([shown(), open()]).toEqual([undefined, 2]);
  });

  it("is shown of several levels at once the newest, and nothing of a level that opens nothing", async () => {
    await openAs(team(24, 20));
    await pass(OPENS + WHOLE);
    expect([shown(), open()]).toEqual(["Crest Hologram", 4]);
    cleanup();
    sessionStorage.clear();
    await openAs(team(20, 19));
    await pass(OPENS + WHOLE);
    expect([shown(), open()]).toEqual([undefined, 0]);
  });

  it("is there for who went away in the middle of the growth, when they come back", async () => {
    await openAs(team(22, 21));
    await pass(OPENS + 500);
    act(() => hidePage(true));
    await pass(500);
    act(() => hidePage(false));
    await pass(100);
    expect([seen(), shown()]).toEqual(["level 22", "Crystal Nameplate"]);
  });

  it("is there for who sees no film: a still picture", async () => {
    page.isStill = true;
    await openAs(team(22, 21));
    await pass(WHOLE);
    expect([shown(), [...document.querySelectorAll(".tmBonus img")].map((picture) => picture.getAttribute("src")), page.asked]).toEqual(["Crystal Nameplate", [bonusAt(22)!.film.poster], []]);
  });

  it("gives the crystal its place back when that grows, whatever was looked at", async () => {
    await openAs(team(22, 22));
    await pass(OPENS);
    press(screen.getByRole("button", { name: t("bonusOpen", { bonus: "Frozen Crest", level: 21 }) }));
    expect(shown()).toBe("Frozen Crest");
    await become(team(23, 22));
    await pass(500);
    expect([seen(), shown()]).toEqual(["film 23", undefined]);
    await pass(WHOLE);
    expect(shown()).toBe("Living Frame");
  });

  it("is not hidden by the rest the crystal takes while an icon turns under the mouse", async () => {
    await openAs(team(22, 21));
    await pass(OPENS + 300);
    const crystal = document.querySelector(".tmCrystal")!;
    act(() => void fireEvent.pointerEnter(screen.getByRole("button", { name: t("bonusOpen", { bonus: "Frozen Crest", level: 21 }) })));
    expect([seen(), crystal.hasAttribute("data-rests")]).toEqual(["film 22", false]);
    // Nor by a press on one of them.
    press(screen.getByRole("button", { name: t("bonusOpen", { bonus: "Frozen Crest", level: 21 }) }));
    expect([seen(), shown()]).toEqual(["film 22", undefined]);
  });

  it("has its film asked for while the crystal grows: it comes right after that", async () => {
    await openAs(team(22, 21));
    await pass(OPENS + 300);
    expect(page.asked).toContain(bonusAt(22)!.film.film);
  });
});

describe("where there is no film", () => {
  it.each([
    ["it does not come", () => void page.missing.add(crystalGrowth(8))],
    ["it comes too late", () => void page.late.set(crystalGrowth(8), 9_000)]
  ])("the new level is simply there, with its words and without a sound: %s", async (_why, given) => {
    given();
    await openAs(team(8, 7));
    for (let ms = 0; ms < 5_000 && words().length === 0; ms += 100) {
      expect(seen()).toBe("level 7");
      await pass(100);
    }
    expect([seen(), words(), heard, told()]).toEqual(["level 8", [levelWords(t, 8)], [], [8]]);
    await pass(WHOLE);
    expect([title(), words(), heard]).toEqual(["Level 8", [], []]);
  });

  it("for who wants less motion it is there from the first moment, and nothing that moves is asked for", async () => {
    page.isStill = true;
    server.parcels = [back(10, 960_000)];
    act(() => hidePage(true));
    await openAs(team(10, 9));
    expect([seen(), title(), told()], "also before it is told of").toEqual(["level 10", "Level 10", []]);
    act(() => hidePage(false));
    await pass(200);
    expect([words(), gifts(), heard, told()]).toEqual([[levelWords(t, 10), t("crystalBack", { coins: 960_000 })], 1, [], [10]]);
    expect(page.asked).toEqual([]);
  });
});

describe("in a window so low that the hall has no room beside the bank", () => {
  it("it waits, and yesterday's coins do not wait for it", async () => {
    page.isLow = true;
    const mine = team(8, 7, 0, { bank: 1_143_500 });
    await openAs({ ...mine, crystal: { ...mine.crystal!, paid: { day: "20261227", income: 143_500, own: 0, isSeen: false } } });
    await pass(WHOLE);
    expect([seen(), heard, told()]).toEqual(["level 7", [], []]);
    expect(server.came.some(({ path, body }) => path === "seen" && "day" in body)).toBe(true);
  });
});

describe("on a phone", () => {
  beforeEach(() => void (page.isPhone = true));
  const tab = (name: string): void => press(screen.getByRole("tab", { name }));

  it("it waits until the crystal is looked at", async () => {
    await openAs(team(8, 7));
    await pass(3_000);
    tab(t("bank"));
    await pass(3_000);
    expect([heard, told()]).toEqual([[], []]);
    tab(t("tabCrystal"));
    expect(seen()).toBe("level 7");
    await pass(OPENS + 200);
    expect([seen(), heard, told()]).toEqual(["film 8", ["crystal1"], [8]]);
    tab(t("bank"));
    await later();
    expect(heard).toEqual(["crystal1", "crystal1 is cut off"]);
    tab(t("tabCrystal"));
    await pass(OPENS + 200);
    expect([seen(), heard.length]).toEqual(["level 8", 2]);
  });
});

it("the growth to the next level is brought as soon as the window to invest is open", async () => {
  await openAs(team(7, 7));
  await pass(200);
  expect(page.asked).toEqual([]);
  press(screen.getByRole("button", { name: t("invest") }));
  await pass(50);
  expect(page.asked).toEqual([crystalGrowth(8)]);
  expect(soundEffects.loadSound).toHaveBeenCalledWith("crystal1");
  expect(person("Ben").u).toBeTruthy();
});
