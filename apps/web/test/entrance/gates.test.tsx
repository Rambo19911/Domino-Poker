// @vitest-environment happy-dom
import type { PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClassicTable } from "../../components/classic/ClassicTable";
import { ClassicRoomsScreen } from "../../components/classic/rooms/ClassicRoomsScreen";
import { CupTableScreen } from "../../components/cup/table/CupTableScreen";
import { DominoPokerGame } from "../../components/DominoPokerGame";
import { MpGameTable } from "../../components/mp/MpGameTable";
import { soundEffects } from "../../lib/audio/soundEffects";
import { startSpMatch } from "../../lib/classic/spMatch";
import { spScene } from "../../lib/classic/spView";
import { classicTexts } from "../../lib/classic/texts";
import type { UseCup } from "../../lib/cup/useCup";
import { tableScreen } from "../../lib/cup/table/tableScreen";
import type { CupTableApi } from "../../lib/cup/table/useCupTable";
import { gatePlace, REACH } from "../../lib/entrance/gatePlace";
import { getAppStrings } from "../../lib/i18n";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { PHONE_PORTRAIT_QUERY } from "../../lib/mobileStage";
import { initialClientView } from "../../lib/mp/clientView";
import type { MpHint } from "../../lib/mp/useMpHint";
import { LoadoutContext } from "../../lib/store/LoadoutContext";
import { ALL_ON, type Switches } from "../../lib/switches/SwitchBoard";
import { SwitchesContext } from "../../lib/switches/useSwitches";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { human, roomFrame } from "../classic/rooms/frames";
import { KEY } from "../cup/table/messages";
import { fakeConnection } from "../live/fakeServer";
import { stubPen, wantMotion } from "../slam/table";
import { BEGINS, cupPage, GRAND, roomPage, type Worn } from "./tables";

/** What is seen of the gates at each kind of table: whose they are, where they stand, and that nothing is left of them. */

const phone = vi.hoisted(() => ({ portrait: false, hears: new Set<() => void>() }));
vi.mock("../../lib/mobileStage", async (original) => {
  const { useSyncExternalStore } = await import("react");
  const hear = (heard: () => void) => (phone.hears.add(heard), () => void phone.hears.delete(heard));
  return { ...(await original<object>()), useIsPhonePortrait: () => useSyncExternalStore(hear, () => phone.portrait) };
});
/** The pictures asked for, and those that never come. What has come once stays: each test has a page of its own. */
const pictures = vi.hoisted(() => ({ asked: [] as string[], lost: /never/u }));
vi.mock("../../lib/slam/picture", () => ({
  loadPicture: async (src: string) => {
    pictures.asked.push(src);
    if (pictures.lost.test(src)) throw new Error("not come");
    return new Image();
  }
}));

const SHEET = "/assets/shop/entrance/grand-entrance.webp";
const OWLS = "3-7-12-4-11-2-v1";
const t = getAppStrings("en");
const noop = (): void => undefined;
const audio = { play: noop } as unknown as AudioSettings;

/** What moves, and has not been called off. */
interface Moving {
  readonly element: Element;
  readonly frames: readonly Keyframe[];
  readonly from: number;
  readonly lasts: number;
  readonly isEndless: boolean;
}
let moving: Moving[] = [];
let heard: string[] = [];

function letMove(): void {
  Element.prototype.animate = function animate(this: Element, frames: Keyframe[], { delay = 0, duration, iterations }: KeyframeAnimationOptions) {
    const one: Moving = { element: this, frames, from: delay, lasts: Number(duration), isEndless: iterations === Infinity };
    moving.push(one);
    let end = (): void => undefined;
    const finished = new Promise<void>((resolve) => void (end = resolve));
    return { finished, currentTime: 1_010, cancel: () => (end(), void (moving = moving.filter((each) => each !== one))) } as unknown as Animation;
  } as typeof Element.prototype.animate;
  Element.prototype.getAnimations = function getAnimations(this: Element, { subtree = false } = {}) {
    return moving.filter(({ element }) => element === this || (subtree && this.contains(element))).map((one) => ({ currentTime: 1_010, cancel: () => void (moving = moving.filter((each) => each !== one)) })) as unknown as Animation[];
  };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("domino-poker-classic-tutorial", "used");
  vi.useFakeTimers();
  vi.setSystemTime(BEGINS);
  [moving, heard, pictures.asked, pictures.lost, phone.portrait] = [[], [], [], /never/u, false];
  wantMotion(true);
  stubPen();
  letMove();
  vi.spyOn(soundEffects, "openTable").mockReturnValue(noop);
  vi.spyOn(soundEffects, "loadSound").mockImplementation(noop);
  vi.spyOn(soundEffects, "play").mockImplementation((name) => void (name === "grandEntrance" && heard.push(name)));
});

