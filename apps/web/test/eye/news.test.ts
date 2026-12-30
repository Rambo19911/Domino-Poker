import { describe, expect, it } from "vitest";

import type { TableMoment } from "../../lib/audio/tableMoment";
import { eyeEvents, type EyeTable } from "../../lib/eye/news";
import type { Eyed } from "../../lib/eye/view";

/** What happened to the opened tiles between two drawings of a table. */

const SIX_FIVE = { side1: 6, side2: 5 } as const;
const THREE_TWO = { side1: 3, side2: 2 } as const;
const backs = (seat: number, count: number): readonly Eyed[] => Array.from({ length: count }, (_, nth) => ({ name: `${seat}:${nth}`, seat, tile: null }));
const known = (seat: number): Eyed => ({ name: `${seat}:5-6`, seat, tile: SIX_FIVE });

const at = (tiles: number, round = 1): TableMoment => ({ round, tiles, tricks: 0, over: null, countdown: null, fromStart: false });
const table = (eyed: readonly Eyed[], more: Partial<EyeTable> = {}): EyeTable => ({ moment: at(2), eyed, revealed: [], newest: null, ...more });
const namesOf = (before: EyeTable, now: EyeTable) => {
  const { opened, played, struck } = eyeEvents(before, now);
  return [opened, played, struck].map((those) => those.map(({ name }) => name));
};

it("a tile that was opened is new, and only once", () => {
  expect(namesOf(table([]), table([known(2)]))).toEqual([["2:5-6"], [], []]);
  expect(namesOf(table([known(2)]), table([known(2)]))).toEqual([[], [], []]);
});

it("nothing is told from one round to the next", () => {
  const next = { moment: at(0, 2) };
  expect(namesOf(table([known(2)]), table(backs(1, 1), next))).toEqual([[], [], []]);
});

describe("a tile that is played", () => {
  const plays = (seat: number, tile = SIX_FIVE as typeof SIX_FIVE | typeof THREE_TWO) => ({ moment: at(3), newest: { seat, tile } });

  it("is the opened one where its value is known, and none for another", () => {
    expect(namesOf(table([known(2)]), table([], plays(2)))[1]).toEqual(["2:5-6"]);
    expect(namesOf(table([known(2)]), table([], plays(2, THREE_TWO)))[1]).toEqual([]);
  });

  it("is of several backs the last with an eye: the others lie as they lay", () => {
    expect(namesOf(table(backs(2, 3)), table(backs(2, 1), plays(2)))[1]).toEqual(["2:2"]);
  });

  it("is looked for in the hand of who has played", () => {
    expect(namesOf(table([...backs(1, 1), ...backs(2, 1)]), table([], plays(1)))[1]).toEqual(["1:0"]);
  });

  it("is none while no tile has come", () => {
    expect(namesOf(table([known(2)]), table([], { newest: { seat: 2, tile: SIX_FIVE } }))[1]).toEqual([]);
  });
});

it("a tile that Lightning shows is told as it is shown", () => {
  const revealed = [{ seat: 2, tile: SIX_FIVE }] as const;
  expect(namesOf(table(backs(2, 1)), table([], { revealed }))).toEqual([[], [], ["2:0"]]);
  // What lay open before is no news as another tile of that hand is played.
  expect(namesOf(table(backs(2, 1), { revealed }), table([], { revealed, moment: at(3), newest: { seat: 2, tile: THREE_TWO } }))).toEqual([[], ["2:0"], []]);
});
