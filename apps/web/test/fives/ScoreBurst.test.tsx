// @vitest-environment happy-dom
import type { fives, Pip } from "@domino-poker/core/classic";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ClassicGame } from "../../components/classic/ClassicScreen";
import { ClassicTable, TableContent } from "../../components/classic/ClassicTable";
import { ScoreBurst, scoreAt } from "../../components/classic/ScoreBurst";
import { soundEffects } from "../../lib/audio/soundEffects";
import type { TableMoment } from "../../lib/audio/tableMoment";
import { useCueSounds } from "../../lib/audio/useTableSounds";
import { landedScene } from "../../lib/classic/scene";
import { spStep, type SpMatch } from "../../lib/classic/spMatch";
import { spScene, spSeats } from "../../lib/classic/spView";
import { FIVES_DESKTOP, phonePlaces } from "../../lib/classic/tableLayout";
import { classicTexts } from "../../lib/classic/texts";
import { endAt, layoutFives } from "../../lib/fives/layoutFives";
import type { FivesScene } from "../../lib/fives/scene";
import { getAppStrings } from "../../lib/i18n";
import { PLAIN_BOTS } from "../../lib/seatLooks";
import type { SlamCue } from "../../lib/slam/player";
import { TileDown } from "../../lib/slam/useLanding";
import { tableEmblem } from "../../lib/store/tableEmblem";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { fivesToPlay, tile } from "../classic/fixtures";

/** The points of a play on the table: where they stand, when they are seen, and when they are heard. */

const laid = (arm: fives.Arm | null, near: number, far: number): fives.LaidTile => ({ arm, near: near as Pip, far: far as Pip, seat: 1 });

/** 4-4 at one end and 6-6 at the other: 20 points for the 6-6, which lies at the right edge of a phone. */
const TWENTY = [laid(null, 4, 5), laid("left", 4, 4), laid("right", 5, 2), laid("right", 2, 6), laid("right", 6, 6)];
/** The ends 1 and 4: five points. */
const FIVE = [laid(null, 5, 5), laid("left", 5, 1), laid("right", 5, 4)];
/** The ends 6-6, 4-4, 2 and 3. */
const TWENTY_FIVE = [laid(null, 5, 5), laid("left", 5, 6), laid("right", 5, 4), laid("left", 6, 6), laid("right", 4, 4), laid("up", 5, 2), laid("down", 5, 3)];

let motion: "reduce" | "all";
beforeEach(() => {
  motion = "all";
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: motion === "reduce" && query.includes("reduce"), addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function scene(table: readonly fives.LaidTile[], over: Partial<FivesScene> = {}): FivesScene {
  return {
    view: { laid: table, hands: [[tile(1, 3)], 5, 6, 4], open: false, turn: 2, passing: null },
    seats: spSeats({ name: "Marta", avatarUrl: null, title: null }, PLAIN_BOTS),
    self: true,
    round: 2,
    target: 150,
    totals: [25, 0, 10, 0],
    verdict: null,
    history: [],
    hand: { playable: [], myTurn: false, picked: null },
    lastRound: false,
    onward: { kind: "button" },
    clock: null,
    lightning: { revealed: [] },
    ...over
  };
}

/** The table, and the way to its next moments. `down`: the newest tile has hit it. */
function open(first: FivesScene) {
  const at = (shown: FivesScene, down: boolean) => (
    <TileDown value={down}>
      <TableContent scene={shown} at={FIVES_DESKTOP} t={classicTexts("en")} locale="en" phone={false} emblem={tableEmblem("/mark.webp")} onTap={() => undefined} onEnd={() => undefined} onNext={() => undefined} />
    </TileDown>
  );
  const { container, rerender } = render(at(first, true));
  const words = (selector: string) => [...container.querySelectorAll(selector)].map((one) => one.textContent);
  return {
    show: (shown: FivesScene, down = true) => rerender(at(shown, down)),
    points: () => words(".fivesScore"),
    lit: () => words(".fivesEnd.lit"),
    ends: () => words(".fivesEnd"),
    sum: () => words(".fivesSum b"),
    sumLit: () => container.querySelector(".fivesSum.lit") !== null,
    sparks: () => container.querySelectorAll(".fivesScore i").length
  };
}
/** The tiles go down one after another, each a while after the one before; the last one just now. */
function played(tiles: readonly fives.LaidTile[]) {
  const table = open(scene(tiles.slice(0, -1)));
  table.show(scene(tiles));
  return table;
}
const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));

