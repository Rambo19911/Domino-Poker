// @vitest-environment happy-dom
import { createNewGame, makeBid } from "@domino-poker/core";
import type { MatchState } from "@domino-poker/core/classic";
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { botTurn, HUMAN, pauseOf, spStep, startSpMatch, type SpMatch } from "../../lib/classic/spMatch";
import { playableTiles, spScene } from "../../lib/classic/spView";
import { botsOpening, classicBotsOpening, type Opening } from "../../lib/entrance/opening";
import { useEntrances, type Gate } from "../../lib/entrance/useEntrances";
import { tableEffects } from "../../lib/tableEffects";
import { bot, free, human } from "../classic/rooms/frames";
import { wantMotion } from "../slam/table";
import { AHEAD, BEGINS, classicPage, cupPage, GRAND, roomPage, type Page, type Worn } from "./tables";

/** When the gates of a table's players open on the page of one of them, and when none does. */

let isHidden = false;
/** Every gate that has begun: the ms since the countdown did, and the seat. */
let begun: string[] = [];
let gates: Gate[] = [];
/** The pictures of a gate have come. */
let isReady = true;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(BEGINS);
  wantMotion(true);
  [isHidden, isReady, begun, gates] = [false, true, [], []];
  vi.spyOn(document, "hidden", "get").mockImplementation(() => isHidden);
});