afterEach(() => {
  cleanup();
  tableEffects.set(true);
  Reflect.deleteProperty(Element.prototype, "animate");
  Reflect.deleteProperty(Element.prototype, "getAnimations");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** The gates that stand, by the names on them. */
const standing = (): (string | null)[] => all(".gate .gateName").map(({ textContent }) => textContent);
/** The host has a star before their name. */
const callOf = (player: HTMLElement): string | undefined => (player.querySelector(".profileName")?.textContent ?? player.querySelector("[aria-label]")!.getAttribute("aria-label")!).replace("★", "");
/** Whose picture is not there yet, and who is on their way. */
const at = (state: "awaited" | "comes") => all(`[data-entrance="${state}"]`).map(callOf);

const hint = { recommendedTileKey: null, recommendedDeclaredNumber: undefined, useHint: noop, hintsRemaining: 0, hintEnabled: false, hintComputing: false } as unknown as MpHint;

/** A table as it opens. `worn`: the seats that wear the entrance, the player's own being 0. */
interface Shown {
  /** The first turn begins. */
  readonly starts?: () => Promise<void> | void;
}
type Open = (worn: Worn) => Promise<Shown>;

const openRoom: Open = async (worn) => {
  const page = roomPage();
  const table = (): ReactElement => (
    <MpGameTable audio={audio} labels={t} room="r1" table={page.table()} view={{ ...initialClientView, connection: "connected" }} hint={hint} ownsBot={false} onSubmitBid={noop} onSubmitMove={noop} onExitToLobby={noop} onLeaveFinishedGame={noop} />
  );
  page.begins(worn);
  const view = render(table());
  return { starts: () => (page.starts(worn), view.rerender(table())) };
};

const openCup: Open = async (worn) => {
  const page = cupPage();
  const table = (): ReactElement => {
    const api: CupTableApi = { state: page.state(), link: "open", screen: tableScreen(page.state(), { cancelled: null, seatedAt: KEY }, Date.now()), ownMatch: "playing", canGo: false, notice: null, reactions: null, open: noop, leave: noop, watch: noop, bid: noop, move: noop, openEye: () => false, resume: noop, chat: noop, draft: noop, playHere: noop };
    return <CupTableScreen api={api} cup={{ data: { status: "loading" }, live: null } as unknown as UseCup} locale="en" audio={audio} labels={t} viewerId={null} />;
  };
  page.begins(worn);
  const view = render(table());
  return { starts: () => (page.starts(worn), view.rerender(table())) };
};

const openClassic = (rules?: "fives"): Open => async (worn) => {
  const world = fakeConnection();
  render(
    <LiveConnectionProvider connection={world.connection} token="token-1">
      <ClassicRoomsScreen account={{ identity: "u-p0", guest: false, player: { kind: "guest" }, balance: 0, refresh: noop }} labels={t} locale="en" audio={audio} onExit={noop} />
    </LiveConnectionProvider>
  );
  const socket = world.last();
  act(() => void socket.up());
  const seats = [0, 1, 2, 3].map((seat) => human(`P${seat}`, worn.includes(seat as 0) ? { loadout: GRAND } : {})) as never;
  const tell = (more: object) => act(() => socket.emit(roomFrame({ seats, ...(rules && { rules }), ...more } as never, 0, Date.now())));
  tell({ state: "COUNTDOWN", startsAt: Date.now() + 10_000 });
  return { starts: () => tell({ state: "PLAYING" }) };
};

const wearing = (worn: Worn, crest?: string): PublicLoadout => (worn.includes(0) ? { ...GRAND, ...(crest && { crest: { code: crest, setting: 20 } }) } : {});
const poker = (look: PublicLoadout): ReactElement => (
  <LoadoutContext.Provider value={look}>
    <DominoPokerGame audio={audio} difficulty="medium" humanProfile={{ avatarUrl: null, displayName: "P0", title: null }} labels={t} numberOfRounds={1} onExitToLobby={noop} />
  </LoadoutContext.Provider>
);
const openBots: Open = async (worn) => (render(poker(wearing(worn))), {});
const openSolo = (rules?: "fives", seed = "a"): Open => async (worn) => {
  const settings = { seed, level: "easy", target: 50 } as const;
  render(<ClassicTable match={startSpMatch(rules === undefined ? settings : { ...settings, rules })} act={noop} me={{ name: "P0", avatarUrl: null, title: null, loadout: wearing(worn) }} player={{ kind: "guest" }} t={classicTexts("en")} labels={t} locale="en" audio={audio} onPlayAgain={noop} onLeave={noop} />);
  return {};
};

const COUNTING: readonly [string, Open][] = [["a room of Domino Poker", openRoom], ["a table of the cup", openCup], ["a room of Classic Domino", openClassic()], ["a room of All Fives", openClassic("fives")]];
const AGAINST_BOTS: readonly [string, Open][] = [["Domino Poker against bots", openBots], ["Classic Domino against bots", openSolo()], ["All Fives against bots", openSolo("fives")]];

describe.each([...COUNTING, ...AGAINST_BOTS])("%s", (_, open) => {
  it("shows a gate at the seat of who wears the entrance, and their picture comes with it", async () => {
    await open([0]);
    expect([standing(), at("awaited")]).toEqual([[], ["P0"]]);
    await wait(500);
    expect([standing(), at("awaited"), at("comes"), heard]).toEqual([["P0"], [], ["P0"], ["grandEntrance"]]);
    await wait(2_700);
    expect([standing(), at("awaited"), at("comes"), all(".gateDawn")]).toEqual([[], [], [], []]);
  });

  it("shows nothing, asks for nothing and is silent where nobody wears it", async () => {
    await open([]);
    const picturesOfGate = () => pictures.asked.filter((src) => src.includes("/entrance/"));
    for (let ms = 0; ms < 9_000; ms += 500) {
      expect([standing(), at("awaited"), at("comes")]).toEqual([[], [], []]);
      await wait(500);
    }
    expect([picturesOfGate(), heard]).toEqual([[], []]);
  });
});

describe.each(COUNTING)("%s", (name, open) => {
  // A phone draws Domino Poker's table with parts of its own.
  it.each(name.includes("Classic") || name.includes("Fives") ? [false] : [false, true])("has each gate at its own player (a phone: %s), two at once at the most", async (isPhone) => {
    phone.portrait = isPhone;
    await open([0, 1, 2, 3]);
    expect(at("awaited").sort()).toEqual(["P0", "P1", "P2", "P3"]);
    await wait(600);
    const seen: string[] = [];
    for (let nth = 0; nth < 4; nth++) {
      expect(at("comes").sort()).toEqual([...standing()].sort());
      seen.push(standing().join());
      await wait(1_450);
    }
    expect(seen).toEqual(["P1", "P1,P2", "P2,P3", "P3,P0"]);
    await wait(2_700);
    expect([standing(), at("awaited"), at("comes")]).toEqual([[], [], []]);
  });

  it("is over as the first turn begins: the player is at their place at once, and the gate is gone within 260 ms", async () => {
    const { starts } = await open([1, 2]);
    await wait(700);
    expect([standing(), at("awaited")]).toEqual([["P1"], ["P2"]]);
    const player = all('[data-entrance="comes"]')[0]!;
    const isMoving = () => moving.some(({ element }) => element === player);
    expect(isMoving()).toBe(true);
    await act(async () => void (await starts!()));
    expect([at("comes"), at("awaited"), isMoving(), all(".gateDawn")]).toEqual([[], [], false, []]);
    await wait(260);
    expect(all(".gate")).toEqual([]);
    await wait(9_000);
    expect([heard.length, all(".gate, [data-entrance]")]).toEqual([1, []]);
  });
});

describe("whoever is still to come", () => {
  const nobodyIsMissing = () => expect(all("[data-entrance]")).toEqual([]);

  it("is seen, in silence and without a gate, where its pictures have not come", async () => {
    vi.resetModules();
    pictures.lost = /entrance/u;
    const { Entrances } = await import("../../components/entrance/Entrances");
    const page = roomPage();
    page.begins([1]);
    render(<main><div className="fixedStage"><div className="playerProfileWrap" /></div><Entrances opening={page.opening()} seats={[1]} /></main>);
    expect(all('[data-entrance="awaited"]')).toHaveLength(1);
    await wait(500);
    nobodyIsMissing();
    expect([all(".gate"), pictures.asked]).toEqual([[], [SHEET]]);
  });

  it("is seen when the tab is hidden, the effects are turned off or the table is left", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    const ends: readonly (() => void)[] = [
      () => (hidden.mockReturnValue(true), void document.dispatchEvent(new Event("visibilitychange"))),
      () => tableEffects.set(false)
    ];
    for (const end of ends) {
      hidden.mockReturnValue(false);
      tableEffects.set(true);
      vi.setSystemTime(BEGINS);
      await openRoom([1, 2]);
      await wait(700);
      expect([at("comes"), at("awaited")]).toEqual([["P1"], ["P2"]]);
      act(end);
      nobodyIsMissing();
      await wait(260);
      expect(all(".gate")).toEqual([]);
      cleanup();
    }
    hidden.mockReturnValue(false);
    tableEffects.set(true);
    vi.setSystemTime(BEGINS);
    await openRoom([1, 2]);
    await wait(700);
    cleanup();
    expect([moving, all(".gate")]).toEqual([[], []]);
  });

  it("is seen from the first with less motion", async () => {
    wantMotion(false);
    await openRoom([0, 1]);
    nobodyIsMissing();
    await wait(9_000);
    expect(all(".gate")).toEqual([]);
  });

  it("is not looked for on a page without its table", async () => {
    const { Entrances } = await import("../../components/entrance/Entrances");
    const page = roomPage();
    page.begins([1]);
    render(<main><Entrances opening={page.opening()} seats={[1]} /></main>);
    await wait(500);
    expect([all(".gate, [data-entrance]"), moving]).toEqual([[], []]);
    await wait(2_700);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is awaited on the phone's table as well, though the page begins with the computer's", async () => {
    const page = roomPage();
    page.begins([1]);
    const table = (): ReactElement => <MpGameTable audio={audio} labels={t} room="r1" table={page.table()} view={{ ...initialClientView, connection: "connected" }} hint={hint} ownsBot={false} onSubmitBid={noop} onSubmitMove={noop} onExitToLobby={noop} onLeaveFinishedGame={noop} />;
    render(table());
    // Each part of the page hears of it by itself.
    act(() => {
      phone.portrait = true;
      phone.hears.forEach((heard) => heard());
    });
    expect([at("awaited"), all(".mpmProfileWrap[data-entrance]").length]).toEqual([["P1"], 1]);
  });
});

describe("the pictures of the gates", () => {
  /** What a room that waits asks for on a page that has loaded nothing yet. */
  const askedBy = async (...looks: readonly (PublicLoadout | undefined)[]): Promise<string[]> => {
    vi.resetModules();
    const { EntrancePictures } = await import("../../components/entrance/Entrances");
    render(<EntrancePictures looks={looks} />);
    await wait(0);
    return pictures.asked;
  };

  it("are asked for as soon as somebody who wears an entrance is there", async () => {
    expect(await askedBy(undefined, { slam: "slam.frost" }, {})).toEqual([]);
    expect(new Set(await askedBy(undefined, GRAND, {}, GRAND))).toEqual(new Set([SHEET]));
  });

  it("are not asked for where no gate opens: with less motion, and with the effects of the tables off", async () => {
    wantMotion(false);
    expect(await askedBy(GRAND)).toEqual([]);
    wantMotion(true);
    tableEffects.set(false);
    expect(await askedBy(GRAND)).toEqual([]);
  });
});

describe("the crest in the key of the arch", () => {
  const crestOf = () => all(".gateCrest").map((crest) => crest.style.getPropertyValue("--gate-crest"));
  const crestsAsked = () => pictures.asked.filter((src) => src.includes("s=256"));

  it("is that of the player's team, and is asked for with the gate", async () => {
    render(poker(wearing([0], OWLS)));
    await wait(500);
    expect(crestOf()).toEqual([expect.stringMatching(new RegExp(`^url\\(.*/teams/crest/${OWLS}\\?s=256\\)$`, "u"))]);
    expect(crestsAsked()).toHaveLength(1);
  });

  it.each<[string, string | undefined, Switches]>([
    ["is in no team", undefined, ALL_ON],
    ["is in one while Teams is switched off", OWLS, { isSettled: true, isOn: (part) => part !== "teams" }]
  ])("is a stone of its own for who %s, and no picture is asked for", async (_, crest, switches) => {
    const board = { get: () => switches, subscribe: () => noop };
    render(<SwitchesContext.Provider value={board}>{poker(wearing([0], crest))}</SwitchesContext.Provider>);
    await wait(500);
    expect([crestOf(), crestsAsked()]).toEqual([[""], []]);
  });
});

describe("a gate moves as the graphics card can do it", () => {
  it("by transform, its parts and opacity alone, each property of an element in one motion only, and all of it is over with the gate", async () => {
    await openBots([0]);
    await wait(500);
    // What flies as it bursts is made while the player comes out of it.
    await wait(1_010);
    const parts = moving.filter(({ element }) => element.closest(".gate, [data-entrance]") !== null);
    expect(parts.length).toBeGreaterThan(130);
    const seen = new Map<Element, Set<string>>();
    for (const { element, frames, from, lasts, isEndless } of parts) {
      const moved = new Set(frames.flatMap((frame) => Object.keys(frame)).filter((key) => key !== "offset" && key !== "easing"));
      for (const property of moved) {
        expect(["transform", "translate", "scale", "opacity"]).toContain(property);
        expect(seen.get(element)?.has(property) ?? false, `${element.className}: ${property} moves once`).toBe(false);
      }
      seen.set(element, new Set([...(seen.get(element) ?? []), ...moved]));
      if (!isEndless) expect(from + lasts, element.className).toBeLessThanOrEqual(2_700);
    }
    await wait(2_000);
    expect(moving.filter(({ element }) => !document.contains(element)), "nothing moves on in what has left the page").toEqual([]);
  });
});

describe("against bots on a phone, where the gate stands over the player's tiles", () => {
  const onPhone = (): void => {
    phone.portrait = true;
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === PHONE_PORTRAIT_QUERY, addEventListener: noop, removeEventListener: noop }));
  };
  const seen = async () => {
    const awaited = at("awaited").length;
    await wait(600);
    return [awaited, standing().length];
  };

  it.each([[0.9, "is none in Domino Poker when the player bids first", 0], [0.4, "is one while the bots bid", 1]])("(drawn with %d) there %s", async (chance, _, count) => {
    vi.spyOn(Math, "random").mockReturnValue(chance);
    onPhone();
    await openBots([0]);
    expect(await seen()).toEqual([count, count]);
  });

  it("is none in Classic Domino when the player begins, and on a computer there is", async () => {
    const begins = (seed: string) => spScene(startSpMatch({ seed, level: "easy", target: 50 }), { name: "P0", avatarUrl: null, title: null, loadout: {} }).hand.myTurn;
    const seed = Array.from({ length: 40 }, (_, nth) => `s${nth}`).find(begins)!;
    await openSolo(undefined, seed)([0]);
    expect(await seen()).toEqual([1, 1]);
    cleanup();
    onPhone();
    await openSolo(undefined, seed)([0]);
    expect(await seen()).toEqual([0, 0]);
  });
});

