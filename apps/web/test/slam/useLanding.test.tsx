// @vitest-environment happy-dom
import type { RevealedTile } from "@domino-poker/core";
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it } from "vitest";

import type { TableMoment } from "../../lib/audio/tableMoment";
import type { SlamCue } from "../../lib/slam/player";
import type { LightningFrame } from "../../lib/slam/strike";
import { useLanding } from "../../lib/slam/useLanding";

/** What a table may show while a tile is in the air: what it brings about waits until it is down. */

const start: TableMoment = { round: 2, tiles: 4, tricks: 1, over: null, countdown: null, fromStart: false };
const FIRST: RevealedTile = { seat: 2, tile: { side1: 6, side2: 4 } };
const SECOND: RevealedTile = { seat: 2, tile: { side1: 5, side2: 5 } };
const frame = (revealed: readonly RevealedTile[] = [], charged?: LightningFrame["charged"]): LightningFrame => ({ revealed, charged, newest: { seat: 1, tile: { side1: 1, side2: 3 } } });
const plain = { effect: null, moment: null, nth: 1 };
const quiet = (): void => undefined;

function open(lightning: LightningFrame) {
  const view = renderHook((props: { moment: TableMoment; lightning: LightningFrame }) => useLanding(props.moment, plain, quiet, props.lightning), { initialProps: { moment: start, lightning }, wrapper: StrictMode });
  const cue = (cue: SlamCue["cue"]) => act(() => view.result.current.onCue({ do: "cue", cue, heard: true }));
  return {
    show: (tiles: number, lightning: LightningFrame, more: Partial<TableMoment> = {}) => view.rerender({ moment: { ...start, tiles, ...more }, lightning }),
    cue,
    now: () => view.result.current,
    open: () => view.result.current.lightning.revealed
  };
}

afterEach(cleanup);

describe("a tile that Lightning turns up", () => {
  it("is still face down while the tile that strikes is in the air, and open once that is down", () => {
    const table = open(frame());
    table.show(5, frame([FIRST]));
    expect([table.open(), table.now().play]).toEqual([[], { effect: "slam.lightning", moment: { power: 0.75, shake: "light", reach: "trickAndHand" }, nth: 1, hit: "4-6" }]);
    // The same moment drawn again, and one in which something else happened.
    table.show(5, frame([FIRST]));
    table.show(5, frame([FIRST]), { over: "round" });
    expect(table.open()).toEqual([]);
    table.cue("trickEnd");
    expect(table.open()).toEqual([]);
    table.cue("landed");
    expect(table.open()).toEqual([FIRST]);
  });

  it("waits for its own strike when two are in the air, and holds back nothing that was open before", () => {
    const table = open(frame());
    table.show(5, frame([FIRST]));
    table.show(6, frame([FIRST, SECOND]));
    expect(table.open()).toEqual([]);
    table.cue("landed");
    expect(table.open()).toEqual([FIRST]);
    table.cue("landed");
    expect(table.open()).toEqual([FIRST, SECOND]);
  });

  it("is open at once for who comes in the middle of a round, and after a gap", () => {
    const table = open(frame([FIRST]));
    expect(table.open()).toEqual([FIRST]);
    table.show(9, frame([FIRST, SECOND]));
    expect([table.open(), table.now().down]).toEqual([[FIRST, SECOND], true]);
  });

  it("is off the table as soon as it is played", () => {
    const table = open(frame([FIRST]));
    table.show(5, frame());
    expect(table.open()).toEqual([]);
    expect(table.now().play).toBe(plain);
  });
});

it("the player's own charge is known at once, also when it comes with nothing played", () => {
  const table = open(frame());
  const charged = { side1: 1, side2: 3 };
  table.show(4, frame([], charged));
  expect(table.now().lightning.charged).toEqual(charged);
  // Nothing was left to turn up: the strike is known by the charge that is gone.
  table.show(5, frame());
  expect(table.now().play).toMatchObject({ effect: "slam.lightning", hit: undefined });
});