describe("the place of a play's points", () => {
  it("is inside the box and off the ends' numbers, for a double at the right edge of a phone", () => {
    const box = phonePlaces(390, 844).line;
    const layout = layoutFives(TWENTY, box);
    const last = layout.spots.at(-1)!;
    // Beside the tile there is no room for a word.
    expect(box.x1 - (last.cx + layout.tile)).toBeLessThan(layout.tile);
    const ends = (["left", "right"] as const).map((arm) => endAt(layout, TWENTY, arm));
    const size = 40;
    const { x, y } = scoreAt({ tile: layout.tile, spot: last, ends, box }, size, "+20");
    // At its widest "+20" is 1.25 times as large, and each of its signs about 0.6 of its size wide.
    const [w, h] = [(1.25 * 3 * 0.6 * size) / 2, (1.25 * size) / 2];
    expect([x - w >= box.x0, x + w <= box.x1, y - h >= box.y0, y + h <= box.y1]).toEqual([true, true, true, true]);
    // "12" is written 0.62 of a tile high, two signs wide.
    const twelve = { w: 0.6 * 0.62 * layout.tile, h: 0.31 * layout.tile };
    for (const end of ends) expect(Math.abs(end.x - x) >= w + twelve.w || Math.abs(end.y - y) >= h + twelve.h).toBe(true);
    // Nor on the tile that made them.
    expect(Math.abs(last.cx - x) >= w + layout.tile || Math.abs(last.cy - y) >= h + layout.tile / 2).toBe(true);
  });

  /** "+10", 20 high, for a tile of 40 that lies or stands at 500, 500 in a wide box. */
  const box = { x0: 0, y0: 0, x1: 1_000, y1: 1_000, maxTile: 40, minTile: 10 };
  const beside = (ends: readonly { x: number; y: number }[], { lying = true, ...edges }: Partial<typeof box> & { lying?: boolean } = {}) =>
    scoreAt({ tile: 40, spot: { cx: 500, cy: 500, lying }, ends, box: { ...box, ...edges } }, 20, "+10");
  const [over, under, left, right] = [{ x: 500, y: 465 }, { x: 500, y: 535 }, { x: 430, y: 500 }, { x: 570, y: 500 }];

  it("is over the tile, then under it, left of it and right of it: the first that no number has", () => {
    const sideOf = ({ x, y }: { x: number; y: number }) => (y < 500 ? "over" : y > 500 ? "under" : x < 500 ? "left" : "right");
    expect([[], [over], [over, under], [over, under, left]].map((ends) => sideOf(beside(ends)))).toEqual(["over", "under", "left", "right"]);
    // With a number on every side it is where it would be with none.
    expect(beside([over, under, left, right])).toEqual(beside([]));
  });

  it("leaves the whole tile to be seen, lying or standing, on every side", () => {
    const [w, h] = [(1.25 * 3 * 0.6 * 20) / 2, (1.25 * 20) / 2];
    expect(beside([]).y + h).toBeLessThanOrEqual(480);
    expect(beside([], { lying: false }).y + h).toBeLessThanOrEqual(460);
    expect(beside([over, under]).x + w).toBeLessThanOrEqual(460);
    expect(beside([over, under], { lying: false }).x + w).toBeLessThanOrEqual(480);
  });

  it("is on a side with room for it before one where it is pushed onto the tile, and inside the box where none has", () => {
    expect(beside([], { y0: 470 }).y).toBeGreaterThan(500);
    const { y } = beside([], { x0: 455, x1: 545, y0: 475, y1: 525 });
    expect([y - 12.5 >= 475, y + 12.5 <= 525]).toEqual([true, true]);
    // Pushed, but off the number that is over the tile.
    expect(beside([{ x: 500, y: 440 }], { x0: 455, x1: 545, y0: 440, y1: 530 }).y).toBeGreaterThan(500);
  });
});

