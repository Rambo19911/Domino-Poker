// @vitest-environment happy-dom
import { tileKey, tileLabel, type DominoTile } from "@domino-poker/core";
import type { Seat } from "@domino-poker/core/classic";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MpPlayStage } from "../../components/mp/MpPlayStage";
import { soundEffects } from "../../lib/audio/soundEffects";
import { getAppStrings, type Locale } from "../../lib/i18n";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { wantMotion } from "../slam/table";
import { cupTable, dealt, lastOpened, MATE, NAMES, OPENER, opens, OWNER, playsAny, roomTable, STRANGER, untilTurnOf, type Game, type Worn } from "./games";

/** A tile opened with Crystal Eye at a room's table and at the cup's: what the page of each who is there shows and says. */

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../../lib/mobileStage", async (original) => ({ ...(await original<object>()), useIsPhonePortrait: () => phone.portrait }));

const audio = { play: vi.fn() } as unknown as AudioSettings;
const stage = (table: MpGameTableView, locale: Locale = "en") => (
  <MpPlayStage audio={audio} labels={getAppStrings(locale)} table={table} errorToast={null} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onShowRules={vi.fn()} onShowExit={vi.fn()} />
);
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
/** The words come a moment after the table. */
const wordsCome = () => act(async () => void (await vi.dynamicImportSettled()));
async function shows(table: MpGameTableView, locale?: Locale) {
  const view = render(stage(table, locale));
  await wordsCome();
  return { ...view, goesOn: (next: MpGameTableView) => view.rerender(stage(next, locale)) };
}

const eyed = () => all(".eyedTile");
const names = () => eyed().map((each) => each.getAttribute("aria-label"));
const values = () => eyed().map((each) => each.querySelectorAll(".pip").length);
const ownNames = () => all(".humanTileButton, .mpmHandTile").map((each) => each.getAttribute("aria-label")!);
const news = () => all("[aria-live='polite']").map(({ textContent }) => textContent).join("");
const pipsOf = ({ side1, side2 }: DominoTile): number => side1 + side2;

const TABLES = [
  ["a room", roomTable],
  ["the cup", (state: Game, seat: Seat, worn?: Worn) => cupTable(state, seat, worn)]
] as const;
const SCREENS = [["a computer", false], ["a phone", true]] as const;
const EVERYWHERE = TABLES.flatMap(([where, tableOf]) => SCREENS.map(([screen, portrait]) => [where, screen, tableOf, portrait] as const));

const start = untilTurnOf(OPENER, dealt());
const FIRST = 0;