describe("where a gate stands", () => {
  const COMPUTER = [1920, 1080] as const;
  const edges = ({ x, y }: { readonly x: number; readonly y: number }, size = 1) => [x - REACH.side * size, x + REACH.side * size, y - REACH.up * size, y + REACH.down * size];

  it("is round the player where there is room", () => {
    expect(gatePlace({ x: 900, y: 500 }, COMPUTER)).toEqual({ x: 900, y: 470 });
  });

  it("is inside the table in its corners, whatever its size", () => {
    for (const [x, y] of [[0, 0], [1920, 0], [0, 1080], [1920, 1080]] as const)
      for (const size of [1, 0.44]) {
        const [left, right, top, bottom] = edges(gatePlace({ x, y }, COMPUTER, size), size);
        expect([left! >= 0, right! <= 1920, top! >= 0, bottom! <= 1080], `${x}, ${y}, ${size}`).toEqual([true, true, true, true]);
      }
  });

  it("leaves the player's own tiles free on both sides of them", () => {
    expect(edges(gatePlace({ x: 312, y: 897 }, COMPUTER, 1, [0, 487]))[1]).toBeLessThanOrEqual(487);
    expect(edges(gatePlace({ x: 1193, y: 896 }, COMPUTER, 1, [1123, 1920]))[0]).toBeGreaterThanOrEqual(1123);
  });
});