afterEach(() => {
  cleanup();
  tableEffects.set(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The table on the screen. */
function look(first: Opening | null) {
  const onGate = (gate: Gate): void => {
    begun.push(`${Date.now() - BEGINS}: ${gate.seat}${gate.isOwn ? " own" : ""}`);
    gates.push(gate);
  };
  const view = renderHook(({ opening }) => useEntrances(opening, () => isReady, onGate), { initialProps: { opening: first }, wrapper: StrictMode });
  return {
    show: (opening: Opening | null) => view.rerender({ opening }),
    awaited: () => view.result.current.awaited,
    standing: () => view.result.current.gates.map(({ seat }) => seat),
    leave: () => view.unmount()
  };
}
const wait = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));
const hide = (hidden: boolean): void => {
  isHidden = hidden;
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
};
/** The page hears that the countdown begins, and shows the table. */
function open(page: Page, worn: Worn, late = 0) {
  vi.setSystemTime(BEGINS + late);
  page.begins(worn, late);
  return look(page.opening());
}

const TABLES: readonly [string, () => Page][] = [
  ["a room of Domino Poker", roomPage],
  ["a table of the cup", cupPage],
  ["a room of Classic Domino", () => classicPage()],
  ["a room of All Fives", () => classicPage({ rules: "fives" })]
];

describe.each(TABLES)("%s", (_, newPage) => {
  it("opens a gate for each who wears it, once, one after another, the player's own last", () => {
    const page = newPage();
    const table = open(page, [0, 1, 2, 3]);
    expect(table.awaited()).toEqual([1, 2, 3, 0]);
    // Each message brings the whole table anew.
    for (const after of [300, 600, 2_000, 4_000, 7_000]) {
      wait(BEGINS + after - Date.now());
      page.again([0, 1, 2, 3], after);
      table.show(page.opening());
    }
    wait(BEGINS + 9_900 - Date.now());
    expect(begun).toEqual(["500: 1", "1950: 2", "3400: 3", "4850: 0 own"]);
    expect([table.awaited(), table.standing()]).toEqual([[], []]);
  });

  it("opens them by the clock of the table, not from when the page has heard of it", () => {
    open(newPage(), [0, 1], 300);
    wait(9_000);
    expect(begun).toEqual(["500: 1", "1950: 0 own"]);
  });

  it("opens none for a bot", () => {
    const page = newPage();
    page.begins([0, 1], 0, 2);
    look(page.opening());
    wait(9_000);
    expect(begun).toEqual(["500: 1", "1950: 0 own"]);
  });

  it("plays nothing on a page loaded again in the countdown", () => {
    for (const after of [2_000, 5_000]) {
      const page = newPage();
      vi.setSystemTime(BEGINS + after);
      page.again([0, 1], after);
      const table = look(page.opening());
      wait(60_000);
      expect([begun, table.awaited()]).toEqual([[], []]);
    }
  });

  it("plays nothing for who takes a seat later, and nothing for the one who has left it", () => {
    const page = newPage();
    const table = open(page, [1, 2]);
    wait(1_000);
    page.again([0, 1, 2], 1_000, 2);
    table.show(page.opening());
    wait(8_000);
    expect(begun).toEqual(["500: 1"]);
    expect(table.awaited()).toEqual([]);
  });

  it("ends the gates as the game begins, and none opens after that", () => {
    const page = newPage();
    const table = open(page, [0, 1, 2]);
    wait(2_000);
    expect([table.standing(), gates.map(({ signal }) => signal.aborted)]).toEqual([[1, 2], [false, false]]);
    page.starts([0, 1, 2]);
    table.show(page.opening());
    expect([table.awaited(), gates.map(({ signal }) => signal.aborted)]).toEqual([[], [true, true]]);
    wait(259);
    expect(table.standing(), "they fade").toEqual([1, 2]);
    wait(1);
    expect(table.standing()).toEqual([]);
    wait(20_000);
    expect(begun).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a page that nobody looks at, or that shows no effects", () => {
  it("plays nothing in a hidden tab, and does not make up for it", () => {
    isHidden = true;
    const table = open(roomPage(), [0, 1]);
    expect(table.awaited()).toEqual([]);
    wait(1_000);
    hide(false);
    wait(8_000);
    expect(begun).toEqual([]);
  });

  it("ends as the tab is hidden, and does not go on when it is seen again", () => {
    const table = open(roomPage(), [0, 1, 2]);
    wait(1_000);
    hide(true);
    expect([gates.map(({ signal }) => signal.aborted), table.awaited()]).toEqual([[true], []]);
    hide(false);
    wait(9_000);
    expect(begun).toEqual(["500: 1"]);
  });

  it("plays nothing for who wants less motion", () => {
    wantMotion(false);
    const table = open(roomPage(), [0, 1]);
    expect(table.awaited()).toEqual([]);
    wait(9_000);
    expect(begun).toEqual([]);
  });

  it("opens no further gate once less motion is wanted", () => {
    open(roomPage(), [0, 1]);
    wait(1_000);
    wantMotion(false);
    wait(9_000);
    expect(begun).toEqual(["500: 1"]);
  });

  it("plays nothing where the effects of the tables are off, and ends as they are turned off", () => {
    open(roomPage(), [0, 1]);
    wait(1_000);
    act(() => tableEffects.set(false));
    expect(gates.map(({ signal }) => signal.aborted)).toEqual([true]);
    cleanup();
    expect(open(roomPage(), [0, 1]).awaited()).toEqual([]);
    wait(9_000);
    expect(begun).toEqual(["500: 1"]);
  });

  it("leaves nothing behind when the table is left", () => {
    const unsubscribe = vi.fn();
    const subscribe = vi.spyOn(tableEffects, "subscribe").mockReturnValue(unsubscribe);
    const listen = vi.spyOn(document, "addEventListener");
    const table = open(roomPage(), [0, 1, 2]);
    wait(2_000);
    table.leave();
    expect([gates.map(({ signal }) => signal.aborted), vi.getTimerCount()]).toEqual([[true, true], 0]);
    expect(unsubscribe).toHaveBeenCalledTimes(subscribe.mock.calls.length);
    const heard = listen.mock.calls.filter(([type]) => type === "visibilitychange").map(([, , how]) => (how as AddEventListenerOptions).signal?.aborted);
    expect(heard.length).toBeGreaterThan(0);
    expect(heard).not.toContain(false);
    expect(heard).not.toContain(undefined);
  });
});

describe("a page that is late", () => {
  it("opens the first gate at once, and the others behind it", () => {
    open(cupPage(), [0, 1], 1_500);
    wait(9_000);
    expect(begun).toEqual(["1500: 1", "2950: 0 own"]);
  });

  it("opens none once the first one is more than a second late", () => {
    const table = open(cupPage(), [0, 1], 1_501);
    wait(9_000);
    expect([begun, table.awaited()]).toEqual([[], []]);
  });

  it("leaves out a gate whose time the computer has slept through", () => {
    const table = open(roomPage(), [0, 1]);
    wait(1_000);
    vi.setSystemTime(BEGINS + 6_000);
    wait(1_000);
    expect([begun, table.awaited()]).toEqual([["500: 1"], []]);
  });

  // A room of Domino Poker counts by the device's own clock.
  it.each([
    ["is behind", -5_000, ["-4500: 1", "-3050: 0 own"]],
    ["is ahead", 4_000, ["4000: 1", "5450: 0 own"]],
    ["is far ahead: the viewer's own is the one that is left", 6_500, ["6500: 0 own"]],
    ["says the game is about to begin", 8_000, []]
  ])("opens them in a room as well when the device's clock %s", (_, wrong, expected) => {
    open(roomPage(), [0, 1], wrong);
    wait(9_000);
    expect(begun).toEqual(expected);
  });
});

describe("a room of Classic Domino that counts more than once", () => {
  const person = (name: string) => human(name, { loadout: GRAND });

  /** c leaves a second after the first countdown has begun, and d sits down 100 ms later. */
  function newcomer(isSeenWaiting: boolean) {
    const page = classicPage();
    page.hear({ state: "COUNTDOWN", startsAt: BEGINS + 10_000 + AHEAD, seats: [person("a"), person("b"), person("c"), bot] });
    const table = look(page.opening());
    wait(1_000);
    page.hear({ state: "WAITING", seats: [person("a"), person("b"), free, bot] }, BEGINS + 1_000);
    if (isSeenWaiting) table.show(page.opening());
    const between = [table.awaited(), gates.map(({ signal }) => signal.aborted)];
    wait(100);
    page.hear({ state: "COUNTDOWN", startsAt: BEGINS + 11_100 + AHEAD, seats: [person("a"), person("b"), person("d"), bot] }, BEGINS + 1_100);
    table.show(page.opening());
    return { table, between };
  }

  it("lets in only who was not in yet when somebody leaves and another one sits down", () => {
    const { table, between } = newcomer(true);
    expect(between, "nobody is awaited at a table that waits").toEqual([[], [true]]);
    wait(300);
    expect(table.awaited(), "the end of the first countdown does not reach into the second").toEqual([2, 0]);
    wait(9_000);
    expect(begun).toEqual(["500: 1", "1600: 2", "3050: 0 own"]);
  });

  it("does so as well on a page that has heard of both at once", () => {
    newcomer(false);
    wait(9_000);
    expect(begun).toEqual(["500: 1", "1600: 2", "3050: 0 own"]);
  });

  it("lets nobody in anew before a rematch", () => {
    const page = classicPage();
    page.hear({ state: "REMATCH", startsAt: BEGINS + 20_000 + AHEAD, seats: [person("a"), person("b"), bot, bot] });
    look(page.opening());
    wait(20_000);
    expect(begun).toEqual([]);
  });
});

describe("a gate whose pictures have not come as it is due", () => {
  it("is left out: its player is seen, and the next one opens in its time", () => {
    isReady = false;
    const table = open(roomPage(), [0, 1]);
    wait(1_000);
    expect([begun, table.awaited(), table.standing()]).toEqual([[], [0], []]);
    isReady = true;
    wait(9_000);
    expect(begun).toEqual(["1950: 0 own"]);
  });
});

describe("who watches", () => {
  it("sees the same gates, none of them their own", () => {
    open(classicPage({ you: null }), [0, 2]);
    wait(9_000);
    expect(begun).toEqual(["500: 0", "1950: 2"]);
  });
});

describe("a player who sits at another seat than the first", () => {
  it("has their own gate at the bottom", () => {
    open(classicPage({ you: 2 }), [1, 2]);
    wait(9_000);
    expect(begun).toEqual(["500: 3", "1950: 0 own"]);
  });
});

describe("a table of the cup, which counts a minute", () => {
  /** What the page has heard by then is shown, and `ms` go by. */
  const hears = (page: Page, table: ReturnType<typeof look>, worn: Worn, after: number, ms: number): void => {
    page.again(worn, after);
    table.show(page.opening());
    wait(ms);
  };

  it("opens the gates in its last ten seconds, and takes nobody from the table before that", () => {
    const page = cupPage(50_000);
    const table = open(page, [0, 1]);
    wait(49_900);
    expect([begun, table.awaited()]).toEqual([[], []]);
    hears(page, table, [0, 1], 49_900, 300);
    expect([begun, table.awaited()], "who sits there is seen until their own gate").toEqual([[], []]);
    wait(9_000);
    expect(begun).toEqual(["50500: 1", "51950: 0 own"]);
  });

  it("opens them for who sits there by then", () => {
    const page = cupPage(50_000);
    const table = open(page, [1, 2]);
    wait(20_000);
    hears(page, table, [2, 3], 20_000, 40_000);
    expect(begun).toEqual(["50500: 2", "51950: 3"]);
  });

  it("opens them once on a page that was loaded in the middle of the minute, and none on one loaded after they have begun", () => {
    const [middle, late] = [cupPage(15_000), cupPage()];
    open(middle, [0, 1]);
    wait(25_000);
    expect(begun).toEqual(["15500: 1", "16950: 0 own"]);
    cleanup();
    open(late, [0, 1], 3_000);
    wait(9_000);
    expect(begun).toHaveLength(2);
  });

  it("opens them once for each when the game is put off", () => {
    const [first, later] = [cupPage(20_000), cupPage(40_000)];
    const table = open(first, [0, 1]);
    wait(20_600);
    later.begins([0, 1], 20_600);
    table.show(later.opening());
    wait(40_000);
    expect(begun).toEqual(["20500: 1", "40500: 0 own"]);
  });

  it("asks only as they are due whether anybody looks", () => {
    isHidden = true;
    open(cupPage(50_000), [0, 1]);
    wait(30_000);
    hide(false);
    wait(30_000);
    expect(begun).toEqual(["50500: 1", "51950: 0 own"]);
    cleanup();
    vi.setSystemTime(BEGINS);
    open(cupPage(50_000), [0, 1]);
    wait(30_000);
    hide(true);
    wait(30_000);
    expect(begun).toHaveLength(2);
  });

  it("leaves nothing behind when the table is left before that", () => {
    const table = open(cupPage(50_000), [0, 1]);
    wait(1_000);
    table.leave();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a cup's table whose server goes down in the countdown", () => {
  it("ends its gates", () => {
    const page = cupPage();
    const table = open(page, [1, 2]);
    wait(1_000);
    page.closes();
    table.show(page.opening());
    wait(9_000);
    expect(begun).toEqual(["500: 1"]);
  });
});

describe("a table against bots", () => {
  const game = createNewGame({ playerName: "Marta", numberOfRounds: 2, dealerIndex: 3 });

  it("has the player's own name and look on the gate", () => {
    look(botsOpening("game 1", game, GRAND, false));
    wait(600);
    expect(gates).toEqual([expect.objectContaining({ who: "Marta", look: GRAND })]);
  });

  it("of Domino Poker opens the player's gate as it is first seen, once for each game", () => {
    const table = look(botsOpening("game 1", game, GRAND, false));
    expect(table.awaited()).toEqual([0]);
    wait(600);
    table.show(botsOpening("game 1", makeBid(game, 2), GRAND, false));
    wait(5_000);
    expect(begun).toEqual(["500: 0 own"]);
    table.show(botsOpening("game 2", game, GRAND, false));
    wait(5_000);
    expect(begun).toEqual(["500: 0 own", "6100: 0 own"]);
  });

  it("of Domino Poker ends it with the last bid, and has none in a later round", () => {
    const table = look(botsOpening("game 1", game, GRAND, false));
    wait(1_000);
    table.show(botsOpening("game 1", [1, 2, 3, 0].reduce((now, bid) => makeBid(now, bid), game), GRAND, false));
    expect(gates.map(({ signal }) => signal.aborted)).toEqual([true]);
    expect(botsOpening("game 1", { ...game, currentRound: 2 }, GRAND, false)).toBeNull();
  });

  it("of Domino Poker gives way to the player's turn where the gate stands over their tiles, and only there", () => {
    const beforeThem = makeBid(createNewGame({ playerName: "Marta", numberOfRounds: 2, dealerIndex: 1 }), 2);
    const theirTurn = makeBid(beforeThem, 3);
    const table = look(botsOpening("game 1", beforeThem, GRAND, true));
    wait(1_000);
    table.show(botsOpening("game 1", theirTurn, GRAND, false));
    expect([begun, gates.map(({ signal }) => signal.aborted)]).toEqual([["500: 0 own"], [false]]);
    table.show(botsOpening("game 1", theirTurn, GRAND, true));
    expect(gates.map(({ signal }) => signal.aborted)).toEqual([true]);
  });

  it("opens nothing for who wears no entrance", () => {
    const table = look(botsOpening("game 1", game, { slam: "slam.frost" }, false));
    wait(5_000);
    expect([begun, table.awaited()]).toEqual([[], []]);
  });

  const sceneOf = (match: SpMatch<MatchState>) => spScene(match, { name: "Marta", avatarUrl: null, title: null, loadout: GRAND });
  const opened = (match: SpMatch<MatchState>, hidesHand = false) => classicBotsOpening(match.settings.seed, sceneOf(match), hidesHand);

  // In Classic the player holds the 6-6, which goes down with the deal and is no move of theirs.
  it.each([["Classic Domino", undefined, "s1"], ["All Fives", "fives", "s4"]] as const)("of %s opens the player's gate until their first tile, and never again in the match", (_, rules, seed) => {
    let match: SpMatch<MatchState> = startSpMatch(rules === "fives" ? { rules, level: "easy", target: 50, seed } : { level: "easy", target: 50, seed });
    const table = look(opened(match));
    wait(700);
    expect(begun).toEqual(["500: 0 own"]);
    let own = 0;
    let bots = 0;
    while (match.game.phase.kind !== "matchOver") {
      if (playsNow(match)) own += 1;
      else if (own === 0) bots += 1;
      match = step(match);
      expect(opened(match) === null, `after ${own} tiles of the player`).toBe(own > 0);
      expect(opened(match, true) === null, "over their tiles it gives way to their turn").toBe(own > 0 || sceneOf(match).hand.myTurn);
      table.show(opened(match));
    }
    expect(bots, "the bots play under the gate").toBeGreaterThan(0);
    expect(match.game.round, "a match of more than one round").toBeGreaterThan(1);
    expect(gates.map(({ signal }) => signal.aborted)).toEqual([true]);
    wait(9_000);
    expect(begun).toHaveLength(1);
  });
});

const playsNow = ({ game, beat }: SpMatch<MatchState>): boolean => beat.kind === "turn" && game.phase.kind === "playing" && game.phase.turn === HUMAN;

/** What comes next at a table against bots, whoever's move it is: the player lays a tile whole, its end with it. */
function step(match: SpMatch<MatchState>): SpMatch<MatchState> {
  const bot = botTurn(match);
  if (bot !== null) return spStep(match, { type: "bot", turnId: bot.turnId, play: bot.view.plays[0] });
  const pause = pauseOf(match);
  if (pause !== null) return spStep(match, pause.action);
  const tapped = spStep(match, { type: "tap", tile: playableTiles(match)[0]! });
  if (tapped.beat.kind !== "turn" || tapped.beat.picked === null) return tapped;
  return (["left", "right", "up", "down"] as const).map((end) => spStep(tapped, { type: "end", end })).find((next) => next !== tapped)!;
}