beforeEach(() => {
  wantMotion(false);
  vi.spyOn(soundEffects, "play").mockImplementation(() => undefined);
  vi.spyOn(soundEffects, "loadSound").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  phone.portrait = false;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each(EVERYWHERE)("in %s on %s", (_where, _screen, tableOf, portrait) => {
  beforeEach(() => void (phone.portrait = portrait));

  it("a stranger's page is the same whichever tile was opened and by whom, and names no value", async () => {
    const pages = new Set<string>();
    const tiles = new Set<string>();
    for (const back of [0, 1, 2, 3, 4, 5, 6]) {
      for (const by of [OPENER, MATE]) {
        // The mate opens in the opener's place: only who has pressed is another.
        const opened = by === OPENER ? opens(start, back) : { ...opens(start, back), eye: { ...opens(start, back).eye!, opened: opens(start, back).eye!.opened.map((use) => ({ ...use, by: MATE })) } };
        const tile = lastOpened(opened);
        tiles.add(tileKey(tile));
        await shows(tableOf(opened, STRANGER));
        const [one] = eyed();
        expect([eyed().length, one!.querySelectorAll(".dominoTile, .pip").length]).toEqual([1, 0]);
        expect(names()).toEqual([`A tile of ${NAMES[OWNER]} was opened`]);
        expect(news()).not.toMatch(/\d-\d/u);
        pages.add(document.body.innerHTML);
        cleanup();
      }
    }
    expect([tiles.size, pages.size]).toEqual([7, 1]);
  });

  it("the opener and their mate see the tile and read its value", async () => {
    const opened = opens(start, FIRST);
    const tile = lastOpened(opened);
    for (const seat of [OPENER, MATE]) {
      await shows(tableOf(opened, seat));
      expect([names(), values()]).toEqual([[`${NAMES[OWNER]} has ${tileLabel(tile)}`], [pipsOf(tile)]]);
      cleanup();
    }
  });

  it("its owner has the sign on that very tile, and reads that it was opened", async () => {
    const opened = opens(start, FIRST);
    const tile = lastOpened(opened);
    await shows(tableOf(opened, OWNER));
    const signed = all(".humanTileButton, .mpmHandTile").filter((each) => each.querySelector(".eyeSign") !== null);
    expect(signed.map((each) => each.getAttribute("aria-label"))).toEqual([expect.stringContaining(`Your tile ${tileLabel(tile)} was opened`)]);
    expect(ownNames().filter((name) => name.includes("was opened"))).toHaveLength(1);
    expect(signed[0]!.querySelectorAll(".dominoTile .pip")).toHaveLength(pipsOf(tile));
  });

  it("says it once as it happens, and nothing of what was open before the page was", async () => {
    const opened = opens(start, FIRST);
    const label = tileLabel(lastOpened(opened));
    for (const [seat, said] of [[MATE, `${NAMES[OWNER]} has ${label}`], [OWNER, `Your tile ${label} was opened`], [STRANGER, `A tile of ${NAMES[OWNER]} was opened`]] as const) {
      const page = await shows(tableOf(start, seat));
      page.goesOn(tableOf(opened, seat));
      await wordsCome();
      expect(news()).toBe(said);
      cleanup();
      await shows(tableOf(opened, seat));
      expect(news()).toBe("");
      cleanup();
    }
  });

  it("shows the same after the page was loaded again", async () => {
    const opened = opens(start, FIRST);
    for (const seat of [OPENER, MATE, OWNER, STRANGER] as const) {
      const page = await shows(tableOf(start, seat));
      page.goesOn(tableOf(opened, seat));
      await wordsCome();
      const live = all(".eyedTile, .hiddenTile").map(({ outerHTML }) => outerHTML);
      cleanup();
      await shows(tableOf(opened, seat));
      expect(all(".eyedTile, .hiddenTile").map(({ outerHTML }) => outerHTML), String(seat)).toEqual(live);
      cleanup();
    }
  });

  it("nothing is left of it once the tile is played", async () => {
    let state = untilTurnOf(OWNER, opens(start, FIRST));
    const tile = lastOpened(state);
    const page = await shows(tableOf(state, STRANGER));
    while (state.coreState.players[OWNER]!.hand.some((held) => tileKey(held) === tileKey(tile))) state = untilTurnOf(OWNER, playsAny(state));
    page.goesOn(tableOf(state, STRANGER));
    expect(eyed()).toEqual([]);
    expect(document.body.innerHTML).not.toContain("eyeSign");
  });

  it("a table where nobody has opened anything has nothing of it", async () => {
    await shows(tableOf(start, STRANGER));
    expect(document.body.innerHTML).not.toMatch(/eye/iu);
  });
});

describe("who only watches the cup", () => {
  it.each(SCREENS)("on %s is told no more than a stranger", async (_screen, portrait) => {
    phone.portrait = portrait;
    const pages = new Set<string>();
    for (const back of [0, 1, 2, 3, 4, 5, 6]) {
      await shows(cupTable(opens(start, back), null));
      expect([names(), values()]).toEqual([[`A tile of ${NAMES[OWNER]} was opened`], [0]]);
      pages.add(document.body.innerHTML);
      cleanup();
    }
    expect(pages.size).toBe(1);
  });
});