describe("the points of a play", () => {
  it("are on the table for 1.4 seconds, and the ends and the sum that made them are lit with them", () => {
    const table = played(TWENTY);
    expect([table.points(), table.lit(), table.sumLit()]).toEqual([["+20"], ["8", "12"], true]);
    pass(1_399);
    expect(table.points()).toEqual(["+20"]);
    pass(1);
    expect([table.points(), table.lit(), table.sumLit(), table.ends()]).toEqual([[], [], false, ["8", "12"]]);
  });

  it("are not told of a tile that lay there before, nor again for another drawing of the same table", () => {
    const table = open(scene(TWENTY));
    expect(table.points()).toEqual([]);
    table.show(scene(TWENTY));
    expect([table.points(), table.sumLit()]).toEqual([[], false]);
  });

  it("are none for a play that makes none, and go when the next tile makes none", () => {
    const table = played(FIVE.slice(0, 2));
    expect([table.points(), table.lit(), table.sumLit()]).toEqual([[], [], false]);
    table.show(scene(FIVE));
    expect(table.points()).toEqual(["+5"]);
    table.show(scene([...FIVE, laid("right", 4, 6)]));
    expect([table.points(), table.sumLit()]).toEqual([[], false]);
  });

  it("wait for the tile to hit the table: until then the ends and the sum are those before it", () => {
    const table = open(scene(TWENTY.slice(0, -1)));
    table.show(scene(TWENTY), false);
    // The arm that the tile goes to has no number: it would stand on the tile.
    expect([table.points(), table.sum(), table.ends()]).toEqual([[], ["= 14"], ["8"]]);
    pass(600);
    table.show(scene(TWENTY));
    expect([table.points(), table.sum(), table.ends()]).toEqual([["+20"], ["= 20"], ["8", "12"]]);
    pass(1_300);
    expect(table.points()).toEqual(["+20"]);
  });

  it("stay where they are while the next tile is in the air", () => {
    const table = played(FIVE);
    const [points] = document.querySelectorAll<HTMLElement>(".fivesScore");
    const { left, top } = points!.style;
    pass(300);
    table.show(scene([...FIVE, laid("right", 4, 6)]), false);
    const [later] = document.querySelectorAll<HTMLElement>(".fivesScore");
    expect(later).toBe(points);
    expect([later!.style.left, later!.style.top]).toEqual([left, top]);
  });

  it("are told of the tile that ends the round too, whose ends are not written any more", () => {
    const table = open(scene(TWENTY.slice(0, -1)));
    const { view } = scene(TWENTY);
    table.show(scene(TWENTY, { view: { ...view, open: true }, verdict: { kind: "out", winner: 1, gain: 20, pips: [4, 0, 9, 8], addends: [4, 9, 8] } }));
    expect([table.points(), table.ends()]).toEqual([["+20"], []]);
  });

  it("are written larger the more they are, and large enough to be read where the tiles are small", () => {
    const size = (points: number, small: number) => {
      const { container } = render(<ScoreBurst points={points} tile={small} spot={{ cx: 200, cy: 200, lying: true }} ends={[]} box={phonePlaces(390, 844).line} />);
      return parseFloat(container.querySelector<HTMLElement>(".fivesScore")!.style.fontSize);
    };
    const [five, fifteen, thirty] = [5, 15, 30].map((points) => size(points, 12));
    expect([five! >= 26, fifteen! - five! >= 4, thirty! - fifteen! >= 4]).toEqual([true, true, true]);
    expect(size(5, 40)).toBeGreaterThan(five!);
  });

  it("throw sparks from 15 on and more from 25, and none where less motion is wanted", () => {
    const sparks = [FIVE, TWENTY, TWENTY_FIVE].map((tiles) => played(tiles).sparks());
    expect(sparks[0]).toBe(0);
    expect(sparks[1]).toBeGreaterThan(0);
    expect(sparks[2]).toBeGreaterThan(sparks[1]!);
    motion = "reduce";
    const calm = played(TWENTY_FIVE);
    expect([calm.sparks(), calm.points()]).toEqual([0, ["+25"]]);
  });
});

