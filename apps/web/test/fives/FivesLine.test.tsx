// @vitest-environment happy-dom
import type { fives, Pip, Seat } from "@domino-poker/core/classic";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { TableContent } from "../../components/classic/ClassicTable";
import { spSeats } from "../../lib/classic/spView";
import { DESKTOP, FIVES_DESKTOP } from "../../lib/classic/tableLayout";
import { classicTexts } from "../../lib/classic/texts";
import type { FivesScene, FivesView } from "../../lib/fives/scene";
import { PLAIN_BOTS } from "../../lib/seatLooks";
import { tableEmblem } from "../../lib/store/tableEmblem";
import { tile } from "../classic/fixtures";

/** The table with an All Fives round on it, as its player sees it. */

afterEach(cleanup);

const laid = (arm: fives.Arm | null, near: number, far: number, seat: Seat = 1): fives.LaidTile => ({ arm, near: near as Pip, far: far as Pip, seat });

/** 5-5 with a tile on both sides, and one on the arm above. */
const CROSS = [laid(null, 5, 5), laid("left", 5, 1), laid("right", 5, 4, 0), laid("up", 5, 0)];

const noop = (): void => undefined;

function show(tiles: readonly fives.LaidTile[], view: Partial<FivesView> = {}) {
  const scene: FivesScene = {
    view: { laid: tiles, hands: [[tile(1, 3), tile(6, 6)], 5, 6, 4], open: false, turn: 0, passing: null, ...view },
    seats: spSeats({ name: "Marta", avatarUrl: null, title: null, loadout: { material: "mat.walnut" } }, PLAIN_BOTS),
    self: true,
    round: 2,
    target: 150,
    totals: [25, 0, 10, 0],
    verdict: null,
    history: [],
    hand: { playable: [tile(1, 3)], myTurn: true, picked: null },
    lastRound: false,
    onward: { kind: "button" },
    clock: null,
    lightning: { revealed: [] }
  };
  return render(
    <TableContent scene={scene} at={FIVES_DESKTOP} t={classicTexts("en")} locale="en" phone={false} emblem={tableEmblem("/mark.webp")} onTap={noop} onEnd={noop} onNext={noop} />
  ).container;
}

const ends = (table: HTMLElement) => [...table.querySelectorAll<HTMLElement>(".fivesEnd")];
const written = (table: HTMLElement) => ends(table).map((end) => [end.dataset.arm, end.textContent]);
const lineTiles = (table: HTMLElement) => [...table.querySelectorAll<HTMLElement>(".classicLineTile")];

describe("All Fives on the table", () => {
  it("writes at each open end what it counts, and a hollow dot on an arm that has no tile yet", () => {
    const table = show(CROSS);
    expect(written(table)).toEqual([["left", "1"], ["right", "4"], ["up", "0"], ["down", ""]]);
    expect(ends(table).map((end) => end.classList.contains("bare"))).toEqual([false, false, false, true]);
  });

  it("counts both halves of a double at an end, and opens no arms before the spinner has a tile on both sides", () => {
    expect(written(show(CROSS.slice(0, 2)))).toEqual([["left", "1"], ["right", "10"]]);
  });

  it("stands each number on its own side of the tiles", () => {
    const [left, right, up, down] = ends(show(CROSS.slice(0, 3))).map(({ style }) => ({ x: parseFloat(style.left), y: parseFloat(style.top) }));
    const { x0, x1, y0, y1 } = DESKTOP.line;
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
    expect([left!.y, right!.y, up!.x, down!.x]).toEqual([cy, cy, cx, cx]);
    expect([left!.x < cx, right!.x > cx, up!.y < cy, down!.y > cy]).toEqual([true, true, true, true]);
  });

  it("draws the tiles as Classic's, each of what its player chose, the last one lit", () => {
    const tiles = lineTiles(show(CROSS));
    expect(tiles.map((one) => one.dataset.tile)).toEqual(["5-5", "1-5", "5-4", "0-5"]);
    expect(tiles.map((one) => one.dataset.mat)).toEqual([undefined, undefined, "walnut", undefined]);
    expect(tiles.map((one) => one.classList.contains("last"))).toEqual([false, false, false, true]);
  });

  it("shares the seats and the hand with Classic", () => {
    const table = show(CROSS);
    expect(table.querySelectorAll(".classicProfile")).toHaveLength(4);
    expect([...table.querySelectorAll(".classicHandTile")].map((one) => one.classList.contains("can"))).toEqual([true, false]);
  });

  it("has no numbers before the first tile, and none once the round is over", () => {
    expect(ends(show([]))).toEqual([]);
    cleanup();
    const over = show(CROSS, { open: true });
    expect(ends(over)).toEqual([]);
    expect(lineTiles(over)).toHaveLength(CROSS.length);
  });
});

describe("All Fives' places on a computer", () => {
  it("are Classic's, but for the pill and the hint", () => {
    const { pill, hint, ...rest } = FIVES_DESKTOP;
    const { pill: classicPill, hint: classicHint, ...classic } = DESKTOP;
    expect(rest).toEqual(classic);
    expect(pill).toEqual({ ...classicPill, y: 763 });
    expect(hint).toEqual({ ...classicHint, play: { ...classicHint.play, y: 1014, h: 64 } });
  });

  it("keep the pill clear of a picked tile, which rises by 0.18 of its width", () => {
    const { pill, hand } = FIVES_DESKTOP;
    expect(pill.y + pill.h).toBeLessThan(hand.y - 0.18 * hand.tile);
  });
});
