// @vitest-environment happy-dom
import type { DominoTile, GameState, RevealedTile } from "@domino-poker/core";
import { mulberry32 } from "@domino-poker/engine";
import { LIGHTNING_SHOWN_MS } from "@domino-poker/shared";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DominoPokerGame } from "../components/DominoPokerGame";
import { MpPlayStage } from "../components/mp/MpPlayStage";
import { safetyMove } from "../lib/bot/liveness";
import { cupTableView } from "../lib/cup/table/tableView";
import { getAppStrings } from "../lib/i18n";
import type { MpGameTableView } from "../lib/mp/gameTableView";
import { tableEffects } from "../lib/tableEffects";
import type { AudioSettings } from "../lib/useAudioSettings";
import { HAND, publicFrame, seatFrame, seatsOf, type SeatFrameInput } from "./cup/table/messages";
import { wantMotion } from "./slam/table";

/** What Lightning leaves on the tables of Domino Poker: the open tiles, the player's own charge, and the words for both. */

const phone = vi.hoisted(() => ({ portrait: false }));
vi.mock("../lib/mobileStage", async (original) => ({
  ...(await original<typeof import("../lib/mobileStage")>()),
  useIsPhonePortrait: () => phone.portrait
}));
vi.mock("../lib/bot/botBridge", () => ({
  decideBid: async () => 1,
  decideMove: async (state: GameState, seat: number) => safetyMove(state.players[seat]!, state)
}));

const labels = getAppStrings("en");
const audio = { play: vi.fn() } as unknown as AudioSettings;
const tile = (side1: number, side2: number): DominoTile => ({ side1, side2 });
const open = (seat: 0 | 1 | 2 | 3, side1: number, side2: number): RevealedTile => ({ seat, tile: tile(side1, side2) });
/** From the play of a charged tile to its strike. */
const STRIKE_AT = 555;

const words = { words: { bot: "Bot", autopilot: "Autopilot" }, moving: null, offset: 0, here: "live" } as const;
/** Aleks77 has just led; Cids, on the right, has a trump out of the hand already. */
const playing = (revealed: readonly RevealedTile[], tiles: readonly DominoTile[] = [], more: SeatFrameInput = {}): SeatFrameInput => ({
  game: { phase: "playing", currentPlayerIndex: 0, currentTrick: tiles.map((played, nth) => ({ playerIndex: (2 + nth) % 4, tile: played })), ...(revealed.length > 0 ? { revealed: [...revealed] } : {}) },
  ...more
});
const seated = (input: SeatFrameInput, chargedTile?: DominoTile): MpGameTableView => ({ ...cupTableView(seatFrame(input), words), chargedTile });
const watched = (input: SeatFrameInput): MpGameTableView => cupTableView(publicFrame(input), words);

const stage = (table: MpGameTableView) => (
  <MpPlayStage audio={audio} labels={labels} table={table} errorToast={null} onSubmitBid={vi.fn()} onSubmitMove={vi.fn()} onShowRules={vi.fn()} onShowExit={vi.fn()} />
);
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const openTiles = () => all(".revealedTile").map((each) => each.getAttribute("aria-label"));
/** The tiles that lie face down in a row, without the back an open tile keeps for its turn. */
const faceDown = () => all(".hiddenTile").filter((each) => each.closest(".revealedTile") === null).map(({ style }) => `${style.left} ${style.top}`);
const placeOf = (label: string) => all(".revealedTile").filter((each) => each.getAttribute("aria-label")!.includes(label)).map(({ style }) => `${style.left} ${style.top}`)[0];
const ownTiles = () => all(".humanTileButton, .mpmHandTile").map((each) => each.getAttribute("aria-label"));
const told = () => all("[aria-live='polite']").map((each) => each.textContent).join("");
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  wantMotion(true);
});

