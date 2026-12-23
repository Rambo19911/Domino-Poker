// @vitest-environment happy-dom
import type { RevealedTile } from "@domino-poker/core";
import { CLASSIC_CONFIG, type Seat, type Tile } from "@domino-poker/core/classic";
import { LIGHTNING_SHOWN_MS } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useReducer } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClassicScreen } from "../../components/classic/ClassicScreen";
import { ClassicTable } from "../../components/classic/ClassicTable";
import { ClassicRoomsScreen } from "../../components/classic/rooms/ClassicRoomsScreen";
import { spStep, startSpMatch, type SpMatch } from "../../lib/classic/spMatch";
import { BOT_PAUSE_MS, botPause } from "../../lib/classic/useClassicSp";
import { classicTexts } from "../../lib/classic/texts";
import { markTutorialUsed } from "../../lib/classic/tutorial/firstMatch";
import { getAppStrings } from "../../lib/i18n";
import { LiveConnectionProvider } from "../../lib/live/LiveConnection";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { fakeConnection } from "../live/fakeServer";
import { blocking, humanToPlay, tile, withCharge } from "./fixtures";
import { eventFrame, human, listFrame, playingTable, roomFrame, roundOverTable, stateFrame, summary } from "./rooms/frames";

/** What Lightning leaves on a table of Classic Domino, in a room and against the computer: the open tiles, the player's own charge, and the words for both. */

const labels = getAppStrings("en");
const audio = { play: vi.fn() } as unknown as AudioSettings;
const noop = (): void => undefined;
/** From the play of a charged tile to its strike. */
const STRIKE_AT = 555;

const screenIs = ({ phone = false, motion = true } = {}): void =>
  void vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("portrait") ? phone : query.includes("reduced-motion") && !motion, addEventListener: noop, removeEventListener: noop }));
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const names = (selector: string) => all(selector).map((each) => each.getAttribute("aria-label"));
const openTiles = () => names(".revealedTile");
/** The tiles that lie face down in a row, without the back an open tile keeps for its turn. */
const faceDown = () => all(".hiddenTile, .classicBack").filter((each) => each.closest(".revealedTile") === null).map(({ style }) => `${style.left} ${style.top}`);
const placeOf = (label: string) => all(".revealedTile").filter((each) => each.getAttribute("aria-label")!.includes(label)).map(({ style }) => [style.left, style.top, style.width, style.height].map((side) => String(Math.round(Number.parseFloat(side) * 10) / 10)).join(" "))[0];
const told = () => all("[aria-live='polite']:not(.classicVerdict)").map((each) => each.textContent).join("");
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const canvasIsOn = () => document.querySelector(".slamCanvas")!.hasAttribute("data-on");

beforeEach(() => {
  localStorage.clear();
  markTutorialUsed();
  vi.useFakeTimers();
  vi.setSystemTime(10_000);
  screenIs();
});

