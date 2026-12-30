// @vitest-environment happy-dom
import type { Seat } from "@domino-poker/core/classic";
import type { PublicLoadout } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MpPlayStage } from "../../components/mp/MpPlayStage";
import { PlayerWindows } from "../../components/profile/PlayerWindows";
import { soundEffects } from "../../lib/audio/soundEffects";
import { COMET_MS } from "../../lib/eye/comet";
import type { EyeRefusal } from "../../lib/eye/refusal";
import { getAppStrings } from "../../lib/i18n";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import { HAND_ROWS, placeInRow } from "../../lib/mp/handRow";
import { REVEALED_POS } from "../../lib/mp/mobileLayout";
import type { EyePress } from "../../lib/sp/spTable";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { stubPen, wantMotion } from "../slam/table";
import { letMove, moveNothing, moving } from "../teams/moving";
import { beforeBidOf, cupTable, dealt, MATE, OPENER, opens, OWNER, playsAny, roomTable, STRANGER, strikes, untilTurnOf, type Game, type Worn } from "./games";

/** The button of Crystal Eye at the tables of rooms and of the cup, used as a player uses it. */

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../lib/mobileStage", async (original) => ({ ...(await original<object>()), useIsPhonePortrait: () => phone.portrait }));
vi.mock("../../lib/slam/picture", () => ({ loadPicture: async () => new Image() }));

const audio = { play: vi.fn() } as unknown as AudioSettings;
const labels = getAppStrings("en");
/** What the server is told. */
const openEye = vi.fn<(press: EyePress) => boolean>();
const plays = vi.fn();
const bids = vi.fn();

interface Told {
  readonly live?: boolean;
  readonly refusal?: EyeRefusal;
}
const page = (table: MpGameTableView, { live = true, refusal }: Told = {}) => (
  <PlayerWindows labels={labels} playClick={vi.fn()} table={{ play: { ownTurn: null, round: 1, over: false }, clock: null }}>
    <MpPlayStage audio={audio} labels={labels} table={table} live={live} errorToast={null} onSubmitBid={bids} onSubmitMove={plays} onOpenEye={openEye} eyeRefusal={refusal} onShowRules={vi.fn()} onShowExit={vi.fn()} />
  </PlayerWindows>
);
/** Lets `ms` go by, and what was sent for by the page come. */
const wait = (ms = 0) => act(async () => (await vi.dynamicImportSettled(), void (await vi.advanceTimersByTimeAsync(ms))));
async function shows(table: MpGameTableView, told?: Told) {
  const view = render(page(table, told));
  await wait();
  return { ...view, goesOn: async (next: MpGameTableView, now?: Told) => (view.rerender(page(next, now)), await wait()) };
}

const TABLES = [
  ["a room", roomTable],
  ["the cup", (state: Game, seat: Seat, worn?: Worn) => cupTable(state, seat, worn)]
] as const;
const SCREENS = [["a computer", false], ["a phone", true]] as const;
const EVERYWHERE = TABLES.flatMap(([where, tableOf]) => SCREENS.map(([screen, portrait]) => [where, screen, tableOf, portrait] as const));

const start = untilTurnOf(OPENER, dealt());
/** The window asks for the player's own bid. */
const bidding = beforeBidOf(OPENER);

const byName = (name: string | RegExp) => screen.queryAllByRole("button", { name });
const jewel = () => byName("Open a tile")[0]!;
const canPress = () => jewel().getAttribute("aria-disabled") === "false";
const backs = (name = "") => byName(new RegExp(`^Open tile \\d of ${name}`, "u"));
const press = (button: HTMLElement) => fireEvent.click(button);
const toasts = () => [...document.querySelectorAll(".toast")].map(({ textContent }) => textContent);
/** The backs of that player lie before the player of the page. */
function takesUp(name: string): readonly HTMLElement[] {
  press(jewel());
  if (phone.portrait) press(byName(name)[0]!);
  return backs(name);
}

/** How far the light goes from the button. */
const lightGoes = () => /^translate\([^)]+\)/u.exec(String(moving().find(({ element }) => element.className === "eyeComet")?.frames.at(-1)!.transform))?.[0];