afterEach(() => {
  cleanup();
  phone.portrait = false;
  tableEffects.set(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("an open tile of another player on a computer", () => {
  it.each([
    ["on the left", 1, "Bot", "80px 359px"],
    ["at the top", 2, "Aleks77", "778px 119px"],
    ["on the right", 3, "Cids", "1120px 648px"]
  ] as const)("%s lies first beside the avatar, and the row is as it was but for that place", (_, seat, name, place) => {
    render(stage(seated(playing([]))));
    const before = faceDown();
    expect(before).toHaveLength(21);
    cleanup();
    render(stage(seated(playing([open(seat, 6, 4)]))));
    expect(openTiles()).toEqual([`${name}: 6-4, seen by everyone`]);
    expect(placeOf("6-4")).toBe(place);
    expect([...faceDown(), place].sort()).toEqual([...before].sort());
  });

  it.each([
    ["on the left", 1, "80px 447px", true],
    ["at the top", 2, "689px 119px", false],
    ["on the right", 3, "1120px 560px", true]
  ] as const)("%s has the next open one beside it, and it lies as the row does", (_, seat, place, lying) => {
    render(stage(seated(playing([open(seat, 6, 4), open(seat, 5, 1)]))));
    expect(placeOf("5-1")).toBe(place);
    expect(all(".revealedTile").map((each) => each.classList.contains("lying"))).toEqual([lying, lying]);
  });

  it("has its player's own material, and the player's back behind it", () => {
    render(stage(seated(playing([open(2, 6, 4)], [], { seats: seatsOf({ 2: { loadout: { material: "mat.jade", back: "back.obsidian-hex" } } }) }))));
    const [shown] = all(".revealedTile");
    expect(shown!.querySelector<HTMLElement>(".dominoTile")!.dataset.mat).toBe("jade");
    expect(shown!.querySelector("img")!.getAttribute("src")).toContain("obsidian-hex");
  });

  it("of the bottom seat is seen by a watcher too, who sees no charge anywhere", () => {
    render(stage(watched(playing([open(0, 6, 4)]))));
    expect([openTiles(), placeOf("6-4")]).toEqual([["Marta: 6-4, seen by everyone"], "493px 824px"]);
    expect(faceDown()).toHaveLength(27);
    expect(document.body.innerHTML).not.toMatch(/charge|lightning/i);
  });
});

describe("an open tile of another player on a phone", () => {
  beforeEach(() => void (phone.portrait = true));

  it.each([
    [1, ["11.8% 35.8%", "11.8% 29.56%", "11.8% 23.32%"]],
    [2, ["20.5% 22.5%", "12.72% 22.5%", "4.94% 22.5%"]],
    [3, ["88.2% 35.8%", "88.2% 29.56%", "88.2% 23.32%"]]
  ] as const)("of seat %i stands beside the avatar, and two more beside it", (seat, places) => {
    render(stage(seated(playing([open(seat, 6, 4), open(seat, 5, 5), open(seat, 1, 3)]))));
    const rounded = ["6-4", "5-5", "1-3"].map((label) => placeOf(label)!.replace(/[\d.]+/g, (number) => String(Math.round(Number(number) * 100) / 100)));
    expect(rounded).toEqual(places);
    expect(all(".hiddenTile").every((each) => each.closest(".revealedTile") !== null)).toBe(true);
  });

  it("of the bottom seat is seen by a watcher", () => {
    render(stage(watched(playing([open(0, 6, 4), open(0, 5, 5)]))));
    expect(openTiles()).toEqual(["Marta: 6-4, seen by everyone", "Marta: 5-5, seen by everyone"]);
    expect(placeOf("6-4")).not.toBe(placeOf("5-5"));
  });
});

describe.each([["a computer", false], ["a phone", true]])("on %s", (_, portrait) => {
  beforeEach(() => void (phone.portrait = portrait));

  it("three open tiles of one player are all there, and in no other place than three tiles face down were", () => {
    render(stage(seated(playing([open(3, 6, 4), open(3, 5, 5), open(3, 1, 3)]))));
    expect(openTiles()).toHaveLength(3);
    expect(faceDown()).toHaveLength(portrait ? 0 : 18);
    expect(new Set(["6-4", "5-5", "1-3"].map(placeOf)).size).toBe(3);
  });

  it("the player's own open tile stays in the hand, and its name says who sees it", () => {
    render(stage(seated(playing([open(0, 5, 3)]))));
    expect(openTiles()).toEqual([]);
    expect(ownTiles().filter((name) => name!.includes("seen"))).toEqual(["Play 5-3, seen by everyone"]);
    expect(ownTiles()).toHaveLength(HAND.length);
    expect(all("[data-revealed]").map((each) => each.dataset.revealed)).toEqual(["3-5"]);
  });

  it("the player's own charged tile has a mark, and no other", () => {
    render(stage(seated(playing([]), tile(4, 1))));
    expect(all(".chargeMark").map((mark) => mark.closest("button")!.getAttribute("aria-label"))).toEqual(["Play 4-1, Lightning"]);
    cleanup();
    render(stage(seated(playing([open(0, 4, 1)]), tile(4, 1))));
    expect(ownTiles()).toContain("Play 4-1, Lightning, seen by everyone");
  });

  it("nothing of it is at a table without Lightning", () => {
    render(stage(seated(playing([]))));
    expect(all(".chargeMark, .revealedTile, [data-revealed]")).toEqual([]);
    expect(told()).toBe("");
  });

  it("who comes in the middle of a round finds the open tiles there, and is told nothing as if it had just happened", async () => {
    render(stage(seated(playing([open(3, 6, 4)], [tile(1, 3)]))));
    expect([openTiles(), told()]).toEqual([["Cids: 6-4, seen by everyone"], ""]);
    await wait(2_000);
    expect(document.querySelector(".slamCanvas")!.hasAttribute("data-on")).toBe(false);
  });

  it("a tile opens as the charged one strikes, and not as the server tells of it", async () => {
    const { rerender } = render(stage(seated(playing([]))));
    rerender(stage(seated(playing([open(3, 6, 4)], [tile(5, 2)]))));
    await wait(STRIKE_AT - 10);
    expect([openTiles(), told()]).toEqual([[], ""]);
    await wait(30);
    expect([openTiles(), told()]).toEqual([["Cids: 6-4, seen by everyone"], "Cids: 6-4, seen by everyone"]);
    // Aleks77 wears no slam, and the tile is a plain one: it is Lightning all the same.
    expect(document.querySelector(".slamCanvas")!.hasAttribute("data-on")).toBe(true);
  });

  it("the player is told which of their own tiles it was", async () => {
    const { rerender } = render(stage(seated(playing([]))));
    rerender(stage(seated(playing([open(0, 5, 3)], [tile(5, 2)]))));
    expect(ownTiles()).toContain("Play 5-3");
    await wait(STRIKE_AT + 20);
    expect([ownTiles().includes("Play 5-3, seen by everyone"), told()]).toEqual([true, "Your 5-3 was revealed"]);
  });

  it.each([
    ["the effects are off", () => tableEffects.set(false)],
    ["less motion is asked for", () => wantMotion(false)]
  ])("it opens at once where %s", (_name, ask) => {
    ask();
    const { rerender } = render(stage(seated(playing([]))));
    rerender(stage(seated(playing([open(3, 6, 4)], [tile(5, 2)]))));
    expect([openTiles(), told()]).toEqual([["Cids: 6-4, seen by everyone"], "Cids: 6-4, seen by everyone"]);
  });

  it.each([
    ["the page is hidden", () => {
      vi.spyOn(document, "hidden", "get").mockReturnValue(true);
      document.dispatchEvent(new Event("visibilitychange"));
    }],
    ["the window changes its size", () => void window.dispatchEvent(new Event("resize"))]
  ])("it opens at once when %s in the middle of the flight", async (_name, happen) => {
    const { rerender } = render(stage(seated(playing([]))));
    rerender(stage(seated(playing([open(3, 6, 4)], [tile(5, 2)]))));
    await wait(100);
    act(happen);
    expect(openTiles()).toEqual(["Cids: 6-4, seen by everyone"]);
  });

  it("the open tile is gone as soon as its player has played it", () => {
    const { rerender } = render(stage(seated(playing([open(3, 6, 4)], [tile(6, 2)]))));
    rerender(stage(seated(playing([], [tile(6, 2), tile(6, 4)]))));
    expect(openTiles()).toEqual([]);
  });
});

describe("against the computer", () => {
  const press = (selector: string, text?: string): boolean => {
    const button = all(selector).find((one): one is HTMLButtonElement => one instanceof HTMLButtonElement && !one.disabled && one.closest("[inert]") === null && (text === undefined || one.textContent === text));
    if (button !== undefined) act(() => button.click());
    return button !== undefined;
  };
  const game = (ownsLightning: boolean | undefined) => (
    <DominoPokerGame audio={audio} difficulty="medium" humanProfile={{ avatarUrl: null, displayName: "Marta", title: null }} labels={labels} numberOfRounds={2} {...(ownsLightning === undefined ? {} : { ownsLightning })} onExitToLobby={vi.fn()} />
  );
  /** Plays the whole match, and notes each new thing seen of Lightning. */
  async function play(view: ReturnType<typeof render>, ownsLater?: boolean) {
    const seen = { charged: new Set<string>(), opened: new Set<string>(), told: new Set<string>() };
    for (let ms = 0; ms < 400_000 && document.querySelector(".winnerBanner") === null; ms += 250) {
      if (ms === 2_000 && ownsLater === true) view.rerender(game(true));
      void (press(".bidDialog .bidButton") || press(".numberDialog .numberChoices button") || press(".primaryButton", labels.continueGame) || press(".humanTileButton, .mpmHandTile"));
      await wait(250);
      for (const mark of all(".chargeMark")) seen.charged.add(mark.closest("button")!.getAttribute("aria-label")!);
      for (const name of openTiles()) seen.opened.add(name!);
      if (told() !== "") seen.told.add(told());
    }
    return { charged: [...seen.charged], opened: [...seen.opened], told: [...seen.told] };
  }
  beforeEach(() => void vi.spyOn(Math, "random").mockImplementation(mulberry32(20261223)));

  it.each([["a computer", false], ["a phone", true]])("the owner's one charged tile opens one tile of a bot, on %s", async (_, portrait) => {
    phone.portrait = portrait;
    const { charged, opened, told } = await play(render(game(true)));
    expect(charged).toHaveLength(1);
    expect(charged[0]).toMatch(/^Play \d-\d, Lightning$/);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(/^AI [123]: \d-\d, seen by everyone$/);
    expect(told).toEqual(opened);
  });

  it("the bot after the strike waits until the tile has been seen, and the next one does not", async () => {
    render(game(true));
    const played = () => all(".playedTileWithLabel").length;
    const charged = () => all(".chargeMark").length > 0;
    // Until the charge is the only thing left to press on.
    const ask = () => press(".bidDialog .bidButton") || press(".numberDialog .numberChoices button") || press(".primaryButton", labels.continueGame);
    let before = 0;
    for (let ms = 0; ms < 400_000; ms += 250) {
      const own = all(".humanTileButton.valid");
      const ofCharge = own.find((button) => button.querySelector(".chargeMark") !== null);
      before = played();
      if (!ask() && own.length > 0) act(() => (ofCharge ?? own[0]!).click());
      // A tile that may lead with either number asks which one first.
      if (press(".numberDialog .numberChoices button") || ofCharge !== undefined) if (!charged()) break;
      await wait(250);
    }
    expect([charged(), played()]).toEqual([false, before + 1]);
    await wait(LIGHTNING_SHOWN_MS - 1);
    expect([openTiles().length, played()]).toEqual([1, before + 1]);
    await wait(1);
    expect(played()).toBe(before + 2);
    await wait(1_000);
    expect(played()).toBe(before + 3);
  });

  it("there is none for who owns no Lightning, nor when it is only known in the middle of the game", async () => {
    const nothing = { charged: [], opened: [], told: [] };
    expect(await play(render(game(undefined)))).toEqual(nothing);
    cleanup();
    expect(await play(render(game(false)), true)).toEqual(nothing);
  });
});