afterEach(() => {
  cleanup();
  tableEffects.set(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = (seat: Seat, side1: number, side2: number): RevealedTile<Tile> => ({ seat, tile: tile(side1, side2) });
const HAND = [tile(6, 3), tile(1, 2), tile(0, 5)];
const COUNTS = [3, 6, 5, 4] as const;
const LINE = [{ left: 6, right: 6, seat: 2 }, { left: 6, right: 4, seat: 3 }, { left: 4, right: 5, seat: 2 }] as const;

/** A room of four people: Marta, Ben, Aleks77 and Cids. */
function room({ you = 0 }: { readonly you?: Seat | null } = {}) {
  const seats = [human("Marta"), human("Ben"), human("Aleks77", { loadout: { material: "mat.jade", back: "back.obsidian-hex" } }), human("Cids")] as const;
  const world = fakeConnection();
  render(
    <LiveConnectionProvider connection={world.connection} token="token-1">
      <ClassicRoomsScreen account={{ identity: "u", guest: false, player: { kind: "guest" }, balance: 0, refresh: noop }} labels={labels} locale="en" audio={audio} onExit={noop} />
    </LiveConnectionProvider>
  );
  act(() => void world.last().up());
  const emit = (frame: object) => act(() => world.last().emit(frame));
  if (you === null) {
    emit(listFrame([summary({ state: "PLAYING", seats })]));
    act(() => void fireEvent.click(all(".classicRoomWatch")[0]!));
  }
  emit(roomFrame({ state: "PLAYING", seats }, you));
  /** The table with the line's first `tiles`. */
  const table = (tiles: number, { revealed = [], charged, round = 1, counts = COUNTS }: Moment = {}) =>
    playingTable({ round }, {
      line: { tiles: LINE.slice(0, tiles), first: 0 },
      handCounts: [...counts] as [number, number, number, number],
      hand: you === null ? undefined : HAND,
      turn: 1,
      ...(revealed.length === 0 ? {} : { revealed: [...revealed] }),
      ...(charged === undefined ? {} : { chargedTile: charged })
    });
  const played = (tiles: number) => ({ type: "PLAYED", seat: LINE[tiles - 1]!.seat, tile: tile(LINE[tiles - 1]!.left, LINE[tiles - 1]!.right), end: "right", source: "player" }) as const;
  return {
    emit,
    /** What the server tells of a table it was not asked about: nothing has just happened. */
    find: (tiles: number, moment?: Moment) => emit(stateFrame(table(tiles, moment), you)),
    /** The line's last tile has just been played. */
    play: (tiles: number, moment?: Moment, passes: readonly Seat[] = []) => emit(eventFrame([played(tiles), ...passes.map((seat) => ({ type: "PASSED", seat }) as const)], table(tiles, moment), you)),
    /** It ended the round, which nobody could go on with. */
    block: (tiles: number, hands: readonly (readonly Tile[])[], passes: readonly Seat[]) =>
      emit(
        eventFrame(
          [played(tiles), ...passes.map((seat) => ({ type: "PASSED", seat }) as const)],
          roundOverTable({ phase: { kind: "roundOver", nextLead: 1, result: { kind: "blocked", winner: 1, gain: 9, hands, line: { tiles: LINE.slice(0, tiles), first: 0 } } as never } }),
          you
        )
      )
  };
}

interface Moment {
  readonly revealed?: readonly RevealedTile<Tile>[];
  readonly charged?: Tile;
  readonly round?: number;
  readonly counts?: readonly number[];
}

describe("another player's open tile on a computer", () => {
  it.each([
    ["on the left", 1, "Ben", "80 363 144 72"],
    ["at the top", 2, "Aleks77", "782 119 72 144"],
    ["on the right", 3, "Cids", "1120 652 144 72"]
  ] as const)("%s lies first beside the avatar, and the others lie where they did", (_, seat, name, place) => {
    const table = room();
    table.find(2);
    const before = faceDown();
    expect(before).toHaveLength(15);
    table.find(2, { revealed: [open(seat, 6, 4)] });
    expect([openTiles(), placeOf("6-4")]).toEqual([[`${name}: 6-4, seen by everyone`], place]);
    expect(faceDown()).toHaveLength(14);
    expect(before).toEqual(expect.arrayContaining(faceDown()));
  });

  it("has its player's own material, and the player's back behind it", () => {
    room().find(2, { revealed: [open(2, 6, 4)] });
    const [shown] = all(".revealedTile");
    expect(shown!.querySelector<HTMLElement>(".classicTile")!.dataset.mat).toBe("jade");
    expect(shown!.querySelector("img")!.getAttribute("src")).toContain("obsidian-hex");
  });
});

describe.each([["a computer", false], ["a phone", true]])("in a room, on %s", (_, phone) => {
  beforeEach(() => screenIs({ phone }));

  it("three open tiles of one player are all there, each in a place of its own", () => {
    room().find(2, { revealed: [open(3, 6, 4), open(3, 5, 5), open(3, 1, 3)] });
    expect(openTiles()).toEqual(["6-4", "5-5", "1-3"].map((label) => `Cids: ${label}, seen by everyone`));
    expect(faceDown()).toHaveLength(12);
    expect(new Set(["6-4", "5-5", "1-3"].map(placeOf)).size).toBe(3);
  });

  it("the player's own open tile stays in the hand, its name says who sees it, and so it is with the charged one", () => {
    const table = room();
    table.find(2, { revealed: [open(0, 1, 2)], charged: tile(6, 3) });
    expect([openTiles(), names(".classicHandTile")]).toEqual([[], ["Play 0-5", "Play 1-2, seen by everyone", "Play 6-3, Lightning"]]);
    expect(all("[data-revealed]").map((each) => each.dataset.revealed)).toEqual(["1-2"]);
    expect(names(":has(> .chargeMark)")).toEqual(["Play 6-3, Lightning"]);
  });

  it("nothing of it is at a table without Lightning", () => {
    room().find(2);
    expect([all(".chargeMark, .revealedTile, [data-revealed]"), told()]).toEqual([[], ""]);
  });

  it("a watcher sees every open tile, also at the bottom, and nothing of a charge", () => {
    const table = room({ you: null });
    table.find(2, { revealed: [open(0, 2, 4), open(3, 6, 4)] });
    expect(openTiles().sort()).toEqual(["Cids: 6-4, seen by everyone", "Marta: 2-4, seen by everyone"]);
    expect(all(".revealedTile").some((each) => each.closest("[aria-hidden='true']") !== null)).toBe(false);
    expect(faceDown()).toHaveLength(16);
    expect(document.body.innerHTML).not.toMatch(/charge|lightning/iu);
  });

  it("a watcher is told whose tile it was, at the bottom too", async () => {
    const table = room({ you: null });
    table.find(2);
    table.play(3, { revealed: [open(0, 2, 4)] });
    await wait(STRIKE_AT + 20);
    expect([openTiles(), told()]).toEqual([["Marta: 2-4, seen by everyone"], "Marta: 2-4, seen by everyone"]);
  });

  it("who sits elsewhere sees it beside the same player, in the place that player has at their table", () => {
    const table = room({ you: 1 });
    table.find(2, { revealed: [open(2, 6, 4)] });
    expect(all(".classicSeat[data-seat='1'] .revealedTile").map((each) => each.getAttribute("aria-label"))).toEqual(["Aleks77: 6-4, seen by everyone"]);
  });

  it("who comes in the middle of a round, and who comes back, finds the open tiles there: nothing strikes and nothing is told", async () => {
    const table = room();
    table.find(2, { revealed: [open(3, 6, 4)] });
    expect([openTiles(), told()]).toEqual([["Cids: 6-4, seen by everyone"], ""]);
    await wait(2_000);
    // The link was lost while another was turned up.
    table.find(3, { revealed: [open(3, 6, 4), open(1, 5, 5)] });
    expect(openTiles()).toHaveLength(2);
    await wait(100);
    expect(canvasIsOn()).toBe(false);
  });

  it("a tile opens as the charged one strikes, and not as the server tells of it", async () => {
    const table = room();
    table.find(2);
    table.play(3, { revealed: [open(3, 6, 4)] });
    await wait(STRIKE_AT - 10);
    expect([openTiles(), told()]).toEqual([[], ""]);
    await wait(30);
    // Aleks77 wears no slam, and the tile is a plain one: it is Lightning all the same.
    expect([openTiles(), told(), canvasIsOn()]).toEqual([["Cids: 6-4, seen by everyone"], "Cids: 6-4, seen by everyone", true]);
  });

  it("the player is told which of their own tiles it was", async () => {
    const table = room();
    table.find(2);
    table.play(3, { revealed: [open(0, 1, 2)] });
    expect(names(".classicHandTile")).toContain("Play 1-2");
    await wait(STRIKE_AT + 20);
    expect([names(".classicHandTile").includes("Play 1-2, seen by everyone"), told()]).toEqual([true, "Your 1-2 was revealed"]);
  });

  it.each([
    ["the effects are off", () => tableEffects.set(false)],
    ["less motion is asked for", () => screenIs({ phone, motion: false })]
  ])("it opens at once where %s", (_name, ask) => {
    ask();
    const table = room();
    table.find(2);
    table.play(3, { revealed: [open(3, 6, 4)] });
    expect([openTiles(), told()]).toEqual([["Cids: 6-4, seen by everyone"], "Cids: 6-4, seen by everyone"]);
  });

  it("is gone as soon as its player has played it, and with the round", () => {
    const table = room();
    table.find(1, { revealed: [open(3, 6, 4), open(1, 5, 5)] });
    table.play(2, { revealed: [open(1, 5, 5)] });
    expect(openTiles()).toEqual(["Ben: 5-5, seen by everyone"]);
    table.find(0, { round: 2, counts: [7, 7, 7, 7] });
    expect(openTiles()).toEqual([]);
  });

  it("stays open while a blocked table's passes are told, until every hand is laid open", async () => {
    const table = room();
    table.find(2, { revealed: [open(1, 5, 5)] });
    table.block(3, [HAND, [tile(5, 5)], [tile(4, 4)], [tile(3, 3)]], [3, 0]);
    expect([openTiles(), all(".classicOpen")]).toEqual([["Ben: 5-5, seen by everyone"], []]);
    await wait(CLASSIC_CONFIG.passPauseMs + 100);
    expect([openTiles(), all(".classicOpen")]).toEqual([["Ben: 5-5, seen by everyone"], []]);
    await wait(CLASSIC_CONFIG.passPauseMs + 1_000);
    expect([openTiles(), all(".classicOpen").length]).toEqual([[], 6]);
  });
});

describe("an open tile on a phone", () => {
  it("stands in the row under its player's avatar, large enough for its pips, and the row stays in the middle", () => {
    screenIs({ phone: true });
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    const table = room();
    table.find(2, { revealed: [open(2, 6, 4)] });
    // Five tiles: one of 22, four of 9, and 2 between any two.
    expect(placeOf("6-4")).toBe("162 215 22 40");
    expect(faceDown().filter((place) => Number.parseFloat(place) > 150 && Number.parseFloat(place) < 240).map((place) => Math.round(Number.parseFloat(place)))).toEqual([186, 197, 208, 219]);
  });
});

describe("against the computer", () => {
  function Table({ initial }: { readonly initial: SpMatch }) {
    const [match, step] = useReducer(spStep, initial);
    return <ClassicTable match={match} act={step} me={{ name: "Marta", avatarUrl: null, title: null }} player={{ kind: "guest" }} t={classicTexts("en")} labels={labels} locale="en" audio={audio} onPlayAgain={noop} onLeave={noop} />;
  }
  const tap = (name: string) => act(() => void fireEvent.click(all("button").find((button) => button.getAttribute("aria-label") === name)!));

  it.each([["a computer", false], ["a phone", true]])("the player's charged tile opens one of a bot, on %s", async (_, phone) => {
    screenIs({ phone });
    render(<Table initial={withCharge(humanToPlay(), tile(5, 6))} />);
    expect(names(":has(> .chargeMark)")).toEqual(["Play 5-6, Lightning"]);
    tap("Play 5-6, Lightning");
    expect([openTiles(), all(".chargeMark")]).toEqual([[], []]);
    await wait(STRIKE_AT + 20);
    expect(openTiles()).toHaveLength(1);
    expect(openTiles()[0]).toMatch(/^AI [123]: \d-\d, seen by everyone$/u);
    expect(told()).toBe(openTiles()[0]);
  });

  it("the tile that ends the round opens none: the result shows them all", async () => {
    render(<Table initial={withCharge(blocking([tile(2, 2)]), tile(0, 3))} />);
    tap("Play 0-3, Lightning");
    await wait(STRIKE_AT + 100);
    expect(openTiles()).toEqual([]);
  });

  const game = (ownsLightning: boolean, seed = "lightning-1") => <ClassicScreen me={{ name: "Marta", avatarUrl: null, title: null }} player={{ kind: "guest" }} labels={labels} locale="en" audio={audio} level="easy" target={300} seed={seed} ownsLightning={ownsLightning} onExit={noop} />;
  const marks = () => all(".chargeMark").length;

  it("is for who owns it as the match begins, and for nobody who comes to own it in the middle", () => {
    const view = render(game(false));
    view.rerender(game(true));
    expect(marks()).toBe(0);
    cleanup();
    render(game(true)).rerender(game(false));
    expect(marks()).toBe(1);
  });

  const lineCount = () => all(".classicLine .classicTile").length;

  it("the next bot plays the very tile it opened, once that has been seen", async () => {
    render(game(true, "seen-20"));
    for (let waited = 0; all(".classicHandTile.can").length === 0 && waited < 20; waited += 1) await wait(BOT_PAUSE_MS);
    tap("Play 3-6, Lightning");
    const tiles = lineCount();
    await wait(LIGHTNING_SHOWN_MS - 1);
    expect([openTiles(), lineCount()]).toEqual([["AI 1: 1-3, seen by everyone"], tiles]);
    await wait(1);
    expect([openTiles(), lineCount()]).toEqual([[], tiles + 1]);
    // The bot after it takes no longer than ever.
    await wait(BOT_PAUSE_MS);
    expect(lineCount()).toBeGreaterThan(tiles + 1);
  });

  it("a bot waits for the tile only after a strike that opened one, and the passes told since count", () => {
    const struck = spStep(withCharge(humanToPlay(), tile(5, 6)), { type: "tap", tile: tile(5, 6) });
    expect(struck.revealed).toHaveLength(1);
    expect(botPause(struck)).toBe(LIGHTNING_SHOWN_MS);
    const passed = spStep({ ...struck, beat: { kind: "pass", seats: [1] } }, { type: "passShown" });
    expect(botPause(passed)).toBe(Math.max(BOT_PAUSE_MS, LIGHTNING_SHOWN_MS - CLASSIC_CONFIG.passPauseMs));

    const charged = withCharge(humanToPlay(), tile(5, 6));
    const { phase } = charged.game;
    if (phase.kind !== "playing") throw new Error("no round in play");
    const others = phase.hands.flatMap((hand, seat) => (seat === 0 ? [] : hand.map((held) => ({ seat: seat as Seat, tile: held }))));
    const allOpen = { ...charged, revealed: others, game: { ...charged.game, lightning: { ...charged.game.lightning!, revealed: others } } };
    expect(botPause(spStep(allOpen, { type: "tap", tile: tile(5, 6) }))).toBe(BOT_PAUSE_MS);
    expect(botPause(startSpMatch({ level: "easy", target: 100, seed: "seen-20" }))).toBe(BOT_PAUSE_MS);
  });

  it("is not in the browser's first match, which may show the tutorial", () => {
    localStorage.clear();
    render(game(true));
    expect(marks()).toBe(0);
  });

  it("deals the same tiles with it and without", () => {
    const hand = () => names(".classicHandTile").map((name) => name!.replace(", Lightning", ""));
    render(game(false));
    const without = hand();
    cleanup();
    render(game(true));
    expect(hand()).toEqual(without);
  });

  it("a tile open as the round is blocked stays open while the passes are told, and then all are", () => {
    const start = blocking([tile(2, 2)]);
    const lightning = { seed: "fixture:lightning", charges: [], revealed: [open(1, 2, 2)] };
    const before = { ...start, game: { ...start.game, lightning }, revealed: lightning.revealed };
    const steps = [{ type: "tap", tile: tile(0, 3) }, { type: "passShown" }, { type: "passShown" }, { type: "passShown" }, { type: "passShown" }] as const;
    const shown = steps.map((_, nth) => {
      const { unmount } = render(<Table initial={steps.slice(0, nth + 1).reduce<SpMatch>(spStep, before)} />);
      const seen = [openTiles(), all(".classicOpen").length > 0];
      unmount();
      return seen;
    });
    expect(shown).toEqual([...steps.slice(1).map(() => [["AI 1: 2-2, seen by everyone"], false]), [[], true]]);
  });

  it("a charge that is not played is there in the next round, on a tile of the new hand", () => {
    const passes = Array.from({ length: 4 }, () => ({ type: "passShown" }) as const);
    const blocked = [{ type: "tap", tile: tile(0, 3) } as const, ...passes].reduce(spStep, withCharge(blocking([tile(2, 2)]), tile(6, 6)));
    render(<Table initial={blocked} />);
    expect([all(".classicVerdict").length, marks()]).toEqual([1, 0]);
    act(() => void fireEvent.click(all(".classicNext")[0]!));
    expect(all(".classicHandTile")).toHaveLength(7);
    expect(names(":has(> .chargeMark)")).toEqual([expect.stringMatching(/^Play \d-\d, Lightning$/u)]);
  });
});