beforeEach(() => {
  vi.useFakeTimers();
  wantMotion(false);
  phone.portrait = false;
  openEye.mockReturnValue(true);
  vi.stubGlobal("fetch", async () => Response.json({}, { status: 404 }));
  vi.spyOn(soundEffects, "play").mockImplementation(() => undefined);
  vi.spyOn(soundEffects, "loadSound").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  moveNothing();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe.each(EVERYWHERE)("in %s, on %s,", (_where, _screen, tableOf, portrait) => {
  beforeEach(() => void (phone.portrait = portrait));

  it("who has no Eye finds no button, whatever the others do with theirs", async () => {
    for (const seat of [OWNER, STRANGER]) {
      const { goesOn } = await shows(tableOf(start, seat));
      expect(document.querySelector("[class*='eyeButton']")).toBeNull();
      await goesOn(tableOf(opens(start, 2), seat));
      expect([byName("Open a tile"), document.querySelector("[class*='eyeButton']")]).toEqual([[], null]);
      cleanup();
    }
  });

  it("a press on the button and one on a back open that one, and no second press opens another", async () => {
    const { goesOn } = await shows(tableOf(start, OPENER));
    expect([canPress(), backs()]).toEqual([true, []]);
    const laid = takesUp("Aleks77");
    expect(laid).toHaveLength(start.coreState.players[OWNER]!.hand.length);
    press(laid[3]!);
    press(laid[3]!);
    press(laid[1]!);
    press(jewel());
    expect([backs(), canPress()]).toEqual([[], false]);
    await wait(COMET_MS);
    expect(openEye.mock.calls).toEqual([[{ seat: OWNER, back: 3 }]]);
    // Slow or not, the answer is the table with the open tile; the turn goes on, and the Eye is spent.
    await wait(3_000);
    await goesOn(tableOf(opens(start, 3), OPENER));
    await wait(20_000);
    press(jewel());
    expect([canPress(), backs(), jewel().title, openEye.mock.calls.length]).toEqual([false, [], "You have already opened a tile this round.", 1]);
    expect(document.querySelectorAll(".eyedTile .eyedFace")).toHaveLength(1);
  });

  it("offers the tiles that lie face down for this player, and no others", async () => {
    const seen = strikes(opens(start, 0), OWNER);
    const next = untilTurnOf(MATE, seen);
    await shows(tableOf(next, MATE));
    const { hand } = next.coreState.players[OWNER]!;
    const open = [...(roomTable(next, MATE).revealed ?? []), ...(roomTable(next, MATE).eye!.eyeTiles ?? [])].filter((one) => one.seat === OWNER);
    expect(open.length).toBeGreaterThan(0);
    expect(takesUp("Aleks77")).toHaveLength(hand.length - open.length);
  });

  it("counts a back with the eye of another team on it as any other: nobody here knows what it is", async () => {
    const theirs = dealt({ teams: [0, 0, null, 1], before: (state, seat) => (seat === STRANGER ? opens(state, 4) : state) });
    await shows(tableOf(untilTurnOf(OPENER, theirs), OPENER));
    const laid = takesUp("Aleks77");
    expect([laid.length, document.querySelectorAll(".eyedTile").length]).toEqual([theirs.coreState.players[OWNER]!.hand.length, 1]);
    if (portrait) return;
    const { left, top } = placeInRow(HAND_ROWS[2], 0);
    expect([laid[0]!.style.left, laid[0]!.style.top]).toEqual([`${left}px`, `${top}px`]);
  });

  it("waits while there is nothing to open: who has played the last of their tiles is not asked", async () => {
    // The last trick of a round, seen by the last of its four.
    const isLast = ({ coreState: { currentPlayerIndex, players, phase } }: Game, holding: number) => phase === "playing" && currentPlayerIndex === OPENER && players.filter(({ hand }) => hand.length > 0).length === holding;
    const find = (holding: number): Game => {
      for (let nth = 0; nth < 200; nth += 1) {
        let state = dealt({ seed: `last-${nth}` });
        while (state.coreState.phase === "playing" && state.coreState.currentRound === 1 && !isLast(state, holding)) state = playsAny(state);
        if (isLast(state, holding)) return state;
      }
      throw new Error("no such deal");
    };
    const { goesOn } = await shows(tableOf(find(1), OPENER));
    await wait(5_000);
    expect(canPress()).toBe(false);
    await goesOn(tableOf(find(2), OPENER));
    await wait(5_000);
    press(jewel());
    expect(portrait ? document.querySelectorAll(".eyeAsks").length : backs().length).toBe(1);
  });

  it("asks nothing for a press that was not made, and opens a mate's tile as any other", async () => {
    await shows(tableOf(start, OPENER));
    const own = takesUp("Janis");
    await wait(10_000);
    expect(openEye).not.toHaveBeenCalled();
    press(own.at(-1)!);
    await wait(COMET_MS);
    expect(openEye.mock.calls).toEqual([[{ seat: MATE, back: own.length - 1 }]]);
  });

  it("leaves the keyboard where the player has gone with it when the turn ends", async () => {
    const { goesOn } = await shows(tableOf(start, OPENER));
    press(jewel());
    const elsewhere = [...document.querySelectorAll<HTMLElement>("button")].find((one) => !one.matches(".eyeButton, .eyeTouch, .openPlayer, .humanTileButton, .mpmHandTile"))!;
    act(() => elsewhere.focus());
    await goesOn(tableOf(playsAny(start), OPENER));
    expect([backs(), document.activeElement === elsewhere]).toEqual([[], true]);
  });

  it("a press elsewhere, also on a tile of the player's own, only puts it away, and so does Escape", async () => {
    await shows(tableOf(start, OPENER));
    const own = document.querySelector<HTMLElement>(".humanTileButton.valid, .mpmHandTile.valid")!;
    const elsewhere = [() => press(own), () => press(document.querySelector<HTMLElement>(".fixedStage, .mpmStage")!), () => void fireEvent.keyDown(document.body, { key: "Escape" }), () => press(jewel())];
    for (const goes of elsewhere) {
      expect(takesUp("Aleks77").length).toBeGreaterThan(0);
      goes();
      expect([backs(), canPress(), plays.mock.calls, openEye.mock.calls]).toEqual([[], true, [], []]);
    }
    press(own);
    expect(plays.mock.calls.length + screen.queryAllByRole("dialog").length).toBe(1);
  });

  it("is put away as the turn ends in the middle, and a press that has not gone out by then does not go", async () => {
    const later = playsAny(start);
    const { goesOn } = await shows(tableOf(start, OPENER));
    const laid = takesUp("Aleks77");
    await goesOn(tableOf(later, OPENER));
    expect([backs(), canPress(), jewel().title]).toEqual([[], false, "Open a tile"]);
    // The one that was still under the finger is gone from the page.
    press(laid[0]!);
    await goesOn(tableOf(start, OPENER));
    press(takesUp("Aleks77")[0]!);
    await goesOn(tableOf(later, OPENER));
    await wait(10_000);
    expect(openEye).not.toHaveBeenCalled();
  });

  it("cannot be used while the page has lost the server, and is as the server says once it is back", async () => {
    const { goesOn } = await shows(tableOf(start, OPENER));
    press(takesUp("Aleks77")[2]!);
    await wait(COMET_MS);
    await goesOn(tableOf(start, OPENER), { live: false });
    press(jewel());
    expect([canPress(), backs()]).toEqual([false, []]);
    await goesOn(tableOf(start, OPENER));
    expect([canPress(), backs()]).toEqual([true, []]);
    await goesOn(tableOf(opens(start, 2), OPENER));
    expect(canPress()).toBe(false);
    expect(openEye).toHaveBeenCalledTimes(1);
  });

  it("is there again when the press could not go, when no answer comes, and when it is refused, which is told briefly", async () => {
    const { goesOn } = await shows(tableOf(start, OPENER));
    const presses = async () => {
      press(takesUp("Aleks77")[0]!);
      expect(canPress()).toBe(false);
      await wait(COMET_MS);
    };
    openEye.mockReturnValueOnce(false);
    await presses();
    expect([canPress(), toasts()]).toEqual([true, []]);

    await presses();
    expect(canPress()).toBe(false);
    await wait(6_000);
    expect([canPress(), toasts()]).toEqual([true, []]);

    for (const [code, said] of [
      ["eye_no_such_back", ["This tile can no longer be opened."]],
      ["eye_used", ["You have already opened a tile this round."]],
      ["ACTION_TOO_LATE", ["You can open a tile only when it is your turn."]],
      ["CUP_TABLE_TURN_PASSED", ["You can open a tile only when it is your turn."]],
      ["eye_not_owned", []],
      ["INTERNAL_ERROR", []]
    ] as const) {
      await presses();
      await goesOn(tableOf(start, OPENER), { refusal: { code } });
      expect([code, canPress(), toasts()]).toEqual([code, true, said]);
      await wait(6_000);
      expect(toasts()).toEqual([]);
    }
    expect(plays).not.toHaveBeenCalled();
  });

  it("does not tell of what was refused at the table before this one", async () => {
    await shows(tableOf(start, OPENER), { refusal: { code: "eye_used" } });
    expect(toasts()).toEqual([]);
  });

  it("waits while a finished trick is looked at", async () => {
    // The last tile of a trick that was taken by somebody who has the Eye: the next turn is theirs at once.
    let [before, after] = [start, playsAny(start)];
    const isIt = () => after.coreState.completedTricks.length > before.coreState.completedTricks.length && after.coreState.currentPlayerIndex <= MATE;
    while (!isIt()) [before, after] = [after, playsAny(after)];
    const seat = after.coreState.currentPlayerIndex as Seat;
    const { goesOn } = await shows(tableOf(before, seat));
    await goesOn(tableOf(after, seat));
    expect([canPress(), tableOf(after, seat).eye!.ownEye]).toEqual([false, "ready"]);
    await wait(5_000);
    expect(canPress()).toBe(true);
  });

  it("goes the whole way with the keyboard, and says what is to be done", async () => {
    await shows(tableOf(start, OPENER));
    const { activeElement } = document;
    expect(activeElement).toBe(document.body);
    act(() => jewel().focus());
    press(jewel());
    expect(screen.getAllByRole("status").map(({ textContent }) => textContent)).toContain("Pick a tile of another player");
    if (portrait) press(document.activeElement as HTMLElement);
    const [first] = backs();
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first!, { key: "Escape" });
    expect(document.activeElement).toBe(jewel());
    press(jewel());
    if (portrait) press(document.activeElement as HTMLElement);
    press(document.activeElement as HTMLElement);
    expect(document.activeElement).toBe(jewel());
    await wait(COMET_MS);
    expect(openEye.mock.calls).toEqual([[{ seat: MATE, back: 0 }]]);
  });

  it("is used before the bid: the window that asks for it does not hold the keyboard then, and no bid is made by a press beside a back", async () => {
    const { goesOn } = await shows(tableOf(bidding, OPENER));
    const dialog = () => screen.getByRole("dialog", { hidden: true, name: "How many tricks will you take?" });
    const bid = () => [...dialog().querySelectorAll<HTMLElement>("button")];
    /** Whether Tab goes round in the window. */
    const holds = (): boolean => (act(() => bid().at(-1)!.focus()), !fireEvent.keyDown(bid().at(-1)!, { key: "Tab" }));
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    expect([holds(), dialog().getAttribute("aria-modal")]).toEqual([false, "false"]);
    expect(takesUp("Aleks77")).toHaveLength(7);
    press(bid()[2]!);
    expect([bids.mock.calls, backs()]).toEqual([[], []]);
    press(takesUp("Aleks77")[6]!);
    await wait(COMET_MS);
    expect(openEye.mock.calls).toEqual([[{ seat: OWNER, back: 6 }]]);
    await goesOn(tableOf(opens(bidding, 6), OPENER));
    expect([holds(), dialog().getAttribute("aria-modal")]).toEqual([true, "true"]);
    press(bid()[2]!);
    expect(bids.mock.calls).toEqual([[2]]);
  });

  it("without the Eye the window that asks for the bid holds the keyboard as ever", async () => {
    await shows(tableOf(beforeBidOf(OWNER), OWNER));
    expect(screen.getByRole("dialog", { name: "How many tricks will you take?" }).getAttribute("aria-modal")).toBe("true");
  });
});

describe.each(TABLES)("on a phone, in %s,", (_where, tableOf) => {
  beforeEach(() => void (phone.portrait = true));

  it("a press on an avatar opens the backs of that player with the Eye in use, and the player's card without it", async () => {
    await shows(tableOf(start, OPENER));
    const card = () => screen.queryAllByRole("dialog").length;
    press(jewel());
    press(byName("Janis")[0]!);
    expect([backs("Janis").length, backs().length, card()]).toEqual([start.coreState.players[MATE]!.hand.length, start.coreState.players[MATE]!.hand.length, 0]);
    press(jewel());
    expect(backs()).toEqual([]);
    press(byName(/Janis/u)[0]!);
    expect(card()).toBe(1);
  });

  it("the avatars breathe while one of them is to be pressed, and no longer", async () => {
    wantMotion(true);
    stubPen();
    letMove();
    await shows(tableOf(start, OPENER));
    const breathing = () => moving().filter(({ element, endless }) => endless && element.matches(".openPlayer")).length;
    press(jewel());
    expect(breathing()).toBe(3);
    press(byName("Janis")[0]!);
    expect(breathing()).toBe(0);
    press(jewel());
    press(jewel());
    expect(breathing()).toBe(3);
    press(jewel());
    expect(breathing()).toBe(0);
  });

  it("the light goes to where the opened tile will lie", async () => {
    wantMotion(true);
    tableEffects.set(true);
    stubPen();
    letMove();
    await shows(tableOf(start, OPENER));
    await wait(1_000);
    press(takesUp("Aleks77")[4]!);
    const { cx, cy } = REVEALED_POS[2][0]!;
    const { left, top } = jewel().style;
    expect(lightGoes()).toBe(`translate(${cx * 1080 - Number.parseFloat(left)}px, ${cy * 2340 - 60 - Number.parseFloat(top)}px)`);
  });

  it("the backs that are laid out are those the player wears", async () => {
    const looks: Worn["looks"] = { [MATE]: { back: "back.amber-oak" }, [OWNER]: { back: "reward.back.frozen-crest" } as PublicLoadout };
    await shows(tableOf(start, OPENER, { looks }));
    expect(takesUp("Janis")[0]!.querySelector("img")!.getAttribute("src")).toBe("/assets/shop/back/amber-oak.svg");
    press(jewel());
    expect(takesUp("Aleks77")[0]!.querySelectorAll(".frozenTile")).toHaveLength(1);
  });
});

describe("on a computer", () => {
  it("each back answers where it lies, behind the tiles that are open", async () => {
    const seen = untilTurnOf(MATE, opens(start, 0));
    await shows(roomTable(seen, MATE));
    press(jewel());
    const places = backs("Aleks77").map(({ style }) => ({ left: Number.parseFloat(style.left), top: Number.parseFloat(style.top) }));
    // The mate of who opened it sits at 1: the owner is on the left.
    expect(places).toEqual(places.map((_, nth) => placeInRow(HAND_ROWS[1], nth + 1)));
    const drawn = [...document.querySelectorAll<HTMLElement>(".hiddenTile:not(.eyedTile *)")].map(({ style }) => `${style.left} ${style.top}`);
    for (const { left, top } of places) expect(drawn).toContain(`${left}px ${top}px`);
  });

  it("a light goes there before the server is asked, and the tile opens over the back that was pressed; in the next turn no tile is taken for it", async () => {
    wantMotion(true);
    tableEffects.set(true);
    stubPen();
    letMove();
    const { goesOn } = await shows(roomTable(start, OPENER));
    await wait(1_000);
    press(jewel());
    // The light goes from hand to hand, and in each from the avatar on.
    const firstAt = [...new Map(moving().filter(({ element }) => element.className === "eyeAnswer").map(({ element, delay }) => [element, delay])).values()];
    expect([0, 1, 7, 14].map((nth) => firstAt[nth])).toEqual([0, 40, 60, 120]);
    press(backs("Aleks77")[2]!);
    expect([lightGoes(), openEye.mock.calls.length]).toEqual(["translate(199px, -837px)", 0]);
    await wait(COMET_MS - 1);
    expect(openEye).not.toHaveBeenCalled();
    await wait(1);
    expect(openEye).toHaveBeenCalledTimes(1);
    const opened = opens(start, 2);
    await goesOn(roomTable(opened, OPENER));
    const cameFrom = () => moving().filter(({ element }) => element.className === "eyedMove").map(({ frames }) => frames[0]!.transform);
    expect(cameFrom()).toEqual([`translate(${2 * HAND_ROWS[2].right}px, ${2 * HAND_ROWS[2].down}px)`]);

    // A mate opens another of the same hand in a turn of their own: it is not this page's press.
    moveNothing();
    letMove();
    const theirs = untilTurnOf(MATE, opened);
    await goesOn(roomTable(theirs, OPENER));
    await goesOn(roomTable(opens(theirs, 0), OPENER));
    expect([document.querySelectorAll(".eyedTile .eyedFace").length > 1, cameFrom()]).toEqual([true, []]);
  });
});
