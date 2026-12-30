// @vitest-environment happy-dom
import { tileEquals } from "@domino-poker/core";
import type { Seat } from "@domino-poker/core/classic";
import { crestSetting, crystalBonus, type PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MpPlayStage } from "../../components/mp/MpPlayStage";
import { soundEffects } from "../../lib/audio/soundEffects";
import { CATCH_UP_MS } from "../../lib/audio/useTableSounds";
import { getAppStrings } from "../../lib/i18n";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import { HAND_ROWS, placeInRow } from "../../lib/mp/handRow";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { stubPen, wantMotion } from "../slam/table";
import { letMove, moveNothing, moving } from "../teams/moving";
import { cupTable, dealt, MATE, OPENER, opens, OWNER, played, playsAny, roomTable, STRANGER, strikes, threeOpen, untilTurnOf, type Game, type Worn } from "./games";

/** The moments of Crystal Eye at a table: what of them is seen and heard, by whom, and that nothing of them is left. */

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../lib/mobileStage", async (original) => ({ ...(await original<object>()), useIsPhonePortrait: () => phone.portrait }));
/** Whether the pictures are still on their way. */
const pictures = vi.hoisted(() => ({ areAwaited: false }));
vi.mock("../../lib/eye/pictures", async (original) => {
  const real = await original<typeof import("../../lib/eye/pictures")>();
  return { ...real, isEyeHere: () => !pictures.areAwaited && real.isEyeHere() };
});
vi.mock("../../lib/slam/picture", () => ({ loadPicture: async () => new Image() }));

const EYE_CREST: PublicLoadout = { crest: { code: "3-7-12-4-11-2-v1", setting: crestSetting(crystalBonus("reward.eye.crystal")!.level) } };
const WORN: Worn = { looks: { [OPENER]: EYE_CREST } };
const STONE: Worn = { looks: { [OPENER]: EYE_CREST, [OWNER]: { back: "reward.back.frozen-crest" } } };
const SLAM: Worn = { looks: { [OPENER]: EYE_CREST, [OWNER]: { slam: "slam.frost" } } };

const audio = { play: vi.fn() } as unknown as AudioSettings;
const stage = (table: MpGameTableView, live: boolean) => (
  <MpPlayStage audio={audio} labels={getAppStrings("en")} table={table} live={live} errorToast={null} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onShowRules={vi.fn()} onShowExit={vi.fn()} />
);
const settle = () => act(async () => void (await vi.dynamicImportSettled()));
/** A page with the table and the pictures there; `goesOn` shows it the next one. */
async function shows(table: MpGameTableView) {
  const view = render(stage(table, true));
  await settle();
  heard.length = 0;
  return { ...view, goesOn: async (next: MpGameTableView, live = true) => (view.rerender(stage(next, live)), await settle()) };
}

const heard: string[] = [];
const eyes = () => heard.filter((name) => name === "crystalEye").length;
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const isOfEye = (element: Element) => element.closest(".eyedTile, .eyeScene") !== null;
const moves = () => moving().filter(({ element }) => isOfEye(element));
/** What moves, when, and what each of its frames is worth. */
const wayOf = (one: ReturnType<typeof moving>[number]) => one.frames.map(({ offset, ...frame }) => ({ at: Math.round(one.delay + Number(offset) * (one.lasts - one.delay)), ...frame }));
const nameOf = ({ element }: { readonly element: Element }) => `${element.className} ${(element as HTMLElement).dataset.on ?? ""}`;
const ends = async () => {
  await act(async () => {
    for (const one of moves()) one.end();
    await Promise.resolve();
  });
  await settle();
};
const isBurning = () => [all("[data-opens]").length, all(".eyeAir > *, .eyePool, .glassFlare").length > 0, all(".eyeScene").length];
const NOTHING = [0, false, 0];

const start = untilTurnOf(OPENER, dealt());
const opened = opens(start, 3);
const [before, after] = played(start);
const TABLES = [
  ["a room", roomTable],
  ["the cup", (state: Game, seat: Seat, worn?: Worn) => cupTable(state, seat, worn)]
] as const;