describe("the number at an end", () => {
  it("is a new one once a tile is laid there, so that it does not glide over that tile; the others stay", () => {
    const table = render(<TableContent scene={scene(FIVE)} at={FIVES_DESKTOP} t={classicTexts("en")} locale="en" phone={false} emblem={tableEmblem("/mark.webp")} onTap={() => undefined} onEnd={() => undefined} onNext={() => undefined} />);
    const end = (arm: string) => table.container.querySelector(`.fivesEnd[data-arm="${arm}"]`);
    const [left, right] = [end("left"), end("right")];
    table.rerender(<TableContent scene={scene([...FIVE, laid("right", 4, 6)])} at={FIVES_DESKTOP} t={classicTexts("en")} locale="en" phone={false} emblem={tableEmblem("/mark.webp")} onTap={() => undefined} onEnd={() => undefined} onNext={() => undefined} />);
    expect(end("left")).toBe(left);
    expect(end("right")).not.toBe(right);
  });
});

describe("the sound of a play's points", () => {
  const before: TableMoment = { round: 2, tiles: 5, tricks: 0, over: null, countdown: null, fromStart: false, points: 0 };
  const cue = (name: SlamCue["cue"], heard = true): SlamCue => ({ do: "cue", cue: name, heard });
  function table() {
    const heard: string[] = [];
    vi.spyOn(soundEffects, "openTable").mockReturnValue(() => undefined);
    const loadPlace = vi.spyOn(soundEffects, "loadPlace").mockReturnValue(undefined);
    const audio = { play: (sound: string) => void heard.push(sound) };
    const { result, rerender } = renderHook(({ moment }) => useCueSounds(audio, moment), { initialProps: { moment: before } });
    return { heard, loadPlace, show: (moment: TableMoment) => rerender({ moment }), hear: (one: SlamCue) => result.current(one) };
  }

  it("comes 0.12 seconds after the tile hits the table, not when it is thrown", () => {
    const { heard, show, hear } = table();
    show({ ...before, tiles: 6, points: 15 });
    pass(500);
    expect(heard).toEqual([]);
    hear(cue("landed"));
    expect(heard).toEqual(["tilePlaced"]);
    pass(119);
    expect(heard).toEqual(["tilePlaced"]);
    pass(1);
    expect(heard).toEqual(["tilePlaced", "fivesScore2"]);
  });

  it("is each tile's own, when a second one comes before the first has landed", () => {
    const { heard, show, hear } = table();
    show({ ...before, tiles: 6, points: 25 });
    show({ ...before, tiles: 7, points: 0 });
    hear(cue("landed"));
    pass(200);
    expect(heard).toEqual(["tilePlaced", "fivesScore3"]);
    hear(cue("landed"));
    pass(1_000);
    expect(heard).toEqual(["tilePlaced", "fivesScore3", "tilePlaced"]);
  });

  it("is not heard for a tile that was missed, nor at the next one", () => {
    const { heard, show, hear } = table();
    show({ ...before, tiles: 6, points: 25 });
    hear(cue("landed", false));
    show({ ...before, tiles: 7, points: 0 });
    hear(cue("landed"));
    pass(1_000);
    expect(heard).toEqual(["tilePlaced"]);
  });

  it("is loaded at an All Fives table alone", () => {
    expect(table().loadPlace.mock.calls).toEqual([["fives"]]);
    vi.restoreAllMocks();
    const { points: _, ...classic } = before;
    const loadPlace = vi.spyOn(soundEffects, "loadPlace").mockReturnValue(undefined);
    vi.spyOn(soundEffects, "openTable").mockReturnValue(() => undefined);
    renderHook(() => useCueSounds({ play: () => undefined }, classic));
    expect(loadPlace).not.toHaveBeenCalled();
  });
});