beforeEach(() => {
  [phone.portrait, pictures.areAwaited, heard.length] = [false, false, 0];
  tableEffects.set(true);
  wantMotion(true);
  stubPen();
  letMove();
  vi.spyOn(soundEffects, "play").mockImplementation((name) => void heard.push(name));
  vi.spyOn(soundEffects, "loadSound").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  moveNothing();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each(TABLES)("a tile is opened in %s", (_where, tableOf) => {
  const opening = async (seat: Seat, worn = WORN) => {
    const page = await shows(tableOf(start, seat, worn));
    await page.goesOn(tableOf(opened, seat, worn));
    return page;
  };

  it("all four see the eye come over it, and hear one sound", async () => {
    for (const seat of [OPENER, MATE, OWNER, STRANGER]) {
      await opening(seat);
      expect([seat, all("[data-opens]").length, all(".eyeOfLight").length, eyes()]).toEqual([seat, 1, 1, 1]);
      cleanup();
      heard.length = 0;
    }
  });

  it("nobody could tell by the light who may know it, until the value comes", async () => {
    const soonOf = async (seat: Seat) => {
      await opening(seat);
      // What moves before that, as far as it moves before that; the sign is not seen yet, whatever is in it.
      const isSeen = ({ element }: { readonly element: Element }) => element.parentElement!.closest(".eyeSignMoves") === null;
      const ways = moves().filter((one) => one.delay < 290 && isSeen(one)).map((one) => [nameOf(one), JSON.stringify(wayOf(one).filter(({ at }) => at <= 290))] as const);
      cleanup();
      return ways.filter(([, way]) => way !== "[]").sort().map(([name, way]) => `${name} ${way}`);
    };
    const [mate, stranger] = [await soonOf(MATE), await soonOf(STRANGER)];
    expect(stranger.length).toBeGreaterThan(10);
    expect(stranger).toEqual(mate);
  });

  it("then the eye shuts for who may not, and opens again as the sign on the back", async () => {
    const lastOf = (selector: string) => moves().filter(({ element }) => element.matches(selector)).map(({ frames }) => frames.at(-1)!.transform);
    await opening(MATE);
    expect([lastOf(".eyeOfLight .eyeLids"), lastOf(".eyeSignMoves .eyeLids")]).toEqual([["scaleY(1.0000)"], []]);
    cleanup();
    await opening(STRANGER);
    expect([lastOf(".eyeOfLight .eyeLids"), lastOf(".eyeSignMoves .eyeLids")]).toEqual([["scaleY(0.0300)"], ["scaleY(1.0000)"]]);
  });

  it("nothing of it is left when it is over", async () => {
    for (const seat of [OPENER, OWNER, STRANGER]) {
      await opening(seat);
      expect(isBurning()).toEqual([1, true, 0]);
      const still = document.body.innerHTML;
      await ends();
      expect([seat, ...isBurning(), moves().length]).toEqual([seat, ...NOTHING, 0]);
      expect(still).not.toBe(document.body.innerHTML);
      const over = all(".eyedTile").map(({ outerHTML }) => outerHTML);
      cleanup();
      await shows(tableOf(opened, seat, WORN));
      expect(over).toEqual(all(".eyedTile").map(({ outerHTML }) => outerHTML));
      cleanup();
    }
  });

  it("a page that is loaded then shows it, and neither moves nor sounds", async () => {
    render(stage(tableOf(opened, STRANGER, WORN), true));
    await settle();
    expect([all(".eyedTile").length, ...isBurning(), moves().length, eyes()]).toEqual([1, ...NOTHING, 0, 0]);
  });
});

describe("the light of an opening", () => {
  const goes = async (now: Game = opened, seat: Seat = STRANGER, worn: Worn = WORN) => {
    const page = await shows(roomTable(start, seat, worn));
    await page.goesOn(roomTable(now, seat, worn));
    return page;
  };

  it("goes out as the page is hidden, and what was opened meanwhile is shown without it", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const page = await goes();
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(isBurning()).toEqual(NOTHING);
    heard.length = 0;
    const second = opens(untilTurnOf(MATE, opened), 2);
    await page.goesOn(roomTable(second, STRANGER, WORN));
    expect([all(".eyedTile").length, ...isBurning(), eyes()]).toEqual([2, ...NOTHING, 0]);

    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await page.goesOn(roomTable(opened, STRANGER, WORN));
    await page.goesOn(roomTable(second, STRANGER, WORN));
    expect([...isBurning(), eyes()]).toEqual([...NOTHING, 0]);
    vi.advanceTimersByTime(CATCH_UP_MS + 1);
    await page.goesOn(roomTable(opened, STRANGER, WORN));
    await page.goesOn(roomTable(second, STRANGER, WORN));
    expect([all("[data-opens]").length, eyes()]).toEqual([1, 1]);
    vi.useRealTimers();
  });

  it("is not made up for after the link was down", async () => {
    const page = await shows(roomTable(start, STRANGER, WORN));
    await page.goesOn(roomTable(start, STRANGER, WORN), false);
    await page.goesOn(roomTable(opened, STRANGER, WORN), false);
    expect([all(".eyedTile").length, ...isBurning(), eyes()]).toEqual([1, ...NOTHING, 0]);
    await page.goesOn(roomTable(start, STRANGER, WORN), false);
    await page.goesOn(roomTable(opened, STRANGER, WORN), true);
    expect([all(".eyedTile").length, ...isBurning(), eyes()]).toEqual([1, ...NOTHING, 0]);
  });

  it("stays out where less motion is wanted, and for who has switched effects off: they hear it", async () => {
    wantMotion(false);
    await goes();
    expect([all(".eyedTile").length, ...isBurning(), eyes()]).toEqual([1, ...NOTHING, 1]);
    cleanup();
    wantMotion(true);
    tableEffects.set(false);
    heard.length = 0;
    await goes();
    expect([all(".eyedTile").length, ...isBurning(), eyes()]).toEqual([1, ...NOTHING, 1]);
  });

  it("is not waited for while its pictures are on their way: the tile comes softly, and is heard", async () => {
    pictures.areAwaited = true;
    await goes();
    expect([...isBurning(), eyes()]).toEqual([...NOTHING, 1]);
    expect(moves().map(({ element, frames }) => [element.className.includes("eyedTile"), frames.map(({ opacity }) => opacity)])).toEqual([[true, [0, 1]]]);
  });

  it("goes out as effects are switched off", async () => {
    await goes();
    act(() => tableEffects.set(false));
    expect(isBurning()).toEqual(NOTHING);
  });

  it("goes with the table", async () => {
    const page = await goes();
    page.unmount();
    expect(moves()).toEqual([]);
  });
});

describe("an opened tile is played", () => {
  const goes = async (seat: Seat, worn = WORN, tableOf: (typeof TABLES)[number][1] = roomTable) => {
    const page = await shows(tableOf(before, seat, worn));
    await page.goesOn(tableOf(after, seat, worn));
    return page;
  };
  const inTrick = () => all(":is(.playedTileWithLabel, .mpmTrickTile) .dominoTile").filter((tile) => tile.closest(".eyeScene") === null);
  const hidden = () => inTrick().filter(({ style }) => style.visibility === "hidden").length;
  /** The part of the scene on which a tile flies, and what it is covered with. */
  const flights = () => all(".eyeFlight").map((flight) => [flight.querySelectorAll('[data-mat="eye-glass"]').length, flight.querySelectorAll(".hiddenTile").length]);

  it.each(TABLES)("in %s: the eye over it closes with a light for all four, and it leaves under it", async (_where, tableOf) => {
    for (const [seat, covers] of [[OPENER, [1, 0]], [MATE, [1, 0]], [OWNER, [0, 0]], [STRANGER, [0, 1]]] as const) {
      await goes(seat, WORN, tableOf);
      expect([seat, all(".eyedTile").length, all(".eyeSignFlash").length, flights(), eyes()]).toEqual([seat, 0, 1, [covers], 0]);
      expect(moves().filter(({ element }) => element.matches(".eyeScene .eyeLids")).map(({ frames }) => frames.at(-1)!.transform)).toEqual(["scaleY(0.0300)"]);
      // The tile is in one place at a time.
      expect(hidden()).toBe(1);
      await ends();
      expect([seat, ...isBurning(), hidden()]).toEqual([seat, ...NOTHING, 0]);
      cleanup();
    }
  });

  it("the backs behind it close up from the places where they lay", async () => {
    await goes(MATE);
    const { right, down } = HAND_ROWS[1];
    const slid = moving().filter(({ frames }) => frames[0]!.translate !== undefined);
    expect(slid.map(({ element }) => (element as HTMLElement).style.top).sort()).toEqual([0, 1, 2, 3, 4, 5].slice(0, after.coreState.players[OWNER]!.hand.length).map((nth) => `${placeInRow(HAND_ROWS[1], nth).top}px`).sort());
    expect(new Set(slid.map(({ frames }) => frames[0]!.translate))).toEqual(new Set([`${right}px ${down}px`]));
  });

  it("the others that are open stay so", async () => {
    const countOf = ({ eye }: Game, state: Game) => eye!.opened.filter(({ tile }) => state.coreState.players[OWNER]!.hand.some((one) => tileEquals(one, tile))).length;
    let [was, is] = [threeOpen(), threeOpen()];
    while (countOf(is, is) === 3) [was, is] = [is, playsAny(is)];
    const page = await shows(roomTable(was, STRANGER, WORN));
    await page.goesOn(roomTable(is, STRANGER, WORN));
    expect([all(".eyedTile").length, all(".eyeSignFlash").length, flights().length]).toEqual([2, 1, 1]);
  });

  it("on a phone too", async () => {
    phone.portrait = true;
    await goes(STRANGER);
    expect([all(".eyeSignFlash").length, flights()]).toEqual([1, [[0, 1]]]);
  });

  it("the slam of its owner has the tile, and the eye closes all the same", async () => {
    await goes(STRANGER, SLAM);
    expect([all(".eyeSignFlash").length, flights()]).toEqual([1, []]);
  });

  it("a piece of a stone leaves in the stone's own way", async () => {
    await goes(STRANGER, STONE);
    expect([all(".eyeSignFlash").length, flights()]).toEqual([1, []]);
    cleanup();
    await goes(MATE, STONE);
    expect(flights()).toEqual([[1, 0]]);
  });

  it("nothing of the Eye moves for a tile nobody had open", async () => {
    const page = await shows(roomTable(start, STRANGER, WORN));
    await page.goesOn(roomTable(playsAny(start), STRANGER, WORN));
    expect([all(".eyeScene").length, moves().length]).toEqual([0, 0]);
  });
});

it("nothing is moved twice in one way: the graphics card would leave it to the page", async () => {
  for (const [from, to] of [[start, opened], [before, after]] as const) {
    for (const worn of [WORN, STONE]) {
      for (const seat of [MATE, OWNER, STRANGER]) {
        const page = await shows(roomTable(from, seat, worn));
        await page.goesOn(roomTable(to, seat, worn));
        const ways = moving().map(({ element, frames }) => [element, Object.keys(frames[0]!).filter((name) => !["offset", "easing", "composite"].includes(name))] as const);
        const twice = ways.filter(([element, names], nth) => isOfEye(element) && ways.some(([other, others], at) => at !== nth && other === element && others.some((name) => names.includes(name))));
        expect(twice.map(([element, names]) => `${element.className} ${names.join()}`)).toEqual([]);
        cleanup();
        moveNothing();
        letMove();
      }
    }
  }
});

describe("a hand that is one stone", () => {
  it("stays whole under the eye of who may not know the tile", async () => {
    await shows(roomTable(opened, STRANGER, STONE));
    expect([all(".frozenTile").length, all(".eyedTile .hiddenTile").length]).toEqual([7, 0]);
  });
});

describe("beside each other", () => {
  const rowOf = (seat: Seat, state: Game) => shows(roomTable(state, seat, WORN)).then(() => {
    const drawn = all(".revealedTile").filter(({ dataset, className }) => dataset.row === undefined || className.includes("eyedTile"));
    return drawn.map((tile) => (tile.dataset.eyed === undefined ? "Lightning" : tile.querySelector(".eyedFace") === null ? "back" : "seen"));
  });

  it("lie what Lightning has turned up, then what the page may know, then the backs with an eye", async () => {
    const struck = strikes(strikes(threeOpen(), OWNER), OWNER);
    expect(await rowOf(OPENER, struck)).toEqual(["Lightning", "Lightning", "seen", "seen", "back"]);
    cleanup();
    expect(await rowOf(STRANGER, struck)).toEqual(["Lightning", "Lightning", "seen", "back", "back"]);
    const tops = [...all(".openTile, .revealedTile")].map(({ style }) => Number.parseFloat(style.top));
    expect(tops).toEqual([0, 1, 2, 3, 4].map((nth) => placeInRow(HAND_ROWS[3], nth).top));
  });

  it.each([["a computer", false], ["a phone", true]] as const)("three at one seat have a place each on %s", async (_screen, portrait) => {
    phone.portrait = portrait;
    for (const seat of [OPENER, STRANGER]) {
      await shows(roomTable(threeOpen(), seat, WORN));
      const places = all(".eyedTile").map(({ style: { left, top } }) => `${left} ${top}`);
      expect([places.length, new Set(places).size]).toEqual([3, 3]);
      cleanup();
    }
  });
});

describe("what it is seen and heard with", () => {
  it("is asked for where somebody can have the Eye, and at no other table", async () => {
    await shows(roomTable(start, OWNER));
    expect(soundEffects.loadSound).not.toHaveBeenCalledWith("crystalEye");
    cleanup();
    for (const table of [roomTable(start, OPENER), roomTable(start, STRANGER, WORN), roomTable(opened, STRANGER)]) {
      vi.mocked(soundEffects.loadSound).mockClear();
      await shows(table);
      expect(soundEffects.loadSound).toHaveBeenCalledWith("crystalEye");
      cleanup();
    }
  });
});