describe("a tile that scores at the table against bots", () => {
  /** From the play of a slammed tile to its strike. */
  const FLIGHT_MS = 495;
  /** AI 1 cannot play after 0-3, so it comes down with a slam. */
  const PASSING = [[tile(0, 3), tile(2, 2)], [tile(6, 1)], [tile(5, 4)], [tile(6, 6)]] as const;
  const heard: string[] = [];
  const audio = { play: (name: string) => void heard.push(name) } as unknown as AudioSettings;
  const me = (slam?: string) => ({ name: "Marta", avatarUrl: null, title: null, loadout: { slam } });
  const table = (match: SpMatch<fives.FivesState>, slam?: string) => (
    <ClassicTable match={match} act={() => undefined} me={me(slam)} player={{ kind: "guest" }} t={classicTexts("en")} labels={getAppStrings("en")} locale="en" audio={audio} onPlayAgain={() => undefined} onLeave={() => undefined} />
  );
  const words = (selector: string) => [...document.querySelectorAll(selector)].map((one) => one.textContent);
  /** What tells of the points: beside the tile, the sum, the player's total and the newest line of the panel; and what was heard since the last look. */
  const told = () => [words(".fivesScore"), words(".fivesSum b"), words(".classicTotal")[0], words(".fivesScored li:first-child > :last-child"), heard.splice(0)];

  function play(slam?: string) {
    vi.spyOn(soundEffects, "openTable").mockReturnValue(() => undefined);
    vi.spyOn(soundEffects, "loadPlace").mockReturnValue(undefined);
    const before = fivesToPlay({ hands: PASSING });
    const view = render(table(before, slam));
    pass(2_000);
    heard.length = 0;
    view.rerender(table(spStep(before, { type: "tap", tile: tile(0, 3) }), slam));
  }

  it("tells nothing of the points while its slam is in the air, and all of it as it strikes", () => {
    play("slam.emerald-wave");
    expect(document.querySelectorAll(".classicLineTile")).toHaveLength(3);
    pass(FLIGHT_MS - 5);
    expect(told()).toEqual([[], ["= 8"], "20", [], []]);
    pass(25);
    expect(told()).toEqual([["+5"], ["= 5"], "25", ["+5"], ["tilePlaced"]]);
    pass(120);
    expect(told().at(-1)).toEqual(["fivesScore1"]);
  });

  it("tells of them at once for who wears no slam", () => {
    play();
    expect(told()).toEqual([["+5"], ["= 5"], "25", ["+5"], ["tilePlaced"]]);
  });

  it("takes from the totals what the tile brought, once: its points, and the hands' where it ended the round", () => {
    const totals = (match: SpMatch<fives.FivesState>, side1: number, side2: number) => {
      const played = spScene(spStep(match, { type: "tap", tile: tile(side1, side2) }), me());
      const seen = (down: boolean) => landedScene(played, { down, lightning: { revealed: [] } }).totals;
      return [played.verdict?.kind, seen(false), seen(true)];
    };
    const others = [[tile(2, 2)], [tile(4, 4)], [tile(0, 1)]] as const;
    expect(totals(fivesToPlay(), 5, 6)).toEqual([undefined, [20, 0, 0, 0], [20, 0, 0, 0]]);
    expect(totals(fivesToPlay(), 0, 3)).toEqual([undefined, [20, 0, 0, 0], [25, 0, 0, 0]]);
    // Five for the ends 0 and 5, and 4 + 8 + 1 in the hands: 15.
    expect(totals(fivesToPlay({ hands: [[tile(0, 3)], ...others] }), 0, 3)).toEqual(["out", [20, 0, 0, 0], [40, 0, 0, 0]]);
    expect(totals(fivesToPlay({ hands: [[tile(0, 3), tile(6, 6)], ...others], totals: [145, 0, 0, 0] }), 0, 3)).toEqual(["target", [145, 0, 0, 0], [150, 0, 0, 0]]);
    // Before the round's first tile nobody has scored.
    const dealt = scene([], { totals: [20, 0, 0, 0] });
    expect(landedScene(dealt, { down: false, lightning: { revealed: [] } }).totals).toEqual([20, 0, 0, 0]);
  });
});

describe("the next bot's tile after one that scored", () => {
  const silent = { play: () => undefined } as unknown as AudioSettings;
  const nothing = (): void => undefined;
  /** A match as the game plays it. */
  function Match({ seed, slam }: { readonly seed: string; readonly slam: string | undefined }) {
    const [settings] = useState(() => ({ rules: "fives", level: "easy", target: 150, seed }) as const);
    return (
      <ClassicGame settings={settings} me={{ name: "Marta", avatarUrl: null, title: null, loadout: { slam } }} player={{ kind: "guest" }} t={classicTexts("en")} labels={getAppStrings("en")} locale="en" audio={silent} onOver={nothing} asking={false} onPlayAgain={nothing} onExit={nothing} />
    );
  }
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const count = (selector: string): number => document.querySelectorAll(selector).length;

  /** Plays this double at the player's first turn. Then: how long the first points were shown, and how long after the double the tile came that took them away. */
  async function playDouble(seed: string, double: string, slam?: string) {
    vi.spyOn(soundEffects, "openTable").mockReturnValue(() => undefined);
    vi.spyOn(soundEffects, "loadPlace").mockReturnValue(undefined);
    render(<Match seed={seed} slam={slam} />);
    const mine = () => screen.queryByRole("button", { name: new RegExp(double) }) as HTMLButtonElement | null;
    for (let turn = 0; turn < 100 && mine()?.disabled !== false; turn++) await wait(100);
    // What was scored before is not on the table any more.
    await wait(2_000);
    fireEvent.click(mine()!);
    const STEP = 10;
    let [shown, at] = [0, 0];
    for (let tiles = count(".classicLineTile"); at < 8_000; at += STEP) {
      const lit = count(".fivesScore") > 0;
      if (lit) shown += STEP;
      const now = count(".classicLineTile");
      if (shown > 0 && now > tiles) break;
      tiles = now;
      await wait(STEP);
    }
    return { shown, at };
  }
  /** The points were read for 1.4 seconds, and nobody waited longer than that. */
  const isWhole = (shown: number) => expect(Math.abs(shown - 1_400), `shown for ${shown} ms`).toBeLessThanOrEqual(30);

  it("comes once the points have been shown for 1.4 seconds, however long the slam was in the air", async () => {
    for (const [slam, flight] of [[undefined, 0], ["slam.emerald-wave", 495], ["slam.phoenix", 535], ["slam.nebula", 1_135]] as const) {
      const { shown, at } = await playDouble("slam-5", "5-5", slam);
      isWhole(shown);
      expect(Math.abs(at - flight - 1_400)).toBeLessThanOrEqual(50);
      cleanup();
    }
  });

  it("does not wait for a flight where less motion is wanted", async () => {
    motion = "reduce";
    const { shown, at } = await playDouble("slam-5", "5-5", "slam.nebula");
    isWhole(shown);
    expect(at).toBeLessThanOrEqual(1_450);
  });

  it("leaves the points of a slam whole when somebody passed after it", async () => {
    // One bot passes for 1.5 seconds; 0.8 more would be too early for a slam of 1.135.
    isWhole((await playDouble("slam-191", "5-5", "slam.nebula")).shown);
  });

  it("leaves the points of a plain tile whole that waited behind a slam without points", async () => {
    isWhole((await playDouble("slam-8", "2-2", "slam.nebula")).shown);
  });
});
